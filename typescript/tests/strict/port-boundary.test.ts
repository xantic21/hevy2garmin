/**
 * The first large upstream port (engine 0.19 to 0.24) brought new code that can
 * write to Garmin: planned workouts, calendar entries and the in-place resend.
 * The library carries it; a strict deployment's network boundary still refuses
 * all of it, inside a write capability too. And the photo upload stays out.
 */
import { afterEach, describe, expect, it, vi } from "vitest";
import * as engine from "../../src";
import { classifyGarminRequest, installStrictGarminFirewall, StrictModeViolation, withGarminWriteCapability } from "../../src/strict";
import { deleteConnectApi } from "../../src/garmin";

const API = "https://connectapi.garmin.com";
const fakeClient = () => ({ domain: "garmin.com", di_token: "t", refreshDiToken: async () => {} }) as never;
let restore: (() => void) | null = null;
afterEach(() => {
  restore?.();
  restore = null;
});

describe("the port adds no Garmin write to a strict deployment", () => {
  it.each([
    ["create a planned workout", "POST", "/workout-service/workout"],
    ["delete a planned workout", "DELETE", "/workout-service/workout/7"],
    ["schedule a workout", "POST", "/workout-service/schedule/7"],
    ["remove a calendar entry", "DELETE", "/workout-service/schedule/9"],
    ["attach a photo", "POST", "/activity-service/activity/5/image"],
  ])("refuses to %s", (_name, method, path) => {
    expect(classifyGarminRequest(`${API}${path}`, { method, body: "{}" }).kind).toBe("forbidden");
  });

  it("the routine gateway's delete never reaches the network, inside a capability either", async () => {
    const network = vi.fn(async () => new Response(null, { status: 204 }));
    const original = globalThis.fetch;
    globalThis.fetch = network as unknown as typeof fetch;
    const uninstall = installStrictGarminFirewall(globalThis);
    restore = () => {
      uninstall();
      globalThis.fetch = original;
    };
    for (const path of ["/workout-service/workout/7", "/workout-service/schedule/9", "/activity-service/activity/5"]) {
      await expect(deleteConnectApi(fakeClient(), path)).rejects.toBeInstanceOf(StrictModeViolation);
      await expect(
        withGarminWriteCapability({ activityId: 5, allow: new Set(["exercise_sets", "metadata"] as const) }, () => deleteConnectApi(fakeClient(), path)),
      ).rejects.toBeInstanceOf(StrictModeViolation);
    }
    expect(network).not.toHaveBeenCalled();
  });

  it("has no photo upload", () => {
    for (const name of ["syncWorkoutPhotos", "sqlPhotoStore", "photoActivityId"]) expect(engine).not.toHaveProperty(name);
  });
});
