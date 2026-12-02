// ONE's own reminders (review, gym, follow-ups). Pure: the server cron calls this every 15 minutes
// with the current IST time and today's facts; each due reminder becomes a notification row with a
// dedupe key, so a reminder fires at most once per day however often the cron runs.
// Relative imports with .js on purpose: the server imports this file too.

export interface ReminderPrefs {
  review: boolean;
  gym: boolean;
  followups: boolean;
  /** Minutes before gym time. */
  gym_lead_min: number;
  /** "HH:MM" IST for the follow-ups nudge. */
  followups_time: string;
}

export const DEFAULT_REMINDERS: ReminderPrefs = {
  review: true,
  gym: true,
  followups: true,
  gym_lead_min: 60,
  followups_time: "10:00",
};

export const withReminderDefaults = (p: unknown): ReminderPrefs => ({
  ...DEFAULT_REMINDERS,
  ...((p && typeof p === "object" ? p : {}) as Partial<ReminderPrefs>),
});

export interface ReminderInput {
  date: string; // IST YYYY-MM-DD
  minutes: number; // minutes since IST midnight
  weekday: number; // 0 = Sunday
  prefs: ReminderPrefs;
  review_time: string; // "HH:MM"
  gym_days: number[];
  gym_time: string; // "HH:MM"
  reviewSubmitted: boolean;
  gymLogged: boolean;
  followupsDue: number;
}

export interface Reminder {
  kind: "review" | "gym" | "followups";
  title: string;
  body: string;
  url: string;
  dedupe_key: string;
}

/** A reminder is due during the 20 minutes from its time (the cron runs every 15). */
export const WINDOW_MIN = 20;

export const hhmm = (s: string): number | null => {
  const m = /^(\d{1,2}):(\d{2})$/.exec(s.trim());
  if (!m) return null;
  const h = Number(m[1]);
  const mi = Number(m[2]);
  return h < 24 && mi < 60 ? h * 60 + mi : null;
};

const inWindow = (now: number, at: number | null) => at !== null && now >= at && now < at + WINDOW_MIN;

export function dueReminders(i: ReminderInput): Reminder[] {
  const out: Reminder[] = [];
  const key = (k: Reminder["kind"]) => `reminder:${k}:${i.date}`;
  if (i.prefs.review && !i.reviewSubmitted && inWindow(i.minutes, hhmm(i.review_time)))
    out.push({
      kind: "review",
      title: "Review time.",
      body: "Five minutes. Then lights out.",
      url: "/",
      dedupe_key: key("review"),
    });
  const gym = hhmm(i.gym_time);
  if (i.prefs.gym && !i.gymLogged && i.gym_days.includes(i.weekday) && gym !== null)
    if (inWindow(i.minutes, Math.max(0, gym - i.prefs.gym_lead_min)))
      out.push({
        kind: "gym",
        title: `Gym in ${i.prefs.gym_lead_min} min.`,
        body: "Bag. Water. Go.",
        url: "/body/workout",
        dedupe_key: key("gym"),
      });
  if (i.prefs.followups && i.followupsDue > 0 && inWindow(i.minutes, hhmm(i.prefs.followups_time)))
    out.push({
      kind: "followups",
      title: `${i.followupsDue} follow-up${i.followupsDue === 1 ? "" : "s"} due.`,
      body: "Two lines each. Then back to work.",
      url: "/persona/connections",
      dedupe_key: key("followups"),
    });
  return out;
}

/** IST date, minutes since midnight and weekday for a UTC instant. */
export function istClock(now: Date): { date: string; minutes: number; weekday: number } {
  const ist = new Date(now.getTime() + 330 * 60_000);
  return {
    date: ist.toISOString().slice(0, 10),
    minutes: ist.getUTCHours() * 60 + ist.getUTCMinutes(),
    weekday: ist.getUTCDay(),
  };
}
