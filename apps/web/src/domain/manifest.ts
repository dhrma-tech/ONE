// .one/project.json: the facts a repo owns about itself (Phase 19 sync hub).
// ONE's GitHub sync reads it from every dhrma-tech repo and upserts projects by slug.
// Exported as JSON Schema to docs/project-manifest.schema.json (pnpm manifest:schema).
import { z } from "zod";

const https = z
  .string()
  .max(500)
  .regex(/^https:\/\/[^\s/?#]+\.[^\s]*$/, "must be an https:// URL")
  .refine((u) => URL.canParse(u), "must be a valid URL");

export const CATEGORIES = ["AI", "Web", "Hardware", "Tool", "Other"] as const;
export const PUBLIC_STATUSES = ["In progress", "Shipped", "Archived"] as const;
export const MANIFEST_SCHEMA_URL =
  "https://raw.githubusercontent.com/dhrma-tech/ONE/main/docs/project-manifest.schema.json";

export const manifestSchema = z
  .strictObject({
    $schema: z.string().max(300).optional().describe("Path or URL of this JSON Schema (for editor hints)"),
    version: z.literal(1).describe("Manifest format version"),
    slug: z
      .string()
      .min(1)
      .max(60)
      .regex(/^[a-z0-9]+(-[a-z0-9]+)*$/, "lowercase letters, digits and single dashes")
      .describe("Stable id; matches the portfolio's content/projects/<slug>.mdx"),
    name: z.string().trim().min(1).max(80).describe("Display name"),
    one_liner: z.string().trim().min(1).max(140).describe("One line, no full stop needed"),
    description: z.string().trim().max(1000).optional().describe("A short paragraph"),
    stack: z.array(z.string().trim().min(1).max(40)).max(20).describe("Tech stack, most important first"),
    category: z.enum(CATEGORIES),
    status: z.enum(PUBLIC_STATUSES).describe("Public status shown on the portfolio"),
    live_url: https.optional(),
    screenshot_url: https.optional(),
    featured: z.boolean().default(false).describe("Show in the portfolio's featured row"),
    order: z.number().int().min(1).max(99).optional().describe("Position among projects (1 = first)"),
    dates: z.string().trim().max(40).optional().describe("e.g. Nov 2026 – Present"),
    facts: z.array(z.string().trim().min(1).max(200)).max(6).default([]).describe("Up to 6 proof points"),
  })
  .describe("ONE project manifest (.one/project.json). Facts the repo owns; ONE owns status and progress.");

export type Manifest = z.infer<typeof manifestSchema>;

export type ManifestResult = { ok: true; manifest: Manifest } | { ok: false; error: string };

/** Parse the raw file text. Never throws. */
export function parseManifest(text: string): ManifestResult {
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch (e) {
    return { ok: false, error: `invalid JSON: ${(e as Error).message}` };
  }
  const r = manifestSchema.safeParse(raw);
  if (r.success) return { ok: true, manifest: r.data };
  return {
    ok: false,
    error: r.error.issues
      .slice(0, 5)
      .map((i) => `${i.path.join(".") || "(root)"}: ${i.message}`)
      .join("; "),
  };
}

/** JSON Schema for editors and other repos (draft 2020-12). */
export function manifestJsonSchema(): Record<string, unknown> {
  return {
    ...z.toJSONSchema(manifestSchema, { target: "draft-2020-12", io: "input" }),
    $id: MANIFEST_SCHEMA_URL,
    title: "ONE project manifest",
  };
}

/** Canonical JSON (sorted keys) so the hash only changes when the data changes. */
export function canonical(v: unknown): string {
  if (Array.isArray(v)) return `[${v.map(canonical).join(",")}]`;
  if (v && typeof v === "object")
    return `{${Object.keys(v as object)
      .filter((k) => (v as Record<string, unknown>)[k] !== undefined)
      .sort()
      .map((k) => `${JSON.stringify(k)}:${canonical((v as Record<string, unknown>)[k])}`)
      .join(",")}}`;
  return JSON.stringify(v);
}

/** Map a manifest to the project columns it owns (null = clear the field). */
export function manifestToProject(m: Manifest): Record<string, unknown> {
  return {
    slug: m.slug,
    name: m.name,
    one_liner: m.one_liner,
    description: m.description ?? null,
    stack: m.stack,
    category: m.category,
    public_status: m.status,
    live_url: m.live_url ?? null,
    screenshot_url: m.screenshot_url ?? null,
    featured: m.featured,
    featured_order: m.order ?? null,
    dates: m.dates ?? null,
    facts: m.facts,
  };
}
