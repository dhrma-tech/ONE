// Notifications: Web Push on this device, ONE's reminder settings, the history list, and live arrival
// (a notification synced in while ONE is open shows as a toast; in the desktop app, as a Windows pop-up).
import { useEffect, useState } from "react";
import { useLiveQuery } from "dexie-react-hooks";
import { useNavigate } from "react-router-dom";
import { db } from "@/data/db";
import { repo } from "@/data/repo";
import { onRemoteChange } from "@/data/syncRunner";
import { api } from "@/lib/api";
import { relTime } from "@/lib/dates";
import { LOCAL_MODE } from "@/env";
import { patchSettings, useSettings } from "@/services/settings";
import { withReminderDefaults, type ReminderPrefs } from "@/domain/reminders";
import { desktop } from "@/modules/desktop";
import { toast as sonnerToast } from "sonner";
import { Button, Card, Empty, Input, Pager, Switch, toast } from "@/ui";
import type { Rows } from "@/data/types.gen";

type Note = Rows["notifications"];

// ---------- Web Push on this device ----------
export const pushSupported = () =>
  typeof window !== "undefined" && "serviceWorker" in navigator && "PushManager" in window && "Notification" in window;

const b64ToBytes = (b64: string) => {
  const s = atob((b64 + "=".repeat((4 - (b64.length % 4)) % 4)).replace(/-/g, "+").replace(/_/g, "/"));
  return Uint8Array.from(s, (c) => c.charCodeAt(0));
};

const deviceLabel = () => {
  const ua = navigator.userAgent;
  const os = /iPhone|iPad/.test(ua)
    ? "iPhone"
    : /Android/.test(ua)
      ? "Android"
      : /Windows/.test(ua)
        ? "Windows"
        : "Mac/Linux";
  const app = desktop() ? "ONE desktop" : /Edg\//.test(ua) ? "Edge" : /Chrome\//.test(ua) ? "Chrome" : "Safari";
  return `${app} · ${os}`;
};

async function currentSub(): Promise<PushSubscription | null> {
  if (!pushSupported()) return null;
  const reg = await navigator.serviceWorker.getRegistration();
  return (await reg?.pushManager.getSubscription()) ?? null;
}

export async function enablePush(): Promise<void> {
  if (!pushSupported())
    throw new Error("This browser can't receive push. On iPhone: install ONE to the Home Screen first.");
  if ((await Notification.requestPermission()) !== "granted")
    throw new Error("Notifications are blocked for ONE in this browser.");
  const { key } = await api.get<{ key: string }>("/api/push/key");
  const reg = await navigator.serviceWorker.ready;
  const sub =
    (await reg.pushManager.getSubscription()) ??
    (await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: b64ToBytes(key) }));
  await api.post("/api/push/subscribe", { ...sub.toJSON(), device: deviceLabel() });
}

export async function disablePush(): Promise<void> {
  const sub = await currentSub();
  if (!sub) return;
  await api.post("/api/push/unsubscribe", { endpoint: sub.endpoint }).catch(() => undefined);
  await sub.unsubscribe();
}

// ---------- live arrival ----------
const shown = new Set<string>();
let startedAt = "";

/**
 * New, unread notifications that arrived by sync after ONE opened: a toast with an Open action,
 * or a Windows pop-up when the desktop window is hidden in the tray.
 */
async function announce(go: (url: string) => void) {
  const fresh = (await db.t("notifications").toArray()).filter(
    (n) => !n.deleted_at && !n.read_at && n.created_at > startedAt && !shown.has(n.id),
  );
  for (const n of fresh) {
    shown.add(n.id);
    const d = desktop();
    if (d?.toast && document.hidden) {
      void d.toast(n.title, n.body ?? "").catch(() => undefined);
      continue;
    }
    sonnerToast(n.title, {
      description: n.body ?? undefined,
      duration: 6000,
      action: n.url
        ? {
            label: "Open",
            onClick: () => {
              void repo.patch("notifications", n.id, { read_at: new Date().toISOString() });
              go(n.url!);
            },
          }
        : undefined,
    });
  }
}

/** Mounted once in the shell. */
export function NotificationListener() {
  const navigate = useNavigate();
  useEffect(() => {
    startedAt = new Date(Date.now() - 5_000).toISOString();
    const off = onRemoteChange(() => void announce((u) => navigate(u)));
    return () => {
      off();
    };
  }, [navigate]);
  return null;
}

// ---------- Settings › Notifications ----------
const PAGE = 15;

export function NotificationSettings() {
  const s = useSettings();
  const prefs = withReminderDefaults(s?.reminders);
  const [cfg, setCfg] = useState<{ push?: boolean; supabase?: boolean } | null>(null);
  const [subbed, setSubbed] = useState<boolean | null>(null);
  const [busy, setBusy] = useState(false);
  const [page, setPage] = useState(0);
  const list = useLiveQuery(
    async () =>
      (await db.t("notifications").toArray())
        .filter((n) => !n.deleted_at)
        .sort((a, b) => b.created_at.localeCompare(a.created_at)),
    [],
  );

  useEffect(() => {
    void api
      .get<{ push?: boolean; supabase?: boolean }>("/api/config")
      .then(setCfg)
      .catch(() => setCfg({}));
    void currentSub().then((x) => setSubbed(!!x));
  }, []);

  const setPrefs = (p: Partial<ReminderPrefs>) => void patchSettings({ reminders: { ...prefs, ...p } });
  const ready = !LOCAL_MODE && !!cfg?.push;
  const pages = Math.max(1, Math.ceil((list?.length ?? 0) / PAGE));
  const shownRows = (list ?? []).slice(page * PAGE, page * PAGE + PAGE);

  return (
    <div className="bento">
      <Card className="span-5" title="This device" eyebrow={subbed ? "Push on" : "Push off"}>
        {!pushSupported() ? (
          <p className="small muted">
            This browser can&apos;t receive push. On iPhone, install ONE to the Home Screen first.
          </p>
        ) : !ready ? (
          <p className="small muted">Push needs the deployed ONE (Supabase + VAPID keys).</p>
        ) : null}
        <div className="row wrap" style={{ marginTop: 12 }}>
          {subbed ? (
            <Button
              size="sm"
              disabled={busy}
              onClick={async () => {
                setBusy(true);
                await disablePush().catch(() => undefined);
                setSubbed(false);
                setBusy(false);
              }}
            >
              Turn off
            </Button>
          ) : (
            <Button
              size="sm"
              variant="primary"
              disabled={busy || !ready || !pushSupported()}
              onClick={async () => {
                setBusy(true);
                try {
                  await enablePush();
                  setSubbed(true);
                  toast.ok("Push on for this device.");
                } catch (e) {
                  toast.err(String((e as Error).message ?? e));
                }
                setBusy(false);
              }}
            >
              Turn on
            </Button>
          )}
          <Button
            size="sm"
            disabled={!subbed}
            onClick={() =>
              void api
                .post<{ devices: number }>("/api/push/test")
                .then((r) => toast.ok(`Sent to ${r.devices} device${r.devices === 1 ? "" : "s"}.`))
                .catch((e) => toast.err(String(e.message ?? e)))
            }
          >
            Send test
          </Button>
        </div>
      </Card>

      <Card className="span-7" title="Reminders" eyebrow="ONE's own, at most once a day each">
        <div className="stack">
          <Switch
            checked={prefs.review}
            onChange={(v) => setPrefs({ review: v })}
            label="Nightly review, at review time if not submitted"
          />
          <div className="row wrap">
            <Switch checked={prefs.gym} onChange={(v) => setPrefs({ gym: v })} label="Gym days, before gym time" />
            <Input
              aria-label="Minutes before gym"
              type="number"
              min={10}
              max={180}
              value={prefs.gym_lead_min}
              onChange={(e) => setPrefs({ gym_lead_min: Math.min(180, Math.max(10, Number(e.target.value) || 60)) })}
              style={{ width: 90 }}
            />
            <span className="xs muted">min before</span>
          </div>
          <div className="row wrap">
            <Switch checked={prefs.followups} onChange={(v) => setPrefs({ followups: v })} label="Follow-ups due" />
            <Input
              aria-label="Follow-ups reminder time"
              type="time"
              value={prefs.followups_time}
              onChange={(e) => e.target.value && setPrefs({ followups_time: e.target.value })}
              style={{ width: 120 }}
            />
          </div>
        </div>
      </Card>

      <Card
        className="span-12"
        title="Recent"
        right={
          list?.some((n) => !n.read_at) ? (
            <Button
              size="sm"
              variant="ghost"
              onClick={async () => {
                const at = new Date().toISOString();
                for (const n of list.filter((x) => !x.read_at))
                  await repo.patch("notifications", n.id, { read_at: at });
              }}
            >
              Mark all read
            </Button>
          ) : null
        }
      >
        {!list?.length ? (
          <Empty glyph="◌">Nothing yet. Quiet is good.</Empty>
        ) : (
          <>
            <ul className="list">
              {shownRows.map((n: Note) => (
                <li key={n.id}>
                  <span className="stack tight grow" style={{ minWidth: 0 }}>
                    <span className={n.read_at ? "small muted" : "small"}>{n.title}</span>
                    {n.body ? <span className="xs muted text">{n.body}</span> : null}
                  </span>
                  <span className="micro">{n.source === "claude" ? "Claude" : "Reminder"}</span>
                  <span className="micro">{relTime(n.created_at)}</span>
                </li>
              ))}
            </ul>
            <Pager page={page} pages={pages} onPage={setPage} total={list.length} />
          </>
        )}
      </Card>
    </div>
  );
}
