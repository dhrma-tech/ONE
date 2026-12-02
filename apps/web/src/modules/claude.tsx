// Settings › Claude: how to connect Claude (claude.ai, mobile, Desktop, Claude Code) to ONE's connector.
import { useEffect, useState } from "react";
import { api } from "@/lib/api";
import { useObsidian } from "@/modules/obsidian";
import { Button, Card, Chip, toast } from "@/ui";

const copy = (text: string, what: string) =>
  void navigator.clipboard
    .writeText(text)
    .then(() => toast.ok(`${what} copied.`))
    .catch(() => toast.err("Copy failed."));

function CopyLine({ label, value }: { label: string; value: string }) {
  return (
    <div className="stack tight">
      <span className="micro">{label}</span>
      <div className="row">
        <code className="num break grow small">{value}</code>
        <Button size="sm" variant="ghost" onClick={() => copy(value, label)}>
          Copy
        </Button>
      </div>
    </div>
  );
}

const TOOLS: [string, string][] = [
  ["one_today", "today's tasks and summary"],
  ["one_query", "read any table"],
  ["one_create / one_update / one_delete", "change anything"],
  ["one_obsidian", "the vault files"],
  ["one_notify", "ping your devices"],
  ["one_schema", "what each table holds"],
];

export function ClaudeSettings() {
  const [cfg, setCfg] = useState<{ mcp?: boolean; supabase?: boolean; owner?: boolean } | null>(null);
  const o = useObsidian();
  useEffect(() => {
    void api
      .get<{ mcp?: boolean; supabase?: boolean; owner?: boolean }>("/api/config")
      .then(setCfg)
      .catch(() => setCfg({}));
  }, []);
  const url = `${location.origin}/api/mcp`;
  const local = /^(localhost|127\.0\.0\.1)$/.test(location.hostname);
  const ready = !!(cfg?.mcp && cfg.supabase && cfg.owner);

  return (
    <div className="bento">
      <Card
        className="span-7"
        title="ONE connector"
        right={<Chip tone={ready ? "ok" : undefined}>{ready ? "Ready" : cfg ? "Not set up" : "…"}</Chip>}
      >
        <div className="stack">
          <CopyLine label="Connector URL" value={url} />
          <CopyLine label="Header name" value="x-api-key" />
          {local ? (
            <p className="notice small">claude.ai reaches ONE only on the deployed URL, not localhost.</p>
          ) : null}
          {cfg && !ready ? (
            <p className="xs muted">
              Missing on the server:{" "}
              {[!cfg.supabase && "Supabase", !cfg.owner && "ONE_OWNER_USER_ID", !cfg.mcp && "ONE_MCP_TOKEN"]
                .filter(Boolean)
                .join(", ")}
              .
            </p>
          ) : null}
        </div>
      </Card>

      <Card className="span-5" title="Tools Claude gets">
        <ul className="stack small">
          {TOOLS.map(([n, d]) => (
            <li key={n}>
              <code className="num xs">{n}</code> <span className="muted">{d}</span>
            </li>
          ))}
        </ul>
      </Card>

      <Card className="span-6" title="claude.ai, mobile, Desktop">
        <ol className="stack small">
          <li>claude.ai → Settings → Connectors → Add custom connector.</li>
          <li>Name ONE, paste the connector URL.</li>
          <li>Authentication: No sign in. Request headers: x-api-key = your ONE_MCP_TOKEN.</li>
          <li>The mobile apps and Claude Desktop use the same connector.</li>
        </ol>
      </Card>

      <Card className="span-6" title="Claude Code">
        <div className="stack">
          <CopyLine
            label="Add the connector"
            value={`claude mcp add --transport http one ${url} --header "x-api-key: $ONE_MCP_TOKEN"`}
          />
          {o.folder ? <CopyLine label="Give it the vault folder too" value={`claude --add-dir "${o.folder}"`} /> : null}
        </div>
      </Card>
    </div>
  );
}
