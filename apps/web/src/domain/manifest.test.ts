import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { canonical, manifestJsonSchema, manifestToProject, parseManifest } from "./manifest";

const good = {
  $schema: "https://raw.githubusercontent.com/dhrma-tech/ONE/main/docs/project-manifest.schema.json",
  version: 1,
  slug: "one",
  name: "ONE",
  one_liner: "Lock-in OS",
  stack: ["React 18", "Supabase"],
  category: "Web",
  status: "In progress",
  live_url: "https://one.example.app",
  featured: true,
  order: 1,
  facts: ["5 PWAs"],
};

describe("project manifest", () => {
  it("accepts a valid manifest and fills defaults", () => {
    const r = parseManifest(JSON.stringify({ ...good, featured: undefined, facts: undefined }));
    expect(r.ok).toBe(true);
    if (r.ok) expect(r.manifest).toMatchObject({ featured: false, facts: [] });
  });

  it("rejects unknown keys, bad enums, http links, bad slugs and too many facts", () => {
    const bad = (o: Record<string, unknown>) => parseManifest(JSON.stringify({ ...good, ...o }));
    expect(bad({ extra: 1 }).ok).toBe(false);
    expect(bad({ status: "Done" }).ok).toBe(false);
    expect(bad({ live_url: "http://insecure.example" }).ok).toBe(false);
    expect(bad({ live_url: "javascript:alert(1)" }).ok).toBe(false);
    expect(bad({ slug: "Bad Slug" }).ok).toBe(false);
    expect(bad({ version: 2 }).ok).toBe(false);
    expect(bad({ facts: ["1", "2", "3", "4", "5", "6", "7"] }).ok).toBe(false);
    const r = parseManifest("{not json");
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.error).toMatch(/invalid JSON/);
  });

  it("maps to project columns, clearing missing optional fields", () => {
    const r = parseManifest(JSON.stringify(good));
    if (!r.ok) throw new Error(r.error);
    expect(manifestToProject(r.manifest)).toMatchObject({
      slug: "one",
      public_status: "In progress",
      featured_order: 1,
      screenshot_url: null,
      description: null,
    });
  });

  it("canonical JSON ignores key order", () => {
    expect(canonical({ b: 1, a: [1, { d: 2, c: 3 }] })).toBe(canonical({ a: [1, { c: 3, d: 2 }], b: 1 }));
  });

  it("docs/project-manifest.schema.json matches the zod schema (run pnpm manifest:schema)", () => {
    const file = join(import.meta.dirname, "..", "..", "..", "..", "docs", "project-manifest.schema.json");
    expect(JSON.parse(readFileSync(file, "utf8"))).toEqual(manifestJsonSchema());
  });

  it("the ONE repo's own manifest is valid", () => {
    const file = join(import.meta.dirname, "..", "..", "..", "..", ".one", "project.json");
    const r = parseManifest(readFileSync(file, "utf8"));
    expect(r.ok ? "" : r.error).toBe("");
  });
});
