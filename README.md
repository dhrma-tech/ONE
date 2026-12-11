<p align="center">
  <a href="https://one-seven-rouge.vercel.app">
    <img src="docs/readme/hero.webp" alt="ONE: the word ONE and the line One place to lock in: career, mind, body, persona, next to a screenshot of the dark home page with a pixel-art desk scene and the nightly review form." width="100%">
  </a>
</p>

<h1 align="center">ONE</h1>

<p align="center">
  <b>One place to lock in: career, mind, body, persona.</b><br>
  <a href="https://one-seven-rouge.vercel.app"><b>Open ONE →</b></a> ·
  <a href="#run-locally">Run locally</a> ·
  <a href="#how-it-works">How it works</a> ·
  <a href="#limits">Limits</a>
</p>

<p align="center">
  <img alt="React + Vite PWA" src="https://img.shields.io/badge/PWA-React_+_Vite-f5a524?style=flat-square&labelColor=000000">
  <img alt="Local-first" src="https://img.shields.io/badge/local--first-Dexie_+_Supabase-f5a524?style=flat-square&labelColor=000000">
  <img alt="Desktop: Tauri 2" src="https://img.shields.io/badge/desktop-Tauri_2-f5a524?style=flat-square&labelColor=000000">
  <a href="LICENSE"><img alt="GPL-3.0" src="https://img.shields.io/badge/license-GPL--3.0-8a8f98?style=flat-square"></a>
</p>

<!-- product-summary:start -->
ONE is a distraction-free, local-first app for career, mind, body and persona: **5** installable apps on one origin (ONE, Career, Mind, Body, Persona) that share one set of data. There is no AI inside the app, no feeds, no infinite scroll and no badges; the only nudges are a few reminders you can switch off and the Google Calendar reminder for the 11:30 PM review. It runs in local mode with no keys, and syncs to Supabase when you add one.
<!-- product-summary:end -->

![ONE: the dark home page with a pixel-art desk scene, the profile card with day, level and streak counters, and the nightly review form.](docs/readme/screenshot-main.webp)

## What it does

| Feature | What you get |
| --- | --- |
| **Five apps, one origin** | ONE, Career, Mind, Body and Persona install as separate PWAs, each opening to its own section, with shared data and login and an offline shell. |
| **Career** | A learning path with weekly units and stages, a library and a daily block structure with timers. |
| **Body** | Workout logging per exercise and set, with a history and a suggested session. |
| **Persona** | Speaking drills with a daily target, a delivery checklist and recorded baselines. |
| **Mind** | Includes Bobby, the chess coach (Stockfish + Pyodide), in an isolated iframe on `/mind/chess` only. |
| **Integrations** | One Vercel function for GitHub, LeetCode, Chess.com, YouTube, Google Calendar, Buffer, news and public stats. |
| **Claude connector** | Claude can read and edit everything live through the ONE connector (`/api/mcp`); the app itself never calls an LLM. Notifications via Web Push. |
| **Sync hub** | Repos (`.one/project.json`) → ONE → portfolio and GitHub README, with public `/api/public/profile` and `/api/public/projects`. |
| **Desktop** | A Tauri wrapper adds direct Obsidian writes, a focus nudge, a tray icon and `Ctrl+Alt+O`. |

## Screens

<table>
  <tr>
    <td width="50%"><img src="docs/readme/screenshot-career.webp" alt="Career: a weekly learning path with diagnostic tasks, an LLM lane and a daily structure of timed blocks."></td>
    <td width="50%"><img src="docs/readme/screenshot-body.webp" alt="Body: a workout log with sets for leg press, bench press and seated cable row, and an empty history panel."></td>
  </tr>
  <tr>
    <td width="50%"><img src="docs/readme/screenshot-persona.webp" alt="Persona: a two-minute speaking drill, a delivery checklist and a baseline recorder."></td>
    <td width="50%" align="center"><img src="docs/readme/screenshot-mobile.webp" width="300" alt="ONE on a phone: the pixel-art desk scene above the profile card."></td>
  </tr>
</table>

## Run locally

Needs Node.js 20 or newer (`.nvmrc`) and pnpm 10. Works in Windows PowerShell or Git Bash.

```bash
git clone https://github.com/dhrma-tech/ONE.git
cd ONE
pnpm install
pnpm dev
```

Then open http://localhost:5173. This is local mode: no keys needed.

- `pnpm local` serves a production build with the API at http://localhost:4173; install the PWAs from there.
- `pnpm build:chess` once builds the chess app (downloads Pyodide and Stockfish assets).
- For sync, copy `.env.example` (repo root) to `apps/web/.env.local` (gitignored). Every variable is documented there and in `docs/DEPLOY.md` §7. Leave `VITE_SUPABASE_URL` empty for local mode. `VITE_*` values reach the browser; nothing else does.

<details>
<summary>All commands</summary>

| Command | What it does |
| --- | --- |
| `pnpm dev` | Vite dev server with the API routes mounted (`/api/*`) |
| `pnpm check` | Typecheck + lint + unit tests + build (run before every commit) |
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

</details>

## How it works

Data lives in IndexedDB first (Dexie) and syncs to Supabase Postgres with row-level security; without Supabase the app runs in local mode. One Vercel function in [`apps/web/api`](apps/web/api) handles integrations, the Claude connector and the public profile endpoints. The SQL migrations in [`supabase`](supabase) are generated from [`apps/web/src/data/schema.ts`](apps/web/src/data/schema.ts).

| Layer | Tech |
| --- | --- |
| Web / PWA | React 18, Vite, React Router, vite-plugin-pwa (Workbox) |
| Data | Dexie (IndexedDB), Supabase Postgres with RLS, PGlite for migration checks |
| Server | One Vercel function: integrations, MCP connector, Web Push |
| Desktop | Tauri 2 (Rust, `apps/desktop/src-tauri/src`) |
| Chess | Bobby (Stockfish + Pyodide), `packages/chess`, built to `/chess-app/` |
| Tests | Vitest, Testing Library, Playwright + axe |

```text
apps/web        React app, API function (api/ + server/), service worker, e2e
apps/desktop    Tauri 2 wrapper (Rust: src-tauri/src)
packages/chess  Bobby chess app (GPL-3.0), built to /chess-app/
supabase        SQL migrations (generated from apps/web/src/data/schema.ts)
scripts         db check/gen, Notion import, library packs
docs            brief, plan, progress, decisions, deploy, testing, schema, user guide
```

Docs: user guide `docs/USER-GUIDE.md` · deploy `docs/DEPLOY.md` · testing and install matrix `docs/TESTING.md` · schema `docs/SCHEMA.md` · decisions `docs/DECISIONS.md` · progress `docs/PROGRESS.md` · sync `docs/SYNC.md` · portfolio database `docs/PORTFOLIO-DB.md` · security `SECURITY.md`. Claude connector setup: `docs/DEPLOY.md` §6a-6b.

## Deploy

Supabase (free) + Vercel (Hobby, root directory `apps/web`). Step by step, including auth settings, Google OAuth and the cron: [`docs/DEPLOY.md`](docs/DEPLOY.md).

**Install the apps**

- **Five PWAs (Chrome or Edge on Windows):** open the deployed URL, then the install icon in the address bar. Repeat on `/career/`, `/mind/`, `/body/`, `/persona/`. Each opens to its own section; data and login are shared.
- **iPhone:** Safari, each URL, Share, Add to Home Screen. Each home-screen app has its own storage on iOS, so sign in once per app with the email code. Details: `docs/TESTING.md`.
- **Desktop (Windows):** GitHub Actions, *Desktop* workflow, artifact `one-desktop-windows`, run the `.msi`. Set the repo variable `ONE_URL` first so it opens your deployed ONE. Details: `docs/DEPLOY.md` §6.

## Limits

- ONE is built for one person. The live deployment asks for a magic-link sign-in, so to try it, run it locally in local mode.
- The chess app is not part of `pnpm dev`; until you run `pnpm build:chess`, Mind shows "Chess app not built".
- The desktop app needs Rust and VS Build Tools to build locally; otherwise CI builds it.
- On iPhone each home-screen app keeps its own storage, so you sign in once per app.

## Credits

- Bobby, the chess app in `packages/chess` (GPL-3.0). Third-party notices in [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md).

Built by **Dharmaraj Aparadh** ([@dhrma-tech](https://github.com/dhrma-tech)).

## License

GPL-3.0-only (includes Bobby). See [LICENSE](LICENSE) and [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md).
