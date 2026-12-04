// Cascade guard: the `animation` shorthand resets animation-play-state to "running".
// So for any selector, a rule that pauses (animation-play-state) must come AFTER every rule with the
// same selector that sets the shorthand, or the "paused" loops keep running.
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

interface Rule {
  selectors: string[];
  body: string;
  file: string;
  index: number;
}

/** Flat list of style rules (rules inside @media/@supports are kept, @keyframes are skipped). */
export function parseRules(css: string, file = "x.css"): Rule[] {
  const src = css.replace(/\/\*[\s\S]*?\*\//g, "");
  const out: Rule[] = [];
  const walk = (text: string) => {
    let i = 0;
    while (i < text.length) {
      const open = text.indexOf("{", i);
      if (open < 0) break;
      const prelude = text.slice(i, open).trim();
      let depth = 1;
      let j = open + 1;
      while (j < text.length && depth) {
        if (text[j] === "{") depth++;
        else if (text[j] === "}") depth--;
        j++;
      }
      const body = text.slice(open + 1, j - 1);
      if (prelude.startsWith("@keyframes")) {
        /* not style rules */
      } else if (prelude.startsWith("@")) walk(body);
      else
        out.push({
          selectors: prelude
            .split(",")
            .map((s) => s.replace(/\s+/g, " ").trim())
            .filter(Boolean),
          body,
          file,
          index: out.length,
        });
      i = j;
    }
  };
  walk(src);
  return out;
}

const hasShorthand = (body: string) => /(^|[;{\s])animation\s*:/.test(body);
const hasPlayState = (body: string) => /animation-play-state\s*:/.test(body);

/** Selectors whose play-state rule is overridden by a later shorthand in the same file. */
export function playStateViolations(rules: Rule[]): string[] {
  const bad: string[] = [];
  for (const r of rules.filter((x) => hasPlayState(x.body) && !hasShorthand(x.body)))
    for (const sel of r.selectors) {
      const later = rules.find(
        (x) => x.file === r.file && x.index > r.index && hasShorthand(x.body) && x.selectors.includes(sel),
      );
      if (later) bad.push(`${r.file}: ${sel}`);
    }
  return bad;
}

describe("motion.css cascade", () => {
  it("detects a paused rule placed before the shorthand", () => {
    const css = `.a, .b { animation-play-state: paused; } .a { animation: x 1s infinite; }`;
    expect(playStateViolations(parseRules(css))).toEqual(["x.css: .a"]);
    const fixed = `.a { animation: x 1s infinite; } .a, .b { animation-play-state: paused; }`;
    expect(playStateViolations(parseRules(fixed))).toEqual([]);
  });

  it("every stylesheet puts play-state after the animation shorthand", () => {
    const dir = import.meta.dirname;
    const rules = readdirSync(dir)
      .filter((f) => f.endsWith(".css"))
      .flatMap((f) => parseRules(readFileSync(join(dir, f), "utf8"), f));
    expect(playStateViolations(rules)).toEqual([]);
  });

  it("anim-* loops are paused by default and run only inside the gate", () => {
    const rules = parseRules(readFileSync(join(import.meta.dirname, "motion.css"), "utf8"));
    const loops = [...new Set(rules.flatMap((r) => r.selectors).filter((s) => /^\.anim-[a-z]+$/.test(s)))] as string[];
    expect(loops.length).toBeGreaterThan(10);
    for (const s of loops) {
      const paused = rules.filter((r) => r.selectors.includes(s) && /play-state\s*:\s*paused/.test(r.body));
      const running = rules.filter(
        (r) => r.selectors.includes(`[data-anim="on"] ${s}`) && /play-state\s*:\s*running/.test(r.body),
      );
      expect(paused.length, s).toBe(1);
      expect(running.length, s).toBe(1);
    }
  });
});
