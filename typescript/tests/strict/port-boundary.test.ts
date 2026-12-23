/**
 * The first large upstream port (engine 0.19 to 0.24) brought new code that can
 * write to Garmin: planned workouts, calendar entries and the in-place resend.
 * The library carries it; a strict deployment's network boundary still refuses
 * all of it, inside a write capability too. And the photo upload stays out.
 */
import { GarminClient } from "garmin-auth";
import { afterEach, describe, expect, it, vi } from "vitest";
import * as engine from "../../src";
import { routineGateway } from "../../src/routines";
import { classifyGarminRequest, installStrictGarminFirewall, StrictModeViolation, withGarminWriteCapability } from "../../src/strict";
import { deleteConnectApi, pushExerciseSets, renameActivity } from "../../src/garmin";
import { resendIntoActivity } from "../../src/sync";
import { mockGateway, WORKOUT } from "../sync/helpers";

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

  /** Every request the engine would send, behind the strict firewall. */
  function guardedNetwork() {
    const network = vi.fn(async (_url: unknown, _init?: RequestInit) => new Response("{}", { status: 200 }));
    const original = globalThis.fetch;
    globalThis.fetch = network as unknown as typeof fetch;
    const uninstall = installStrictGarminFirewall(globalThis);
    restore = () => {
      uninstall();
      globalThis.fetch = original;
    };
    return network;
  }

  it("the routine gateway's create and schedule never reach the network", async () => {
    const network = guardedNetwork();
    const client = new GarminClient();
    client.di_token = "synthetic";
    const gateway = routineGateway(client, { minIntervalMs: 0 });
    await expect(gateway.createWorkout({ workoutName: "x" })).rejects.toBeInstanceOf(StrictModeViolation);
    await expect(gateway.schedule("7", "2026-12-24")).rejects.toBeInstanceOf(StrictModeViolation);
    await expect(gateway.unschedule("9")).rejects.toBeInstanceOf(StrictModeViolation);
    await expect(gateway.deleteWorkout("7")).rejects.toBeInstanceOf(StrictModeViolation);
    expect(network).not.toHaveBeenCalled();
  });

  it("a resend through the engine writes nothing without a capability", async () => {
    const network = guardedNetwork();
    const listed = {
      activityId: 4242,
      activityName: "Old",
      startTimeGMT: "2026-08-01 10:00:00",
      duration: 3600,
      activityType: { typeKey: "strength_training" },
      manufacturer: "GARMIN",
    };
    const gw = mockGateway();
    gw.activity.mockResolvedValue(listed);
    gw.activitiesByDate.mockResolvedValue([listed]);
    const putSets = vi.fn((id: number, payload: unknown) => pushExerciseSets(fakeClient(), id, payload as never));
    const rename = vi.fn((id: number, name: string) => renameActivity(fakeClient(), id, name));
    const outcome = await resendIntoActivity(
      { ...gw, putExerciseSets: putSets, rename },
      WORKOUT,
      4242,
    ).catch((error: unknown) => ({ status: "error", error }));
    expect(outcome.status).toBe("error");
    expect(putSets.mock.calls.length + rename.mock.calls.length).toBeGreaterThan(0);
    expect(network).not.toHaveBeenCalled();
  });

  it("has no photo upload", () => {
    for (const name of ["syncWorkoutPhotos", "sqlPhotoStore", "photoActivityId"]) expect(engine).not.toHaveProperty(name);
  });
});
