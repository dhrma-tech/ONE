import { DEFAULT_REMINDERS, dueReminders, hhmm, istClock, type ReminderInput } from "./reminders";

const base: ReminderInput = {
  date: "2026-12-02",
  minutes: 0,
  weekday: 3, // Wednesday
  prefs: DEFAULT_REMINDERS,
  review_time: "23:30",
  gym_days: [1, 3, 5],
  gym_time: "06:30",
  reviewSubmitted: false,
  gymLogged: false,
  followupsDue: 0,
};
const at = (h: number, m: number, p: Partial<ReminderInput> = {}) =>
  dueReminders({ ...base, minutes: h * 60 + m, ...p }).map((r) => r.kind);

describe("reminders", () => {
  it("parses HH:MM", () => {
    expect(hhmm("23:30")).toBe(1410);
    expect(hhmm("6:05")).toBe(365);
    expect(hhmm("25:00")).toBeNull();
  });

  it("fires the review in its window only, and not once submitted", () => {
    expect(at(23, 29)).toEqual([]);
    expect(at(23, 30)).toEqual(["review"]);
    expect(at(23, 45)).toEqual(["review"]);
    expect(at(23, 50)).toEqual([]);
    expect(at(23, 35, { reviewSubmitted: true })).toEqual([]);
    expect(at(23, 35, { prefs: { ...DEFAULT_REMINDERS, review: false } })).toEqual([]);
  });

  it("fires gym before gym time on gym days only, unless already logged", () => {
    expect(at(5, 30)).toEqual(["gym"]);
    expect(at(5, 30, { weekday: 2 })).toEqual([]);
    expect(at(5, 30, { gymLogged: true })).toEqual([]);
    expect(at(6, 0, { prefs: { ...DEFAULT_REMINDERS, gym_lead_min: 30 } })).toEqual(["gym"]);
  });

  it("fires follow-ups only when some are due, with a stable dedupe key", () => {
    expect(at(10, 5)).toEqual([]);
    const r = dueReminders({ ...base, minutes: 605, followupsDue: 2 });
    expect(r[0]).toMatchObject({
      kind: "followups",
      title: "2 follow-ups due.",
      dedupe_key: "reminder:followups:2026-12-02",
    });
  });

  it("converts UTC to the IST clock", () => {
    expect(istClock(new Date("2026-12-02T18:05:00Z"))).toEqual({
      date: "2026-12-02",
      minutes: 23 * 60 + 35,
      weekday: 3,
    });
    expect(istClock(new Date("2026-12-02T19:00:00Z"))).toEqual({ date: "2026-12-03", minutes: 30, weekday: 4 });
  });
});
