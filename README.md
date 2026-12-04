# ONE

One place to lock in. A distraction-free, local-first app for career, mind, body and persona. No AI, no feeds, no infinite scroll, no notifications (the only nudge is a Google Calendar reminder for the 11:30 PM review).

- **Web / PWA:** React 18 + Vite, five installable apps on one origin (ONE, Career, Mind, Body, Persona), offline shell.
- **Data:** IndexedDB first (Dexie), synced to Supabase Postgres with RLS. Without Supabase it runs in local mode.
- **Server:** one Vercel function (`apps/web/api`) for integrations: GitHub, LeetCode, Chess.com, YouTube, Google Calendar, Buffer, news, public stats.
- **Desktop:** Tauri wrapper (`apps/desktop`) adding direct Obsidian writes, a focus nudge, tray and `Ctrl+Alt+O`.
- **Claude:** the ONE connector (`/api/mcp`) lets Claude read and edit everything live; notifications via Web Push. Setup: `docs/DEPLOY.md` §6a-6b.
- **Sync hub:** repos (`.one/project.json`) → ONE → portfolio + GitHub README; public `/api/public/profile` and `/api/public/projects`. See `docs/SYNC.md`; portfolio database: `docs/PORTFOLIO-DB.md`.
- **Chess:** BOBBY (Stockfish + Pyodide) in an isolated iframe on `/mind/chess` only.

## Quick start (Windows PowerShell or Git Bash)
Needs Node 20+ (`.nvmrc`) and pnpm 10.
```
pnpm install
pnpm dev            # http://localhost:5173, local mode: no keys needed
pnpm local          # production build + API at http://localhost:4173 (install the PWAs from here)
```
Optional: `pnpm build:chess` once to build the chess app (downloads Pyodide and Stockfish assets).

## Scripts
| Command | What |
|---|---|
| `pnpm dev` | Vite dev server with the API routes mounted (`/api/*`) |
| `pnpm check` | typecheck + lint + unit tests + build (run before every commit) |
| `pnpm format` / `pnpm format:check` | Prettier |
| `pnpm build` / `pnpm build:all` | Web build / chess app + web build (what Vercel runs) |
| `pnpm local` | Production build served at http://localhost:4173 **with** the API: PWAs, service worker, offline and integrations on this machine |
| `pnpm preview` | Serve the production build at http://localhost:4173 (service worker on) |
| `pnpm e2e` | Playwright against the production build (run `pnpm build` first) |
| `pnpm db:check` | Run every migration on a local Postgres (PGlite) and verify RLS, views, triggers |
| `pnpm db:gen` | Regenerate SQL, TS row types and `docs/SCHEMA.md` from `apps/web/src/data/schema.ts` |
| `pnpm seed:web` | Public profile, projects, experience, education, certifications from the portfolio content file → idempotent SQL (`--dry-run`, `--out`) |
| `pnpm manifest:schema` | Regenerate `docs/project-manifest.schema.json` |
| `pnpm import:notion --dry-run` | Notion export importer (see `scripts/import/notion/`) |
| `pnpm desktop:dev` / `pnpm desktop:build` | Desktop app (needs Rust + VS Build Tools; CI builds it otherwise) |

## Environment
Copy `.env.example` (repo root) to `apps/web/.env.local` (gitignored). Every variable is documented there and in `docs/DEPLOY.md` §7. Leave `VITE_SUPABASE_URL` empty for local mode. `VITE_*` values reach the browser; nothing else does.

## Deploy
Supabase (free) + Vercel (Hobby, root directory `apps/web`). Step by step, including auth settings, Google OAuth and the cron: **`docs/DEPLOY.md`**.

## Install the apps
**Five PWAs (Chrome/Edge on Windows):** open the deployed URL → address bar install icon. Repeat on `/career/`, `/mind/`, `/body/`, `/persona/`. Each opens to its own section; data and login are shared.

**iPhone:** Safari → each URL → Share → Add to Home Screen. Each home-screen app has its own storage on iOS, so sign in once per app with the email code. Details: `docs/TESTING.md`.

**Desktop (Windows):** GitHub Actions → *Desktop* workflow → artifact `one-desktop-windows` → run the `.msi`. Set the repo variable `ONE_URL` first so it opens your deployed ONE. Details: `docs/DEPLOY.md` §6.

## Layout
```
apps/web        React app, API function (api/ + server/), service worker, e2e
apps/desktop    Tauri 2 wrapper (Rust: src-tauri/src)
packages/chess  BOBBY chess app (GPL-3.0), built to /chess-app/
supabase        SQL migrations (generated from apps/web/src/data/schema.ts)
scripts         db check/gen, Notion import, library packs
docs            brief, plan, progress, decisions, deploy, testing, schema, user guide
```

## Docs
User guide: `docs/USER-GUIDE.md` · Deploy: `docs/DEPLOY.md` · Testing and install matrix: `docs/TESTING.md` · Schema: `docs/SCHEMA.md` · Decisions: `docs/DECISIONS.md` · Progress: `docs/PROGRESS.md` · Security: `SECURITY.md`

## Licence
GPL-3.0-only (includes BOBBY). See `THIRD_PARTY_NOTICES.md`.
