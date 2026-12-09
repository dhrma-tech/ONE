import { clean, filters, mcpHandler, videoLink, originOk, tokenFrom, tokenOk, PROTOCOL_VERSIONS } from "./mcp";
import type { ApiRequest } from "./http";

const TOKEN = "t".repeat(40);
const req = (body: unknown, headers: Record<string, string> = {}, method = "POST"): ApiRequest => ({
  method,
  path: "/api/mcp",
  query: new URLSearchParams(),
  headers: { "x-api-key": TOKEN, ...headers },
  body,
});
const call = (name: string, args: Record<string, unknown>) =>
  mcpHandler(req({ jsonrpc: "2.0", id: 1, method: "tools/call", params: { name, arguments: args } }));
const text = (r: Awaited<ReturnType<typeof mcpHandler>>) =>
  (r.body as { result: { content: { text: string }[]; isError: boolean } }).result;

const ENV = {
  ONE_MCP_TOKEN: TOKEN,
  SUPABASE_URL: "https://x.supabase.co",
  SUPABASE_SERVICE_ROLE_KEY: "service",
  ONE_OWNER_USER_ID: "owner-1",
  APP_ORIGIN: "https://one.example.app",
};

describe("ONE connector auth", () => {
  it("accepts the token from Bearer, x-api-key or x-auth-token, in constant time", () => {
    expect(tokenFrom({ authorization: `Bearer ${TOKEN}` })).toBe(TOKEN);
    expect(tokenFrom({ "x-auth-token": TOKEN })).toBe(TOKEN);
    expect(tokenOk(TOKEN, TOKEN)).toBe(true);
    expect(tokenOk("wrong", TOKEN)).toBe(false);
    expect(tokenOk(TOKEN, "short")).toBe(false); // a weak server secret never authorises
    expect(tokenOk("", "")).toBe(false);
  });

  it("allows no Origin (Claude's servers), ONE's own origin and localhost only", () => {
    expect(originOk(undefined, ENV.APP_ORIGIN)).toBe(true);
    expect(originOk("https://one.example.app", ENV.APP_ORIGIN)).toBe(true);
    expect(originOk("http://localhost:6274", ENV.APP_ORIGIN)).toBe(true);
    expect(originOk("https://evil.example", ENV.APP_ORIGIN)).toBe(false);
  });
});

describe("ONE connector query building", () => {
  it("turns where objects into PostgREST filters and rejects unknown columns", () => {
    expect(filters("tasks", { section: "career", due_date: { op: "gte", value: "2026-12-01" } })).toEqual([
      "section=eq.career",
      "due_date=gte.2026-12-01",
    ]);
    expect(filters("tasks", { done_at: { op: "is", value: null }, id: { op: "in", value: ["a", 'b"c'] } })).toEqual([
      "done_at=is.null",
      'id=in.("a","b\\"c")',
    ]);
    expect(() => filters("tasks", { nope: 1 })).toThrow(/Unknown column/);
    expect(() => filters("tasks", { title: { op: "drop", value: 1 } })).toThrow(/Unknown op/);
  });

  it("keeps only writable columns", () => {
    expect(clean("tasks", { title: "x", user_id: "someone-else", deleted_at: null })).toEqual({ title: "x" });
    expect(() => clean("tasks", { colour: "red" })).toThrow(/Unknown column/);
  });

  it("pet_commands: Claude writes only the command, the pet writes the status", () => {
    const cmd = { type: "say", payload: { text: "hi" }, not_before: null, expires_at: null, source: "claude" };
    expect(clean("pet_commands", cmd)).toEqual(cmd);
    for (const k of ["status", "claimed_at", "done_at", "result", "error"])
      expect(() => clean("pet_commands", { [k]: "x" })).toThrow(/read-only/);
    expect(() => clean("pet_commands", { colour: "red" })).toThrow(/Unknown column/);
  });
});

describe("ONE connector videos", () => {
  it("takes a link from any platform and fills youtube_id, url and platform", () => {
    expect(videoLink("videos", { url: "https://x.com/ycombinator/status/2096970626036855197", title: "t" })).toEqual({
      url: "https://x.com/ycombinator/status/2096970626036855197",
      youtube_id: null,
      platform: "x",
      title: "t",
    });
    expect(videoLink("videos", { youtube_id: "https://youtu.be/dQw4w9WgXcQ" })).toMatchObject({
      youtube_id: "dQw4w9WgXcQ",
      url: null,
      platform: "youtube",
    });
    expect(() => videoLink("videos", { title: "no link" })).toThrow(/youtube_id or url/);
    expect(videoLink("videos", { rating: 4 }, { partial: true })).toEqual({ rating: 4 });
    expect(videoLink("tasks", { title: "x" })).toEqual({ title: "x" });
  });
});

describe("ONE connector protocol", () => {
  const calls: { url: string; init?: RequestInit }[] = [];
  beforeEach(() => {
    calls.length = 0;
    for (const [k, v] of Object.entries(ENV)) vi.stubEnv(k, v);
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string, init?: RequestInit) => {
        calls.push({ url, init });
        const body = init?.body ? JSON.parse(String(init.body)) : null;
        const rows = Array.isArray(body) ? body : body ? [{ id: "r1", ...body }] : [{ id: "r1", title: "Block 1" }];
        return new Response(JSON.stringify(rows), { status: 200 });
      }),
    );
  });
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
  });

  it("rejects a missing or wrong key with 401, GET with 405, foreign origins with 403", async () => {
    expect((await mcpHandler(req({}, { "x-api-key": "nope" }))).status).toBe(401);
    expect((await mcpHandler(req(undefined, {}, "GET"))).status).toBe(405);
    expect((await mcpHandler(req({}, { origin: "https://evil.example" }))).status).toBe(403);
  });

  it("accepts a newer protocol version header (claude.ai sends one on initialize)", async () => {
    const init = await mcpHandler(
      req(
        { jsonrpc: "2.0", id: 1, method: "initialize", params: { protocolVersion: "2025-11-25" } },
        { "mcp-protocol-version": "2025-11-25" },
      ),
    );
    expect(init.status ?? 200).toBe(200);
    expect((init.body as { result: { protocolVersion: string } }).result.protocolVersion).toBe("2025-11-25");
    expect(
      (await mcpHandler(req({ jsonrpc: "2.0", id: 2, method: "tools/list" }, { "mcp-protocol-version": "2099-01-01" })))
        .status ?? 200,
    ).toBe(200);
    expect((await mcpHandler(req({}, { "mcp-protocol-version": "garbage" }))).status).toBe(400);
  });

  it("initializes with a supported protocol version and lists the tools", async () => {
    const init = await mcpHandler(
      req({ jsonrpc: "2.0", id: 1, method: "initialize", params: { protocolVersion: "2025-06-18" } }),
    );
    expect((init.body as { result: { protocolVersion: string } }).result.protocolVersion).toBe("2025-06-18");
    const old = await mcpHandler(
      req({ jsonrpc: "2.0", id: 2, method: "initialize", params: { protocolVersion: "1999-01-01" } }),
    );
    expect(PROTOCOL_VERSIONS).toContain((old.body as { result: { protocolVersion: string } }).result.protocolVersion);
    const list = await mcpHandler(req({ jsonrpc: "2.0", id: 3, method: "tools/list" }));
    const names = (list.body as { result: { tools: { name: string }[] } }).result.tools.map((t) => t.name);
    expect(names).toEqual(
      expect.arrayContaining([
        "one_schema",
        "one_today",
        "one_query",
        "one_create",
        "one_update",
        "one_delete",
        "one_obsidian",
        "one_notify",
      ]),
    );
    expect((await mcpHandler(req({ jsonrpc: "2.0", method: "notifications/initialized" }))).status).toBe(202);
    expect(
      (await mcpHandler(req({ jsonrpc: "2.0", id: 1, method: "ping" }, { "mcp-protocol-version": "0.1" }))).status,
    ).toBe(400);
  });

  it("queries only the owner's live rows", async () => {
    const r = text(
      await call("one_query", { table: "tasks", where: { section: "career" }, limit: 5, descending: true }),
    );
    expect(r.isError).toBe(false);
    expect(calls[0].url).toContain("/rest/v1/tasks?user_id=eq.owner-1&deleted_at=is.null&section=eq.career");
    expect(calls[0].url).toContain("order=created_at.desc&limit=5");
  });

  it("creates as the owner, updates, and soft-deletes", async () => {
    text(
      await call("one_create", {
        table: "tasks",
        values: { section: "career", title: "Read RAG paper", user_id: "x" },
      }),
    );
    const created = JSON.parse(String(calls[0].init?.body))[0];
    expect(created).toMatchObject({ section: "career", title: "Read RAG paper", user_id: "owner-1" });
    expect(created.id).toMatch(/^[0-9a-f-]{36}$/);

    text(await call("one_update", { table: "tasks", id: "r1", values: { title: "Read 2 papers" } }));
    expect(calls[1].url).toContain("tasks?id=eq.r1&user_id=eq.owner-1");
    expect(calls[1].init?.method).toBe("PATCH");

    text(await call("one_delete", { table: "tasks", id: "r1" }));
    expect(JSON.parse(String(calls[2].init?.body)).deleted_at).toBeTruthy();
  });

  it("reports bad input as a tool error, not a crash, and never exposes server-only tables", async () => {
    const r = text(await call("one_query", { table: "integration_secrets" }));
    expect(r.isError).toBe(true);
    expect(r.content[0].text).toMatch(/Unknown table/);
    expect(calls).toHaveLength(0);
  });
});
