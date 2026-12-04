// CAREER › Build › Projects: the board (ONE-owned status) plus public facts (manifest-owned once a repo has
// .one/project.json). Owner rules come from domain/projectOwner.ts, the same function the connector uses.
import { useState } from "react";
import { useLiveQuery } from "dexie-react-hooks";
import { db } from "@/data/db";
import { repo } from "@/data/repo";
import type { Rows } from "@/data/types.gen";
import { relTime } from "@/lib/dates";
import {
  CATEGORY_OPTIONS,
  ONE_FIELDS,
  PUBLIC_STATUS_OPTIONS,
  blockedChanges,
  manifestEditUrl,
  repoFullName,
} from "@/domain/projectOwner";
import { Button, Card, Chip, IconButton, Input, Modal, ProgressBar, Select, Switch, Textarea, toast } from "@/ui";

const COLS = [
  { id: "idea", label: "Idea" },
  { id: "building", label: "Building" },
  { id: "shipped", label: "Shipped" },
  { id: "paused", label: "Paused" },
];

type Project = Rows["projects"];
type Draft = Partial<Project>;

const lines = (s: string) =>
  s
    .split("\n")
    .map((x) => x.trim())
    .filter(Boolean);
const csv = (s: string) =>
  s
    .split(",")
    .map((x) => x.trim())
    .filter(Boolean);

function statsFor(p: Project, stats: Rows["repo_stats"][] | undefined) {
  const full = repoFullName(p.repo)?.toLowerCase();
  return full ? stats?.find((s) => s.repo.toLowerCase() === full) : undefined;
}

function ProjectCard({
  p,
  stats,
  onEdit,
  onMove,
}: {
  p: Project;
  stats?: Rows["repo_stats"];
  onEdit: () => void;
  onMove: (dir: -1 | 1) => void;
}) {
  return (
    <div className="card pad-sm accent-edge stack" style={{ gap: 6 }}>
      <div className="row between">
        <button type="button" className="small" style={{ textAlign: "left" }} onClick={onEdit}>
          {p.name}
        </button>
        <span className="row" style={{ gap: 0 }}>
          <IconButton
            icon="arrowLeft"
            size="sm"
            label={`Move ${p.name} left`}
            onClick={() => onMove(-1)}
            disabled={p.status === "idea"}
          />
          <IconButton
            icon="arrow"
            size="sm"
            label={`Move ${p.name} right`}
            onClick={() => onMove(1)}
            disabled={p.status === "paused"}
          />
        </span>
      </div>
      {p.one_liner ? <p className="xs muted text">{p.one_liner}</p> : null}
      {p.stack?.length ? (
        <div className="row wrap" style={{ gap: 4 }}>
          {p.stack.slice(0, 4).map((s) => (
            <Chip key={s}>{s}</Chip>
          ))}
          {p.stack.length > 4 ? <Chip>+{p.stack.length - 4}</Chip> : null}
        </div>
      ) : null}
      <div className="row wrap" style={{ gap: 4 }}>
        {p.is_public ? (
          <Chip tone="ok" dot>
            public
          </Chip>
        ) : null}
        {p.featured ? <Chip>featured</Chip> : null}
        {p.source === "manifest" ? <Chip title="Facts come from .one/project.json">manifest</Chip> : null}
      </div>
      {p.progress > 0 || p.status === "building" ? (
        <div className="stack" style={{ gap: 2 }}>
          <ProgressBar value={(p.progress ?? 0) / 100} label={`${p.name} progress`} />
          <span className="micro">{p.progress ?? 0}%</span>
        </div>
      ) : null}
      <div className="row wrap xs" style={{ gap: 8 }}>
        {stats ? (
          <span className="muted">
            ★ {stats.stars}
            {stats.last_push ? ` · pushed ${relTime(stats.last_push)}` : ""}
          </span>
        ) : null}
        {p.live_url ? (
          <a className="accent" href={p.live_url} target="_blank" rel="noreferrer">
            live ↗
          </a>
        ) : null}
        {p.repo ? (
          <a className="accent" href={p.repo} target="_blank" rel="noreferrer">
            repo ↗
          </a>
        ) : null}
      </div>
    </div>
  );
}

function EditProject({
  draft,
  setDraft,
  original,
  count,
  onDone,
}: {
  draft: Draft;
  setDraft: (d: Draft) => void;
  original?: Project;
  count: number;
  onDone: () => void;
}) {
  const fromRepo = original?.source === "manifest";
  const editUrl = manifestEditUrl(original?.repo);
  const set = (patch: Draft) => setDraft({ ...draft, ...patch });
  const ro = fromRepo ? { disabled: true, hint: "From .one/project.json" } : {};

  const save = async () => {
    if (!draft.name?.trim()) return toast.err("Name first. Even robots need one.");
    const progress = Math.max(0, Math.min(100, Math.round(Number(draft.progress ?? 0)) || 0));
    if (!original) {
      await repo.insert("projects", {
        ...draft,
        progress,
        slug: draft.slug?.trim() || null,
        source: "manual",
        order_no: count + 1,
      });
      return onDone();
    }
    // Manifest rows: only ONE-owned fields leave this dialog.
    const patch: Record<string, unknown> = fromRepo
      ? Object.fromEntries(ONE_FIELDS.map((k) => [k, draft[k]]))
      : { ...draft, slug: draft.slug?.trim() || null };
    patch.progress = progress;
    for (const k of ["id", "created_at", "updated_at", "synced_at", "deleted_at", "user_id"]) delete patch[k];
    const blocked = blockedChanges(original as unknown as Record<string, unknown>, patch);
    if (blocked.length) return toast.err(`Edit ${blocked.join(", ")} in the repo's .one/project.json.`);
    await repo.patch("projects", original.id, patch as Draft);
    onDone();
  };

  return (
    <form
      className="stack"
      onSubmit={(e) => {
        e.preventDefault();
        void save();
      }}
    >
      {fromRepo ? (
        <div className="row between wrap card pad-sm">
          <span className="xs">Public facts come from the repo. Status, progress, notes and visibility live here.</span>
          {editUrl ? (
            <a className="btn sm" href={editUrl} target="_blank" rel="noreferrer">
              Edit in repo ↗
            </a>
          ) : null}
        </div>
      ) : null}
      <div className="cols-2">
        <Input label="Name" value={draft.name ?? ""} onChange={(e) => set({ name: e.target.value })} {...ro} />
        <Input
          label="Slug"
          value={draft.slug ?? ""}
          onChange={(e) => set({ slug: e.target.value.toLowerCase().replace(/[^a-z0-9-]/g, "-") })}
          {...ro}
        />
      </div>
      <Input
        label="One-liner"
        value={draft.one_liner ?? ""}
        onChange={(e) => set({ one_liner: e.target.value })}
        maxLength={140}
        {...ro}
      />
      <Textarea
        label="Description"
        value={draft.description ?? ""}
        onChange={(e) => set({ description: e.target.value })}
        {...ro}
      />
      <Input
        label="Stack (comma separated)"
        value={(draft.stack ?? []).join(", ")}
        onChange={(e) => set({ stack: csv(e.target.value) })}
        {...ro}
      />
      <div className="cols-2">
        <Select
          label="Category"
          value={draft.category ?? ""}
          onChange={(e) => set({ category: e.target.value || null })}
          options={[{ value: "", label: "None" }, ...CATEGORY_OPTIONS.map((c) => ({ value: c, label: c }))]}
          disabled={fromRepo}
        />
        <Select
          label="Public status"
          value={draft.public_status ?? ""}
          onChange={(e) => set({ public_status: e.target.value || null })}
          options={[{ value: "", label: "None" }, ...PUBLIC_STATUS_OPTIONS.map((c) => ({ value: c, label: c }))]}
          disabled={fromRepo}
        />
      </div>
      <div className="cols-2">
        <Input
          label="Live URL"
          type="url"
          value={draft.live_url ?? ""}
          onChange={(e) => set({ live_url: e.target.value || null })}
          {...ro}
        />
        <Input
          label="Repo URL"
          type="url"
          value={draft.repo ?? ""}
          onChange={(e) => set({ repo: e.target.value || null })}
          {...ro}
        />
      </div>
      <Input
        label="Screenshot URL"
        type="url"
        value={draft.screenshot_url ?? ""}
        onChange={(e) => set({ screenshot_url: e.target.value || null })}
        {...ro}
      />
      <Textarea
        label="Facts (one per line, max 6)"
        value={(draft.facts ?? []).join("\n")}
        onChange={(e) => set({ facts: lines(e.target.value).slice(0, 6) })}
        {...ro}
      />
      <div className="cols-2">
        <Input
          label="Dates"
          value={draft.dates ?? ""}
          onChange={(e) => set({ dates: e.target.value || null })}
          {...ro}
        />
        <Input
          label="Featured order"
          type="number"
          min={1}
          max={99}
          value={draft.featured_order ?? ""}
          onChange={(e) => set({ featured_order: e.target.value ? Number(e.target.value) : null })}
          {...ro}
        />
      </div>
      <Switch
        checked={!!draft.featured}
        onChange={(v) => set({ featured: v })}
        label="Featured on the portfolio"
        disabled={fromRepo}
      />
      <hr className="dash" />
      <div className="cols-2">
        <Select
          label="Board status"
          value={draft.status ?? "idea"}
          onChange={(e) => set({ status: e.target.value })}
          options={COLS.map((c) => ({ value: c.id, label: c.label }))}
        />
        <Input
          label="Progress (%)"
          type="number"
          min={0}
          max={100}
          value={draft.progress ?? 0}
          onChange={(e) => set({ progress: Number(e.target.value) })}
        />
      </div>
      <Textarea label="Notes (private)" value={draft.notes ?? ""} onChange={(e) => set({ notes: e.target.value })} />
      <Switch checked={!!draft.is_public} onChange={(v) => set({ is_public: v })} label="Show on the portfolio" />
      <div className="row">
        <Button type="submit" variant="primary">
          Save
        </Button>
        {original ? (
          <Button
            variant="danger"
            onClick={async () => {
              await repo.remove("projects", original.id);
              onDone();
            }}
          >
            Delete
          </Button>
        ) : null}
      </div>
    </form>
  );
}

export function Projects() {
  const rows = useLiveQuery(
    async () => (await db.t("projects").toArray()).filter((r) => !r.deleted_at).sort((a, b) => a.order_no - b.order_no),
    [],
  );
  const stats = useLiveQuery(async () => (await db.t("repo_stats").toArray()).filter((r) => !r.deleted_at), []);
  const [edit, setEdit] = useState<Draft | null>(null);
  const original = edit?.id ? rows?.find((r) => r.id === edit.id) : undefined;
  const move = (p: Project, dir: -1 | 1) => {
    const i = COLS.findIndex((c) => c.id === p.status);
    const n = COLS[i + dir];
    if (n) void repo.patch("projects", p.id, { status: n.id });
  };
  const building = rows?.find((p) => p.status === "building");
  return (
    <Card
      className="span-12"
      eyebrow={building ? `Build focus: ${building.name}` : "Build board"}
      title="Projects"
      right={
        <Button size="sm" icon="plus" onClick={() => setEdit({ status: "idea", name: "", stack: [], facts: [] })}>
          Project
        </Button>
      }
    >
      <div className="kanban">
        {COLS.map((c) => (
          <div key={c.id} className="stack">
            <span className="micro">
              {c.label} · {(rows ?? []).filter((p) => p.status === c.id).length}
            </span>
            {(rows ?? [])
              .filter((p) => p.status === c.id)
              .map((p) => (
                <ProjectCard
                  key={p.id}
                  p={p}
                  stats={statsFor(p, stats)}
                  onEdit={() => setEdit({ ...p })}
                  onMove={(d) => move(p, d)}
                />
              ))}
          </div>
        ))}
      </div>
      <Modal
        open={!!edit}
        onClose={() => setEdit(null)}
        title={edit?.id ? `Edit ${original?.name ?? "project"}` : "New project"}
        wide
      >
        {edit ? (
          <EditProject
            draft={edit}
            setDraft={setEdit}
            original={original}
            count={rows?.length ?? 0}
            onDone={() => setEdit(null)}
          />
        ) : null}
      </Modal>
    </Card>
  );
}
