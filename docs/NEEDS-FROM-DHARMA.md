# Needs from Dharma

Only what truly needs you. Everything works without it in local mode. Step-by-step for every item: `docs/DEPLOY.md`. Secrets go in Vercel env vars (and `apps/web/.env.local` for dev), never in git. Tick items when done.

## Accounts and keys (DEPLOY.md §1-5)
- [ ] **Supabase project** (free): run the 3 migrations in the SQL Editor, copy URL + anon key + service role key, edit the Magic Link email template to include the code (`{{ .Token }}`), set Site URL + redirect URLs, first login, then copy your user id into `ONE_OWNER_USER_ID` and turn off sign-ups.
- [ ] **Vercel project** (Hobby): import the repo, Root Directory `apps/web`, add the env vars, deploy.
- [ ] Two random secrets: `TOKEN_ENCRYPTION_KEY`, `CRON_SECRET` (command in DEPLOY.md §2).
- [ ] **GitHub token**: fine-grained, read-only, public repos → `GITHUB_TOKEN`.
- [ ] **Google Calendar**: Cloud project, Calendar API, consent screen **published "In production"**, OAuth web client with both redirect URIs → `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, `GOOGLE_REDIRECT_URI`. Connect it from Chrome/Edge, not the desktop app.
- [ ] **YouTube Data API key** (optional; no durations without it) → `YOUTUBE_API_KEY`.
- [ ] **Buffer**: connect X + LinkedIn, personal API key → `BUFFER_ACCESS_TOKEN`.
- [ ] **Chess.com contact** for the polite User-Agent (an email or URL you're fine with Chess.com seeing) → `CHESSCOM_USER_AGENT_CONTACT`.

## Claude connector + notifications (DEPLOY.md §6a, §6b)
- [ ] `ONE_MCP_TOKEN` in Vercel (command in §6a), then add the ONE connector in claude.ai (No sign in + header `x-api-key`). Claude Code: set `ONE_URL` and `ONE_MCP_TOKEN` in your shell.
- [ ] VAPID keys in Vercel (`pnpm --filter @one/web exec web-push generate-vapid-keys`), then Settings › Notifications › Turn on, on each device.
- [ ] Paste the pg_cron SQL from §6b into Supabase (your URL + CRON_SECRET) so reminders run every 15 minutes.

## Desktop app (DEPLOY.md §6)
- [ ] GitHub repo variable `ONE_URL` = your Vercel URL, then run the *Desktop* workflow and install the `.msi` from its artifact.

## Usernames and choices (enter in Settings, no code change)
- [ ] Chess.com username, LeetCode username
- [ ] Lock-in start date (default: the first day you open ONE)
- [ ] Apple Music playlist/album link for the music corner
- [ ] Water target (left blank on purpose; set it with your doctor's advice)
- [ ] Meal template calories/protein: prefilled with **estimates** marked "est."; correct them once.
- [ ] Target title: "AI Engineer" or "AI/ML Engineer" (tagline is editable)
- [ ] Desktop blocklist (Settings › Desktop): defaults are instagram, youtube, reddit, netflix, facebook, x.com. Remove youtube if you watch lectures in the browser.

## Decisions
- [ ] **Licence:** ONE is GPL-3.0 because it includes BOBBY. Keep GPL-3.0, or relicense BOBBY (you own it) and make ONE MIT? Default: GPL-3.0.
- [ ] **DBATU grade table:** the default grade-point table is editable in College › Marks. Verify it against your current DBATU rules.

## Sync hub (Phase 19; docs/SYNC.md, DEPLOY.md §8a)
Already live without these: daily sync of public repos via GitHub's REST API, Settings › Sync, public profile/projects API.
- [ ] `GITHUB_TOKEN` in ONE's Vercel env: fine-grained PAT, your repos, read-only (Metadata + Contents). Faster sync (1 request) and private repos (kept private). Also fixes the GitHub card on the Build tab.
- [ ] `REVALIDATE_SECRET` in ONE's Vercel env = the portfolio's value, and `PORTFOLIO_ORIGIN` = `https://dharma-phi.vercel.app`. Then the portfolio refreshes right after a sync.
- [ ] `GITHUB_DISPATCH_TOKEN`: fine-grained PAT, only `dhrma-tech/dhrma-tech`, Contents read & write. Until the profile repo exists the log says `not_found` (harmless).
- [ ] `SYNC_SECRET` (32+ chars) only if a script or GitHub Action should trigger the sync.
- [ ] `PORTFOLIO_DATABASE_URL` for the portfolio: copy the line from `E:CODEBASEONE.env.portfolio.local` into the portfolio's Vercel env, then delete that file (docs/PORTFOLIO-DB.md).
- [ ] Run the portfolio session prompt (Prompt 5) so the portfolio reads ONE.
- [ ] Add `.one/project.json` to your other repos (Prompt 6). Until then their facts come from the seed and stay editable in ONE.
- [ ] After 7 days of the portfolio on ONE (views, Now, Ask, contact all working): delete the paused `dharma-portfolio` Supabase project yourself.

### Seed values to confirm (seeded as written)
- None open. The four CONFIRM items in content-update.json were confirmed by you on 2026-12-03 (Gladiator ended Nov 2026, Class X 94.6%, Crabwalk lead from Oct 2026, display name). CounselPro's stack (CONFIRM in the JSON) was taken from the portfolio's mdx and matches the repo's package.json (Next.js 16, React 19, TypeScript, Tailwind CSS v4, Supabase, Zustand, Zod).
- Crabwalk's live link is hidden on purpose ("hide the live link until public"). Add it in its manifest when it's public.

## Portfolio (DEPLOY.md §8)
- [ ] Review and merge **dhrma-tech/DHARMA** branch `feat/live-from-one`. Set `NEXT_PUBLIC_ONE_URL` in the portfolio's Vercel env and `PORTFOLIO_ORIGIN` in ONE's. Switch on the stats you want public in ONE › Settings › Public stats (all off by default).

## Data
- [ ] **Notion export**: export these 4 pages as **Markdown & CSV, include subpages** into `scripts/import/notion/input/` (gitignored): LinkedIn Outreach Tracker, X Follow List, Website Ideas, Hackathon List. Then `pnpm import:notion --dry-run`, then without `--dry-run` (needs the Supabase env vars).

## Manual tests only you can do (TESTING.md)
- [ ] Windows Chrome + Edge: install the 5 PWAs, fill the install matrix.
- [ ] iPhone 13: Add to Home Screen for the 5 URLs; sign in per app with the email code.
- [ ] Desktop app: the 7 checks in TESTING.md › Desktop app (tray, shortcut, vault, focus nudge, links, Apple Music).
- [ ] Apple Music widget sign-in inside installed PWAs and the desktop app.
- [ ] Microphone recording on iPhone Safari (PERSONA › Speak).
