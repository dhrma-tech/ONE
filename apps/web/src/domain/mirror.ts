// Markdown for the Obsidian mirror. ONE owns these files: every file says so, and ONE overwrites them.
import type { Rows } from "../data/types.gen";
import { isoWeek } from "../lib/dates.js";
import { TABLES, SYNC_TABLES, type TableDef } from "../data/schema.js";

const HEADER = "> Managed by ONE. Edits made in Obsidian are overwritten on the next mirror.";

const fm = (o: Record<string, unknown>) =>
  `---\n${Object.entries(o)
    .filter(([, v]) => v !== null && v !== undefined && v !== "")
    .map(
      ([k, v]) => `${k}: ${Array.isArray(v) ? `[${v.map((x) => JSON.stringify(x)).join(", ")}]` : JSON.stringify(v)}`,
    )
    .join("\n")}\n---\n`;

/** Safe file/folder name (Windows + macOS + Obsidian friendly). */
export const safeName = (s: string, max = 80): string =>
  s
    .replace(/[\\/:*?"<>|#^[\]]/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, max)
    .replace(/[. ]+$/, "") || "untitled";

export const slug = (s: string, max = 50) =>
  safeName(s, max)
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "") || "post";

export interface MirrorFile {
  path: string[]; // folders..., file name
  content: string;
}

export function journalFile(r: Rows["daily_reviews"]): MirrorFile {
  const v = (x: unknown) => (x === null || x === undefined || x === "" ? "—" : String(x));
  const content = `${fm({ id: r.id, date: r.date, type: "nightly-review", submitted_at: r.submitted_at })}
${HEADER}

# ${r.date}

| Gym | Calories | Protein | Water | Block 1 | Pushes | Stuck | Outreach | Speaking | Lights out |
|---|---|---|---|---|---|---|---|---|---|
| ${v(r.gym_status)} | ${v(r.calories)} | ${v(r.protein_g)} g | ${v(r.water_ml)} ml | ${v(r.python_block1_min)} min | ${v(r.pushes)} | ${v(r.stuck_min)} min | ${r.outreach_done ? "yes" : "no"} | ${v(r.speaking_min)} min | ${v(r.lights_out_time)} |

## Went well
${v(r.journal_good)}

## Didn't
${v(r.journal_bad)}

## Lesson
${v(r.journal_lesson)}

## Tomorrow's One Thing
${v(r.tomorrow_one_thing)}
`;
  return { path: ["ONE", "Journal", `${r.date}.md`], content };
}

export function weeklyFile(g: Rows["weekly_grades"]): MirrorFile {
  const checks = (g.checks ?? {}) as Record<string, boolean>;
  const list = (a: string[]) => (a.length ? a.map((x) => `- ${x}`).join("\n") : "- —");
  const content = `${fm({ id: g.id, week_start: g.week_start, grade: g.grade, type: "weekly-review" })}
${HEADER}

# ${isoWeek(g.week_start)} · Grade ${g.grade ?? "—"}

## Checks
${Object.entries(checks)
  .map(([k, ok]) => `- [${ok ? "x" : " "}] ${k}`)
  .join("\n")}

## Top 3 wins
${list(g.wins)}

## Top 3 fails
${list(g.fails)}

## Next week's priorities
${list(g.priorities)}
`;
  return { path: ["ONE", "Weekly", `${isoWeek(g.week_start)}.md`], content };
}

export function noteFile(n: Rows["notes"]): MirrorFile {
  const content = `${fm({ id: n.id, topic: n.topic, created: n.created_at.slice(0, 10), updated: n.updated_at.slice(0, 10), next_review: n.next_review_at })}
${HEADER}

# ${n.title}

${n.body_md}
`;
  return { path: ["ONE", "Career", "Notes", safeName(n.topic || "General"), `${safeName(n.title)}.md`], content };
}

export function readingFile(r: Rows["reading_list"]): MirrorFile {
  const content = `${fm({ id: r.id, url: r.url, saved: r.saved_at.slice(0, 10), read: r.read_at?.slice(0, 10) })}
${HEADER}

# ${r.title ?? r.url}

<${r.url}>

**Takeaway:** ${r.takeaway ?? "—"}
`;
  return { path: ["ONE", "Career", "Reading", `${safeName(r.title ?? r.url)}.md`], content };
}

export function bookFile(b: Rows["books"], sessions: Rows["reading_sessions"][]): MirrorFile {
  const rows = [...sessions].sort((a, c) => (a.date < c.date ? -1 : 1));
  const content = `${fm({ id: b.id, author: b.author, status: b.status, started: b.started_at, finished: b.finished_at })}
${HEADER}

# ${b.title}${b.author ? ` · ${b.author}` : ""}

| Date | Pages | Minutes | Lesson |
|---|---|---|---|
${rows.map((s) => `| ${s.date} | ${s.pages ?? ""} | ${s.minutes ?? ""} | ${(s.lesson ?? "").replace(/\|/g, "/")} |`).join("\n")}
`;
  return { path: ["ONE", "Mind", "Books", `${safeName(b.title)}.md`], content };
}

export function postFile(p: Rows["posts"]): MirrorFile {
  const date = p.published_at ?? p.created_at.slice(0, 10);
  const content = `${fm({ id: p.id, platform: p.platform, status: p.status, published: p.published_at, url: p.url })}
${HEADER}

${p.body}
`;
  return { path: ["ONE", "Persona", "Posts", `${date}-${slug(p.body.split("\n")[0] ?? "post")}.md`], content };
}

// ---------- Everything else: one file per day + one file per list ----------

/** Tables with their own dedicated files above, or not worth mirroring. */
const DEDICATED = new Set(["daily_reviews", "weekly_grades", "notes", "reading_list", "books", "posts"]);
const NOT_MIRRORED = new Set(["settings", "integration_status", "xp_events"]);
const BASE = new Set(["id", "user_id", "created_at", "updated_at", "synced_at", "deleted_at"]);
const TITLE_KEYS = ["title", "name", "label", "exercise", "kind", "provider", "url"];

type AnyRow = Record<string, unknown> & { id: string; deleted_at?: string | null };

const pretty = (t: string) => t.replace(/_/g, " ").replace(/^\w/, (c) => c.toUpperCase());

function cell(v: unknown): string | null {
  if (v === null || v === undefined || v === "") return null;
  if (typeof v === "boolean") return v ? "yes" : "no";
  if (Array.isArray(v))
    return v.length ? v.map((x) => (typeof x === "object" ? JSON.stringify(x) : String(x))).join(", ") : null;
  if (typeof v === "object") {
    const s = JSON.stringify(v);
    return s === "{}" ? null : s.length > 240 ? `${s.slice(0, 237)}...` : s;
  }
  return String(v).replace(/\s*\n\s*/g, " ");
}

/** One bullet per row: bold title, then the other non-empty fields. */
function record(row: AnyRow, def: TableDef, skip: string[] = []): string {
  const cols = Object.keys(def.cols).filter((c) => !BASE.has(c) && !skip.includes(c));
  const tk = TITLE_KEYS.find((k) => cols.includes(k) && cell(row[k]));
  const parts = cols
    .filter((c) => c !== tk)
    .map((c) => [c, cell(row[c])] as const)
    .filter(([, v]) => v !== null)
    .map(([c, v]) => `${c.replace(/_/g, " ")}: ${v}`);
  return `- ${tk ? `**${cell(row[tk])}**` : `\`${row.id.slice(0, 8)}\``}${parts.length ? ` · ${parts.join(" · ")}` : ""}`;
}

const mirrored = (t: string) => !DEDICATED.has(t) && !NOT_MIRRORED.has(t) && SYNC_TABLES.includes(t as never);
/** The column that puts a row on a day: "date", or "due_date" for tasks. */
const dateKey = (t: string): string | null => {
  const cols = (TABLES as Record<string, TableDef>)[t].cols;
  return "date" in cols ? "date" : "due_date" in cols ? "due_date" : null;
};
const dated = (t: string) => dateKey(t) !== null;

/** Which tables the day/list files read. */
export const MIRROR_TABLES = SYNC_TABLES.filter((t) => mirrored(t));

/** ONE/Days/<date>.md: everything logged on that day, grouped by table. */
export function dayFiles(rows: Partial<Record<string, AnyRow[]>>): MirrorFile[] {
  const byDate = new Map<string, Map<string, AnyRow[]>>();
  for (const t of MIRROR_TABLES.filter(dated)) {
    const key = dateKey(t)!;
    for (const r of rows[t] ?? []) {
      const d = r[key];
      if (r.deleted_at || typeof d !== "string") continue;
      const day = byDate.get(d) ?? new Map<string, AnyRow[]>();
      day.set(t, [...(day.get(t) ?? []), r]);
      byDate.set(d, day);
    }
  }
  return [...byDate.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([date, tables]) => {
      const sections = [...tables.entries()].map(
        ([t, list]) =>
          `## ${pretty(t)}\n${list.map((r) => record(r, (TABLES as Record<string, TableDef>)[t], [dateKey(t)!])).join("\n")}`,
      );
      return {
        path: ["ONE", "Days", `${date}.md`],
        content: `${fm({ date, type: "day-log" })}\n${HEADER}\n\n# ${date}\n\n${sections.join("\n\n")}\n`,
      };
    });
}

/** ONE/Data/<Table>.md: every row of each list-like table (contacts, projects, ideas, videos...). */
export function tableFiles(rows: Partial<Record<string, AnyRow[]>>): MirrorFile[] {
  return MIRROR_TABLES.filter((t) => !dated(t))
    .map((t) => {
      const def = (TABLES as Record<string, TableDef>)[t];
      const live = (rows[t] ?? []).filter((r) => !r.deleted_at);
      if (!live.length) return null;
      return {
        path: ["ONE", "Data", `${pretty(t)}.md`],
        content: `${fm({ type: "table", table: t, rows: live.length })}\n${HEADER}\n\n# ${pretty(t)}\n\n> ${def.doc}\n\n${live.map((r) => record(r, def)).join("\n")}\n`,
      };
    })
    .filter((f): f is MirrorFile => f !== null);
}
