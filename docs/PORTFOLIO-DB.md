# Portfolio on ONE's database

The portfolio (dhrma-tech/DHARMA) moves its Supabase tables into ONE's project, schema `portfolio`, and reads profile and projects from ONE's public API. One database, never paused (ONE is used daily), and the portfolio never holds ONE's service role key.

Decided 2026-12-03 (Dharma): no data copy. `dharma-portfolio` stays paused and untouched. Now items and settings come from the portfolio's `supabase/seed.sql`; Ask chunks are rebuilt by the portfolio's reindex cron; old view counts, contact messages and Ask logs are dropped.

## What ONE provides

**Schema `portfolio`** (`supabase/migrations/0006_portfolio.sql`, applied to ONE's project): `contact_messages`, `page_views`, `knowledge_chunks` (pgvector 768), `ai_queries`, `now_items`, `site_settings`, functions `portfolio.increment_view(text)` and `portfolio.match_chunks(vector, int)`. Same columns as the portfolio's own init migration.

**Role `portfolio_server`**: rights on schema `portfolio` (select, insert, update, delete, the two functions) and `extensions` (the vector type). Nothing in `public`: it cannot read ONE's journal, body data, contacts or anything else (checked by `pnpm db:check`). RLS is on for every portfolio table with a policy for this role only. The schema is **not** exposed through the Data API, so `anon` and the anon key can't reach it either. `search_path = portfolio, extensions`, `statement_timeout = 10s`.

**Public API** (no key, CORS = ONE's `PORTFOLIO_ORIGIN`, cached `s-maxage=300, stale-while-revalidate=86400`):

| Route | Returns |
|---|---|
| `GET {ONE_API_URL}/api/public/profile` | `{v: 1, updated_at, profile: {name, handle, legal_name, role, headline, positioning, location, availability, public_email, socials, site_url, now_building[{slug,name,note}], skills[{label,items}]}, experience[{id, org, title, start_date, end_date}], education[...], certifications[...]}` |
| `GET {ONE_API_URL}/api/public/projects` | `{v: 1, updated_at, projects[{slug, name, one_liner, description, stack[], category, public_status, live_url, screenshot_url, featured, featured_order, dates, facts[], progress, repo, stats: {stars, last_push, commits_30d} or null}]}` ordered by `featured_order` |
| `GET {ONE_API_URL}/api/public-stats` | unchanged (live widget) |

Dates are `YYYY-MM-DD` (first of the month); `end_date: null` means Present. `profile` is `null` when Dharma switches the public profile off. If ONE is down: `503 {error: "unavailable"}`; serve the snapshot.

**Revalidation**: after every sync that changed something (and every manual or Claude sync), ONE sends
`POST {PORTFOLIO_ORIGIN}/api/revalidate` with header `x-revalidate-secret: <REVALIDATE_SECRET>` and body `{"tags": ["projects", "profile", "stats"]}`.

## Steps for the portfolio session (DHARMA repo)

Do these in one PR. Keep everything behind the existing "never break the page" rule.

1. **Database client.** Replace `lib/supabase/server.ts` (service-role supabase-js) and the server use of `lib/supabase/client.ts` with one Postgres client over the Supabase pooler, transaction mode:
   - Add `postgres` (porsager, MIT). `lib/db.ts`:
     ```ts
     import "server-only";
     import postgres from "postgres";
     const url = process.env.PORTFOLIO_DATABASE_URL;
     // Transaction pooler: no prepared statements. One small pool per serverless instance.
     export const sql = url ? postgres(url, { prepare: false, max: 3, idle_timeout: 20, connect_timeout: 10 }) : null;
     ```
   - Rewrite the callers as SQL on schema `portfolio` (the role's search_path already points there):
     - views: `select portfolio.increment_view(${slug}) as views`
     - contact form: `insert into portfolio.contact_messages (name, email, message, source, ip_hash) values (...)`
     - Ask: `select * from portfolio.match_chunks(${vectorLiteral}::extensions.vector, 5)`, logs into `portfolio.ai_queries`
     - reindex cron: `delete from portfolio.knowledge_chunks where source = ...` + inserts (`embedding` as `'[...]'::extensions.vector`)
     - Now section: `select text, position from portfolio.now_items where active order by position`, `select key, value from portfolio.site_settings`
   - Public reads (Now, settings, view counts) go through `unstable_cache(..., { tags: ["now", "profile"], revalidate: 300 })` instead of the anon client.
   - `sql === null` → same graceful fallback as today's "Supabase not configured".
2. **Seed the new schema once**: run the portfolio's `supabase/seed.sql` with `public.` replaced by `portfolio.` (SQL editor on ONE's project, or `psql "$PORTFOLIO_DATABASE_URL" -f`), then trigger the reindex cron once to rebuild Ask chunks.
3. **Profile and projects from ONE.** `lib/data/` reads `GET ${ONE_API_URL}/api/public/profile` and `/api/public/projects` with `fetch(url, { next: { revalidate: 300, tags: ["profile"] | ["projects"] } })`. At build time write `data/snapshot.json` from both; if a runtime fetch fails or returns `v !== 1`, serve the snapshot. Merge each project with `content/projects/<slug>.mdx` by slug (the mdx keeps the long case study and cover alt text).
4. **Revalidate route.** `app/api/revalidate/route.ts`: keep the `x-revalidate-secret` check, read an optional JSON body `{tags: string[]}`, allow only `projects`, `profile`, `stats`, `now` (plus the existing `PUBLIC_CACHE_TAG`), call `revalidateTag(tag, "max")` for each, then `revalidatePath("/")`.
5. **Env vars** (portfolio's Vercel project, Production + Preview):
   | Variable | Value |
   |---|---|
   | `PORTFOLIO_DATABASE_URL` | the `portfolio_server` pooler URL (from Dharma, see below) |
   | `ONE_API_URL` | ONE's URL, e.g. `https://one-seven-rouge.vercel.app` |
   | `NEXT_PUBLIC_ONE_URL` | same (live widget, already used) |
   | `REVALIDATE_SECRET` | unchanged; ONE gets the same value |
   | remove | `SUPABASE_SERVICE_ROLE_KEY`, `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY` (old project) |
6. **CSP**: `connect-src` keeps `NEXT_PUBLIC_ONE_URL`; drop the old `*.supabase.co` entry if nothing client-side uses it.
7. **Tests**: snapshot fallback (API down, bad version), revalidate tag whitelist, db module returns the fallback when the URL is unset. Typecheck, test, build, PR.

## The `portfolio_server` login

The role is created without a password by the migration. Its password is set once, as a SCRAM hash only (the plain text never reaches Supabase's SQL history or logs). The full connection string is in `E:\CODEBASE\ONE\.env.portfolio.local` on Dharma's machine (gitignored). Copy it into the portfolio's `PORTFOLIO_DATABASE_URL`, then delete the file.

Rotate: `node scripts/portfolio/role-password.mjs` prints a new SCRAM `alter role` statement (run it in the SQL editor) and writes the new URL to `.env.portfolio.local`.

## Safe to delete `dharma-portfolio`?

Nothing to copy, so it's safe as soon as the portfolio runs on ONE for 7 days with: views counting, Now section showing, Ask answering with sources, contact form landing in `portfolio.contact_messages`. Then delete it in the Supabase dashboard (I don't delete projects).
