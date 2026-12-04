// Settings › Profile: what the portfolio and README show about Dharma (served by /api/public/profile).
// ONE owns these rows; the portfolio only renders them.
import { useState } from "react";
import { useLiveQuery } from "dexie-react-hooks";
import { db } from "@/data/db";
import { repo } from "@/data/repo";
import type { Rows } from "@/data/types.gen";
import { patchProfile, useProfile } from "@/services/settings";
import { Button, Card, Chip, Empty, Input, Modal, Switch, Textarea, toast } from "@/ui";

type ListTable = "experience" | "education" | "certifications";
interface FieldDef {
  key: string;
  label: string;
  kind?: "text" | "date" | "lines" | "url" | "area";
}

const LISTS: Record<ListTable, { title: string; fields: FieldDef[]; head: (r: Record<string, unknown>) => string }> = {
  experience: {
    title: "Experience",
    fields: [
      { key: "org", label: "Organisation" },
      { key: "title", label: "Role" },
      { key: "start_date", label: "Start", kind: "date" },
      { key: "end_date", label: "End (empty = Present)", kind: "date" },
      { key: "bullets", label: "Bullets (one per line)", kind: "lines" },
    ],
    head: (r) => `${r.title} · ${r.org}`,
  },
  education: {
    title: "Education",
    fields: [
      { key: "school", label: "School" },
      { key: "degree", label: "Degree" },
      { key: "start_date", label: "Start", kind: "date" },
      { key: "end_date", label: "End (empty = Present)", kind: "date" },
      { key: "detail", label: "Detail", kind: "area" },
    ],
    head: (r) => `${r.degree ?? ""} · ${r.school}`,
  },
  certifications: {
    title: "Certifications",
    fields: [
      { key: "name", label: "Name" },
      { key: "issuer", label: "Issuer" },
      { key: "issued_on", label: "Issued", kind: "date" },
      { key: "credential_id", label: "Credential id" },
      { key: "url", label: "Verify link", kind: "url" },
    ],
    head: (r) => `${r.name}${r.issuer ? ` · ${r.issuer}` : ""}`,
  },
};

const month = (d: unknown) =>
  typeof d === "string" && d
    ? new Date(`${d}T00:00:00Z`).toLocaleDateString("en-GB", { month: "short", year: "numeric", timeZone: "UTC" })
    : null;

function ListCard({ table }: { table: ListTable }) {
  const def = LISTS[table];
  const rows = useLiveQuery(
    async () =>
      ((await db.t(table).toArray()) as unknown as Record<string, unknown>[])
        .filter((r) => !r.deleted_at)
        .sort((a, b) => Number(a.order_no) - Number(b.order_no)),
    [table],
  );
  const [edit, setEdit] = useState<Record<string, unknown> | null>(null);
  const required = def.fields[0].key;
  const save = async () => {
    if (!edit) return;
    if (!String(edit[required] ?? "").trim()) return toast.err(`${def.fields[0].label} is required.`);
    if (table !== "certifications" && table !== "education" && !String(edit.title ?? "").trim())
      return toast.err("Role is required.");
    const clean = Object.fromEntries(Object.entries(edit).map(([k, v]) => [k, v === "" ? null : v]));
    if (edit.id) await repo.patch(table, String(edit.id), clean as never);
    else await repo.insert(table, { ...clean, order_no: (rows?.length ?? 0) + 1, is_public: true } as never);
    setEdit(null);
  };
  return (
    <Card
      className="span-12"
      title={def.title}
      eyebrow={`${rows?.filter((r) => r.is_public).length ?? 0} public`}
      right={
        <Button size="sm" icon="plus" onClick={() => setEdit({})}>
          Add
        </Button>
      }
    >
      {rows?.length ? (
        <ul className="list">
          {rows.map((r) => {
            const start = month(r.start_date ?? r.issued_on);
            const end = table === "certifications" ? null : r.end_date ? month(r.end_date) : "Present";
            return (
              <li key={String(r.id)}>
                <button type="button" className="small grow" style={{ textAlign: "left" }} onClick={() => setEdit(r)}>
                  {def.head(r)}
                </button>
                {start ? <span className="xs muted">{end ? `${start} – ${end}` : start}</span> : null}
                <Switch
                  checked={!!r.is_public}
                  onChange={(v) => void repo.patch(table, String(r.id), { is_public: v } as never)}
                  label={<span className="sr-only">Public: {def.head(r)}</span>}
                />
              </li>
            );
          })}
        </ul>
      ) : (
        <Empty glyph="∅">Nothing here yet.</Empty>
      )}
      <Modal open={!!edit} onClose={() => setEdit(null)} title={edit?.id ? `Edit ${def.title.toLowerCase()}` : "Add"}>
        {edit ? (
          <form
            className="stack"
            onSubmit={(e) => {
              e.preventDefault();
              void save();
            }}
          >
            {def.fields.map((f) => {
              const v = edit[f.key];
              if (f.kind === "lines" || f.kind === "area")
                return (
                  <Textarea
                    key={f.key}
                    label={f.label}
                    value={f.kind === "lines" ? ((v as string[] | undefined) ?? []).join("\n") : String(v ?? "")}
                    onChange={(e) =>
                      setEdit({
                        ...edit,
                        [f.key]:
                          f.kind === "lines"
                            ? e.target.value
                                .split("\n")
                                .map((x) => x.trim())
                                .filter(Boolean)
                            : e.target.value,
                      })
                    }
                  />
                );
              return (
                <Input
                  key={f.key}
                  label={f.label}
                  type={f.kind === "date" ? "date" : f.kind === "url" ? "url" : "text"}
                  value={String(v ?? "")}
                  onChange={(e) => setEdit({ ...edit, [f.key]: e.target.value })}
                />
              );
            })}
            <div className="row">
              <Button type="submit" variant="primary">
                Save
              </Button>
              {edit.id ? (
                <Button
                  variant="danger"
                  onClick={async () => {
                    await repo.remove(table, String(edit.id));
                    setEdit(null);
                  }}
                >
                  Delete
                </Button>
              ) : null}
            </div>
          </form>
        ) : null}
      </Modal>
    </Card>
  );
}

const SOCIALS = ["github", "linkedin", "x"] as const;

export function PublicProfile() {
  const p = useProfile();
  if (!p) return null;
  const socials = (p.socials ?? {}) as Record<string, string>;
  const text = (key: keyof Rows["profile"], label: string, area = false) => {
    const Comp = area ? Textarea : Input;
    return (
      <Comp
        key={`${p.id}-${String(key)}`}
        label={label}
        defaultValue={String(p[key] ?? "")}
        onBlur={(e: { target: { value: string } }) => {
          const v = e.target.value.trim() || null;
          if (v !== (p[key] ?? null)) void patchProfile({ [key]: v } as Partial<Rows["profile"]>);
        }}
      />
    );
  };
  return (
    <>
      <Card
        className="span-12"
        title="Public profile"
        eyebrow="Portfolio + GitHub README"
        right={
          p.is_public ? (
            <Chip tone="ok" dot>
              public
            </Chip>
          ) : (
            <Chip>hidden</Chip>
          )
        }
      >
        <div className="stack">
          <Switch
            checked={!!p.is_public}
            onChange={(v) => void patchProfile({ is_public: v })}
            label="Serve these fields at /api/public/profile"
          />
          <div className="cols-2">
            {text("role", "Role")}
            {text("handle", "Handle")}
          </div>
          {text("headline", "Headline")}
          {text("positioning", "Short bio", true)}
          <div className="cols-2">
            {text("location", "Location")}
            {text("availability", "Availability")}
          </div>
          <div className="cols-2">
            {text("public_email", "Public email")}
            {text("site_url", "Site URL")}
          </div>
          {text("legal_name", "Legal name (structured data only)")}
          <div className="cols-2">
            {SOCIALS.map((k) => (
              <Input
                key={`${p.id}-${k}`}
                label={`${k === "x" ? "X" : k[0].toUpperCase() + k.slice(1)} URL`}
                type="url"
                defaultValue={socials[k] ?? ""}
                onBlur={(e) => {
                  const v = e.target.value.trim();
                  if (v !== (socials[k] ?? "")) void patchProfile({ socials: { ...socials, [k]: v || undefined } });
                }}
              />
            ))}
          </div>
          <p className="xs muted">
            Never public: lock-in date, timezone, photo, tagline and target title. Now building and skills are edited by
            Claude or the seed (JSON fields).
          </p>
        </div>
      </Card>
      <ListCard table="experience" />
      <ListCard table="education" />
      <ListCard table="certifications" />
    </>
  );
}
