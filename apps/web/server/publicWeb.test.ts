import { handle } from "./router";
import { mcpHandler } from "./mcp";
import type { ApiRequest } from "./http";

const OWNER = "owner-1";
const ENV = {
  SUPABASE_URL: "https://x.supabase.co",
  SUPABASE_SERVICE_ROLE_KEY: "service",
  ONE_OWNER_USER_ID: OWNER,
  PORTFOLIO_ORIGIN: "https://site.example",
  ONE_MCP_TOKEN: "t".repeat(40),
};
const get = (path: string, origin?: string, method = "GET"): ApiRequest => ({
  method,
  path,
  query: new URLSearchParams(),
  headers: origin ? { origin } : {},
  body: undefined,
});

// What the database holds, including private columns that must never leave ONE.
const DB: Record<string, Record<string, unknown>[]> = {
  profile: [
    {
      name: "Dharmaraj Aparadh",
      handle: "dhrma-tech",
      headline: "Ships AI products",
      socials: { x: "https://x.com/d" },
      lock_in_start_date: "2026-11-27",
      timezone: "Asia/Kolkata",
      tagline: "private tagline",
      target_title: "AI Engineer",
      photo_url: "data:image/png;base64,xx",
      updated_at: "2026-12-03T10:00:00+00:00",
    },
  ],
  experience: [
    {
      id: "e1",
      org: "Cell",
      title: "Head",
      start_date: "2026-05-01",
      end_date: null,
      bullets: ["x"],
      order_no: 1,
      user_id: OWNER,
      updated_at: "2026-12-04T10:00:00+00:00",
    },
  ],
  education: [],
  certifications: [],
  projects: [
    {
      slug: "one",
      name: "ONE",
      one_liner: "Lock-in OS",
      stack: ["React"],
      repo: "https://github.com/dhrma-tech/ONE",
      progress: 40,
      notes: "secret plan",
      status: "building",
      order_no: 3,
      source: "manifest",
      manifest_hash: "abc",
      updated_at: "2026-12-02T10:00:00+00:00",
    },
    {
      slug: "priv",
      name: "Private repo project",
      repo: "https://github.com/dhrma-tech/secret",
      updated_at: "2026-12-01T00:00:00+00:00",
    },
  ],
  repo_stats: [
    {
      repo: "dhrma-tech/ONE",
      stars: 3,
      last_push: "2026-12-03T00:00:00+00:00",
      commits_7d: 5,
      commits_30d: 20,
      updated_at: "2026-12-01T00:00:00+00:00",
    },
  ],
};

let urls: string[] = [];
beforeEach(() => {
  urls = [];
  for (const [k, v] of Object.entries(ENV)) vi.stubEnv(k, v);
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string) => {
      urls.push(url);
      const table = new URL(url).pathname.split("/").pop()!;
      return new Response(JSON.stringify(DB[table] ?? []), { status: 200 });
    }),
  );
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

describe("public routes", () => {
  it("/api/public/profile returns only whitelisted fields and public rows", async () => {
    const r = await handle(get("/api/public/profile", "https://site.example"));
    expect(r.status).toBe(200);
    const b = r.body as Record<string, unknown> & { profile: Record<string, unknown> };
    expect(b.v).toBe(1);
    expect(b.updated_at).toBe("2026-12-04T10:00:00+00:00");
    expect(b.profile.handle).toBe("dhrma-tech");
    for (const k of ["lock_in_start_date", "timezone", "tagline", "target_title", "photo_url", "updated_at"])
      expect(b.profile).not.toHaveProperty(k);
    expect((b.experience as Record<string, unknown>[])[0]).toEqual({
      id: "e1",
      org: "Cell",
      title: "Head",
      start_date: "2026-05-01",
      end_date: null,
      bullets: ["x"],
    });
    expect(r.headers?.["access-control-allow-origin"]).toBe("https://site.example");
    expect(r.headers?.["access-control-allow-methods"]).toBe("GET");
    expect(r.headers?.["cache-control"]).toBe("public, s-maxage=300, stale-while-revalidate=86400");
    // explicit select lists + is_public filter on every query
    for (const u of urls) {
      expect(u).toContain("is_public=is.true");
      expect(u).not.toContain("select=*");
    }
  });

  it("/api/public/projects joins public stats and drops private fields", async () => {
    const r = await handle(get("/api/public/projects", "https://evil.example"));
    const b = r.body as { projects: Record<string, unknown>[] };
    const one = b.projects[0];
    expect(one).toMatchObject({ slug: "one", progress: 40, repo: "https://github.com/dhrma-tech/ONE" });
    expect(one.stats).toEqual({ stars: 3, last_push: "2026-12-03T00:00:00+00:00", commits_30d: 20 });
    for (const k of ["notes", "status", "order_no", "source", "manifest_hash", "updated_at", "user_id"])
      expect(one).not.toHaveProperty(k);
    // no public stats row → no repo link (private repo)
    expect(b.projects[1]).toMatchObject({ slug: "priv", repo: null, stats: null });
    expect(r.headers?.["access-control-allow-origin"]).toBeUndefined();
  });

  it("answers OPTIONS and 404s other methods", async () => {
    const o = await handle(get("/api/public/projects", "https://site.example", "OPTIONS"));
    expect(o.status).toBe(204);
    expect(o.headers?.["access-control-allow-origin"]).toBe("https://site.example");
    expect((await handle(get("/api/public/profile", undefined, "POST"))).status).toBe(404);
    expect((await handle(get("/api/public/projects", undefined, "DELETE"))).status).toBe(404);
  });
});

describe("connector owner rules", () => {
  const call = async (name: string, args: Record<string, unknown>) => {
    const r = await mcpHandler({
      method: "POST",
      path: "/api/mcp",
      query: new URLSearchParams(),
      headers: { "x-api-key": ENV.ONE_MCP_TOKEN },
      body: { jsonrpc: "2.0", id: 1, method: "tools/call", params: { name, arguments: args } },
    });
    return (r.body as { result: { content: { text: string }[]; isError: boolean } }).result;
  };

  it("blocks manifest-owned edits with a pointer to the repo file, allows ONE-owned ones", async () => {
    const bad = await call("one_update", { table: "projects", id: "p1", values: { one_liner: "new" } });
    expect(bad.isError).toBe(true);
    expect(bad.content[0].text).toContain("https://github.com/dhrma-tech/ONE/blob/HEAD/.one/project.json");
    const okay = await call("one_update", { table: "projects", id: "p1", values: { progress: 50 } });
    // the mocked PATCH returns the projects fixture, so it "succeeds"
    expect(okay.isError).toBe(false);
  });

  it("keeps repo_stats and sync_runs read-only and lists one_sync", async () => {
    for (const [tool, args] of [
      ["one_create", { table: "repo_stats", values: { repo: "x/y" } }],
      ["one_update", { table: "sync_runs", id: "r", values: { status: "ok" } }],
      ["one_delete", { table: "repo_stats", id: "r" }],
      ["one_create", { table: "projects", values: { name: "x", source: "manifest" } }],
    ] as const) {
      const r = await call(tool, args as Record<string, unknown>);
      expect(r.isError, tool).toBe(true);
    }
    const list = await mcpHandler({
      method: "POST",
      path: "/api/mcp",
      query: new URLSearchParams(),
      headers: { "x-api-key": ENV.ONE_MCP_TOKEN },
      body: { jsonrpc: "2.0", id: 2, method: "tools/list" },
    });
    const names = (list.body as { result: { tools: { name: string }[] } }).result.tools.map((t) => t.name);
    expect(names).toContain("one_sync");
  });
});
