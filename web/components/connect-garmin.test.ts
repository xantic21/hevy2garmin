import { readFileSync } from "node:fs";
import { join } from "node:path";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, it, expect, vi } from "vitest";
import { DEFAULT_SSO_WORKER_URL } from "garmin-auth";

vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: () => {} }) }));

import { ConnectGarmin, loginServiceText, type GarminLoginService } from "./connect-garmin";

// Fork hardening: the browser sign-in never posts a Garmin ticket to a shared
// third-party Worker. It always asks this server's /api/garmin-ticket-exchange,
// which uses direct login or the owner's own Worker and otherwise refuses.
describe("Garmin browser sign-in", () => {
  const source = readFileSync(join(__dirname, "connect-garmin.tsx"), "utf8");

  it("exchanges the ticket only on this server", () => {
    expect(source).toContain('fetch(withBasePath("/api/garmin-ticket-exchange")');
  });

  it("contains no reference to the shared SSO Worker", () => {
    expect(source).not.toContain(new URL(DEFAULT_SSO_WORKER_URL).host);
    expect(source).not.toMatch(/workers\.dev/);
  });
});

// The form says where the email and password go, and it must match what this
// server does: it used to describe the upstream author's Cloudflare Worker,
// which this fork never uses.
describe("what the sign-in form says about the credentials", () => {
  const render = (loginService: GarminLoginService, connected = false) =>
    renderToStaticMarkup(createElement(ConnectGarmin, { connected, loginService })).replaceAll("&#x27;", "'");

  it("direct sign-in: the credentials go only to Garmin", () => {
    expect(loginServiceText("direct")).toMatch(/signs in to Garmin itself.*go only to Garmin.*none of them is stored/);
    expect(render("direct")).toContain(loginServiceText("direct"));
  });

  it("the owner's Worker is named by its setting, not as a third party's", () => {
    expect(loginServiceText("worker")).toContain("owner's own sign-in Worker (GARMIN_LOGIN_WORKER_URL)");
  });

  it("nothing configured: says how to set it up, as a note", () => {
    expect(loginServiceText("none")).toContain("H2G_DIRECT_GARMIN_LOGIN=1");
    expect(render("none")).toMatch(/<p class="text-xs text-warning" role="note">Garmin sign-in is not set up/);
  });

  it("shows where the credentials go on a reconnect too, and never the upstream Worker", () => {
    for (const service of ["direct", "worker", "none"] as const) {
      const html = render(service, true);
      // Setting names stand in their own fields; the sentence itself is unchanged.
      expect(html.replace(/<\/?(?:code|span)[^>]*>/g, "")).toContain(loginServiceText(service));
      expect(html).not.toMatch(/Cloudflare|drkostas|github\.com/);
    }
  });
});

describe("the settings page", () => {
  it("points to Setup for connecting instead of promising a later phase", () => {
    const settings = readFileSync(join(__dirname, "../app/settings/page.tsx"), "utf8");
    expect(settings).not.toMatch(/later phase/);
    expect(settings).toMatch(/<Link href="\/setup"[^>]*>\s*\{common\[language\]\.setup\}\s*<\/Link>/);
  });
});

// Audit H-24: no sign-in service, no active login form.
describe("Garmin login form without a sign-in service", () => {
  const html = (loginService: GarminLoginService) => renderToStaticMarkup(createElement(ConnectGarmin, { connected: false, loginService }));

  it("is off, and on where a service exists", () => {
    expect(html("none")).toContain("<fieldset disabled");
    expect(html("direct")).not.toContain("<fieldset disabled");
  });
});
