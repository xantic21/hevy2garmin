/**
 * A database that does not answer is not an empty account (#765). Workouts,
 * Routines and Setup read with `.catch(() => [])` (or not at all), so an outage
 * showed "nothing here" or crashed into Next's bare error screen. Each now shows
 * the explicit "database is not answering" state, and a fresh install whose
 * tables do not exist yet still shows its empty state.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";

const db = vi.hoisted(() => ({ fail: null as null | { code: string; message: string } }));
vi.mock("@/lib/db", () => {
  const sql = () =>
    db.fail ? Promise.reject(Object.assign(new Error(db.fail.message), { code: db.fail.code })) : Promise.resolve([]);
  return { getDb: () => sql };
});
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: () => {}, replace: () => {}, push: () => {} }) }));
// The pages call connection() to force a dynamic render; it throws outside a request scope.
vi.mock("next/server", async (importOriginal) => ({
  ...(await importOriginal<typeof import("next/server")>()),
  connection: async () => {},
}));

import WorkoutsPage from "./workouts/page";
import RoutinesPage from "./routines/page";
import SetupPage from "./setup/page";
import { ErrorView } from "@/components/error-view";

const OUTAGE = { code: "XX000", message: "Your account or project has exceeded the quota" };
const FRESH = { code: "42P01", message: 'relation "synced_workouts" does not exist' };
const DOWN = "The database is not answering";

beforeEach(() => {
  db.fail = null;
  vi.spyOn(console, "error").mockImplementation(() => {});
});

describe.each([
  ["Workouts", () => WorkoutsPage(), "No workouts recorded yet"],
  ["Routines", () => RoutinesPage(), "No routines synced yet"],
] as const)("%s", (_name, render, empty) => {
  it("says the database is not answering instead of showing the empty state", async () => {
    db.fail = OUTAGE;
    const html = renderToStaticMarkup(await render());
    expect(html).toContain(DOWN);
    expect(html).toContain('role="alert"');
    expect(html).not.toContain(empty);
  });

  it("still shows the empty state on a fresh install whose tables do not exist yet", async () => {
    db.fail = FRESH;
    const html = renderToStaticMarkup(await render());
    expect(html).toContain(empty);
    expect(html).not.toContain(DOWN);
  });
});

describe("Setup", () => {
  // As deployed: a Vercel runtime with a dashboard password (synthetic). Without the
  // password a production runtime shows "Set a password first" instead; pinned here so
  // the result does not depend on whether the runner sets VERCEL (CI's web job does).
  beforeEach(() => {
    vi.stubEnv("VERCEL", "1");
    vi.stubEnv("H2G_PASSWORD", "synthetic-setup-password");
    vi.stubEnv("DEMO_MODE", "");
  });
  afterEach(() => vi.unstubAllEnvs());

  it("says the database is not answering instead of crashing", async () => {
    db.fail = OUTAGE;
    const html = renderToStaticMarkup(await SetupPage());
    expect(html).toContain(DOWN);
  });

  it("renders the connect forms on a fresh install", async () => {
    db.fail = FRESH;
    const html = renderToStaticMarkup(await SetupPage());
    expect(html).not.toContain(DOWN);
    expect(html).toContain("Garmin Connect");
  });
});

describe("the error boundary (app/error.tsx)", () => {
  it("offers a retry and never prints the error's message or stack", () => {
    const error = Object.assign(new Error("password authentication failed for user neon_owner"), { digest: "1234567890" });
    const html = renderToStaticMarkup(<ErrorView error={error} retry={() => {}} />);
    expect(html).toContain("Try again");
    expect(html).toContain('role="alert"');
    expect(html).toContain("1234567890");
    expect(html).not.toContain("password authentication");
    expect(html).not.toContain("neon_owner");
    expect(html).not.toMatch(/at \w+ \(/); // no stack frames
  });

  it("works for a thrown value that is not an Error", () => {
    expect(renderToStaticMarkup(<ErrorView error="boom" retry={() => {}} />)).not.toContain("boom");
    expect(renderToStaticMarkup(<ErrorView error={null} retry={() => {}} />)).toContain("Try again");
  });
});
