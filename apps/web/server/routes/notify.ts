// Notification routes: device registration for Web Push, a test push, and the reminders cron.
import { env, HttpError, json, type Handler } from "../http.js";
import { requireUser, supabaseConfigured } from "../auth.js";
import { rest, select } from "../supabaseAdmin.js";
import { notify, pushConfigured } from "../push.js";
import { dueReminders, istClock, withReminderDefaults } from "../../src/domain/reminders.js";

/** GET /api/push/key: the public VAPID key browsers need to subscribe. */
export const pushKey: Handler = async () =>
  pushConfigured() ? json({ key: env("VAPID_PUBLIC_KEY") }) : json({ error: "push_not_configured" }, 409);

interface SubBody {
  endpoint?: string;
  keys?: { p256dh?: string; auth?: string };
  device?: string;
}

/** POST /api/push/subscribe: store this device's push subscription. */
export const pushSubscribe: Handler = async (req) => {
  const u = await requireUser(req);
  if (u.local || !supabaseConfigured()) return json({ error: "needs_supabase" }, 409);
  const b = (req.body ?? {}) as SubBody;
  if (!b.endpoint?.startsWith("https://") || !b.keys?.p256dh || !b.keys?.auth)
    throw new HttpError(400, "bad_subscription");
  await rest("push_subscriptions?on_conflict=user_id,endpoint", {
    method: "POST",
    headers: { prefer: "resolution=merge-duplicates,return=minimal" },
    body: JSON.stringify({
      user_id: u.id,
      endpoint: b.endpoint,
      p256dh: b.keys.p256dh,
      auth: b.keys.auth,
      device: (b.device ?? "").slice(0, 80) || null,
      failures: 0,
      deleted_at: null,
      updated_at: new Date().toISOString(),
    }),
  });
  return json({ ok: true });
};

/** POST /api/push/unsubscribe */
export const pushUnsubscribe: Handler = async (req) => {
  const u = await requireUser(req);
  if (u.local || !supabaseConfigured()) return json({ ok: true });
  const endpoint = (req.body as SubBody | undefined)?.endpoint ?? "";
  await rest(`push_subscriptions?user_id=eq.${u.id}&endpoint=eq.${encodeURIComponent(endpoint)}`, { method: "DELETE" });
  return json({ ok: true });
};

/** POST /api/push/test */
export const pushTest: Handler = async (req) => {
  const u = await requireUser(req);
  if (u.local || !supabaseConfigured()) return json({ error: "needs_supabase" }, 409);
  if (!pushConfigured()) return json({ error: "push_not_configured" }, 409);
  const r = await notify(u.id, {
    title: "Test from ONE.",
    body: "If you can read this, it works.",
    url: "/settings/notifications",
    source: "reminder",
    kind: "custom",
  });
  return json({ ok: true, devices: r?.pushed ?? 0 });
};

/**
 * GET /api/cron/reminders, every 15 minutes (Supabase pg_cron → pg_net, see DEPLOY.md; Vercel Hobby cron
 * only runs daily). Auth: Bearer $CRON_SECRET. Each reminder is sent at most once a day (dedupe key).
 */
export const cronReminders: Handler = async (req) => {
  const secret = env("CRON_SECRET");
  if (!secret || req.headers.authorization !== `Bearer ${secret}`) return json({ error: "forbidden" }, 403);
  const uid = env("ONE_OWNER_USER_ID");
  if (!supabaseConfigured() || !uid) return json({ ok: true, skipped: "not_configured" });
  const clock = istClock(new Date());
  const live = `user_id=eq.${uid}&deleted_at=is.null`;
  const [settings, reviews, workouts, followups] = await Promise.all([
    select<{ reminders: unknown; targets: Record<string, unknown> }>(
      "settings",
      `${live}&select=reminders,targets&limit=1`,
    ),
    select<{ id: string }>("daily_reviews", `${live}&date=eq.${clock.date}&submitted_at=not.is.null&select=id&limit=1`),
    select<{ id: string }>("workouts", `${live}&date=eq.${clock.date}&select=id&limit=1`),
    select<{ id: string }>("contacts", `${live}&follow_up_at=lte.${clock.date}&status=neq.talked&select=id`),
  ]);
  const t = settings[0]?.targets ?? {};
  const due = dueReminders({
    ...clock,
    prefs: withReminderDefaults(settings[0]?.reminders),
    review_time: typeof t.review_time === "string" ? t.review_time : "23:30",
    gym_days: Array.isArray(t.gym_days) ? (t.gym_days as number[]) : [1, 3, 5],
    gym_time: typeof t.gym_time === "string" ? t.gym_time : "06:30",
    reviewSubmitted: reviews.length > 0,
    gymLogged: workouts.length > 0,
    followupsDue: followups.length,
  });
  const sent: string[] = [];
  for (const r of due) {
    const n = await notify(uid, { ...r, source: "reminder" });
    if (n) sent.push(r.kind);
  }
  return json({
    ok: true,
    at: `${clock.date} ${Math.floor(clock.minutes / 60)}:${String(clock.minutes % 60).padStart(2, "0")} IST`,
    sent,
  });
};
