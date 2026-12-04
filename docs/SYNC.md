# Sync hub

ONE is the hub between the repos, the portfolio (dhrma-tech/DHARMA) and the GitHub profile README.
Every field has exactly one owner; everything else only renders it.

| Data | Owner (edit here) | Rendered in |
|---|---|---|
| Project facts: slug, name, one-liner, description, stack, category, public status, live URL, screenshot, featured, order, dates, facts | `.one/project.json` in the repo (once the sync has seen it, `source = manifest`) | Build board, portfolio, README |
| Board status, progress, private notes, board order, "show on portfolio" | ONE (Build board or Claude) | Build board; progress is public |
| Repo link, stars, last push, commits 7/30 days | GitHub (sync) | Build board, portfolio |
| Profile (public fields), experience, education, certifications | ONE (Settings › Profile or Claude) | Portfolio, README |

Rows that came from the seed (`source = seed`) or were typed in ONE (`manual`) stay fully editable in ONE until a manifest for the same slug or repo appears. From then on the repo wins; ONE shows the fields read-only with an "Edit in repo" link, and the connector refuses those edits with the file's URL.

## Flow

```
repo push (.one/project.json)        Sync now · daily cron (06:00 IST) · Claude one_sync · x-sync-secret
                    \                 /
                POST /api/sync/github  (one function, 2-minute lock, logged in sync_runs)
                    │  GitHub: GraphQL with GITHUB_TOKEN (1 request), else public REST
                    │  upsert projects (by slug, then repo, then name) + repo_stats; only changed fields
                    ├─► POST <portfolio>/api/revalidate   {tags: [projects, profile, stats]}
                    └─► POST repos/dhrma-tech/dhrma-tech/dispatches   {event_type: one-sync}
```

Side steps run when something changed, or always for a person or Claude (so profile edits go out with "Sync now"). A failed side step makes the run `partial`, never failed. Two syncs in a row: the second writes no project or stats rows.

## Public API (read-only, CORS = `PORTFOLIO_ORIGIN`, cached 5 min + 1 day stale)

- `GET /api/public/profile` → `{v: 1, updated_at, profile, experience[], education[], certifications[]}`
- `GET /api/public/projects` → `{v: 1, updated_at, projects[]}`; each project has `stats: {stars, last_push, commits_30d}` only when its repo is public
- `GET /api/public-stats` (unchanged)

Only rows with `is_public = true`, explicit field lists. Never: notes, board status, order, source, hash, lock-in date, timezone, photo, tagline, target title.

## Manifest template

Schema: [`docs/project-manifest.schema.json`](project-manifest.schema.json) (generated from `apps/web/src/domain/manifest.ts` by `pnpm manifest:schema`; a test fails if it drifts).

```json
{
  "$schema": "https://raw.githubusercontent.com/dhrma-tech/ONE/main/docs/project-manifest.schema.json",
  "version": 1,
  "slug": "my-project",
  "name": "My Project",
  "one_liner": "What it does, in one line",
  "description": "Optional short paragraph.",
  "stack": ["TypeScript", "React"],
  "category": "Web",
  "status": "In progress",
  "live_url": "https://my-project.vercel.app",
  "screenshot_url": "https://dharma-phi.vercel.app/projects/my-project/cover.jpg",
  "featured": false,
  "order": 7,
  "dates": "Dec 2026 – Present",
  "facts": ["One proof point with a number"]
}
```

Rules: `category` is AI, Web, Hardware, Tool or Other; `status` is In progress, Shipped or Archived; URLs are https; at most 6 facts; unknown keys are rejected. `slug` must match the portfolio's `content/projects/<slug>.mdx`. An invalid manifest is reported in the run log (Settings › Sync) and the repo's stats still update.

Line for each repo's CLAUDE.md:

> When a feature ships or the project status, stack, live URL or screenshot changes, update `.one/project.json` in the same commit.

## Running it

- **Sync now:** Settings › Sync.
- **Claude:** `one_sync` through the ONE connector.
- **Scripts / Actions:** `curl -X POST "$ONE_URL/api/sync/github" -H "x-sync-secret: $SYNC_SECRET"`.
- **Daily:** the existing `/api/cron/daily` runs it (no extra cron entry).

## Seed

`pnpm seed:web --out seed.sql` builds the public profile, projects, experience, education and certifications from `E:\CODEBASE\DHARMA\docs\content-update.json` plus the portfolio's mdx frontmatter, and writes idempotent SQL (run it in the Supabase SQL editor). `--dry-run` prints counts. It matches existing projects by slug or name, never changes status, progress, notes or order, never touches manifest rows, and inserts experience, education and certifications only once (ONE owns them afterwards).
