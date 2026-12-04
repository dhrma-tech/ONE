// pnpm seed:web [--dry-run] [--file <content-update.json>] [--mdx <portfolio/content/projects>] [--user <uuid>] [--out <file.sql>]
// Builds the public profile, projects, experience, education and certifications from the portfolio's
// content-update.json (+ mdx frontmatter) and writes idempotent SQL. Apply it in the Supabase SQL editor
// (or through the Supabase connector). The JSON stays outside this repo: it holds personal data.
import { existsSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { buildSeed, frontmatter, seedSql, type Content, type Frontmatter } from "./webSeed";

const root = join(import.meta.dirname, "..", "..");
const args = process.argv.slice(2);
const arg = (k: string) => {
  const i = args.indexOf(k);
  return i >= 0 ? args[i + 1] : undefined;
};
const file = resolve(arg("--file") ?? join(root, "..", "DHARMA", "docs", "content-update.json"));
const mdxDir = resolve(arg("--mdx") ?? join(root, "..", "DHARMA", "portfolio", "content", "projects"));
const user = arg("--user") ?? process.env.ONE_OWNER_USER_ID ?? "";
const outFile = arg("--out");

if (!existsSync(file)) {
  console.error(`content file not found: ${file}`);
  process.exit(1);
}
const content = JSON.parse(readFileSync(file, "utf8")) as Content;
const mdx: Record<string, Frontmatter> = {};
if (existsSync(mdxDir))
  for (const f of readdirSync(mdxDir).filter((x) => x.endsWith(".mdx")))
    mdx[f.replace(/\.mdx$/, "")] = frontmatter(readFileSync(join(mdxDir, f), "utf8"));
else console.warn(`mdx folder not found (${mdxDir}); using content-update.json only`);

const plan = buildSeed(content, mdx);
console.log(
  `profile 1 · projects ${plan.projects.length} · experience ${plan.experience.length} · education ${plan.education.length} · certifications ${plan.certifications.length}`,
);
for (const p of plan.projects.slice(0, 5))
  console.log(`  ${p.featured_order}. ${p.slug} (${p.public_status ?? "no status"}) ${p.featured ? "featured" : ""}`);
if (plan.confirm.length) {
  console.log("CONFIRM (seeded as written, listed in NEEDS-FROM-DHARMA.md):");
  for (const c of plan.confirm) console.log(`  - ${c}`);
}
if (args.includes("--dry-run")) process.exit(0);
if (!user) {
  console.error("Set ONE_OWNER_USER_ID or pass --user <uuid>.");
  process.exit(1);
}
const sql = seedSql(plan, user);
if (outFile) {
  writeFileSync(resolve(outFile), sql);
  console.log(`wrote ${outFile}`);
} else process.stdout.write(sql);
