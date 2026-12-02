# ONE User Guide

Daily reference for using ONE in local mode or synced with Supabase.

## Daily rhythm

1. **Morning / daytime:** Check **Home > Today** for the One Thing, habits, path items, due note reviews, and contact follow-ups.
2. **Focus blocks:** Press `f` (or use the Focus card) to start a timer. Block 1 (>= 90 min Python/study, no AI) counts toward the Career daily done rule.
3. **Late-night review (23:30 IST):** Open the Nightly Review on Home (between 00:00 and 04:00 IST it still targets the previous day). Auto-filled metrics stay editable before submit. Submitting saves the day, awards XP, updates the contribution grid, and mirrors to Obsidian if configured.
4. **Sunday weekly review:** Open `/review/week` to inspect the 9-point weekly check, grade (`A`-`F`), reward status, wins, fails, and next week's priorities.

## Sections

- **Career (`/career`):** Path (lanes, stages, gates), Library (queue/done/inbox, distraction-free player with `n` for timestamped notes), Practice (LeetCode + problem log), Build (projects, GitHub grid, ideas, hackathons), News (capped at 10 items/day, no refills), Reading (takeaway required), Notes (3/7/30/90 spaced review), College (semesters, units, PYQ tags, 4-day exam milestone blocks, DBATU-style SGPA/CGPA).
- **Mind (`/mind`):** Chess (isolated `/chess-app/` iframe with Stockfish + Chess.com stats), Meditate (5/10/20 min presets, 4-4-6 breath guide, bell), Focus (phone-free timer + stuck ladder), Memory (SM-2 flashcards, max 5 new/day), Reading shelf, and optional locked modules under Settings > Modules.
- **Body (`/body`):** Workout (A/B rotation, pre-fill from last session, progression hints, PR detection), Schedule, Weigh-in, Diet, Water, Progress (measurements and private compressed photos).
- **Persona (`/persona`):** Speak (2-min prompts with Opus/WebM or iOS MP4/AAC recording), Daily counters, Connections (sent/accepted/talked + follow-ups), Compose (LinkedIn/X drafts + Buffer queue or fallback intents), Ideas, X Follows, Market Intel, Presence.

## Shortcuts and command palette

- `Ctrl+K` / `Cmd+K`: Open the command palette. Supports quick logs (`water 500`, `water 1.5 l`, `weight 52.4`, `protein 30g`, `kcal 2400`, `focus 25`, `meditate 10`, `english 15`), `add task <title> #career|#mind|#body|#persona`, `one thing <title>`, `note <text>`, `theme`, and `review`.
- `g` then `h` / `c` / `m` / `b` / `p` / `s`: Jump to Home, Career, Mind, Body, Persona, or Settings.
- `d`: Toggle dark / light theme.
- `f`: Start focus timer.
- `n`: Quick note prompt.
- `?`: Open shortcuts help sheet.

## Backups and offline mode

- **Offline:** The service worker caches the shell and static assets; edits write to IndexedDB first and queue in the outbox until back online.
- **JSON export/import:** Available under Settings for full backup or merge restore.
- **Obsidian mirror:** Available in the desktop app (no permission prompts) and on desktop browsers with File System Access (Chrome/Edge); writes Markdown files under `ONE/` (Journal, Weekly, Career/Notes, Career/Reading, Mind/Books, Persona/Posts). Hidden on iOS Safari where directory handles are unsupported.

## Signing in

- One email carries a link and a code. Click the link in the same browser, or type the code. Desktop app and iPhone home-screen apps: always type the code (the link opens a different browser).

## Desktop app (Windows)

- `Ctrl+Alt+O` opens ONE from anywhere. Closing the window keeps it in the tray; Quit is in the tray menu.
- **Focus nudge:** while a focus block runs, a blocklisted window in front (Instagram, YouTube, Reddit, Netflix, Facebook, X by default) brings ONE back with a full-screen overlay. "Close it" sends you back; "I need it" unlocks after 10 seconds and buys 5 minutes. Edit the list in Settings > Desktop. It reads window titles only and never touches your network.
- Links to other sites open in your default browser.

## Claude

- Claude (claude.ai, the phone app, Claude Desktop, Claude Code) can read and change everything in ONE through the ONE connector: "what's left today?", "log 500 ml water", "move my gym to Thursday", "delete that note". Changes show up in ONE within seconds and land in Obsidian.
- Setup: Settings › Claude.

## Notifications

- Claude can ping you ("one_notify"). ONE also reminds you at review time, before gym, and when follow-ups are due. Each once a day at most; switch any off in Settings › Notifications.
- Turn push on per device in Settings › Notifications. iPhone: from the Home Screen app.
