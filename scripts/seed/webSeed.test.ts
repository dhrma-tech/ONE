import { describe, expect, it } from "vitest";
import { buildSeed, dateRange, frontmatter, lit, monthDate, seedSql, uuidv5, type Content } from "./webSeed";

const content: Content = {
  _meta: { confirm: ["Class X score"] },
  profile: {
    name: "D",
    handle: "dhrma-tech",
    tagline: "Ships things.",
    siteUrl: "https://site.example",
    socials: { github: "https://github.com/dhrma-tech" },
    nowBuilding: [{ name: "ONE", slug: "one", note: "Lock-in OS" }],
  },
  experience: [{ org: "Cell", roles: [{ title: "Head", dates: "May 2026 – Present", bullets: ["Built it's site"] }] }],
  education: [{ school: "JNV", degree: "Class X", dates: "Jul 2017 – Mar 2024", detail: "94.6%" }],
  certifications: [{ name: "Claude Code 101", issuer: "Anthropic", date: "May 2026", url: "https://verify.example/x" }],
  featuredOrder: ["one", "rocky"],
  projects: [
    { slug: "one", title: "ONE", summary: "Lock-in OS", status: "In progress", stack: ["React"], facts: ["a"] },
    { slug: "crabwalk", title: "Crabwalk", live: "https://crab.example", liveNote: "hide the live link until public" },
    { slug: "counselpro", CONFIRM: "stack" },
  ],
};
const mdx = {
  rocky: frontmatter(
    `---\ntitle: Rocky\nsummary: "Work memory"\nstatus: In progress\nstack: [Rust, Tauri]\norder: 2\ncover: /projects/rocky/cover.jpg\nfacts:\n  - "One"\n  - 'Two''s'\n---\nbody`,
  ),
  counselpro: frontmatter(
    `---\ntitle: CounselPro\nstatus: Shipped\nstack: [Next.js 16, Zod]\ndates: "2026"\nfeatured: false\norder: 13\n---`,
  ),
};

describe("web seed helpers", () => {
  it("parses dates", () => {
    expect(monthDate("May 2026")).toBe("2026-05-01");
    expect(monthDate("Sept 2025")).toBe("2025-09-01");
    expect(monthDate("2026")).toBe("2026-01-01");
    expect(monthDate("Present")).toBeNull();
    expect(dateRange("Nov 2025 – Oct 2026")).toEqual({ start: "2025-11-01", end: "2026-10-01" });
    expect(dateRange("Sep 2022 - Sep 2023")).toEqual({ start: "2022-09-01", end: "2023-09-01" });
  });

  it("reads mdx frontmatter", () => {
    expect(mdx.rocky).toMatchObject({ title: "Rocky", summary: "Work memory", stack: ["Rust", "Tauri"], order: 2 });
    expect(mdx.rocky.facts).toEqual(["One", "Two's"]);
    expect(mdx.counselpro).toMatchObject({ dates: "2026", featured: false });
  });

  it("makes stable v5 uuids", () => {
    expect(uuidv5("project:one")).toBe(uuidv5("project:one"));
    expect(uuidv5("project:one")).not.toBe(uuidv5("project:two"));
    expect(uuidv5("x")).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-5[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
  });

  it("quotes SQL literals", () => {
    expect(lit("it's")).toBe("'it''s'");
    expect(lit(["a'b"], "text[]")).toBe("array['a''b']::text[]");
    expect(lit([], "text[]")).toBe("'{}'::text[]");
    expect(lit({ a: "b'c" }, "jsonb")).toBe(`'{"a":"b''c"}'::jsonb`);
    expect(lit(null, "date")).toBe("null::date");
  });
});

describe("buildSeed", () => {
  const plan = buildSeed(content, mdx);

  it("merges content over mdx and orders featured first", () => {
    expect(plan.projects.map((p) => p.slug)).toEqual(["one", "rocky", "counselpro", "crabwalk"]);
    const rocky = plan.projects.find((p) => p.slug === "rocky")!;
    expect(rocky).toMatchObject({
      name: "Rocky",
      one_liner: "Work memory",
      featured: true,
      featured_order: 2,
      screenshot_url: "https://site.example/projects/rocky/cover.jpg",
      status: "building",
    });
    expect(plan.projects.find((p) => p.slug === "counselpro")).toMatchObject({
      stack: ["Next.js 16", "Zod"],
      status: "shipped",
      progress: 100,
      featured: false,
    });
  });

  it("hides live links marked hide, maps profile fields, collects CONFIRM items", () => {
    expect(plan.projects.find((p) => p.slug === "crabwalk")!.live_url).toBeNull();
    expect(plan.profile).toMatchObject({ handle: "dhrma-tech", headline: "Ships things." });
    expect(plan.experience[0]).toMatchObject({ start_date: "2026-05-01", end_date: null, is_public: true });
    expect(plan.education[0]).toMatchObject({ start_date: "2017-07-01", end_date: "2024-03-01" });
    expect(plan.certifications[0]).toMatchObject({ issued_on: "2026-05-01" });
    expect(plan.confirm).toEqual(["Class X score", "Project counselpro: stack"]);
  });

  it("emits set-based SQL that never touches ONE-owned fields on update", () => {
    const sql = seedSql(plan, "00000000-0000-0000-0000-00000000000a");
    const update = sql.slice(sql.indexOf("update public.projects"), sql.indexOf("insert into public.projects"));
    // "public_status = s.public_status" is fine; a bare status/progress/notes/order_no assignment is not.
    expect(update).not.toMatch(/(?<![\w.])(status|progress|notes|order_no) = /);
    expect("x set status = s.status").toMatch(/(?<![\w.])(status|progress|notes|order_no) = /);
    expect(update).toContain("x.source <> 'manifest'");
    expect(sql).toContain("on conflict (id) do nothing");
    expect(sql.match(/jsonb_to_recordset/g)?.length).toBe(4);
    expect(() => seedSql(plan, "nope")).toThrow();
  });
});
