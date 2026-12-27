/** Audit H-14, H-32, H-33: CI runs what it claims to run. */
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

const workflow = readFileSync(join(__dirname, "..", ".github", "workflows", "ci.yml"), "utf8");
/** The lines that are run, without comments. */
const lines = workflow.split("\n").filter((l) => !l.trim().startsWith("#"));

function dbTests(dir = ""): string[] {
  return readdirSync(join(__dirname, dir), { withFileTypes: true }).flatMap((entry) => {
    const path = dir ? `${dir}/${entry.name}` : entry.name;
    if (entry.isDirectory()) return ["node_modules", ".next"].includes(entry.name) ? [] : dbTests(path);
    return /\.db(\.[a-z]+)*\.test\.tsx?$/.test(entry.name) ? [path] : [];
  });
}

describe("ci.yml", () => {
  it("runs every database test in a job with a database", () => {
    const runs = lines.filter((l) => l.includes("TEST_DATABASE_URL=") && l.includes("vitest run")).flatMap((l) => l.split(/\s+/));
    const found = dbTests();
    expect(found.length).toBeGreaterThan(5);
    expect(found.filter((file) => !runs.includes(file))).toEqual([]);
  });

  it("checks that every negative control still finds its target", () => {
    expect(lines.some((l) => l.includes("tools/maintenance/strict_mutations.py --targets"))).toBe(true);
  });

  it("lets a pull request skip the browser runs only for documents, never for tools", () => {
    const patterns = [...workflow.matchAll(/grep -qvE '([^']+)' <<< "\$changed" \|\| run=false/g)].map((m) => new RegExp(m[1]));
    expect(patterns).toHaveLength(2);
    for (const skip of patterns) {
      for (const path of ["docs/a.md", "README.md"]) expect(skip.test(path), path).toBe(true);
      for (const path of ["tools/portfolio/policy.json", "tools/maintenance/strict_mutations.py", "web/app/page.tsx", "web/README.md"]) expect(skip.test(path), path).toBe(false);
    }
  });
});
