// ONE connector: a remote MCP server (Streamable HTTP, stateless, JSON responses) so Claude
// (claude.ai, the mobile apps, Claude Desktop, Claude Code) can read and edit ONE's data live.
// Auth: one secret, ONE_MCP_TOKEN, sent as "Authorization: Bearer <token>", "x-api-key" or "x-auth-token".
// Writes go to Supabase as the owner; open ONE clients pick them up via Realtime and mirror to Obsidian.
import { createHash, randomUUID, timingSafeEqual } from "node:crypto";
import { env, json, type ApiRequest, type ApiResponse } from "./http.js";
import { supabaseConfigured } from "./auth.js";
import { rest, select } from "./supabaseAdmin.js";
import { notify } from "./push.js";
import { TABLES, SYNC_TABLES, type TableDef } from "../src/data/schema.js";
import { normalizeVideoRef } from "../src/domain/videos.js";
import { blockedChanges, manifestEditUrl } from "../src/domain/projectOwner.js";
import { AlreadyRunning, runGithubSync } from "./sync/run.js";
import {
  MIRROR_TABLES,
  bookFile,
  dayFiles,
  journalFile,
  noteFile,
  postFile,
  projectFiles,
  readingFile,
  tableFiles,
  weeklyFile,
  type MirrorFile,
} from "../src/domain/mirror.js";
import type { Rows } from "../src/data/types.gen.js";

export const PROTOCOL_VERSIONS = ["2026-07-28", "2025-11-25", "2025-06-18", "2025-03-26"];
const FALLBACK_VERSION = "2025-06-18";
const SERVER = { name: "one", title: "ONE", version: "0.1.0" };
const BASE_COLS = ["id", "user_id", "created_at", "updated_at", "synced_at", "deleted_at"];
const OPS = ["eq", "neq", "gt", "gte", "lt", "lte", "like", "ilike", "is", "in"] as const;
type Op = (typeof OPS)[number];
type Row = Record<string, unknown>;

// ---------------- auth ----------------
const digest = (s: string) => createHash("sha256").update(s).digest();

export function tokenFrom(headers: Record<string, string>): string {
  const a = headers.authorization ?? "";
  if (a.toLowerCase().startsWith("bearer ")) return a.slice(7).trim();
  return (headers["x-api-key"] ?? headers["x-auth-token"] ?? "").trim();
}

export function tokenOk(given: string, expected = env("ONE_MCP_TOKEN")): boolean {
  if (!expected || expected.length < 32 || !given) return false;
  return timingSafeEqual(digest(given), digest(expected));
}

/** Browsers may only call from ONE's own origin or localhost (DNS-rebinding guard). Server-to-server: no Origin. */
export function originOk(origin: string | undefined, app = env("APP_ORIGIN")): boolean {
  if (!origin) return true;
  if (app && origin === app.replace(/\/$/, "")) return true;
  return /^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(origin);
}

// ---------------- schema helpers ----------------
const DEFS = TABLES as Record<string, TableDef>;
const isTable = (t: unknown): t is string => typeof t === "string" && SYNC_TABLES.includes(t as never);
const colsOf = (t: string) => [...BASE_COLS, ...Object.keys(DEFS[t].cols)];

function needTable(t: unknown): string {
  if (!isTable(t)) throw new ToolError(`Unknown table "${String(t)}". Call one_schema for the list.`);
  return t;
}

class ToolError extends Error {}

function owner(): string {
  if (!supabaseConfigured()) throw new ToolError("ONE has no database yet (Supabase not configured).");
  const id = env("ONE_OWNER_USER_ID");
  if (!id) throw new ToolError("ONE_OWNER_USER_ID is not set on the server.");
  return id;
}

const enc = (v: unknown) => encodeURIComponent(String(v));

/** where: { column: value } or { column: { op, value } } → PostgREST filters. */
export function filters(table: string, where: unknown): string[] {
  if (where === undefined || where === null) return [];
  if (typeof where !== "object" || Array.isArray(where)) throw new ToolError("where must be an object.");
  const cols = colsOf(table);
  return Object.entries(where as Row).map(([col, raw]) => {
    if (!cols.includes(col)) throw new ToolError(`Unknown column "${col}" on ${table}.`);
    const cond =
      raw && typeof raw === "object" && !Array.isArray(raw) ? (raw as { op?: string; value?: unknown }) : null;
    const op = (cond?.op ?? "eq") as Op;
    const value = cond ? cond.value : raw;
    if (!OPS.includes(op)) throw new ToolError(`Unknown op "${op}". Use one of: ${OPS.join(", ")}.`);
    if (op === "is") {
      if (![null, true, false, "null", "true", "false"].includes(value as never))
        throw new ToolError("op is takes null, true or false.");
      return `${col}=is.${String(value)}`;
    }
    if (op === "in") {
      if (!Array.isArray(value)) throw new ToolError("op in needs an array value.");
      return `${col}=in.(${value.map((v) => `"${String(v).replace(/["\\]/g, "\\$&")}"`).join(",")})`;
    }
    if (value === null) return `${col}=is.null`;
    return `${col}=${op}.${enc(value)}`;
  });
}

/** Tables where Claude may write only some columns (the rest are written by another app). All columns stay readable. */
export const WRITE_COLS: Record<string, string[]> = {
  pet_commands: ["type", "payload", "not_before", "expires_at", "source"],
};

/** Keep only real, writable columns. */
export function clean(table: string, values: unknown, opts: { allowId?: boolean } = {}): Row {
  if (!values || typeof values !== "object" || Array.isArray(values)) throw new ToolError("values must be an object.");
  const allowed = WRITE_COLS[table] ?? Object.keys(DEFS[table].cols);
  const out: Row = {};
  for (const [k, v] of Object.entries(values as Row)) {
    if (k === "id" && opts.allowId) {
      out.id = v;
      continue;
    }
    if (BASE_COLS.includes(k)) continue;
    if (!allowed.includes(k))
      throw new ToolError(
        k in DEFS[table].cols
          ? `"${k}" on ${table} is read-only. Writable: ${allowed.join(", ")}.`
          : `Unknown column "${k}" on ${table}. Columns: ${allowed.join(", ")}.`,
      );
    out[k] = v;
  }
  return out;
}

/** Videos come from any platform: fill youtube_id / url / platform from whichever link was given. */
export function videoLink(table: string, row: Row, opts: { partial?: boolean } = {}): Row {
  if (table !== "videos") return row;
  const given = "youtube_id" in row || "url" in row;
  if (opts.partial && !given) return row;
  const ref = normalizeVideoRef({
    youtube_id: row.youtube_id as string | null,
    url: row.url as string | null,
  });
  if (!ref)
    throw new ToolError(
      "videos needs youtube_id or url: a YouTube id, or a link from any platform (X, Instagram, Vimeo...).",
    );
  return { ...row, ...ref };
}

/** Sync-owned tables are read-only for Claude; manifest-owned project fields must be edited in the repo. */
const READ_ONLY = new Set(["repo_stats", "sync_runs"]);
function needWritable(t: string) {
  if (READ_ONLY.has(t)) throw new ToolError(`${t} is written only by the GitHub sync. Run one_sync instead.`);
}

export function guardProjectCreate(t: string, row: Row) {
  if (t !== "projects") return;
  if (row.source === "manifest" || "manifest_hash" in row || "github_synced_at" in row)
    throw new ToolError("source manifest, manifest_hash and github_synced_at are set by the GitHub sync only.");
}

export async function guardProjectUpdate(t: string, id: unknown, uid: string, values: Row) {
  if (t !== "projects") return;
  const keys = Object.keys(values);
  const cur = (
    await select<Row>(
      "projects",
      `id=eq.${enc(id)}&user_id=eq.${uid}&select=${[...new Set(["source", "repo", ...keys])].join(",")}&limit=1`,
    )
  )[0];
  if (!cur) return; // the update itself reports "no row"
  const blocked = blockedChanges(cur, values);
  if (!blocked.length) return;
  const where = manifestEditUrl(cur.repo as string) ?? ".one/project.json in the project's repo";
  throw new ToolError(
    cur.source === "manifest"
      ? `${blocked.join(", ")} ${blocked.length > 1 ? "come" : "comes"} from the repo's manifest. Edit ${where} and run one_sync. Editable here: status, progress, notes, order_no, is_public.`
      : `${blocked.join(", ")} are set by the GitHub sync only.`,
  );
}

// ---------------- tools ----------------
interface Tool {
  name: string;
  title: string;
  description: string;
  inputSchema: Record<string, unknown>;
  annotations?: Record<string, unknown>;
  run(args: Row): Promise<unknown>;
}

const tableArg = { type: "string", description: "Table name from one_schema, e.g. tasks, workouts, contacts" };
const istToday = () => new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kolkata" }).format(new Date());

async function allRows(table: string, uid: string): Promise<Row[]> {
  return select<Row>(table, `user_id=eq.${uid}&deleted_at=is.null&select=*&order=created_at.asc&limit=5000`);
}

/** The same Markdown files ONE writes to the Obsidian vault, built from the database. */
async function vaultFiles(uid: string): Promise<MirrorFile[]> {
  const names = [
    ...new Set([
      ...MIRROR_TABLES,
      "daily_reviews",
      "weekly_grades",
      "notes",
      "reading_list",
      "books",
      "reading_sessions",
      "posts",
      "projects",
      "repo_stats",
    ]),
  ];
  const data: Record<string, Row[]> = {};
  for (let i = 0; i < names.length; i += 10)
    await Promise.all(
      names.slice(i, i + 10).map(async (t) => {
        data[t] = await allRows(t, uid);
      }),
    );
  const r = <T extends keyof Rows>(t: T) => (data[t] ?? []) as unknown as Rows[T][];
  return [
    ...r("daily_reviews")
      .filter((x) => x.submitted_at)
      .map(journalFile),
    ...r("weekly_grades")
      .filter((g) => g.finalised_at || g.grade)
      .map(weeklyFile),
    ...r("notes").map(noteFile),
    ...r("reading_list")
      .filter((x) => x.read_at)
      .map(readingFile),
    ...r("books").map((b) =>
      bookFile(
        b,
        r("reading_sessions").filter((s) => s.book_id === b.id),
      ),
    ),
    ...r("posts").map(postFile),
    ...projectFiles(r("projects"), r("repo_stats")),
    ...dayFiles(data as never),
    ...tableFiles(data as never),
  ];
}

export const TOOLS: Tool[] = [
  {
    name: "one_schema",
    title: "ONE schema",
    description:
      "List ONE's tables (what each holds), or the columns of one table. Call this first to know what to query or edit. Dates are IST (YYYY-MM-DD).",
    inputSchema: {
      type: "object",
      properties: { table: { ...tableArg, description: "Optional: one table's columns" } },
    },
    annotations: { readOnlyHint: true },
    async run(a) {
      if (a.table) {
        const t = needTable(a.table);
        const d = DEFS[t];
        return {
          table: t,
          doc: d.doc,
          columns: Object.fromEntries(
            Object.entries(d.cols).map(([k, c]) => [
              k,
              { type: c.t, required: !!c.req, default: c.def, doc: c.doc, ref: c.ref },
            ]),
          ),
          always: "id (uuid), created_at, updated_at, deleted_at (soft delete)",
          ...(WRITE_COLS[t] ? { writable: WRITE_COLS[t] } : {}),
        };
      }
      return SYNC_TABLES.map((t) => ({ table: t, group: DEFS[t].group, doc: DEFS[t].doc }));
    },
  },
  {
    name: "one_today",
    title: "Today in ONE",
    description:
      "Today's overview (IST): tasks with done state, and the day's summary (tasks done per section, XP, focus, gym, food, water, meditation). Optional date.",
    inputSchema: {
      type: "object",
      properties: { date: { type: "string", description: "YYYY-MM-DD, default today (IST)" } },
    },
    annotations: { readOnlyHint: true },
    async run(a) {
      const uid = owner();
      const date = typeof a.date === "string" ? a.date : istToday();
      const [tasks, summary] = await Promise.all([
        select<Row>(
          "tasks",
          `user_id=eq.${uid}&deleted_at=is.null&due_date=eq.${date}&select=id,section,title,done_at,is_one_thing,priority,source&order=section.asc`,
        ),
        select<Row>("daily_summary", `user_id=eq.${uid}&date=eq.${date}&select=*`),
      ]);
      return { date, tasks, summary: summary[0] ?? null };
    },
  },
  {
    name: "one_query",
    title: "Query ONE",
    description:
      'Read rows from a table. where: {"column": value} or {"column": {"op": "gte", "value": "2026-12-01"}} (ops: eq, neq, gt, gte, lt, lte, like, ilike, is, in). Soft-deleted rows are hidden unless include_deleted.',
    inputSchema: {
      type: "object",
      required: ["table"],
      properties: {
        table: tableArg,
        where: { type: "object", description: "Filters" },
        columns: { type: "array", items: { type: "string" }, description: "Columns to return (default all)" },
        order_by: { type: "string", description: "Column to sort by (default created_at)" },
        descending: { type: "boolean" },
        limit: { type: "integer", minimum: 1, maximum: 500, description: "Default 50" },
        offset: { type: "integer", minimum: 0 },
        include_deleted: { type: "boolean" },
      },
    },
    annotations: { readOnlyHint: true },
    async run(a) {
      const uid = owner();
      const t = needTable(a.table);
      const cols = colsOf(t);
      const pick = Array.isArray(a.columns) && a.columns.length ? (a.columns as string[]) : ["*"];
      for (const c of pick) if (c !== "*" && !cols.includes(c)) throw new ToolError(`Unknown column "${c}" on ${t}.`);
      const order = typeof a.order_by === "string" ? a.order_by : "created_at";
      if (!cols.includes(order)) throw new ToolError(`Unknown column "${order}" on ${t}.`);
      const limit = Math.min(500, Math.max(1, Number(a.limit ?? 50)));
      const q = [
        `user_id=eq.${uid}`,
        ...(a.include_deleted ? [] : ["deleted_at=is.null"]),
        ...filters(t, a.where),
        `select=${pick.join(",")}`,
        `order=${order}.${a.descending ? "desc" : "asc"}`,
        `limit=${limit}`,
        `offset=${Math.max(0, Number(a.offset ?? 0))}`,
      ];
      const rows = await select<Row>(t, q.join("&"));
      return { table: t, count: rows.length, rows };
    },
  },
  {
    name: "one_create",
    title: "Create in ONE",
    description:
      "Insert one row (values) or several (rows, max 100). id, user and timestamps are filled in. Changes appear in open ONE apps within seconds and are mirrored to Obsidian.",
    inputSchema: {
      type: "object",
      required: ["table"],
      properties: {
        table: tableArg,
        values: { type: "object", description: "Column values for one row" },
        rows: { type: "array", items: { type: "object" }, description: "Several rows" },
      },
    },
    async run(a) {
      const uid = owner();
      const t = needTable(a.table);
      const list = Array.isArray(a.rows) ? a.rows : a.values ? [a.values] : [];
      if (!list.length) throw new ToolError("Give values (one row) or rows.");
      if (list.length > 100) throw new ToolError("Max 100 rows per call.");
      needWritable(t);
      for (const v of list) guardProjectCreate(t, clean(t, v, { allowId: true }));
      const now = new Date().toISOString();
      const body = list.map((v) => ({
        id: randomUUID(),
        ...videoLink(t, clean(t, v, { allowId: true })),
        user_id: uid,
        updated_at: now,
      }));
      const created = await rest<Row[]>(t, {
        method: "POST",
        headers: { prefer: "return=representation" },
        body: JSON.stringify(body),
      });
      return { table: t, created };
    },
  },
  {
    name: "one_update",
    title: "Update in ONE",
    description: "Change columns of one row by id. Only the given columns change.",
    inputSchema: {
      type: "object",
      required: ["table", "id", "values"],
      properties: { table: tableArg, id: { type: "string" }, values: { type: "object" } },
    },
    annotations: { idempotentHint: true },
    async run(a) {
      const uid = owner();
      const t = needTable(a.table);
      needWritable(t);
      const values = videoLink(t, clean(t, a.values), { partial: true });
      if (!Object.keys(values).length) throw new ToolError("Nothing to update.");
      await guardProjectUpdate(t, a.id, uid, values);
      const rows = await rest<Row[]>(`${t}?id=eq.${enc(a.id)}&user_id=eq.${uid}`, {
        method: "PATCH",
        headers: { prefer: "return=representation" },
        body: JSON.stringify({ ...values, updated_at: new Date().toISOString() }),
      });
      if (!rows?.length) throw new ToolError(`No ${t} row with id ${String(a.id)}.`);
      return { table: t, updated: rows[0] };
    },
  },
  {
    name: "one_delete",
    title: "Delete in ONE",
    description:
      "Delete one row by id (soft delete: it disappears everywhere and syncs; restore: true brings it back).",
    inputSchema: {
      type: "object",
      required: ["table", "id"],
      properties: { table: tableArg, id: { type: "string" }, restore: { type: "boolean" } },
    },
    annotations: { destructiveHint: true, idempotentHint: true },
    async run(a) {
      const uid = owner();
      const t = needTable(a.table);
      needWritable(t);
      const now = new Date().toISOString();
      const rows = await rest<Row[]>(`${t}?id=eq.${enc(a.id)}&user_id=eq.${uid}`, {
        method: "PATCH",
        headers: { prefer: "return=representation" },
        body: JSON.stringify({ deleted_at: a.restore ? null : now, updated_at: now }),
      });
      if (!rows?.length) throw new ToolError(`No ${t} row with id ${String(a.id)}.`);
      return { table: t, id: a.id, deleted: !a.restore };
    },
  },
  {
    name: "one_obsidian",
    title: "Obsidian vault (ONE files)",
    description:
      "The Markdown files ONE mirrors into the Obsidian vault (journal, weekly reviews, notes, reading, books, posts, one file per day, one file per list). Without path: list paths. With path: that file's content.",
    inputSchema: {
      type: "object",
      properties: {
        path: { type: "string", description: 'e.g. "ONE/Days/2026-12-02.md"' },
        prefix: { type: "string" },
      },
    },
    annotations: { readOnlyHint: true },
    async run(a) {
      const files = await vaultFiles(owner());
      const p = (f: MirrorFile) => f.path.join("/");
      if (typeof a.path === "string") {
        const f = files.find((x) => p(x) === a.path);
        if (!f) throw new ToolError(`No file ${a.path}. Call one_obsidian without path to list them.`);
        return { path: a.path, content: f.content };
      }
      const pre = typeof a.prefix === "string" ? a.prefix : "";
      return {
        files: files
          .map(p)
          .filter((x) => x.startsWith(pre))
          .sort(),
      };
    },
  },
  {
    name: "one_notify",
    title: "Notify Dharma",
    description:
      "Send Dharma a notification on his devices (installed ONE apps on Windows/iPhone, ONE desktop pop-up). Keep it short. url opens inside ONE, e.g. /career/notes.",
    inputSchema: {
      type: "object",
      required: ["title"],
      properties: {
        title: { type: "string", maxLength: 120 },
        body: { type: "string", maxLength: 400 },
        url: { type: "string", description: "In-app path, default /" },
      },
    },
    async run(a) {
      const uid = owner();
      if (typeof a.title !== "string" || !a.title.trim()) throw new ToolError("title is required.");
      const url = typeof a.url === "string" && a.url.startsWith("/") ? a.url : "/";
      const r = await notify(uid, {
        title: a.title.trim(),
        body: typeof a.body === "string" ? a.body : undefined,
        url,
        source: "claude",
        kind: "custom",
      });
      return { sent: true, devices: r?.pushed ?? 0 };
    },
  },
  {
    name: "one_sync",
    title: "Sync GitHub → ONE",
    description:
      "Run the GitHub sync now: reads every dhrma-tech repo (stats + .one/project.json), updates projects and repo_stats, then refreshes the portfolio and the profile README. Returns the run summary.",
    inputSchema: { type: "object", properties: {} },
    annotations: { idempotentHint: true },
    async run() {
      const uid = owner();
      try {
        return await runGithubSync(uid, "claude");
      } catch (e) {
        if (e instanceof AlreadyRunning) throw new ToolError("A sync is already running. Try again in two minutes.");
        throw e;
      }
    },
  },
];

// ---------------- JSON-RPC ----------------
interface RpcMsg {
  jsonrpc?: string;
  id?: string | number | null;
  method?: string;
  params?: Row;
}

const INSTRUCTIONS =
  "ONE is Dharma's lock-in app (career, mind, body, persona). Use one_schema to see tables, one_today for today, one_query to read, one_create/one_update/one_delete to change data (changes sync to his devices and Obsidian within seconds), one_obsidian to read the vault files, one_notify to ping him, one_sync to pull GitHub repos and project manifests (project facts live in each repo's .one/project.json; status, progress and notes are edited in ONE). Dates are IST. Be brief and direct.";

async function answer(m: RpcMsg): Promise<Row | null> {
  const id = m.id ?? null;
  const ok = (result: unknown) => ({ jsonrpc: "2.0", id, result });
  const err = (code: number, message: string) => ({ jsonrpc: "2.0", id, error: { code, message } });
  if (m.id === undefined) return null; // notification (e.g. notifications/initialized)
  switch (m.method) {
    case "initialize": {
      const asked = String(m.params?.protocolVersion ?? "");
      return ok({
        protocolVersion: PROTOCOL_VERSIONS.includes(asked) ? asked : FALLBACK_VERSION,
        capabilities: { tools: { listChanged: false } },
        serverInfo: SERVER,
        instructions: INSTRUCTIONS,
      });
    }
    case "ping":
      return ok({});
    case "tools/list":
      return ok({
        tools: TOOLS.map(({ name, title, description, inputSchema, annotations }) => ({
          name,
          title,
          description,
          inputSchema,
          annotations,
        })),
      });
    case "tools/call": {
      const name = String(m.params?.name ?? "");
      const tool = TOOLS.find((t) => t.name === name);
      if (!tool) return err(-32602, `Unknown tool: ${name}`);
      try {
        const data = await tool.run((m.params?.arguments as Row) ?? {});
        return ok({ content: [{ type: "text", text: JSON.stringify(data, null, 1) }], isError: false });
      } catch (e) {
        const msg = e instanceof ToolError ? e.message : `Failed: ${(e as Error).message}`;
        return ok({ content: [{ type: "text", text: msg }], isError: true });
      }
    }
    default:
      return err(-32601, `Method not found: ${m.method}`);
  }
}

/** POST /api/mcp (and GET → 405, as the Streamable HTTP transport allows). */
export async function mcpHandler(req: ApiRequest): Promise<ApiResponse> {
  if (req.method !== "POST") return { status: 405, headers: { allow: "POST" } };
  if (!originOk(req.headers.origin)) return json({ error: "forbidden_origin" }, 403);
  if (!tokenOk(tokenFrom(req.headers)))
    return json({ error: "unauthorized" }, 401, { "www-authenticate": 'Bearer realm="ONE"' });
  const v = req.headers["mcp-protocol-version"];
  // Lenient on purpose: clients (claude.ai) may send a newer spec version in this header, even on initialize.
  if (v && !/^\d{4}-\d{2}-\d{2}$/.test(v)) return json({ error: "unsupported_protocol_version" }, 400);
  const body = req.body;
  const batch = Array.isArray(body);
  const msgs = (batch ? body : [body]) as RpcMsg[];
  if (!msgs.length || msgs.some((x) => !x || typeof x !== "object"))
    return json({ jsonrpc: "2.0", id: null, error: { code: -32700, message: "Parse error" } }, 400);
  const out = (await Promise.all(msgs.map(answer))).filter((x): x is Row => x !== null);
  if (!out.length) return { status: 202 };
  return json(batch ? out : out[0]);
}
