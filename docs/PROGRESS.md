# Progress

## Current state
- **Phase:** 19 (Sync hub) built, live on the deployed ONE.
- **Last finished:** Phase 19, 2026-12-04
- **Next:** Dharma's env vars for the sync hub (NEEDS › Sync hub), then the portfolio session (docs/PORTFOLIO-DB.md) and manifests in the other repos.
- **Blockers:** none for code.

## How to resume
Read CLAUDE.md → this file → docs/PLAN.md (§9 phases, ticked tasks). Run `pnpm install && pnpm check`.

## Phase log
### Phase 0: research (2026-11-27)
Read the brief, cloned Cubicle/BOBBY/DHARMA into `_ref/` (gitignored), analysed heyalok.com with Playwright (`docs/DESIGN-ANALYSIS.md`), verified integration docs (PLAN §2.3), wrote PLAN/DECISIONS/NEEDS.

### Phase 1: repo setup (2026-11-27)
pnpm workspace, `apps/web` (Vite 6 + React 18 + TS strict, 5 HTML entries), ESLint 9 + Prettier, Vitest + RTL + fake-indexeddb, single API function + router + Vite dev middleware, `vercel.json` (rewrites, cron, CSP), CI workflow, GPL-3.0 licence + notices, `.env.example`.
Checks: typecheck, lint, test, build all green.

### Phase 2: design system + shell (2026-11-27)
Tokens (exact heyalok semantic palette, dark default, lavender light), fonts (Geist Pixel Square vendored from `geist` npm with OFL, Pixelify Sans, Geist Mono, Inter via Fontsource), motion system (settle/march/ping/sway/steam/blink/type/tick/breathe/pop/glide/dash; loops gated by IntersectionObserver + visibility; reduced motion), layout (rail / collapsible rail / dock with safe areas, 12-col bento up to 1440px), ~35 components in `src/ui`, 6 original animated pixel scenes in `src/art/scenes.tsx`, `/ui` living style guide, global shortcuts (g x, d, ?, Ctrl+K hook).
Verified by screenshots at 1440 (dark) and 390 (light): no horizontal overflow. Tests: grid, stat, checklist, pager.

### Phase 3: data layer (2026-11-27)
69 tables defined once in `src/data/schema.ts` → generated SQL migration, TS row types and SCHEMA.md (`pnpm db:gen`). Hand-written views (`daily_summary`, `weekly_summary`, `public_stats`) and private storage buckets. `pnpm db:check` runs all migrations on real Postgres (PGlite) and verifies RLS isolation, LWW trigger, views, public-stats filtering.
Client: Dexie mirror + outbox, repo (insert/patch/softDelete/upsertBy), live hooks, sync engine (push outbox in FK order, incremental pull by server `synced_at`, LWW, conflict log, first-login bootstrap), Supabase magic-link auth + gate, local mode when env is empty, idempotent brief-17 seed with deterministic ids.
Tests: 20 passing.

### Phase 4: Home (2026-11-27)
Domain logic (pure + tested): per-day facts, done rules per section, section/master levels, streaks with never-miss-twice, weekly grade (9 checks + reward rule), XP table, 28 achievements, daily task generation (habits, path, note reviews, follow-ups, exam units, One Thing). Services: settings/targets, live facts, whole-history summary, XP awards (idempotent), achievements unlock, tasks.
Home: banner + profile (Day N, level/XP, streak, miss flag), Today (One Thing, grouped tasks, inline add, star to pin), calendar card (mock until Phase 10), section index tiles with rings/streaks/key stats, master grid, week strip with live grade, focus terminal (global focus mode + dimming + Block 1 XP), next-up video, nightly review (auto-fill, draft autosave, submit → toast/XP/grid), achievements shelf, exam banner, daily quote, footer.
Checked at 1440 and 390. Tests: 36 passing.

### Phase 5: shared modules (2026-11-27)
Library (next-up sort, queue/done/inbox with paging, add video via /api/video, bulk import, candidate packs from Cubicle (568) and BOBBY (180) built by `scripts/packs/build-packs.mjs`), distraction-free watch page (postMessage IFrame API on youtube-nocookie, ONE pause + end cards so no YouTube suggestions show, resume, done at 90%, N for timestamped notes, focus dim), frame thumbnails with fallback chain, analytics kit (grid, stats, trend, lagging-in, range), path editor (lanes, stages, gates, reorder), command palette with regex parser + help sheet, music corner (Apple Music embed converter, stays mounted), quick-log services, server auth helper.
Tests: 47 passing.

### Phase 6: CAREER (2026-11-27)
All 9 tabs: Path (two lanes, collapsible stages, gates, Block 1 timer, daily-structure habits, target title, exam mode, AI rules), Library, Practice (LeetCode card with stale badge + problem log), Build (projects kanban, GitHub grid, website ideas, hackathons), News (hard cap 10/day by quotas, save to Reading), Reading (title fetch, takeaway required → Ideas bank), Notes (markdown, 3/7/30/90 review, post draft, flashcard), College (semesters/archive, units with Cracked XP, PYQ bank with manual unit tags + most asked, study links, submissions, exams countdown, 4-day milestone generator, marks with pass/fail warnings, SGPA/CGPA, editable grade table), Analytics.
Server routes live in dev: /api/video, /api/news, /api/link-title (SSRF-guarded), /api/leetcode (cached). Fixed scope detection (section apps now keyed by launch URL `?app=`).

### Phase 7: MIND (2026-11-27)
BOBBY copied into `packages/chess` (GPL-3.0, workspace package `@one/chess`), built to `/chess-app/` and loaded in a same-origin iframe only on /mind/chess. Added `src/one-bridge.ts` (theme from ONE, Dexie hooks report game/puzzle/lesson events to ONE's `chess_events`, "Review on Bobby" for Chess.com PGNs) and `one-theme.css` (pure black + MIND accent). Asset script now fetches python-chess from PyPI with Node (no python3 needed). Verified: Bobby loads with Pyodide + Stockfish, no console errors, dark theme.
MIND tabs: Chess (+ Chess.com stats, rating trend, recent games via /api/chesscom with polite UA + cache), Meditate (presets, 4-4-6 breathing circle, generated WebAudio bell, no-UI mode, streak), Library, Focus (phone-free block, stuck protocol, editable stuck ladder, phone rules), Memory (SM-2, max 5 new/day), Reading shelf (sessions + lessons), locked Cube/Math/Palace behind Settings › Modules, Analytics (rapid trend).
Fixed: `vercel.json` was invalid JSON since Phase 1; rewritten, with a separate CSP for /chess-app (Pyodide needs eval).

### Phase 8: BODY (2026-11-27)
Rule-based body logic (tested): A/B rotation, pre-fill from last time, progression hints (top of range → smallest jump, else +1 rep), PR detection, weight-rate hints (<0.25 kg/wk for 2 weeks → +200-300 kcal; >0.5 → ease off), deload every 5th week, never-miss-twice with next-day makeup.
Tabs: Workout (log after the session, editable templates incl. new Upper/Lower), Schedule (gym days/time, week view, miss flags, deload), Weigh-in (graph with 12-week band, editable targets), Diet (rings, one-tap meals marked est., manual entry), Water (no default target until set), Progress (measurements, private compressed photos in IndexedDB → private bucket with signed URLs, month compare), Library, Analytics.

### Phase 9: PERSONA (2026-11-27)
Speak (MediaRecorder with per-browser MIME: Opus/WebM 32 kbps or MP4/AAC on iOS; 2-min countdown; 100 fixed prompts; self-rating restarts/fillers/switches/pace; baseline + day 30/60/90 redo with side-by-side playback; private storage), Daily counters (+1 buttons, extroversion ladder), Connections (tiers, sent→accepted→talked, follow-ups 2-3 days after accepted feed Today, message rules, unverified flag, paging/search), Compose (LinkedIn/X side by side, X URL-aware counter, rule hints, Buffer queue when connected, X intent + LinkedIn copy-and-open fallbacks, post log), Ideas flywheel kanban, X Follows, Market Intel (weekly top-skills tally), Presence ticks + Harvey card, Library, Analytics (+ restarts trend).

### Phases 10-11: integrations, Settings, weekly review, Obsidian (2026-11-27)
Server (single function): AES-256-GCM secrets + HMAC-signed OAuth state, PostgREST admin helper, GitHub (GraphQL calendar + REST pushes by IST day), Google Calendar (OAuth code flow with refresh token stored encrypted, today's events across calendars, push to a dedicated "ONE" calendar with deterministic event ids and stale-event cleanup; only the 11:30 PM review has a reminder; invalid_grant → "reconnect"), Buffer (GraphQL createPost addToQueue, channel lookup), /api/public-stats (flagged-only via SQL function, CORS for the portfolio origin, cached), daily cron (GitHub/LeetCode/Chess.com snapshots, keeps Supabase awake), /api/config (booleans only). All unit-tested with mocks; everything returns 409 when not configured and the UI falls back.
Client: Settings (profile + photo, usernames, appearance incl. accent overrides and font size, integrations with status/test/disconnect, public-stat switches + preview, modules, every target, JSON export/import with merge, sync status + log, account), calendar event builder + daily re-push, derived public stats, Sunday weekly review page (/review/week), Obsidian mirror (File System Access handle in IndexedDB, permission re-request, Tauri bridge hook, journal/weekly/notes/reading/books/posts markdown, auto after the nightly review).

### Phase 12: PWA ×5 + offline (2026-11-27)
Original pixel icons (192/512/maskable/apple-touch + SVG) and 5 manifests generated by `apps/web/scripts/make-icons.mjs` (pure Node PNG encoder). Master manifest has shortcuts to the 4 sections; section manifests start at `/<section>/?app=<section>` with their own scope and id. One root service worker (`src/sw.ts`, Workbox injectManifest): precache shell (74 entries, ~1.2 MB, Latin fonts only), per-app navigation fallback, API GET stale-while-revalidate, thumbnails cache-first; /chess-app left to Bobby's SW. Playwright e2e: 22 passing (desktop + phone). Fixed: API client now treats a non-JSON 200 as "API unavailable" (Add Video crashed in static preview). `docs/TESTING.md` has the install matrix and iPhone steps.

### Phase 13: Notion import (2026-11-27)
`scripts/import/notion/`: parsers for Notion's Markdown & CSV export (RFC 4180 CSV, Notion date formats, numbered/bulleted Markdown lines with " / " separators), classifiers for the 4 pages, dedupe (normalised LinkedIn URL or name+company; handle; title; url/name), `verified=false` unless a column says so, lnkd.in-only hackathons flagged "needs details". `pnpm import:notion --dry-run` prints counts + first 5 rows; without the flag it inserts missing rows via the service role (needs Supabase env). Tested with synthetic fixtures (no personal data in the repo).

### Phase 14: portfolio widget (2026-11-27)
ONE side: `GET /api/public-stats` (flagged stats only, versioned `{v:1, updated_at, stats}`, cached `s-maxage=300`, CORS only for `PORTFOLIO_ORIGIN`), Settings › Public stats switches + preview, derived stats (streak, level, current focus, 12-week grid) kept fresh daily.
DHARMA repo: branch **`feat/live-from-one`** (commit d100ec2, not merged): `components/LiveFromOne.tsx` (client fetch, 6 s timeout, hides on any failure) inside the Now section in the portfolio's own style (mono label, chips, mini grid in its accent), `lib/oneStats.ts` parser + `tests/one-stats.test.ts`, CSP connect-src allows `NEXT_PUBLIC_ONE_URL`. Portfolio checks: tsc, 33 tests, next lint all green.
Deploy steps for Dharma: merge the branch, set `NEXT_PUBLIC_ONE_URL` in the portfolio's Vercel project, set `PORTFOLIO_ORIGIN=https://dharma-phi.vercel.app` in ONE's Vercel project, then switch stats on in ONE › Settings › Public stats.

### Phase 15: a11y + performance (2026-11-27)
axe-core e2e (`e2e/a11y.spec.ts`, WCAG 2.1 A/AA) on 11 routes × 2 themes × desktop/phone: all pass. Fixes: light-theme destructive #c0262d and Career accent #8f5300 (AA on small text), lighter chip tint, sr-only rail logo label, contribution grid as role=img + sr-only last-7-days list, focusable scrolling grid (starts at today on phones). Performance: Supabase SDK lazy-loaded (main bundle 190 → 134 KB gz), pixel fonts preloaded, local Suspense in section layouts + skeletons to stop layout shift. Lighthouse (mobile, simulated 4G): Home 94, Career path 91, Mind 95, Body 95, Persona 93, Settings 96; desktop 99-100; a11y 98, best practices 96-100. Full suite: 99 unit + 66 e2e passing.

### Housekeeping (2026-11-28)
Added `.nvmrc` (Node 20), `pnpm format:check`, `docs/DEPLOY.md` (Supabase + Vercel checklist, variable table), README links. Phase 17 will expand DEPLOY.md after final QA.

### Housekeeping (2026-11-29)
Added `.vscode/extensions.json`, `SECURITY.md`, package repository fields, DEPLOY.md troubleshooting.

### Housekeeping (2026-11-30)
Whole repo Prettier-formatted (generated packs ignored); CI now runs `pnpm format:check`. Fixed verifyState accepting non-canonical base64url signatures (was a flaky test). 100 unit tests passing.

### Hardening & docs (2026-12-01)
Blocked SSRF via redirects in `/api/link-title` (`fetchPublicHtml` validates every hop + CGNAT/benchmarking ranges), tightened `youtu.be` ID and ISO/cube duration formatting, removed redundant dynamic `dates` import in `seed.ts`, prevented duplicate reading-list inserts from News room, expanded domain/server unit tests (101 passing), and added `docs/USER-GUIDE.md` linked from `README.md`. `pnpm format:check`, `pnpm check`, and `pnpm db:check` all green.

### Phase 16: Tauri desktop (2026-12-02)
`apps/desktop` (Tauri 2.13): one window loading the deployed ONE URL (build-time `ONE_URL`) or the bundled web build in local mode. Bridge `window.oneDesktop` = 7 app commands behind an app manifest + runtime capability scoped to the main window and the ONE origin. Obsidian vault writes confined to the natively picked folder (relative .md only, atomic). Focus nudge: during focus, the foreground window title is matched against a blocklist every 1.5 s; a hit brings ONE forward with a full-screen overlay (10 s wait before a 5 min snooze). No hosts file, no admin. Tray (Open/Quit; close hides to tray), Ctrl+Alt+O, single instance, external links open in the default browser.
Web: Settings › Desktop (blocklist), `DesktopLink` in the shell, login by email code (`verifyOtp`) because magic links can't reach the desktop app or iPhone home-screen apps.
No Rust/MSVC on the dev machine, so `.github/workflows/desktop.yml` builds on windows-latest: 8 Rust tests, .msi (2.8 MB) + setup .exe. Extracted build launched on Windows 11: window, WebView2 and close-to-tray verified.

### Phase 17: deployment + final QA + docs (2026-12-02)
DEPLOY.md rewritten step by step (Supabase SQL editor migrations, email template with code, auth URLs, first login + owner lock, Vercel root `apps/web`, every integration, desktop, portfolio, free-tier limits, troubleshooting). README covers setup, scripts, env, deploy, and installing the 5 PWAs + desktop. TESTING.md desktop checks, USER-GUIDE sign-in + desktop sections, NEEDS trimmed to Dharma-only items.
Fixes: dev API now loads server-only vars from `apps/web/.env.local` (keys were invisible to `pnpm dev`); removed the dead `seed:remote` script; DEPLOY had the wrong Vercel root; NEEDS referenced a non-existent `pnpm db:push`. Tests added: desktop bridge (blocklist, focus sync, nudge), login code, JSON export/import round-trip + merge, a11y on /settings/desktop. Audit: no AI calls, no notification APIs, no infinite scroll.

## Final summary
ONE is feature-complete against the brief: Home, CAREER (9 tabs), MIND (incl. BOBBY chess), BODY, PERSONA, Settings, nightly + weekly review, Obsidian mirror, 5 PWAs with offline shell, Supabase sync with RLS, one Vercel function for all integrations, Notion importer, portfolio widget branch, and a Windows desktop app. Definition of done (PLAN.md §12): 9 met, 5 waiting only on Dharma's accounts or devices. Everything runs today in local mode; `docs/DEPLOY.md` takes it live.

### Phase 18: Claude access, live Obsidian, notifications (2026-12-02)
Dharma asked for Claude (claude.ai, mobile, Desktop, Code) to read/edit everything live, Obsidian in real time, and notifications. Built:
ONE connector `/api/mcp` (remote MCP, stateless JSON; tools one_schema/today/query/create/update/delete/obsidian/notify; `ONE_MCP_TOKEN` via x-api-key or Bearer; Origin check; column validation; owner-only; soft deletes). Verified with the official MCP Inspector CLI against the local server.
Realtime: migration 0004 adds every synced table to `supabase_realtime`; clients subscribe and pull on any change (`onRemoteChange`).
Live Obsidian: changed-files-only mirror 2.5 s after local or synced-in changes; new day files (incl. tasks by due_date) and list files; the connector serves the same files.
Notifications: `notifications` (synced) + `push_subscriptions` (server-only), Web Push with `web-push` 3.6.7, SW push/click handlers, Settings › Notifications (device push, reminder switches, paged history), reminders cron `/api/cron/reminders` (pure rules in domain/reminders.ts, every 15 min via Supabase pg_cron), desktop `toast` command (desktop 0.2.0). CLAUDE.md rule 3 updated by Dharma's decision; DECISIONS logged.
Also: Settings › Claude, `.mcp.json` for Claude Code, Dexie v2, fixed grids stretching under route tabs.
Checks: 124 unit, 74 e2e incl. a11y on the new pages, db:check (4 migrations) green.

### Phase 19: Sync hub (2026-12-04)
Repos own project facts (`.one/project.json`), ONE owns progress and profile, GitHub owns stats (docs/SYNC.md).
Built: schema (projects public facts + progress/is_public/source/hash, profile public fields, new repo_stats, experience, education, certifications, sync_runs; Dexie v3); upgrade-safe generator (0001 adds columns, 0004 guarded) proven on a frozen copy of the live schema; `0006_portfolio.sql` (schema `portfolio`, pgvector, role `portfolio_server` confined to it); manifest zod schema + `docs/project-manifest.schema.json` + ONE's own manifest; `POST /api/sync/github` (Sync now, x-sync-secret, daily cron, connector `one_sync`; GraphQL with a token, public REST without; 2-min lock; field-level diff; portfolio revalidate + README dispatch); `/api/public/profile` + `/api/public/projects` (whitelists, CORS, cache); Build board cards + owner-locked dialog; Settings › Sync and public profile/experience/education/certifications editors; vault `ONE/Web/Projects/<slug>.md`; connector guards; `pnpm seed:web` (idempotent set-based SQL). Also fixed motion.css: the paused rule came before the `animation` shorthand, so gated loops never paused (cascade test added).
Live (project afnbeducdjrrwugthzhy): migrations applied (0001 delta proven identical to a full re-run on PGlite, 0004, 0006); seed: profile public, 14 seeded projects (Rocky kept its id and board status; SIH, Eureka, python-foundations untouched), 7 experience, 2 education, 4 certifications; `portfolio_server` login set by SCRAM hash and verified through the pooler (aws-0-ap-south-1, port 6543; permission denied on ONE's tables).
First sync (REST, no GITHUB_TOKEN yet): 14 repos, 1 manifest (ONE), 1 project + 14 stats written, status ok; revalidate/dispatch not_configured. Second sync: 0 projects, 0 stats, no row touched. Public routes checked live: only whitelisted fields, POST/DELETE 404.
Checks: 169 unit, 96 e2e (2 skipped) incl. a11y on /career/build, /settings/sync, /settings/profile, db:check (6 migrations, re-run, upgrade path, role isolation, seed), format, lint, build.
Known: CORS header is off until `PORTFOLIO_ORIGIN` is set in ONE's Vercel env. Pre-existing Supabase advisor warnings (not from this phase): `one_touch` search_path, `pg_net` in public, `my_public_stats` executable by authenticated (intended), leaked-password protection off. Branch `main` now includes the three merged PRs (videos from any platform, server import fix, tab scroll).

### Connector: pet_commands (2026-12-09)
`pet_commands` registered (schema.ts → types.gen, SCHEMA.md, 0001/0004 regenerated, Dexie v4, not mirrored). Connector writes limited to type/payload/not_before/expires_at/source (`WRITE_COLS`); everything readable. Live DB untouched: it already has the table. Re-running 0001 there later would only add `pet_commands_user_synced`, make `pet_commands_touch` fire on insert too, add column comments and revoke anon. Checks: 171 unit, db:check, format, lint, build.
