/**
 * Restoring a journal entry writes a backup back to Garmin. The panel used to
 * ask "OK = original · Cancel = the state just before this write" in a
 * window.confirm, so Cancel did not stop: it picked the pre-write backup and
 * went on to the typed confirmation. Now there are two labelled choices and a
 * Cancel that aborts, and nothing is sent unless RESTORE <id> is typed exactly.
 */
import { readFileSync } from "node:fs";
import path from "node:path";
import { createElement, isValidElement, type ReactElement, type ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { RestoreChoice, restoreBody, type RestoreSource } from "./strict-panel";

const fetchSpy = vi.fn();
beforeEach(() => {
  fetchSpy.mockReset();
  vi.stubGlobal("fetch", fetchSpy);
});
afterEach(() => vi.unstubAllGlobals());

/** The buttons of a rendered RestoreChoice, by their text, with their click handlers. */
function buttons(onChoose: (s: RestoreSource | null) => void): Map<string, () => void> {
  const found = new Map<string, () => void>();
  const walk = (node: ReactNode) => {
    if (Array.isArray(node)) return node.forEach(walk);
    if (!isValidElement(node)) return;
    const el = node as ReactElement<{ children?: ReactNode; onClick?: () => void }>;
    if (el.type === "button") found.set(String(([] as ReactNode[]).concat(el.props.children).join("")).trim(), el.props.onClick!);
    walk(el.props.children);
  };
  walk(RestoreChoice({ journalId: "j1", disabled: false, onChoose }));
  return found;
}

describe("RestoreChoice", () => {
  it("offers both backups by name and a Cancel", () => {
    expect([...buttons(() => {}).keys()]).toEqual(["Restore original…", "Restore pre-write state…", "Cancel"]);
    const html = renderToStaticMarkup(createElement(RestoreChoice, { journalId: "j1", disabled: false, onChoose: () => {} }));
    expect(html).toContain('role="group" aria-label="Restore journal j1"');
  });

  it("each button reports its own choice; Cancel reports none", () => {
    const chosen: Array<RestoreSource | null> = [];
    const b = buttons((s) => chosen.push(s));
    b.get("Restore original…")!();
    b.get("Restore pre-write state…")!();
    b.get("Cancel")!();
    expect(chosen).toEqual(["original", "pre_write", null]);
  });

  it("Cancel stays usable while another action is busy; the restore choices do not", () => {
    const html = renderToStaticMarkup(createElement(RestoreChoice, { journalId: "j1", disabled: true, onChoose: () => {} }));
    expect(html.match(/<button[^>]*disabled=""[^>]*>Restore/g)).toHaveLength(2);
    expect(html).toMatch(/<button type="button" class="oui-button oui-button-tonal">Cancel<\/button>/);
  });
});

describe("restoreBody: nothing is sent unless a backup is chosen and the phrase typed", () => {
  it("Cancel sends no request and does not even ask for the phrase", () => {
    let choice: RestoreSource | null | undefined;
    buttons((s) => (choice = s)).get("Cancel")!();
    const ask = vi.fn(() => "RESTORE j1");
    expect(restoreBody("j1", choice!, ask)).toBeNull();
    expect(ask).not.toHaveBeenCalled();
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it.each([null, "", "RESTORE", "RESTORE j2", "restore j1", " RESTORE j1"])("a prompt answered %j sends nothing", (typed) => {
    for (const source of ["original", "pre_write"] as const) expect(restoreBody("j1", source, () => typed)).toBeNull();
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it("the exact phrase gives the body for the chosen backup, and the prompt names that backup", () => {
    const asked: string[] = [];
    const ask = (m: string) => (asked.push(m), "RESTORE j1");
    expect(restoreBody("j1", "original", ask)).toEqual({ journalId: "j1", source: "original", confirm: "RESTORE j1" });
    expect(restoreBody("j1", "pre_write", ask)).toEqual({ journalId: "j1", source: "pre_write", confirm: "RESTORE j1" });
    expect(asked[0]).toMatch(/ORIGINAL backup[\s\S]*Type RESTORE j1 to confirm\.$/);
    expect(asked[1]).toMatch(/pre-write backup[\s\S]*Type RESTORE j1 to confirm\.$/);
  });

  it("the panel sends only the body restoreBody returns, after returning on null, and never uses window.confirm", () => {
    const src = readFileSync(path.join(__dirname, "strict-panel.tsx"), "utf8");
    expect(src).not.toContain("window.confirm(");
    expect(src.match(/post\("\/api\/strict\/restore"/g)).toHaveLength(1);
    expect(src).toMatch(/const body = restoreBody\([^)]*\)[^;]*\);\s*if \(!body\) return;[^]*?post\("\/api\/strict\/restore", body\)/);
  });
});
