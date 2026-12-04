// Runs every migration against real Postgres (PGlite, WASM) with stubbed Supabase auth/storage schemas,
// then checks RLS isolation, the LWW trigger, the views and public_stats filtering.
// Run: pnpm db:check
import { PGlite } from "@electric-sql/pglite";
import { vector } from "@electric-sql/pglite/vector";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { buildSeed, frontmatter, seedSql, type Content } from "../seed/webSeed";

const root = join(import.meta.dirname, "..", "..");
const dir = join(root, "supabase", "migrations");
const fixtures = join(import.meta.dirname, "fixtures");
const newDb = () => new PGlite({ extensions: { vector } });
const db = newDb();
const migrations = readdirSync(dir)
  .filter((x) => x.endsWith(".sql"))
  .sort();

const STUB = `
create role anon nologin; create role authenticated nologin; create role service_role nologin bypassrls;
create schema auth;
create table auth.users (id uuid primary key);
create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
create schema extensions;
create schema storage;
create table storage.buckets (id text primary key, name text, public boolean);
create table storage.objects (id uuid primary key default gen_random_uuid(), bucket_id text, name text);
alter table storage.objects enable row level security;
create function storage.foldername(name text) returns text[] language sql immutable as $$ select string_to_array(name, '/') $$;
grant usage on schema public, auth, storage to anon, authenticated, service_role;
grant execute on function auth.uid() to anon, authenticated, service_role;
alter default privileges in schema public grant all on tables to anon, authenticated, service_role;
alter default privileges in schema public grant all on functions to anon, authenticated, service_role;
`;

const fail = (m: string) => {
  console.error("FAIL:", m);
  process.exit(1);
};

const run = async (target: PGlite, file: string, sql: string, label = "ok   ") => {
  try {
    await target.exec(sql);
    console.log(label, file);
  } catch (e) {
    fail(`${file}: ${(e as Error).message}`);
  }
};

await db.exec(STUB);
for (const f of migrations) await run(db, f, readFileSync(join(dir, f), "utf8"));
// Every migration must be safe to re-run (the live database gets them again on upgrade).
for (const f of migrations) await run(db, f, readFileSync(join(dir, f), "utf8"), "rerun");

const A = "00000000-0000-0000-0000-00000000000a";
const B = "00000000-0000-0000-0000-00000000000b";
await db.exec(`insert into auth.users values ('${A}'), ('${B}');`);
const as = async (uid: string, sql: string) => {
  await db.exec(`set role authenticated; select set_config('request.jwt.claim.sub', '${uid}', false);`);
  try {
    return await db.query(sql);
  } finally {
    await db.exec("reset role;");
  }
};

// RLS isolation
await as(A, `insert into public.weigh_ins (date, weight_kg) values ('2026-11-29', 50.4)`);
await as(B, `insert into public.weigh_ins (date, weight_kg) values ('2026-11-29', 70)`);
const rowsA = (await as(A, `select weight_kg from public.weigh_ins`)).rows as { weight_kg: string }[];
if (rowsA.length !== 1 || Number(rowsA[0].weight_kg) !== 50.4) fail("RLS: user A should see only their row");
try {
  await as(A, `insert into public.weigh_ins (user_id, date, weight_kg) values ('${B}', '2026-11-30', 1)`);
  fail("RLS: user A inserted a row for user B");
} catch {
  console.log("ok    RLS blocks cross-user insert");
}
// server-only tables unreadable
await db.exec(
  `insert into public.integration_secrets (user_id, provider, ciphertext, iv, tag) values ('${A}', 'github', 'x', 'y', 'z')`,
);
const leaked = await as(A, `select * from public.integration_secrets`)
  .then((r) => r.rows.length)
  .catch(() => 0);
if (leaked) fail("integration_secrets readable by authenticated");
console.log("ok    integration_secrets is service-role only");

// LWW trigger: a stale update is ignored
await as(
  A,
  `insert into public.tasks (id, section, title, updated_at) values ('00000000-0000-0000-0000-0000000000f1', 'career', 'new', '2026-11-27T10:00:00Z')`,
);
await as(
  A,
  `update public.tasks set title = 'stale', updated_at = '2026-11-27T09:00:00Z' where id = '00000000-0000-0000-0000-0000000000f1'`,
);
const t = (await as(A, `select title from public.tasks`)).rows as { title: string }[];
if (t[0].title !== "new") fail("LWW: stale write overwrote newer data");
console.log("ok    last-write-wins trigger");

// Views
await as(
  A,
  `insert into public.focus_sessions (date, section, kind, started_at, minutes) values ('2026-11-29', 'career', 'block1', now(), 95)`,
);
await as(A, `insert into public.daily_reviews (date, submitted_at) values ('2026-11-29', now())`);
const ds = (
  await as(
    A,
    `select python_block1_min, review_submitted, weight_kg from public.daily_summary where date = '2026-11-29'`,
  )
).rows as Record<string, unknown>[];
if (ds.length !== 1 || ds[0].python_block1_min !== 95 || ds[0].review_submitted !== true)
  fail(`daily_summary wrong: ${JSON.stringify(ds)}`);
const ws = (await as(A, `select block1_days, reviews_submitted from public.weekly_summary`)).rows as Record<
  string,
  unknown
>[];
if (ws[0]?.block1_days !== 1) fail(`weekly_summary wrong: ${JSON.stringify(ws)}`);
console.log("ok    daily_summary / weekly_summary");

// public_stats only returns flagged fields
await as(A, `insert into public.profile (lock_in_start_date) values (current_date - 9)`);
await as(
  A,
  `insert into public.settings (public_stat_flags, derived_stats) values ('{"lock_in_day": true, "level": false}', '{"level": 4, "overall_streak": 3}')`,
);
const ps = (await as(A, `select stats from public.public_stats`)).rows as { stats: Record<string, unknown> }[];
const keys = Object.keys(ps[0].stats);
if (keys.length !== 1 || keys[0] !== "lock_in_day") fail(`public_stats leaked: ${JSON.stringify(ps[0].stats)}`);
const anonDenied = await db
  .exec(`set role anon; select public.public_stats_for('${A}');`)
  .then(() => false)
  .catch(() => true);
await db.exec("reset role;");
if (!anonDenied) fail("anon can call public_stats_for");
console.log("ok    public_stats returns only flagged fields; anon cannot call it");

// ---------------- Phase 19: sync hub ----------------
// projects: slug unique per user (live rows only), progress range, source enum
await as(A, `insert into public.projects (name, slug) values ('ONE', 'one')`);
await as(B, `insert into public.projects (name, slug) values ('ONE', 'one')`); // other user: allowed
const dupe = await as(A, `insert into public.projects (name, slug) values ('ONE again', 'one')`)
  .then(() => true)
  .catch(() => false);
if (dupe) fail("projects: duplicate slug for one user");
const badProgress = await as(A, `insert into public.projects (name, progress) values ('x', 101)`)
  .then(() => true)
  .catch(() => false);
if (badProgress) fail("projects: progress > 100 accepted");
console.log("ok    projects slug unique per user, progress 0-100");

// realtime includes the new synced tables, not server-only ones
const pub = (await db.query(`select tablename from pg_publication_tables where pubname = 'supabase_realtime'`))
  .rows as { tablename: string }[];
const inPub = new Set(pub.map((r) => r.tablename));
for (const t of ["repo_stats", "sync_runs", "experience", "education", "certifications", "projects"])
  if (!inPub.has(t)) fail(`realtime: ${t} missing`);
if (inPub.has("integration_secrets")) fail("realtime: server-only table published");
console.log("ok    realtime publication covers the new tables");

// portfolio schema: portfolio_server can use it, and nothing else
const asRole = async (role: string, sql: string) => {
  await db.exec(`set role ${role};`);
  try {
    return await db.query(sql);
  } finally {
    await db.exec("reset role;");
  }
};
await asRole(
  "portfolio_server",
  `insert into portfolio.contact_messages (name, email, message) values ('a', 'a@b.c', 'hello there!')`,
);
const views = (await asRole("portfolio_server", `select portfolio.increment_view('home') as v`)).rows as {
  v: number;
}[];
const views2 = (await asRole("portfolio_server", `select portfolio.increment_view('home') as v`)).rows as {
  v: number;
}[];
if (Number(views[0].v) !== 1 || Number(views2[0].v) !== 2) fail("portfolio.increment_view");
const vec = `'[${Array.from({ length: 768 }, (_, i) => (i === 0 ? 1 : 0)).join(",")}]'`;
await asRole(
  "portfolio_server",
  `insert into portfolio.knowledge_chunks (source, title, content, embedding) values ('about', 'About', 'x', ${vec}::extensions.vector)`,
);
const hits = (
  await asRole("portfolio_server", `select title, similarity from portfolio.match_chunks(${vec}::extensions.vector, 3)`)
).rows as { title: string; similarity: number }[];
if (hits[0]?.title !== "About" || Math.abs(hits[0].similarity - 1) > 1e-6) fail("portfolio.match_chunks");
for (const [role, sql] of [
  ["portfolio_server", "select * from public.profile"],
  ["portfolio_server", "select * from public.projects"],
  ["portfolio_server", `select public.public_stats_for('${A}')`],
  ["anon", "select * from portfolio.page_views"],
  ["authenticated", "select * from portfolio.contact_messages"],
] as const) {
  const leaked = await asRole(role, sql)
    .then(() => true)
    .catch(() => false);
  if (leaked) fail(`${role} can run: ${sql}`);
}
console.log("ok    portfolio schema: portfolio_server only, no access to ONE's tables");

// ---------------- upgrade path: the live database (Phase 18 schema) → current migrations ----------------
const live = newDb();
await live.exec(STUB);
const liveFiles: [string, string][] = [
  ["live-0001_init.sql", readFileSync(join(fixtures, "live-0001_init.sql"), "utf8")],
  ["0002_views.sql", readFileSync(join(dir, "0002_views.sql"), "utf8")],
  ["0003_storage.sql", readFileSync(join(dir, "0003_storage.sql"), "utf8")],
  ["live-0004_realtime.sql", readFileSync(join(fixtures, "live-0004_realtime.sql"), "utf8")],
  ["0005_videos_any_platform.sql", readFileSync(join(dir, "0005_videos_any_platform.sql"), "utf8")],
];
for (const [f, sql] of liveFiles) await run(live, f, sql, "live ");
const U = "00000000-0000-0000-0000-0000000000c1";
const ROCKY = "00000000-0000-0000-0000-0000000000d1";
await live.exec(`insert into auth.users values ('${U}');
insert into public.profile (user_id, name) values ('${U}', 'Dharmaraj Aparadh');
insert into public.projects (id, user_id, name, status, order_no, notes) values ('${ROCKY}', '${U}', 'Rocky', 'building', 1, 'private note');
insert into public.projects (user_id, name, status, order_no) values ('${U}', 'SIH', 'paused', 2);`);
for (const f of migrations) await run(live, f, readFileSync(join(dir, f), "utf8"), "upgr ");
const cols = (
  await live.query(
    `select column_name from information_schema.columns where table_schema = 'public' and table_name = 'projects'`,
  )
).rows as { column_name: string }[];
for (const c of [
  "slug",
  "one_liner",
  "stack",
  "facts",
  "progress",
  "is_public",
  "source",
  "manifest_hash",
  "github_synced_at",
])
  if (!cols.some((x) => x.column_name === c)) fail(`upgrade: projects.${c} missing`);
const r0 = (
  await live.query(`select status, notes, progress, source, is_public from public.projects where id = '${ROCKY}'`)
).rows[0] as Record<string, unknown>;
if (r0.status !== "building" || r0.notes !== "private note" || r0.progress !== 0 || r0.source !== "manual")
  fail(`upgrade changed existing data: ${JSON.stringify(r0)}`);
console.log("ok    upgrade from the live schema keeps rows, adds columns");

// ---------------- seed SQL on the upgraded database ----------------
const content: Content = {
  profile: {
    handle: "dhrma-tech",
    tagline: "Ships things.",
    siteUrl: "https://site.example",
    socials: { x: "https://x.com/d" },
  },
  experience: [{ org: "Cell", roles: [{ title: "Head", dates: "May 2026 – Present", bullets: ["Led it's site"] }] }],
  education: [{ school: "JNV", degree: "Class X", dates: "Jul 2017 – Mar 2024", detail: "94.6%" }],
  certifications: [{ name: "Claude Code 101", issuer: "Anthropic", date: "May 2026" }],
  featuredOrder: ["one", "rocky"],
  projects: [
    { slug: "one", title: "ONE", summary: "Lock-in OS", status: "In progress", stack: ["React"], facts: ["a"] },
  ],
};
const mdx = { rocky: frontmatter(`---\ntitle: Rocky\nsummary: Work memory\nstatus: In progress\nstack: [Rust]\n---`) };
const seed = seedSql(buildSeed(content, mdx), U);
await run(live, "seed (1st)", seed, "seed ");
const snap = async () =>
  JSON.stringify(
    (
      await live.query(
        `select 'p' t, id::text, updated_at::text from public.projects union all select 'f', id::text, updated_at::text from public.profile
         union all select 'e', id::text, updated_at::text from public.experience union all select 'c', id::text, updated_at::text from public.certifications
         order by 1, 2`,
      )
    ).rows,
  );
const before = await snap();
await run(live, "seed (2nd)", seed, "seed ");
if ((await snap()) !== before) fail("seed: second run changed rows");
const rocky = (
  await live.query(
    `select id, slug, status, notes, order_no, is_public, source, one_liner from public.projects where lower(name) = 'rocky'`,
  )
).rows as Record<string, unknown>[];
if (rocky.length !== 1 || rocky[0].id !== ROCKY)
  fail(`seed: Rocky duplicated or lost its id: ${JSON.stringify(rocky)}`);
if (rocky[0].status !== "building" || rocky[0].notes !== "private note" || rocky[0].order_no !== 1)
  fail(`seed overwrote ONE-owned fields: ${JSON.stringify(rocky[0])}`);
if (
  rocky[0].slug !== "rocky" ||
  rocky[0].source !== "seed" ||
  rocky[0].is_public !== true ||
  rocky[0].one_liner !== "Work memory"
)
  fail(`seed did not adopt Rocky: ${JSON.stringify(rocky[0])}`);
// a manifest row is never touched by the seed; a private choice made in ONE survives a re-seed
await live.exec(`update public.projects set source = 'manifest', one_liner = 'from repo', updated_at = now() + interval '1 second' where slug = 'one';
update public.projects set is_public = false, updated_at = now() + interval '1 second' where id = '${ROCKY}';`);
await run(live, "seed (3rd)", seed, "seed ");
const after = (
  await live.query(`select slug, one_liner, is_public from public.projects where slug in ('one','rocky') order by slug`)
).rows as Record<string, unknown>[];
if (after[0].one_liner !== "from repo") fail("seed overwrote a manifest row");
if (after[1].is_public !== false) fail("seed overwrote is_public");
const prof = (
  await live.query(`select handle, headline, is_public, socials from public.profile where user_id = '${U}'`)
).rows[0] as Record<string, unknown>;
if (prof.handle !== "dhrma-tech" || prof.is_public !== true) fail(`seed profile: ${JSON.stringify(prof)}`);
const counts = (
  await live.query(
    `select (select count(*) from public.projects where user_id = '${U}')::int p, (select count(*) from public.experience)::int e`,
  )
).rows[0] as { p: number; e: number };
if (counts.p !== 3 || counts.e !== 1) fail(`seed counts: ${JSON.stringify(counts)}`);
console.log("ok    seed: idempotent, matches by name, keeps ONE-owned fields, skips manifest rows");

console.log("All migration checks passed.");
