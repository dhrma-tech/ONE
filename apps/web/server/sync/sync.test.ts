import { countFromLink, mapGraphqlNode, planSync, type RepoInfo } from "./github";
import {
  AlreadyRunning,
  dispatchProfile,
  revalidatePortfolio,
  runSync,
  syncSecretOk,
  type SyncDeps,
  type SyncStore,
} from "./run";
import { handle } from "../router";
import type { ApiRequest } from "../http";

const manifest = (o: Record<string, unknown> = {}) =>
  JSON.stringify({
    version: 1,
    slug: "one",
    name: "ONE",
    one_liner: "Lock-in OS",
    stack: ["React"],
    category: "Web",
    status: "In progress",
    featured: true,
    order: 1,
    facts: ["5 PWAs"],
    ...o,
  });

const repo = (o: Partial<RepoInfo> = {}): RepoInfo => ({
  full_name: "dhrma-tech/ONE",
  url: "https://github.com/dhrma-tech/ONE",
  private: false,
  fork: false,
  archived: false,
  stars: 3,
  pushed_at: "2026-12-03T10:00:00Z",
  description: "Lock-in app",
  homepage: null,
  language: "TypeScript",
  commits_7d: 20,
  commits_30d: 80,
  manifest: manifest(),
  ...o,
});

let n = 0;
const id = () => `id-${++n}`;
const NOW = "2026-12-04T00:00:00.000Z";

describe("GitHub mapping", () => {
  it("maps a GraphQL node", () => {
    expect(
      mapGraphqlNode({
        nameWithOwner: "dhrma-tech/BOBBY",
        url: "https://github.com/dhrma-tech/BOBBY",
        isPrivate: false,
        isFork: false,
        isArchived: false,
        stargazerCount: 2,
        pushedAt: "2026-11-30T00:00:00Z",
        description: "",
        homepageUrl: "",
        primaryLanguage: { name: "TypeScript" },
        manifest: { text: "{}" },
        defaultBranchRef: { target: { h7: { totalCount: 1 }, h30: { totalCount: 9 } } },
      }),
    ).toMatchObject({
      full_name: "dhrma-tech/BOBBY",
      description: null,
      homepage: null,
      commits_30d: 9,
      manifest: "{}",
    });
  });

  it("counts from the Link header", () => {
    expect(
      countFromLink(
        '<https://api.github.com/x?since=a&per_page=1&page=2>; rel="next", <https://api.github.com/x?since=a&per_page=1&page=34>; rel="last"',
        1,
      ),
    ).toBe(34);
    expect(countFromLink(null, 1)).toBe(1);
    expect(countFromLink(null, 0)).toBe(0);
  });
});

describe("planSync", () => {
  it("creates a project from a manifest and stats for every non-fork repo", () => {
    const p = planSync(
      [
        repo(),
        repo({ full_name: "dhrma-tech/fork", fork: true }),
        repo({ full_name: "dhrma-tech/secret", private: true, manifest: null }),
      ],
      { projects: [], stats: [] },
      NOW,
      id,
    );
    expect(p.reposSeen).toBe(2);
    expect(p.statInserts.map((s) => [s.repo, s.is_public])).toEqual([
      ["dhrma-tech/ONE", true],
      ["dhrma-tech/secret", false],
    ]);
    expect(p.projectInserts[0]).toMatchObject({
      slug: "one",
      source: "manifest",
      status: "building",
      progress: 0,
      is_public: true,
      repo: "https://github.com/dhrma-tech/ONE",
      github_synced_at: NOW,
    });
  });

  it("updates only manifest-owned fields of a matched row (by slug, repo or name)", () => {
    const existing = {
      id: "rocky",
      name: "Rocky",
      slug: null,
      repo: null,
      status: "paused",
      progress: 40,
      notes: "mine",
      order_no: 1,
      is_public: false,
      stack: [],
      facts: [],
    };
    const p = planSync(
      [
        repo({
          full_name: "dhrma-tech/Rocky",
          url: "https://github.com/dhrma-tech/Rocky",
          manifest: manifest({ slug: "rocky", name: "Rocky" }),
        }),
      ],
      { projects: [existing], stats: [] },
      NOW,
      id,
    );
    expect(p.projectInserts).toEqual([]);
    const v = p.projectPatches[0].values;
    expect(p.projectPatches[0].id).toBe("rocky");
    expect(v).toMatchObject({ slug: "rocky", source: "manifest" });
    for (const k of ["status", "progress", "notes", "order_no", "is_public"]) expect(v).not.toHaveProperty(k);
  });

  it("records invalid manifests and duplicate slugs but still writes stats", () => {
    const p = planSync(
      [
        repo({ manifest: "{oops" }),
        repo({
          full_name: "dhrma-tech/A",
          url: "https://github.com/dhrma-tech/A",
          manifest: manifest({ slug: "dup" }),
        }),
        repo({
          full_name: "dhrma-tech/B",
          url: "https://github.com/dhrma-tech/B",
          manifest: manifest({ slug: "dup" }),
        }),
      ],
      { projects: [], stats: [] },
      NOW,
      id,
    );
    expect(p.errors.map((e) => e.repo)).toEqual(["dhrma-tech/ONE", "dhrma-tech/B"]);
    expect(p.statInserts.length).toBe(3);
    expect(p.projectInserts.length).toBe(1);
  });
});

// ---------------- runSync with an in-memory store ----------------
function memoryStore() {
  const db = {
    projects: [] as Record<string, unknown>[],
    repo_stats: [] as Record<string, unknown>[],
    runs: [] as Record<string, unknown>[],
  };
  let writes = 0;
  const store: SyncStore = {
    async runningSince(since) {
      return db.runs.some((r) => r.status === "running" && String(r.started_at) >= since);
    },
    async createRun(row) {
      db.runs.push({ ...row });
    },
    async finishRun(rid, v) {
      Object.assign(
        db.runs.find((r) => r.id === rid)!,
        v,
      );
    },
    async load() {
      // Postgres returns timestamps in its own format; the plan must not see that as a change.
      const pg = (r: Record<string, unknown>) =>
        Object.fromEntries(
          Object.entries(r).map(([k, v]) => [
            k,
            typeof v === "string" && v.endsWith("Z") ? v.replace(/\.000Z$|Z$/, "+00:00") : v,
          ]),
        );
      return { projects: db.projects.map(pg) as never, stats: db.repo_stats.map(pg) as never };
    },
    async insert(t, rows) {
      writes += rows.length;
      db[t].push(...rows.map((r) => ({ ...r })));
    },
    async patch(t, rid, v) {
      writes++;
      Object.assign(
        db[t].find((r) => r.id === rid)!,
        v,
      );
    },
  };
  return { db, store, writes: () => writes };
}

const deps = (store: SyncStore, repos: RepoInfo[], over: Partial<SyncDeps> = {}): SyncDeps => ({
  store,
  fetchRepos: async () => ({ source: "graphql", repos }),
  revalidate: vi.fn(async () => "ok"),
  dispatch: vi.fn(async () => "not_found"),
  newId: id,
  ...over,
});

describe("runSync", () => {
  it("is idempotent: the second run writes nothing and pings nobody (cron)", async () => {
    const m = memoryStore();
    const repos = [
      repo(),
      repo({ full_name: "dhrma-tech/BOBBY", url: "https://github.com/dhrma-tech/BOBBY", manifest: null }),
    ];
    const d1 = deps(m.store, repos, { now: () => new Date("2026-12-04T00:00:00Z") });
    const first = await runSync(d1, "cron");
    expect(first).toMatchObject({
      status: "ok",
      projects_upserted: 1,
      stats_upserted: 2,
      revalidate: "ok",
      dispatch: "not_found",
    });
    const before = m.writes();
    const d2 = deps(m.store, repos, { now: () => new Date("2026-12-04T00:05:00Z") });
    const second = await runSync(d2, "cron");
    expect(second).toMatchObject({
      status: "ok",
      projects_upserted: 0,
      stats_upserted: 0,
      revalidate: "skipped",
      dispatch: "skipped",
    });
    expect(m.writes()).toBe(before);
    expect(d2.revalidate).not.toHaveBeenCalled();
    expect(m.db.runs.map((r) => r.status)).toEqual(["ok", "ok"]);
  });

  it("refuses to start while a run is in progress (lock), but ignores stale ones", async () => {
    const m = memoryStore();
    m.db.runs.push({ id: "r0", status: "running", started_at: "2026-12-04T00:00:30.000Z" });
    await expect(
      runSync(deps(m.store, [repo()], { now: () => new Date("2026-12-04T00:01:00Z") }), "manual"),
    ).rejects.toBeInstanceOf(AlreadyRunning);
    const ok = await runSync(deps(m.store, [repo()], { now: () => new Date("2026-12-04T00:10:00Z") }), "manual");
    expect(ok.status).toBe("ok");
  });

  it("marks a failed side step as partial and a GitHub failure as error", async () => {
    const m = memoryStore();
    const partial = await runSync(deps(m.store, [repo()], { revalidate: async () => "http_500" }), "manual");
    expect(partial.status).toBe("partial");
    const failed = await runSync(
      deps(m.store, [], {
        now: () => new Date("2026-12-05T00:00:00Z"),
        fetchRepos: async () => {
          throw new Error("github_graphql_401");
        },
      }),
      "cron",
    );
    expect(failed).toMatchObject({ status: "error", errors: [{ step: "github", message: "github_graphql_401" }] });
    expect(m.db.runs.at(-1)).toMatchObject({ status: "error" });
  });
});

describe("side steps and auth", () => {
  afterEach(() => vi.unstubAllEnvs());

  it("revalidate and dispatch report not_configured without env, ok with it", async () => {
    vi.stubEnv("REVALIDATE_SECRET", "");
    vi.stubEnv("GITHUB_DISPATCH_TOKEN", "");
    expect(await revalidatePortfolio()).toBe("not_configured");
    expect(await dispatchProfile({})).toBe("not_configured");
    vi.stubEnv("REVALIDATE_SECRET", "s");
    vi.stubEnv("PORTFOLIO_ORIGIN", "https://site.example");
    vi.stubEnv("GITHUB_DISPATCH_TOKEN", "t");
    const f = vi.fn(async (_u: string, _i?: RequestInit) => new Response(null, { status: 204 }));
    expect(await revalidatePortfolio(f as never)).toBe("ok");
    expect(f.mock.calls[0][0]).toBe("https://site.example/api/revalidate");
    expect((f.mock.calls[0][1]!.headers as Record<string, string>)["x-revalidate-secret"]).toBe("s");
    expect(await dispatchProfile({ run_id: "r" }, f as never)).toBe("ok");
    expect(f.mock.calls[1][0]).toBe("https://api.github.com/repos/dhrma-tech/dhrma-tech/dispatches");
    expect(JSON.parse(String(f.mock.calls[1][1]!.body))).toMatchObject({ event_type: "one-sync" });
  });

  it("checks the sync secret in constant time and needs 32+ chars", () => {
    const s = "s".repeat(40);
    expect(syncSecretOk(s, s)).toBe(true);
    expect(syncSecretOk("wrong", s)).toBe(false);
    expect(syncSecretOk("short", "short")).toBe(false);
    expect(syncSecretOk(undefined, s)).toBe(false);
  });

  it("route: 409 without Supabase, 401 for a wrong secret", async () => {
    const req = (headers: Record<string, string>): ApiRequest => ({
      method: "POST",
      path: "/api/sync/github",
      query: new URLSearchParams(),
      headers,
      body: undefined,
    });
    vi.stubEnv("SUPABASE_URL", "");
    expect((await handle(req({}))).status).toBe(409);
    vi.stubEnv("SUPABASE_URL", "https://x.supabase.co");
    vi.stubEnv("SUPABASE_SERVICE_ROLE_KEY", "service");
    vi.stubEnv("SYNC_SECRET", "s".repeat(40));
    expect((await handle(req({ "x-sync-secret": "nope" }))).status).toBe(401);
    expect((await handle(req({}))).status).toBe(401); // no session either
  });
});
