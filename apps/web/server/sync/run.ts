// Runs one GitHub sync: lock → fetch repos → plan → write → revalidate portfolio → dispatch profile README.
// Every run is logged in sync_runs. Two runs in a row: the second writes no project or stats rows.
import { randomUUID, createHash, timingSafeEqual } from "node:crypto";
import { env } from "../http.js";
import { rest, select } from "../supabaseAdmin.js";
import { fetchReposGraphql, fetchReposRest, planSync, planWrites, type RepoInfo, type SyncError } from "./github.js";

export type Trigger = "cron" | "manual" | "claude" | "secret";
type Row = Record<string, unknown> & { id: string };

export interface SyncStore {
  runningSince(sinceIso: string): Promise<boolean>;
  createRun(row: Record<string, unknown>): Promise<void>;
  finishRun(id: string, values: Record<string, unknown>): Promise<void>;
  load(): Promise<{ projects: Row[]; stats: Row[] }>;
  insert(table: "projects" | "repo_stats", rows: Record<string, unknown>[]): Promise<void>;
  patch(table: "projects" | "repo_stats", id: string, values: Record<string, unknown>): Promise<void>;
}

export interface SyncDeps {
  store: SyncStore;
  fetchRepos(now: Date): Promise<{ source: "graphql" | "rest"; repos: RepoInfo[] }>;
  revalidate(): Promise<string>;
  dispatch(payload: Record<string, unknown>): Promise<string>;
  now?: () => Date;
  newId?: () => string;
}

export interface SyncSummary {
  id: string;
  triggered_by: Trigger;
  status: "ok" | "partial" | "error";
  source: string | null;
  repos_seen: number;
  manifests_found: number;
  projects_upserted: number;
  stats_upserted: number;
  revalidate: string;
  dispatch: string;
  errors: SyncError[];
}

export class AlreadyRunning extends Error {
  constructor() {
    super("already_running");
  }
}

const SIDE_OK = new Set(["ok", "skipped", "not_configured", "not_found"]);
const LOCK_MS = 2 * 60_000;

export async function runSync(deps: SyncDeps, trigger: Trigger): Promise<SyncSummary> {
  const now = deps.now?.() ?? new Date();
  const newId = deps.newId ?? randomUUID;
  if (await deps.store.runningSince(new Date(now.getTime() - LOCK_MS).toISOString())) throw new AlreadyRunning();
  const id = newId();
  await deps.store.createRun({ id, triggered_by: trigger, started_at: now.toISOString(), status: "running" });

  const s: SyncSummary = {
    id,
    triggered_by: trigger,
    status: "ok",
    source: null,
    repos_seen: 0,
    manifests_found: 0,
    projects_upserted: 0,
    stats_upserted: 0,
    revalidate: "skipped",
    dispatch: "skipped",
    errors: [],
  };
  try {
    const { source, repos } = await deps.fetchRepos(now);
    s.source = source;
    const plan = planSync(repos, await deps.store.load(), now.toISOString(), newId);
    s.repos_seen = plan.reposSeen;
    s.manifests_found = plan.manifestsFound;
    s.errors.push(...plan.errors);
    if (plan.projectInserts.length) await deps.store.insert("projects", plan.projectInserts);
    for (const p of plan.projectPatches) await deps.store.patch("projects", p.id, p.values);
    if (plan.statInserts.length) await deps.store.insert("repo_stats", plan.statInserts);
    for (const p of plan.statPatches) await deps.store.patch("repo_stats", p.id, p.values);
    s.projects_upserted = plan.projectInserts.length + plan.projectPatches.length;
    s.stats_upserted = plan.statInserts.length + plan.statPatches.length;

    // Side steps: when data changed, or when a person (or Claude) asked for a sync (pushes profile edits out too).
    if (planWrites(plan) > 0 || trigger !== "cron") {
      s.revalidate = await deps.revalidate().catch((e: Error) => `error: ${e.message}`);
      s.dispatch = await deps
        .dispatch({ run_id: id, changed: planWrites(plan) })
        .catch((e: Error) => `error: ${e.message}`);
    }
    if (s.errors.length || !SIDE_OK.has(s.revalidate) || !SIDE_OK.has(s.dispatch)) s.status = "partial";
  } catch (e) {
    s.status = "error";
    s.errors.push({ step: "github", message: (e as Error).message });
  }
  await deps.store.finishRun(id, {
    status: s.status,
    finished_at: (deps.now?.() ?? new Date()).toISOString(),
    source: s.source,
    repos_seen: s.repos_seen,
    manifests_found: s.manifests_found,
    projects_upserted: s.projects_upserted,
    stats_upserted: s.stats_upserted,
    revalidate: s.revalidate,
    dispatch: s.dispatch,
    errors: s.errors,
  });
  return s;
}

// ---------------- production wiring ----------------
export const githubLogin = () => env("GITHUB_USERNAME") || "dhrma-tech";

export function supabaseStore(uid: string): SyncStore {
  const stamp = () => new Date().toISOString();
  return {
    async runningSince(since) {
      const r = await select<{ id: string }>(
        "sync_runs",
        `user_id=eq.${uid}&status=eq.running&started_at=gte.${encodeURIComponent(since)}&deleted_at=is.null&select=id&limit=1`,
      );
      return r.length > 0;
    },
    async createRun(row) {
      await rest("sync_runs", {
        method: "POST",
        headers: { prefer: "return=minimal" },
        body: JSON.stringify({ ...row, user_id: uid, updated_at: stamp() }),
      });
    },
    async finishRun(id, values) {
      await rest(`sync_runs?id=eq.${id}&user_id=eq.${uid}`, {
        method: "PATCH",
        headers: { prefer: "return=minimal" },
        body: JSON.stringify({ ...values, updated_at: stamp() }),
      });
    },
    async load() {
      const [projects, stats] = await Promise.all([
        select<Row>("projects", `user_id=eq.${uid}&deleted_at=is.null&select=*&limit=1000`),
        select<Row>("repo_stats", `user_id=eq.${uid}&select=*&limit=1000`),
      ]);
      return { projects, stats };
    },
    async insert(table, rows) {
      await rest(table, {
        method: "POST",
        headers: { prefer: "return=minimal" },
        body: JSON.stringify(rows.map((r) => ({ ...r, user_id: uid, updated_at: stamp() }))),
      });
    },
    async patch(table, id, values) {
      await rest(`${table}?id=eq.${id}&user_id=eq.${uid}`, {
        method: "PATCH",
        headers: { prefer: "return=minimal" },
        body: JSON.stringify({ ...values, updated_at: stamp() }),
      });
    },
  };
}

/** Where to POST the portfolio revalidation (its /api/revalidate route). */
export function revalidateUrl(): string {
  const explicit = env("PORTFOLIO_REVALIDATE_URL");
  if (explicit) return explicit;
  const origin = (env("PORTFOLIO_ORIGIN") || "").split(",")[0]?.trim();
  return origin ? `${origin.replace(/\/$/, "")}/api/revalidate` : "";
}

export const REVALIDATE_TAGS = ["projects", "profile", "stats"];

export async function revalidatePortfolio(f: typeof fetch = fetch): Promise<string> {
  const url = revalidateUrl();
  const secret = env("REVALIDATE_SECRET");
  if (!url || !secret) return "not_configured";
  const r = await f(url, {
    method: "POST",
    headers: { "x-revalidate-secret": secret, "content-type": "application/json" },
    body: JSON.stringify({ tags: REVALIDATE_TAGS }),
    signal: AbortSignal.timeout(8000),
  });
  return r.ok ? "ok" : `http_${r.status}`;
}

export async function dispatchProfile(payload: Record<string, unknown>, f: typeof fetch = fetch): Promise<string> {
  const token = env("GITHUB_DISPATCH_TOKEN");
  if (!token) return "not_configured";
  const login = githubLogin();
  const r = await f(`https://api.github.com/repos/${login}/${login}/dispatches`, {
    method: "POST",
    headers: {
      authorization: `Bearer ${token}`,
      accept: "application/vnd.github+json",
      "user-agent": "ONE-sync/1.0",
      "content-type": "application/json",
    },
    body: JSON.stringify({ event_type: "one-sync", client_payload: payload }),
    signal: AbortSignal.timeout(8000),
  });
  if (r.status === 204) return "ok";
  return r.status === 404 ? "not_found" : `http_${r.status}`;
}

export function liveDeps(uid: string): SyncDeps {
  return {
    store: supabaseStore(uid),
    async fetchRepos(now) {
      const token = env("GITHUB_TOKEN");
      return token
        ? { source: "graphql", repos: await fetchReposGraphql(githubLogin(), token, now) }
        : { source: "rest", repos: await fetchReposRest(githubLogin(), now) };
    },
    revalidate: () => revalidatePortfolio(),
    dispatch: (p) => dispatchProfile(p),
  };
}

/** Run the sync for the owner (cron, Claude, secret header, Sync now). */
export const runGithubSync = (uid: string, trigger: Trigger) => runSync(liveDeps(uid), trigger);

/** x-sync-secret check: constant time, secret must be at least 32 chars. */
export function syncSecretOk(given: string | undefined, expected = env("SYNC_SECRET")): boolean {
  if (!expected || expected.length < 32 || !given) return false;
  const d = (s: string) => createHash("sha256").update(s).digest();
  return timingSafeEqual(d(given), d(expected));
}
