// Web Push (VAPID). Sends one notification to every registered device of the owner and prunes
// subscriptions the browser has expired. Keys: VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY, VAPID_SUBJECT.
import webpush from "web-push";
import { env } from "./http.js";
import { insert, patch, rest, select } from "./supabaseAdmin.js";

export interface PushPayload {
  title: string;
  body?: string;
  url?: string;
  tag?: string;
}

export const pushConfigured = () => !!(env("VAPID_PUBLIC_KEY") && env("VAPID_PRIVATE_KEY"));

interface Sub {
  id: string;
  endpoint: string;
  p256dh: string;
  auth: string;
  failures: number;
}

/** Returns how many devices accepted the push. */
export async function sendPush(userId: string, p: PushPayload): Promise<number> {
  if (!pushConfigured()) return 0;
  webpush.setVapidDetails(
    env("VAPID_SUBJECT") || "mailto:one@localhost",
    env("VAPID_PUBLIC_KEY"),
    env("VAPID_PRIVATE_KEY"),
  );
  const subs = await select<Sub>("push_subscriptions", `user_id=eq.${userId}&deleted_at=is.null&select=*`);
  const body = JSON.stringify({ title: p.title, body: p.body ?? "", url: p.url ?? "/", tag: p.tag });
  let ok = 0;
  await Promise.all(
    subs.map(async (s) => {
      try {
        await webpush.sendNotification({ endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } }, body, {
          TTL: 60 * 60,
          urgency: "normal",
        });
        ok++;
        await patch("push_subscriptions", `id=eq.${s.id}`, { last_ok_at: new Date().toISOString(), failures: 0 });
      } catch (e) {
        const code = (e as { statusCode?: number }).statusCode;
        if (code === 404 || code === 410 || s.failures >= 4)
          await rest(`push_subscriptions?id=eq.${s.id}`, { method: "DELETE" });
        else await patch("push_subscriptions", `id=eq.${s.id}`, { failures: s.failures + 1 });
      }
    }),
  );
  return ok;
}

/**
 * Store a notification row (synced to every open ONE: in-app toast, desktop pop-up) and push it.
 * With a dedupe_key it is created once; a second call returns null.
 */
export async function notify(
  userId: string,
  n: PushPayload & { source: "claude" | "reminder"; kind?: string; dedupe_key?: string },
): Promise<{ id: string; pushed: number } | null> {
  if (n.dedupe_key) {
    const seen = await select<{ id: string }>(
      "notifications",
      `user_id=eq.${userId}&dedupe_key=eq.${encodeURIComponent(n.dedupe_key)}&select=id&limit=1`,
    );
    if (seen.length) return null;
  }
  const [row] = await insert<{ id: string }>("notifications", {
    user_id: userId,
    title: n.title.slice(0, 120),
    body: n.body?.slice(0, 400) ?? null,
    url: n.url ?? null,
    source: n.source,
    kind: n.kind ?? null,
    dedupe_key: n.dedupe_key ?? null,
    updated_at: new Date().toISOString(),
  });
  const pushed = await sendPush(userId, { ...n, tag: row.id });
  if (pushed) await patch("notifications", `id=eq.${row.id}`, { pushed_at: new Date().toISOString() });
  return { id: row.id, pushed };
}
