# Deploy

ONE runs fully in local mode (IndexedDB, no login) with none of this. Deploying adds sync across devices, the five installable apps on one URL, and the server integrations. Everything below is free tier. If any screen asks for a card, stop: something is wrong.

Order: Supabase → Vercel → Supabase auth URLs → first login → integrations → desktop app → portfolio.

## 1. Supabase (free)
1. supabase.com → New project. Region: Mumbai (`ap-south-1`). Save the database password somewhere safe (ONE never needs it).
2. **Schema.** Project → SQL Editor → paste and run each file in order:
   1. `supabase/migrations/0001_init.sql` (tables, triggers, RLS)
   2. `supabase/migrations/0002_views.sql` (`daily_summary`, `weekly_summary`, `public_stats`)
   3. `supabase/migrations/0003_storage.sql` (private buckets for photos and recordings)
   4. `supabase/migrations/0004_realtime.sql` and every later file in `supabase/migrations/`, in number order (`0005_videos_any_platform.sql`, `0006_portfolio.sql`). Run a new one **before** deploying the code that needs it.

   **Upgrading an existing database:** every file is safe to re-run. When `0001_init.sql` or `0004_realtime.sql` changes (new columns or tables), run them again, then any new numbered file. `pnpm db:check` proves this on a copy of the previous schema (`scripts/db/fixtures/`).

   `pnpm db:check` runs the same files against a local Postgres first if you want proof before pasting.
3. **Keys.** Project Settings → API: copy the Project URL, the `anon` public key and the `service_role` key.
4. **Email template.** Authentication → Emails → Templates → *Magic Link*. Replace the body with:
   ```html
   <h2>Sign in to ONE</h2>
   <p><a href="{{ .ConfirmationURL }}">Sign in</a></p>
   <p>Or type this code: <strong>{{ .Token }}</strong></p>
   ```
   The code is how the desktop app and iPhone home-screen apps sign in (the link opens in the default browser, which has separate storage).

## 2. Vercel (Hobby, free)
1. vercel.com → Add New → Project → import `dhrma-tech/ONE`.
2. **Root Directory: `apps/web`.** Framework: Vite. Leave the build settings alone; `apps/web/vercel.json` sets the build (`pnpm --dir ../.. build:all`, which builds the chess app too), the rewrites for the five apps, the headers and the daily cron.
3. Environment Variables (Production, and Preview if you use previews). See the table in section 7. Minimum for sync: `VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY`, `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`, `APP_ORIGIN`, `TOKEN_ENCRYPTION_KEY`, `CRON_SECRET`.
   - Generate each secret: `node -e "console.log(require('crypto').randomBytes(32).toString('base64'))"`
   - `APP_ORIGIN` = your Vercel URL, e.g. `https://one-dharma.vercel.app` (no trailing slash).
4. Deploy. `VITE_*` values are baked in at build time: after changing one, redeploy.

## 3. Supabase auth URLs
Authentication → URL Configuration:
- Site URL: your Vercel URL.
- Redirect URLs: `https://<vercel-url>/auth/callback` and `http://localhost:5173/auth/callback`.

## 4. First login (creates your account)
1. Open the Vercel URL → enter your email → switch on **First login on a new Supabase project** → Send.
2. Click the link (or type the code). Your local data and the seed content upload on first sign-in.
3. Authentication → Users → copy your user id → Vercel env `ONE_OWNER_USER_ID` → redeploy. From now on the API serves only you, and the cron and public stats know whose data to use.
4. Authentication → Sign In / Providers → turn **off** "Allow new users to sign up".

## 5. Integrations (each optional, each fails gracefully)
| Integration | Steps | Variables |
|---|---|---|
| GitHub grid | github.com → Settings → Developer settings → Fine-grained token, public repositories read-only | `GITHUB_TOKEN`, `GITHUB_USERNAME` |
| Google Calendar | console.cloud.google.com → new project → enable *Google Calendar API* → OAuth consent screen: External, add yourself as test user, then **Publish app** (In production; tokens in Testing mode die after 7 days; click through the "unverified app" screen once) → Credentials → OAuth client ID → Web application → redirect URIs `https://<vercel-url>/api/google/callback` and `http://localhost:5173/api/google/callback` | `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, `GOOGLE_REDIRECT_URI` |
| YouTube durations | Google Cloud → enable *YouTube Data API v3* → API key (restrict it to that API) | `YOUTUBE_API_KEY` |
| Buffer queue | Connect X and LinkedIn in Buffer → Settings → API → personal key | `BUFFER_ACCESS_TOKEN` |
| Chess.com | An email or URL Chess.com may see in the User-Agent | `CHESSCOM_USER_AGENT_CONTACT` |
| LeetCode, Chess.com usernames, Apple Music | No keys. Enter in ONE → Settings | none |

Then ONE → Settings → Integrations: Connect Google (do this in Chrome/Edge, not the desktop app; Google blocks sign-in inside embedded windows), Test each, Mirror Obsidian.

## 6. Desktop app (Windows, optional)
1. GitHub → the ONE repo → Settings → Secrets and variables → Actions → **Variables** → New: `ONE_URL` = your Vercel URL.
2. Actions → *Desktop* → Run workflow (main). About 10 minutes.
3. Open the run → Artifacts → `one-desktop-windows` → unzip → run `ONE_0.1.0_x64_en-US.msi` (or the `-setup.exe`). SmartScreen warns because it is unsigned: More info → Run anyway.
4. Sign in with the email code. Settings → Integrations → Obsidian mirror → Choose folder. Settings → Desktop → blocklist.

Without `ONE_URL` the app bundles the web build and runs in local mode (its own IndexedDB, no sync).
Build locally instead: install Rust (rustup) and Visual Studio Build Tools (C++ workload), then `pnpm desktop:build` with `ONE_URL` set.

## 6a. Claude connector (claude.ai, mobile, Claude Desktop, Claude Code)
Claude reads and edits ONE live through `https://<vercel-url>/api/mcp` (an MCP server inside the same Vercel function).
1. Generate a secret: `node -e "console.log(require('crypto').randomBytes(32).toString('base64url'))"` → Vercel env `ONE_MCP_TOKEN` → redeploy. (`ONE_OWNER_USER_ID` must be set too.)
2. claude.ai → Settings → Connectors → **Add custom connector**: name `ONE`, URL `https://<vercel-url>/api/mcp`. Authentication: **No sign in**. Request headers: `x-api-key` = the secret. Enable it in a chat with the "+" button. The mobile apps and Claude Desktop connect through the same cloud path.
3. Claude Code: set `ONE_URL` and `ONE_MCP_TOKEN` in your shell; the repo's `.mcp.json` picks them up (approve it once). Or: `claude mcp add --transport http one https://<vercel-url>/api/mcp --header "x-api-key: <secret>"`. To let Claude Code read the vault files directly too: `claude --add-dir "<vault folder>"`.
4. Tools: `one_schema`, `one_today`, `one_query`, `one_create`, `one_update`, `one_delete` (soft delete, restorable), `one_obsidian` (the vault files, built from the database), `one_notify`.

Edits land in Supabase; every open ONE (browser tab, installed app, desktop app) gets them in a second or two via Supabase Realtime, and the live Obsidian mirror writes them to the vault (needs ONE open somewhere with the vault picked: the desktop app in the tray is ideal).
Rotate the secret any time: new `ONE_MCP_TOKEN` in Vercel + the connector header. Note: XP is awarded by the app for actions done in ONE; rows Claude creates count for streaks and done rules (they are computed from your logs) but do not award XP.

## 6b. Notifications (Claude pings + ONE reminders)
1. Keys: `pnpm --filter @one/web exec web-push generate-vapid-keys` → Vercel env `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`, `VAPID_SUBJECT` (`mailto:` you) → redeploy.
2. Each device: ONE → Settings → Notifications → **Turn on** → Send test. iPhone: only from the Home Screen app (iOS 16.4+). The desktop app shows Windows pop-ups on its own while it sits in the tray.
3. Reminders every 15 minutes (Vercel Hobby cron is daily only, so Supabase runs it). Supabase → SQL Editor:
   ```sql
   create extension if not exists pg_cron;
   create extension if not exists pg_net;
   select cron.schedule(
     'one-reminders',
     '*/15 * * * *',
     $$ select net.http_get(
          url := 'https://<vercel-url>/api/cron/reminders',
          headers := jsonb_build_object('Authorization', 'Bearer <CRON_SECRET>'),
          timeout_milliseconds := 10000
        ) $$
   );
   ```
   Stop it: `select cron.unschedule('one-reminders');`. Each reminder fires at most once a day; switch them off in Settings › Notifications.

## 7. Variables
| Variable | Where | Needed for |
| --- | --- | --- |
| `VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY` | client (build time) | Sync and login. Empty = local mode |
| `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY` | server | Server routes, cron, Notion import. Never prefix with `VITE_` |
| `ONE_OWNER_USER_ID` | server | Single-user lock, cron, public stats |
| `APP_ORIGIN` | server | Google OAuth return URL |
| `PORTFOLIO_ORIGIN` | server | The only origin allowed to read `/api/public-stats` |
| `TOKEN_ENCRYPTION_KEY` | server | Encrypts stored OAuth tokens (AES-256-GCM) and signs OAuth state |
| `CRON_SECRET` | server | Vercel Cron bearer token |
| `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, `GOOGLE_REDIRECT_URI` | server | Calendar read + push |
| `GITHUB_TOKEN`, `GITHUB_USERNAME` | server | Contribution grid, pushes |
| `YOUTUBE_API_KEY` | server | Video durations (oEmbed works without) |
| `BUFFER_ACCESS_TOKEN` | server | Post queue |
| `CHESSCOM_USER_AGENT_CONTACT` | server | Polite Chess.com User-Agent |
| `ONE_MCP_TOKEN` | server | The Claude connector's secret (32+ chars) |
| `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`, `VAPID_SUBJECT` | server | Web Push |
| `SYNC_SECRET` | server | 32+ chars; `x-sync-secret` header for `POST /api/sync/github` from scripts/Actions (Sync now and cron don't need it) |
| `REVALIDATE_SECRET` | server | Same value as the portfolio's; ONE pings `<portfolio>/api/revalidate` after a sync |
| `PORTFOLIO_REVALIDATE_URL` | server | Optional; default `<first PORTFOLIO_ORIGIN>/api/revalidate` |
| `GITHUB_DISPATCH_TOKEN` | server | Fine-grained PAT, only repo `dhrma-tech/dhrma-tech`, Contents read & write; fires `one-sync` for the profile README |
| `ONE_URL` | GitHub Actions variable (and your shell, for Claude Code's `.mcp.json`) | Desktop app target URL; Claude Code connector URL |

Missing a server variable? That route returns 409 and the UI falls back. Nothing breaks.

## 8. Portfolio widget
1. Merge branch `feat/live-from-one` in `dhrma-tech/DHARMA`.
2. Portfolio's Vercel project: `NEXT_PUBLIC_ONE_URL` = ONE's URL. ONE's Vercel project: `PORTFOLIO_ORIGIN` = portfolio URL (exact, no trailing slash). Redeploy both.
3. ONE → Settings → Public stats → switch on what may be public (all off by default). The widget hides itself on any failure.

## 8a. Sync hub (repos → ONE → portfolio + README)
Full picture: `docs/SYNC.md`. Portfolio database: `docs/PORTFOLIO-DB.md`.
1. Works with no new variables: the daily cron and Settings › Sync read public repos through GitHub's REST API.
2. `GITHUB_TOKEN` (fine-grained, read-only, your repos: Metadata + Contents) switches it to one GraphQL request and also reads private repos (kept private).
3. `REVALIDATE_SECRET` (copy the portfolio's) + `PORTFOLIO_ORIGIN` → the portfolio refreshes right after a sync.
4. `GITHUB_DISPATCH_TOKEN` → the profile repo's Action re-renders the README (`not_found` in the log until `dhrma-tech/dhrma-tech` exists).
5. Add `.one/project.json` to each repo (template in Settings › Sync).

## 9. Free-tier limits to respect
| Service | Limit | How ONE stays inside |
|---|---|---|
| Supabase | Pauses after ~1 week idle; 500 MB DB; 1 GB storage | Daily cron touches the DB; photos compressed; recordings Opus 32 kbps |
| Vercel Hobby | 12 functions; cron once a day | One router function; one daily cron (also runs the GitHub sync), on-demand refresh in the UI |
| GitHub API | 60 req/h without a token, 5,000 with | Sync: 1 GraphQL request with a token; without, ~1 + 3 per recently pushed repo |
| Supabase pgvector | free, included | Portfolio Ask chunks (tens of rows) in schema `portfolio` |
| YouTube API | Daily quota | Metadata fetched once per video, cached |
| Buffer free | 3 channels, 10 queued posts per channel | Fallbacks: X intent, LinkedIn copy-and-open |

## 10. Troubleshooting
| Symptom | Fix |
| --- | --- |
| Login link opens a browser tab but the installed app stays signed out | Expected on iPhone and desktop app. Type the code from the same email. No code in the email? Section 1, step 4 |
| "Signups not allowed" on first login | You turned sign-ups off before the first login. Turn it on, sign in, turn it off |
| Calendar says "reconnect" | Refresh token revoked or expired (Testing-mode app?). Publish the consent screen, reconnect in Settings → Integrations |
| Route returns 409 | That feature's env vars are missing. Add them and redeploy |
| Public stats blocked by CORS | `PORTFOLIO_ORIGIN` must match the portfolio URL exactly, no trailing slash |
| Cron never runs | `CRON_SECRET` set? Vercel → Settings → Cron Jobs lists it? |
| Old UI after deploy | The service worker serves the cached shell. Reload twice or close all tabs |
| Supabase project paused | Dashboard → Restore. Happens only after a week with no use |
| Sync run `partial` | Settings › Sync shows which step: invalid manifest (fix the JSON in that repo) or portfolio/README ping (check its secret/token) |
| Sync says `already_running` | A run started in the last 2 minutes. Wait |
| Desktop app shows a blank window | Wrong `ONE_URL` (must be https). Rebuild with the right variable |
