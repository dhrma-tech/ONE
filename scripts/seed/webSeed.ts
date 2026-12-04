// Pure logic for `pnpm seed:web`: content-update.json (+ the portfolio's content/projects/*.mdx frontmatter)
// → rows for profile, projects, experience, education, certifications → idempotent SQL.
// Rules: deterministic ids; projects match existing rows by slug, else by name (Rocky keeps its id and board
// status); ONE-owned fields (status, progress, notes, order_no, is_public) are never overwritten, except
// is_public on the first adoption of a manual row; manifest rows are never touched; experience, education
// and certifications are insert-only (ONE owns them after the first seed). Running it twice changes nothing.
import { createHash } from "node:crypto";

// ---------------- input types ----------------
export interface ContentRole {
  title: string;
  dates: string;
  bullets?: string[];
  CONFIRM?: string;
}
export interface ContentProject {
  slug: string;
  title?: string;
  summary?: string;
  description?: string;
  dates?: string;
  status?: string;
  category?: string;
  stack?: string[];
  repo?: string;
  live?: string;
  liveNote?: string;
  facts?: string[];
  CONFIRM?: string;
}
export interface Content {
  _meta?: { confirm?: string[] };
  profile: {
    name?: string;
    legalName?: string;
    handle?: string;
    role?: string;
    tagline?: string;
    positioning?: string;
    nowBuilding?: { name: string; slug: string; note?: string }[];
    availability?: string;
    location?: string;
    email?: string;
    socials?: Record<string, string>;
    siteUrl?: string;
  };
  experience?: { org: string; roles: ContentRole[] }[];
  education?: { school: string; degree?: string; dates?: string; detail?: string; CONFIRM?: string }[];
  certifications?: { name: string; issuer?: string; date?: string; credentialId?: string; url?: string }[];
  featuredOrder?: string[];
  projects?: ContentProject[];
  stack?: { label: string; items: string[] }[];
}
export type Frontmatter = Record<string, string | string[] | boolean | number>;

// ---------------- output rows ----------------
export interface SeedProject {
  id: string;
  slug: string;
  name: string;
  one_liner: string | null;
  description: string | null;
  stack: string[];
  category: string | null;
  public_status: string | null;
  live_url: string | null;
  screenshot_url: string | null;
  featured: boolean;
  featured_order: number;
  dates: string | null;
  facts: string[];
  repo: string | null;
  // insert-only (ONE-owned afterwards)
  status: string;
  progress: number;
  order_no: number;
}
export interface SeedPlan {
  profile: Record<string, unknown>;
  projects: SeedProject[];
  experience: Record<string, unknown>[];
  education: Record<string, unknown>[];
  certifications: Record<string, unknown>[];
  confirm: string[];
}

// ---------------- helpers ----------------
const NS = "5b6f0a8e-1d0c-4c55-9a51-0e7e1f0c2d19"; // fixed namespace for ONE's web seed

/** RFC 4122 v5 UUID (sha1) of `name` in ONE's seed namespace. */
export function uuidv5(name: string, ns = NS): string {
  const nsBytes = Buffer.from(ns.replace(/-/g, ""), "hex");
  const h = createHash("sha1").update(nsBytes).update(name, "utf8").digest();
  h[6] = (h[6] & 0x0f) | 0x50;
  h[8] = (h[8] & 0x3f) | 0x80;
  const x = h.subarray(0, 16).toString("hex");
  return `${x.slice(0, 8)}-${x.slice(8, 12)}-${x.slice(12, 16)}-${x.slice(16, 20)}-${x.slice(20, 32)}`;
}

const MONTHS = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];

/** "May 2026" → 2026-05-01; "2026" → 2026-01-01; "Present" / junk → null. */
export function monthDate(s: string | undefined): string | null {
  if (!s) return null;
  const t = s.trim().toLowerCase();
  const m = t.match(/^([a-z]{3})[a-z]*\.?\s+(\d{4})$/);
  if (m && MONTHS.includes(m[1])) return `${m[2]}-${String(MONTHS.indexOf(m[1]) + 1).padStart(2, "0")}-01`;
  const y = t.match(/^(\d{4})$/);
  return y ? `${y[1]}-01-01` : null;
}

/** "May 2026 – Present" → { start: 2026-05-01, end: null }. Accepts en dash, em dash or hyphen. */
export function dateRange(s: string | undefined): { start: string | null; end: string | null } {
  if (!s) return { start: null, end: null };
  const [a, b] = s.split(/\s+[–—-]\s+/);
  return { start: monthDate(a), end: b === undefined ? monthDate(a) : monthDate(b) };
}

/** Minimal YAML frontmatter reader for the portfolio's mdx files (scalars, [inline, lists], "- " lists). */
export function frontmatter(src: string): Frontmatter {
  const m = src.replace(/\r\n/g, "\n").match(/^---\n([\s\S]*?)\n---/);
  if (!m) return {};
  const out: Frontmatter = {};
  const unq = (v: string) => {
    const t = v.trim();
    if ((t.startsWith('"') && t.endsWith('"')) || (t.startsWith("'") && t.endsWith("'"))) {
      return t.startsWith('"') ? (JSON.parse(t) as string) : t.slice(1, -1).replace(/''/g, "'");
    }
    return t;
  };
  let listKey: string | null = null;
  for (const line of m[1].split("\n")) {
    const item = line.match(/^\s+-\s+(.*)$/);
    if (item && listKey) {
      (out[listKey] as string[]).push(unq(item[1]));
      continue;
    }
    const kv = line.match(/^([A-Za-z_][\w-]*):\s*(.*)$/);
    if (!kv) continue;
    const [, k, raw] = kv;
    listKey = null;
    if (raw === "") {
      out[k] = [];
      listKey = k;
    } else if (raw.startsWith("[") && raw.endsWith("]")) {
      out[k] = raw
        .slice(1, -1)
        .split(",")
        .map(unq)
        .filter((x) => x !== "");
    } else if (raw === "true" || raw === "false") out[k] = raw === "true";
    else if (/^-?\d+$/.test(raw)) out[k] = Number(raw);
    else out[k] = unq(raw);
  }
  return out;
}

const str = (v: unknown): string | null => (typeof v === "string" && v.trim() ? v.trim() : null);
const strs = (v: unknown): string[] => (Array.isArray(v) ? v.map(String).filter(Boolean) : []);
const https = (v: string | null): string | null => (v && /^https:\/\//.test(v) ? v : null);

export const BOARD_STATUS: Record<string, string> = {
  Shipped: "shipped",
  "In progress": "building",
  Archived: "paused",
};

// ---------------- plan ----------------
export function buildSeed(content: Content, mdx: Record<string, Frontmatter>): SeedPlan {
  const p = content.profile;
  const site = (p.siteUrl ?? "").replace(/\/$/, "");
  const confirm: string[] = [...(content._meta?.confirm ?? [])];

  const profile = {
    handle: str(p.handle),
    legal_name: str(p.legalName),
    role: str(p.role),
    headline: str(p.tagline),
    positioning: str(p.positioning),
    location: str(p.location),
    availability: str(p.availability),
    public_email: str(p.email),
    socials: p.socials ?? {},
    site_url: str(p.siteUrl),
    now_building: (p.nowBuilding ?? []).map((n) => ({ slug: n.slug, name: n.name, note: n.note ?? null })),
    skills: (content.stack ?? []).map((g) => ({ label: g.label, items: g.items })),
  };

  // Projects: union of mdx slugs and content slugs; content wins field by field.
  const bySlug = new Map((content.projects ?? []).map((x) => [x.slug, x]));
  const featured = content.featuredOrder ?? [];
  const slugs = [...new Set([...Object.keys(mdx), ...bySlug.keys()])];
  const mdxOrder = (s: string) => (typeof mdx[s]?.order === "number" ? (mdx[s].order as number) : 999);
  slugs.sort((a, b) => {
    const fa = featured.indexOf(a);
    const fb = featured.indexOf(b);
    if (fa >= 0 || fb >= 0) return (fa < 0 ? 1e6 : fa) - (fb < 0 ? 1e6 : fb);
    return mdxOrder(a) - mdxOrder(b) || a.localeCompare(b);
  });
  const projects: SeedProject[] = slugs.map((slug, i) => {
    const f = mdx[slug] ?? {};
    const c = bySlug.get(slug) ?? ({ slug } as ContentProject);
    if (c.CONFIRM) confirm.push(`Project ${slug}: ${c.CONFIRM}`);
    const hideLive = /hide/i.test(c.liveNote ?? "");
    const cover = str(f.cover);
    const publicStatus = str(c.status) ?? str(f.status);
    return {
      id: uuidv5(`project:${slug}`),
      slug,
      name: str(c.title) ?? str(f.title) ?? slug,
      one_liner: str(c.summary) ?? str(f.summary),
      description: str(c.description) ?? str(f.description),
      stack: c.stack?.length ? c.stack : strs(f.stack),
      category: str(c.category) ?? str(f.category),
      public_status: publicStatus,
      live_url: hideLive ? null : https(str(c.live) ?? str(f.live)),
      screenshot_url: cover ? https(cover.startsWith("/") && site ? `${site}${cover}` : cover) : null,
      featured: featured.includes(slug),
      featured_order: i + 1,
      dates: str(c.dates) ?? (f.dates !== undefined ? String(f.dates) : null),
      facts: (c.facts?.length ? c.facts : strs(f.facts)).slice(0, 6),
      repo: str(c.repo) ?? str(f.repo),
      status: BOARD_STATUS[publicStatus ?? ""] ?? "idea",
      progress: publicStatus === "Shipped" ? 100 : 0,
      order_no: 100 + i + 1,
    };
  });

  const experience: Record<string, unknown>[] = [];
  for (const e of content.experience ?? [])
    for (const r of e.roles) {
      const d = dateRange(r.dates);
      if (r.CONFIRM) confirm.push(`Experience ${e.org} / ${r.title}: ${r.CONFIRM} (seeded as "${r.dates}")`);
      experience.push({
        id: uuidv5(`experience:${e.org}|${r.title}`),
        org: e.org,
        title: r.title,
        start_date: d.start,
        end_date: /present/i.test(r.dates) ? null : d.end,
        bullets: r.bullets ?? [],
        order_no: experience.length + 1,
        is_public: true,
      });
    }

  const education = (content.education ?? []).map((e, i) => {
    const d = dateRange(e.dates);
    if (e.CONFIRM) confirm.push(`Education ${e.school}: ${e.CONFIRM} (seeded as "${e.detail ?? ""}")`);
    return {
      id: uuidv5(`education:${e.school}|${e.degree ?? ""}`),
      school: e.school,
      degree: e.degree ?? null,
      start_date: d.start,
      end_date: /present/i.test(e.dates ?? "") ? null : d.end,
      detail: e.detail ?? null,
      order_no: i + 1,
      is_public: true,
    };
  });

  const certifications = (content.certifications ?? []).map((c, i) => ({
    id: uuidv5(`certification:${c.name}|${c.issuer ?? ""}`),
    name: c.name,
    issuer: c.issuer ?? null,
    issued_on: monthDate(c.date),
    credential_id: c.credentialId ?? null,
    url: https(c.url ?? null),
    order_no: i + 1,
    is_public: true,
  }));

  return { profile, projects, experience, education, certifications, confirm };
}

// ---------------- SQL ----------------
export function lit(v: unknown, cast?: "text[]" | "jsonb" | "date"): string {
  if (v === null || v === undefined) return cast ? `null::${cast}` : "null";
  if (cast === "jsonb") return `'${JSON.stringify(v).replace(/'/g, "''")}'::jsonb`;
  if (cast === "text[]") {
    const a = v as string[];
    return a.length ? `array[${a.map((x) => lit(x)).join(", ")}]::text[]` : "'{}'::text[]";
  }
  if (typeof v === "boolean" || typeof v === "number") return String(v);
  return `'${String(v).replace(/'/g, "''")}'${cast === "date" ? "::date" : ""}`;
}

const PROJECT_PUBLIC = [
  "slug",
  "name",
  "one_liner",
  "description",
  "stack",
  "category",
  "public_status",
  "live_url",
  "screenshot_url",
  "featured",
  "featured_order",
  "dates",
  "facts",
] as const;
const PROJECT_TYPES =
  "id uuid, slug text, name text, one_liner text, description text, stack text[], category text, public_status text, live_url text, screenshot_url text, featured boolean, featured_order int, dates text, facts text[], repo text, status text, progress int, order_no int";

/**
 * Idempotent, set-based SQL for one user: each list is one JSON literal read with jsonb_to_recordset.
 * Paste into the Supabase SQL editor (or run through the connector).
 */
export function seedSql(plan: SeedPlan, userId: string): string {
  if (!/^[0-9a-f-]{36}$/i.test(userId)) throw new Error("userId must be a uuid");
  const U = lit(userId);
  const j = (v: unknown) => lit(v, "jsonb");
  const pf = plan.profile;
  const cols = Object.keys(pf);
  const pick = (k: string) => (["socials", "now_building", "skills"].includes(k) ? `d->'${k}'` : `d->>'${k}'`);
  const match = (s: string) =>
    `p.user_id = ${U} and p.deleted_at is null and (p.slug = ${s}.slug or (p.slug is null and lower(p.name) = lower(${s}.name)))`;
  const cur = PROJECT_PUBLIC.map((k) => `x.${k}`).join(", ");
  const want = PROJECT_PUBLIC.map((k) => `s.${k}`).join(", ");
  return [
    "-- ONE web seed (pnpm seed:web). Idempotent: run it again and nothing changes.",
    "begin;",
    "-- profile: public fields; is_public only on the first seed (handle still empty)",
    `insert into public.profile (user_id, name) select ${U}, 'Dharmaraj Aparadh' where not exists (select 1 from public.profile where user_id = ${U} and deleted_at is null);`,
    `with v as (select ${j(pf)} as d)`,
    `update public.profile set ${cols.map((k) => `${k} = ${pick(k)}`).join(", ")},`,
    "  is_public = case when handle is null then true else is_public end, updated_at = now()",
    `  from v where user_id = ${U} and deleted_at is null`,
    `  and (${cols.join(", ")}) is distinct from (${cols.map(pick).join(", ")});`,
    "",
    "-- projects: match by slug, else by name; public fields only; never manifest rows; insert the rest",
    `create temp table seed_projects as select * from jsonb_to_recordset(${j(plan.projects)}) as t(${PROJECT_TYPES});`,
    `update public.projects x set ${PROJECT_PUBLIC.map((k) => `${k} = s.${k}`).join(", ")},`,
    "  repo = coalesce(x.repo, s.repo),",
    "  is_public = case when x.source = 'manual' and x.slug is null then true else x.is_public end,",
    "  source = 'seed', updated_at = now()",
    "  from seed_projects s",
    `  where x.id = (select p.id from public.projects p where ${match("s")} order by p.created_at limit 1)`,
    "  and x.source <> 'manifest'",
    `  and ((${cur}, x.source, x.repo is null and s.repo is not null) is distinct from (${want}, 'seed', false));`,
    `insert into public.projects (id, user_id, ${PROJECT_PUBLIC.join(", ")}, repo, status, progress, order_no, is_public, source)`,
    `  select s.id, ${U}, ${want}, s.repo, s.status, s.progress, s.order_no, true, 'seed' from seed_projects s`,
    `  where not exists (select 1 from public.projects p where ${match("s")})`,
    "  and not exists (select 1 from public.projects p where p.id = s.id);",
    "drop table seed_projects;",
    "",
    "-- experience, education, certifications: insert-only (ONE owns them after the first seed)",
    `insert into public.experience (user_id, id, org, title, start_date, end_date, bullets, order_no, is_public)`,
    `  select ${U}, t.* from jsonb_to_recordset(${j(plan.experience)}) as t(id uuid, org text, title text, start_date date, end_date date, bullets text[], order_no int, is_public boolean)`,
    "  on conflict (id) do nothing;",
    `insert into public.education (user_id, id, school, degree, start_date, end_date, detail, order_no, is_public)`,
    `  select ${U}, t.* from jsonb_to_recordset(${j(plan.education)}) as t(id uuid, school text, degree text, start_date date, end_date date, detail text, order_no int, is_public boolean)`,
    "  on conflict (id) do nothing;",
    `insert into public.certifications (user_id, id, name, issuer, issued_on, credential_id, url, order_no, is_public)`,
    `  select ${U}, t.* from jsonb_to_recordset(${j(plan.certifications)}) as t(id uuid, name text, issuer text, issued_on date, credential_id text, url text, order_no int, is_public boolean)`,
    "  on conflict (id) do nothing;",
    "commit;",
    "",
  ].join("\n");
}
