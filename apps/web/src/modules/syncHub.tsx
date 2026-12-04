// Settings › Sync: the GitHub sync hub (last run, Sync now, configuration, paged run log, manifest template).
import { useEffect, useState } from "react";
import { useLiveQuery } from "dexie-react-hooks";
import { db } from "@/data/db";
import { LOCAL_MODE } from "@/env";
import { api, ApiError } from "@/lib/api";
import { relTime } from "@/lib/dates";
import { Button, Card, Chip, Empty, Pager, paginate, toast } from "@/ui";

const SCHEMA_URL = "https://github.com/dhrma-tech/ONE/blob/main/docs/project-manifest.schema.json";

export const MANIFEST_TEMPLATE = `{
  "$schema": "https://raw.githubusercontent.com/dhrma-tech/ONE/main/docs/project-manifest.schema.json",
  "version": 1,
  "slug": "my-project",
  "name": "My Project",
  "one_liner": "What it does, in one line",
  "stack": ["TypeScript", "React"],
  "category": "Web",
  "status": "In progress",
  "featured": false,
  "facts": ["One proof point with a number"]
}`;

type Run = {
  id: string;
  triggered_by: string;
  started_at: string;
  finished_at?: string | null;
  status: string;
  source?: string | null;
  repos_seen: number;
  manifests_found: number;
  projects_upserted: number;
  stats_upserted: number;
  revalidate?: string | null;
  dispatch?: string | null;
  errors: { repo?: string; step: string; message: string }[];
};

const tone = (s: string) => (s === "ok" ? "ok" : s === "partial" || s === "running" ? "warn" : "bad");
const sideTone = (s?: string | null) =>
  !s || s === "skipped" || s === "not_configured" ? undefined : s === "ok" || s === "not_found" ? "ok" : "bad";

function RunRow({ r }: { r: Run }) {
  return (
    <li className="stack" style={{ gap: 4, alignItems: "stretch" }}>
      <div className="row wrap" style={{ gap: 6 }}>
        <Chip tone={tone(r.status)} dot>
          {r.status}
        </Chip>
        <span className="xs">{r.triggered_by}</span>
        <span className="xs muted grow">{relTime(r.started_at)}</span>
        <span className="xs mono">
          {r.repos_seen} repos · {r.manifests_found} manifests · {r.projects_upserted} projects · {r.stats_upserted}{" "}
          stats
        </span>
      </div>
      <div className="row wrap" style={{ gap: 6 }}>
        {r.source ? <Chip>{r.source === "rest" ? "public API" : "GraphQL"}</Chip> : null}
        <Chip tone={sideTone(r.revalidate)}>portfolio: {r.revalidate ?? "skipped"}</Chip>
        <Chip tone={sideTone(r.dispatch)}>README: {r.dispatch ?? "skipped"}</Chip>
      </div>
      {r.errors?.length ? (
        <ul className="xs muted" style={{ paddingLeft: 16 }}>
          {r.errors.slice(0, 5).map((e, i) => (
            <li key={i}>
              {e.repo ? <span className="mono">{e.repo}</span> : e.step}: {e.message}
            </li>
          ))}
        </ul>
      ) : null}
    </li>
  );
}

export function SyncSettings() {
  const runs = useLiveQuery(
    async () =>
      ((await db.t("sync_runs").toArray()) as unknown as (Run & { deleted_at: string | null })[])
        .filter((r) => !r.deleted_at)
        .sort((a, b) => (a.started_at < b.started_at ? 1 : -1)),
    [],
  );
  const [cfg, setCfg] = useState<Record<string, boolean> | null>(null);
  const [busy, setBusy] = useState(false);
  const [page, setPage] = useState(0);
  useEffect(() => {
    api
      .get<Record<string, boolean>>("/api/config")
      .then(setCfg)
      .catch(() => setCfg(null));
  }, []);
  const last = runs?.[0];
  const { slice, pages } = paginate(runs ?? [], page, 10);

  const syncNow = async () => {
    setBusy(true);
    try {
      const r = await api.post<{ run: Run }>("/api/sync/github");
      toast[r.run.status === "ok" ? "ok" : "err"](
        `Sync ${r.run.status}: ${r.run.projects_upserted} projects, ${r.run.stats_upserted} stats changed.`,
      );
    } catch (e) {
      const code = e instanceof ApiError ? e.code : String(e);
      toast.err(
        code === "already_running"
          ? "A sync is already running. Patience is a feature."
          : code === "needs_supabase" || code === "api_unavailable"
            ? "Sync needs the deployed ONE with Supabase."
            : `Sync failed: ${code}`,
      );
    } finally {
      setBusy(false);
    }
  };

  const flag = (k: string, label: string, off: string) => (
    <li>
      <Chip tone={cfg?.[k] ? "ok" : undefined} dot>
        {cfg?.[k] ? "on" : "off"}
      </Chip>
      <span className="xs grow">{label}</span>
      {!cfg?.[k] ? <span className="xs muted">{off}</span> : null}
    </li>
  );

  return (
    <div className="bento">
      <Card
        className="span-6"
        title="GitHub sync"
        eyebrow={last ? `Last run ${relTime(last.started_at)}` : "No runs yet"}
        right={
          <Button size="sm" icon="refresh" onClick={() => void syncNow()} disabled={busy || LOCAL_MODE}>
            {busy ? "Syncing…" : "Sync now"}
          </Button>
        }
      >
        <p className="small text">
          Reads every dhrma-tech repo: stats, and the facts in <span className="mono">.one/project.json</span>. Then
          refreshes the portfolio and the GitHub profile README. Runs daily on its own.
        </p>
        {last ? (
          <ul className="list" style={{ marginTop: 8 }}>
            <RunRow r={last} />
          </ul>
        ) : (
          <Empty glyph="↻">Nothing synced yet. Press the button, I'll wait.</Empty>
        )}
        {LOCAL_MODE ? <p className="xs muted">Local mode: sync needs the deployed ONE.</p> : null}
      </Card>
      <Card className="span-6" title="Configuration" eyebrow="Server env vars (Vercel)">
        <ul className="list">
          {flag("github", "GitHub token (private repos, one request)", "public repos via the REST API")}
          {flag("revalidate", "Portfolio refresh (REVALIDATE_SECRET)", "portfolio updates within 5 min")}
          {flag("dispatch", "Profile README dispatch (GITHUB_DISPATCH_TOKEN)", "README not pinged")}
          {flag("sync_secret", "SYNC_SECRET for scripts and Actions", "Sync now and cron still work")}
        </ul>
        {!cfg ? <p className="xs muted">Config unavailable (local preview).</p> : null}
      </Card>
      <Card className="span-12" title="Run log" eyebrow={`${runs?.length ?? 0} runs`}>
        {runs?.length ? (
          <>
            <ul className="list">
              {slice.map((r) => (
                <RunRow key={r.id} r={r} />
              ))}
            </ul>
            <Pager page={page} pages={pages} onPage={setPage} total={runs.length} />
          </>
        ) : (
          <Empty glyph="∅">The log ends here. It also starts here.</Empty>
        )}
      </Card>
      <Card className="span-12" title="Project manifest" eyebrow=".one/project.json in each repo">
        <p className="small text">
          Add this file to a repo and the next sync puts the project on the Build board and the portfolio. Status,
          progress and notes stay in ONE. Schema:{" "}
          <a className="accent" href={SCHEMA_URL} target="_blank" rel="noreferrer">
            project-manifest.schema.json ↗
          </a>
        </p>
        <pre
          className="mono xs card pad-sm"
          style={{ whiteSpace: "pre-wrap", margin: "8px 0", overflowX: "auto" }}
          tabIndex={0}
          aria-label="Manifest template"
        >
          {MANIFEST_TEMPLATE}
        </pre>
        <Button
          size="sm"
          onClick={() =>
            void navigator.clipboard?.writeText(MANIFEST_TEMPLATE).then(
              () => toast.ok("Copied."),
              () => toast.err("Clipboard said no."),
            )
          }
        >
          Copy template
        </Button>
      </Card>
    </div>
  );
}
