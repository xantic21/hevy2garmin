/**
 * Every page names itself in the document title ("Workouts · hevy2garmin"), so
 * a browser tab, a bookmark and a screen reader's page announcement say which
 * page it is (WCAG 2.4.2). Before this every page was titled "hevy2garmin".
 * The metadata title must match the page's own <h1>, so the two cannot drift.
 */
import { readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

const APP = __dirname;
// app/page.tsx only redirects to /dashboard. app/login is a client page, which
// cannot export metadata: its title comes from app/login/layout.tsx (checked below).
const EXEMPT = new Set(["page.tsx", "login/page.tsx"]);

function pages(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const full = path.join(dir, name);
    if (statSync(full).isDirectory()) return pages(full);
    return name === "page.tsx" ? [full] : [];
  });
}

describe("page titles", () => {
  it("the layout puts the app name after each page's own title", () => {
    const layout = readFileSync(path.join(APP, "layout.tsx"), "utf8");
    expect(layout).toMatch(/title:\s*\{\s*default:\s*"hevy2garmin",\s*template:\s*"%s · hevy2garmin"\s*\}/);
  });

  const titled = pages(APP)
    .map((f) => path.relative(APP, f))
    .filter((rel) => !EXEMPT.has(rel));

  it("covers every page but the exempt ones (the check is not vacuous)", () => {
    expect(titled.length).toBeGreaterThanOrEqual(7);
  });

  it.each(titled)("%s exports a title that matches its heading", (rel) => {
    const text = readFileSync(path.join(APP, rel), "utf8");
    const title = /export const metadata: Metadata = \{ title: "([^"]+)" \};/.exec(text)?.[1];
    if (title) return expect(text).toContain(`<h1 className="oui-title">${title}</h1>`);
    // A bilingual page takes the title and the heading from the same catalog entry.
    const key = /return \{ title: \w+\[await requestLanguage\(\)\]\.(\w+) \};/.exec(text)?.[1];
    expect(key, "generateMetadata returning the catalog title").toBeTruthy();
    expect(text).toContain(`<h1 className="oui-title">{t.${key}}</h1>`);
  });

  it("the global error page, which replaces the layout, sets its own title", () => {
    expect(readFileSync(path.join(APP, "global-error.tsx"), "utf8")).toContain("<title>{`${system[language].errorTitle} · hevy2garmin`}</title>");
  });

  it("the sign-in page is titled by its layout", () => {
    expect(readFileSync(path.join(APP, "login", "layout.tsx"), "utf8")).toMatch(/return \{ title: access\[await requestLanguage\(\)\]\.loginTitle \};/);
    expect(readFileSync(path.join(APP, "login", "page.tsx"), "utf8")).toContain(`<h1 className="oui-title mb-1">{t.loginTitle}</h1>`);
  });
});
