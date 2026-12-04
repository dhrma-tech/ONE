// pnpm manifest:schema → docs/project-manifest.schema.json (from apps/web/src/domain/manifest.ts).
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { manifestJsonSchema } from "../../apps/web/src/domain/manifest";

const out = join(import.meta.dirname, "..", "..", "docs", "project-manifest.schema.json");
writeFileSync(out, `${JSON.stringify(manifestJsonSchema(), null, 2)}\n`);
console.log(`wrote ${out}`);
