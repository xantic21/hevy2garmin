import { afterEach, describe, expect, it, vi } from "vitest";
import {
  classifyGarminRequest,
  createStrictFetch,
  FIREWALL_SELFTEST_HEVY_HOST,
  FIREWALL_SELFTEST_HOST,
  firewallSelfTest,
  firewallStats,
  installStrictGarminFirewall,
  isStrictFirewallInstalled,
  StrictModeViolation,
  withGarminWriteCapability,
} from "../../src/strict";
import { HevyClient } from "../../src/hevy";
import { deleteActivity, pushExerciseSets, renameActivity, updateActivityMetadata, uploadFit } from "../../src/garmin";

const API = "https://connectapi.garmin.com";
const put = (body: unknown) => ({
  method: "POST",
  headers: { "Content-Type": "application/json", "X-HTTP-Method-Override": "PUT" },
  body: JSON.stringify(body),
});

describe("classifyGarminRequest", () => {
  it("passes non-Garmin hosts, reads and authentication", () => {
    expect(classifyGarminRequest("https://api.hevyapp.com/v1/workouts").kind).toBe("not_garmin");
    expect(classifyGarminRequest("https://api.github.com/repos/x/y/dispatches", { method: "POST" }).kind).toBe("not_garmin");
    expect(classifyGarminRequest("https://evilgarmin.com/x", { method: "DELETE" }).kind).toBe("not_garmin");
    expect(classifyGarminRequest(`${API}/activity-service/activity/1/exerciseSets`).kind).toBe("read");
    expect(classifyGarminRequest("https://diauth.garmin.com/di-oauth2-service/oauth/token", { method: "POST" }).kind).toBe("auth");
    expect(classifyGarminRequest(`${API}/oauth-service/oauth/exchange/user/2.0`, { method: "POST" }).kind).toBe("auth");
  });

  it.each([
    ["FIT upload", `${API}/upload-service/upload/.fit`, { method: "POST", body: "x" }],
    ["activity delete", `${API}/activity-service/activity/5`, { method: "DELETE" }],
    ["delete via override", `${API}/activity-service/activity/5`, { method: "POST", headers: { "x-http-method-override": "DELETE" } }],
    ["workout create", `${API}/workout-service/workout`, { method: "POST", body: "{}" }],
    ["workout schedule", `${API}/workout-service/schedule/7`, { method: "POST", body: "{}" }],
    ["gear link", `${API}/gear-service/gear/link/a/activity/5`, { method: "PUT" }],
    ["activity type change", `${API}/activity-service/activity/5`, put({ activityId: 5, activityTypeDTO: { typeKey: "running" } })],
    ["sets for another id", `${API}/activity-service/activity/5/exerciseSets`, put({ activityId: 6, exerciseSets: [] })],
    ["opaque body", `${API}/activity-service/activity/5/exerciseSets`, { method: "PUT", body: new Uint8Array([1]) as unknown as BodyInit }],
    ["GET with write override", `${API}/activity-service/activity/5`, { method: "GET", headers: { "X-HTTP-Method-Override": "PUT" } }],
  ])("forbids %s", (_name, url, init) => {
    expect(classifyGarminRequest(url, init as RequestInit).kind).toBe("forbidden");
  });

  it("recognises exactly the two strict writes", () => {
    expect(classifyGarminRequest(`${API}/activity-service/activity/5/exerciseSets`, put({ activityId: 5, exerciseSets: [] }))).toEqual({
      kind: "write",
      write: "exercise_sets",
      activityId: 5,
    });
    expect(classifyGarminRequest(`${API}/activity-service/activity/5`, put({ activityId: 5, activityName: "Push", description: "x" }))).toEqual({
      kind: "write",
      write: "metadata",
      activityId: 5,
    });
  });
});

describe("createStrictFetch", () => {
  const ok = () => vi.fn(async () => new Response(null, { status: 204 }));

  it("never reaches the network for a refused request", async () => {
    const base = ok();
    const f = createStrictFetch(base as unknown as typeof fetch);
    await expect(f(`${API}/upload-service/upload/.fit`, { method: "POST" })).rejects.toBeInstanceOf(StrictModeViolation);
    await expect(f(`${API}/activity-service/activity/5`, { method: "DELETE" })).rejects.toBeInstanceOf(StrictModeViolation);
    expect(base).not.toHaveBeenCalled();
  });

  it("admits a write only inside a scope for that activity and kind", async () => {
    const base = ok();
    const f = createStrictFetch(base as unknown as typeof fetch);
    const url = `${API}/activity-service/activity/5/exerciseSets`;
    await expect(f(url, put({ activityId: 5, exerciseSets: [] }))).rejects.toThrow(/outside a capability scope/);
    await expect(
      withGarminWriteCapability({ activityId: 6, allow: new Set(["exercise_sets"]) }, () => f(url, put({ activityId: 5, exerciseSets: [] }))),
    ).rejects.toThrow(/not 5/);
    await expect(
      withGarminWriteCapability({ activityId: 5, allow: new Set(["metadata"]) }, () => f(url, put({ activityId: 5, exerciseSets: [] }))),
    ).rejects.toThrow(/not granted/);
    expect(base).not.toHaveBeenCalled();
    await withGarminWriteCapability({ activityId: 5, allow: new Set(["exercise_sets"]) }, () => f(url, put({ activityId: 5, exerciseSets: [] })));
    expect(base).toHaveBeenCalledTimes(1);
  });

  it("isolates concurrent scopes from each other", async () => {
    const base = ok();
    const f = createStrictFetch(base as unknown as typeof fetch);
    let release!: () => void;
    const gate = new Promise<void>((r) => (release = r));
    const holder = withGarminWriteCapability({ activityId: 5, allow: new Set(["exercise_sets"]) }, async () => {
      await gate;
      return f(`${API}/activity-service/activity/5/exerciseSets`, put({ activityId: 5, exerciseSets: [] }));
    });
    // A request that starts while the other scope is open is NOT inside it.
    const outsider = f(`${API}/activity-service/activity/5/exerciseSets`, put({ activityId: 5, exerciseSets: [] }));
    await expect(outsider).rejects.toBeInstanceOf(StrictModeViolation);
    release();
    await holder;
    expect(base).toHaveBeenCalledTimes(1);
  });
});

describe("installStrictGarminFirewall over the real Garmin functions", () => {
  let uninstall: () => void = () => {};
  afterEach(() => uninstall());

  const fakeClient = () =>
    ({
      domain: "garmin.com",
      di_token: "t",
      refreshDiToken: async () => {},
      connectapi: async () => [],
    }) as never;

  it("refuses upload, delete and out-of-scope edits made by the engine's own functions", async () => {
    const network = vi.fn(async () => new Response(JSON.stringify({}), { status: 200 }));
    const target = { fetch: network as unknown as typeof fetch };
    uninstall = installStrictGarminFirewall(target);
    const original = globalThis.fetch;
    globalThis.fetch = target.fetch;
    try {
      expect(isStrictFirewallInstalled(target)).toBe(true);
      await expect(uploadFit(fakeClient(), new Uint8Array([1, 2]), undefined)).rejects.toBeInstanceOf(StrictModeViolation);
      await expect(deleteActivity(fakeClient(), 5)).rejects.toBeInstanceOf(StrictModeViolation);
      await expect(renameActivity(fakeClient(), 5, "x")).rejects.toBeInstanceOf(StrictModeViolation);
      await expect(pushExerciseSets(fakeClient(), 5, { activityId: 5, exerciseSets: [] })).rejects.toBeInstanceOf(StrictModeViolation);
      expect(network).not.toHaveBeenCalled();
      await withGarminWriteCapability({ activityId: 5, allow: new Set(["exercise_sets", "metadata"]) }, async () => {
        await pushExerciseSets(fakeClient(), 5, { activityId: 5, exerciseSets: [] });
        await updateActivityMetadata(fakeClient(), 5, { activityName: "Push" });
      });
      expect(network).toHaveBeenCalledTimes(2);
      // Installing twice is a no-op, not a double wrap.
      installStrictGarminFirewall(target)();
      expect(isStrictFirewallInstalled(target)).toBe(true);
    } finally {
      globalThis.fetch = original;
    }
  });
});

describe("one process, several copies of the engine (bundlers)", () => {
  it("a capability opened by one copy is honoured by a firewall another copy installed", async () => {
    const { vi: v } = await import("vitest");
    v.resetModules();
    const copyA = await import("../../src/strict/firewall");
    v.resetModules();
    const copyB = await import("../../src/strict/firewall");
    expect(copyA).not.toBe(copyB);
    const network = v.fn(async () => new Response(null, { status: 204 }));
    const target = { fetch: network as unknown as typeof fetch };
    copyA.installStrictGarminFirewall(target);
    const url = "https://connectapi.garmin.com/activity-service/activity/5/exerciseSets";
    const init = { method: "POST", headers: { "X-HTTP-Method-Override": "PUT" }, body: JSON.stringify({ activityId: 5, exerciseSets: [] }) };
    await copyB.withGarminWriteCapability({ activityId: 5, allow: new Set(["exercise_sets"]) }, () => target.fetch(url, init));
    expect(network).toHaveBeenCalledTimes(1);
    // A refusal thrown by copy A is recognised by copy B.
    const err = await target.fetch("https://connectapi.garmin.com/upload-service/upload/.fit", { method: "POST" }).catch((e) => e);
    expect(copyB.isStrictModeViolation(err)).toBe(true);
    // Counters are shared too.
    expect(copyA.firewallStats().blocked).toBe(copyB.firewallStats().blocked);
  });

  it("the self-test proves enforcement without touching the network", async () => {
    const { vi: v } = await import("vitest");
    const network = v.fn(async () => {
      throw new TypeError("getaddrinfo ENOTFOUND h2g-firewall-selftest.invalid");
    });
    const bare = { fetch: network as unknown as typeof fetch };
    expect(await firewallSelfTest(bare)).toBe(false);
    installStrictGarminFirewall(bare);
    const before = network.mock.calls.length;
    const counted = firewallStats().blocked;
    expect(await firewallSelfTest(bare)).toBe(true);
    expect(network.mock.calls.length).toBe(before);
    expect(firewallStats().blocked).toBe(counted); // its own requests are not blocked attempts
  });

  // One rule missing is not "enforced", whichever it is.
  it.each([["Garmin", FIREWALL_SELFTEST_HOST], ["Hevy", FIREWALL_SELFTEST_HEVY_HOST]])("the self-test fails when writes to %s pass", async (_name, open) => {
    const guarded = { fetch: (async () => new Response(null, { status: 200 })) as typeof fetch };
    installStrictGarminFirewall(guarded);
    const strict = guarded.fetch;
    const leaky = { fetch: (async (i: RequestInfo | URL, init?: RequestInit) => (new URL(String(i)).hostname === open ? new Response(null, { status: 200 }) : strict(i, init))) as typeof fetch };
    expect(await firewallSelfTest(leaky)).toBe(false);
    expect(await firewallSelfTest(guarded)).toBe(true);
  });

  it("re-wraps when something else became the outer fetch, so the policy is always first", async () => {
    const { vi: v } = await import("vitest");
    const network = v.fn(async () => new Response(null, { status: 200 }));
    const target = { fetch: network as unknown as typeof fetch };
    installStrictGarminFirewall(target);
    const inner = target.fetch;
    target.fetch = ((i: RequestInfo | URL, init?: RequestInit) => inner(i, init)) as typeof fetch; // e.g. Next's cache patch
    expect(isStrictFirewallInstalled(target)).toBe(false);
    installStrictGarminFirewall(target);
    expect(isStrictFirewallInstalled(target)).toBe(true);
    expect(await firewallSelfTest(target)).toBe(true);
  });
});

describe("closed re-audit finding #2", () => {
  it("an uninspectable target is refused, not waved through", () => {
    const weird = { toString: () => "::not a url::" };
    expect(classifyGarminRequest(weird, { method: "POST" }).kind).toBe("forbidden");
  });

  it("a URL-like object is classified by its string form", () => {
    const like = { toString: () => "https://connectapi.garmin.com/upload-service/upload/.fit" };
    expect(classifyGarminRequest(like, { method: "POST" }).kind).toBe("forbidden");
  });

  it("a trailing-dot host is still Garmin", () => {
    expect(classifyGarminRequest("https://connectapi.garmin.com./upload-service/upload/.fit", { method: "POST" }).kind).toBe("forbidden");
    expect(classifyGarminRequest("https://CONNECTAPI.GARMIN.COM../activity-service/activity/5", { method: "DELETE" }).kind).toBe("forbidden");
  });

  it("the override header never turns another real method into an allowed write", () => {
    const body = JSON.stringify({ activityId: 123, activityName: "x" });
    for (const method of ["DELETE", "PATCH", "OPTIONS"]) {
      expect(
        classifyGarminRequest(`${API}/activity-service/activity/123`, { method, headers: { "X-HTTP-Method-Override": "PUT" }, body }).kind,
        method,
      ).toBe("forbidden");
    }
    expect(classifyGarminRequest(`${API}/activity-service/activity/123`, { method: "PUT", headers: { "x-http-method-override": " put " }, body }).kind).toBe("write");
    expect(classifyGarminRequest(`${API}/activity-service/activity/123`, { method: "PUT", headers: { "X-HTTP-Method-Override": "DELETE" }, body }).kind).toBe("forbidden");
  });
});

describe("staging transport (review round 2, synthetic staging)", () => {
  afterEach(async () => {
    const { setStrictTransport } = await import("../../src/strict");
    setStrictTransport(null);
  });

  it("allowed requests go to the transport, never to the network; refused ones reach neither", async () => {
    const { setStrictTransport, strictTransportActive } = await import("../../src/strict");
    const network = vi.fn(async () => new Response("network"));
    const transport = vi.fn(async () => new Response("simulated"));
    const f = createStrictFetch(network as unknown as typeof fetch);
    expect(strictTransportActive()).toBe(false);
    setStrictTransport(transport as unknown as typeof fetch);
    expect(strictTransportActive()).toBe(true);

    expect(await (await f(`${API}/activity-service/activity/7`)).text()).toBe("simulated");
    expect(await (await f("https://api.hevyapp.com/v1/workouts")).text()).toBe("simulated");
    await withGarminWriteCapability({ activityId: 7, allow: ["exercise_sets"] }, async () => {
      await f(`${API}/activity-service/activity/7/exerciseSets`, put({ activityId: 7, exerciseSets: [] }));
    });
    await expect(f(`${API}/upload-service/upload/.fit`, { method: "POST", body: "x" })).rejects.toBeInstanceOf(StrictModeViolation);
    await expect(f(`${API}/activity-service/activity/7`, { method: "DELETE" })).rejects.toBeInstanceOf(StrictModeViolation);
    expect(transport).toHaveBeenCalledTimes(3);
    expect(network).not.toHaveBeenCalled();
    expect(await firewallSelfTest({ fetch: f })).toBe(true);

    setStrictTransport(null);
    expect(await (await f(`${API}/activity-service/activity/7`)).text()).toBe("network");
  });

  it("the hard stop still beats the transport", async () => {
    const { setStrictTransport } = await import("../../src/strict");
    const transport = vi.fn(async () => new Response("simulated"));
    setStrictTransport(transport as unknown as typeof fetch);
    const f = createStrictFetch(vi.fn() as unknown as typeof fetch);
    vi.stubEnv("H2G_STRICT_STOP", "1");
    try {
      await withGarminWriteCapability({ activityId: 7, allow: ["exercise_sets"] }, async () => {
        await expect(f(`${API}/activity-service/activity/7/exerciseSets`, put({ activityId: 7, exerciseSets: [] }))).rejects.toBeInstanceOf(StrictModeViolation);
      });
    } finally {
      vi.unstubAllEnvs();
    }
    expect(transport).not.toHaveBeenCalled();
  });
});

// Audit H-19: header containers and encoded separators must not turn a write into a read or a login.
describe("classifyGarminRequest: headers and paths that hide the method", () => {
  const url = `${API}/activity-service/activity/5`;
  const twice = { "X-HTTP-Method-Override": "GET", "x-http-method-override": "DELETE" };

  it.each([
    ["override in a Map", { method: "GET", headers: new Map([["X-HTTP-Method-Override", "DELETE"]]) as unknown as HeadersInit }],
    ["override given twice", { method: "GET", headers: twice }],
    ["override twice as pairs", { method: "GET", headers: Object.entries(twice) as [string, string][] }],
  ])("forbids %s", (_name, init) => {
    expect(classifyGarminRequest(url, init as RequestInit).kind).toBe("forbidden");
  });

  // A header set fetch itself could not read tells nothing about the method, so it is no "no override".
  it.each([
    ["a pair without a value", [["X-HTTP-Method-Override"]]],
    ["a name that is none", { "X-HTTP-Method Override": "DELETE" }],
    ["something else altogether", 5],
  ])("forbids headers that cannot be read: %s", (_name, headers) => {
    for (const method of ["GET", "POST"]) {
      expect(classifyGarminRequest(url, { method, headers: headers as unknown as HeadersInit })).toEqual({ kind: "forbidden", reason: "request headers are not inspectable" });
    }
  });

  it.each(["..%2f..%2factivity-service%2factivity%2f5", "..%5C..%5Cactivity"])("forbids an encoded separator under the login path: %s", (tail) => {
    expect(classifyGarminRequest(`${API}/oauth-service/oauth/${tail}`, { method: "DELETE" }).kind).toBe("forbidden");
  });
});

// The rule holds for every method: a read or an allowed write must not reach another path further on.
describe("classifyGarminRequest: a path that may be read on as another one", () => {
  it.each(["5%2f..%2f6", "5%5C..%5C6", "5%252f6", "5;jsessionid=1"])("forbids %s, also as a read", (tail) => {
    expect(classifyGarminRequest(`${API}/activity-service/activity/${tail}`, { method: "GET" }).kind).toBe("forbidden");
  });
});

// Sign-in passes by an exact list, not by host or path prefix.
describe("classifyGarminRequest: the sign-in requests that pass", () => {
  const SSO = "https://sso.garmin.com";
  it.each([
    `${SSO}/mobile/api/login?clientId=x`,
    `${SSO}/mobile/api/mfa/verifyCode`,
    `${SSO}/portal/api/login`,
    `${SSO}/portal/api/mfa/verifyCode`,
    "https://diauth.garmin.com/di-oauth2-service/oauth/token",
    `${API}/oauth-service/oauth/exchange/user/2.0`,
  ])("passes a POST to %s", (url) => {
    expect(classifyGarminRequest(url, { method: "POST" }).kind).toBe("auth");
    expect(classifyGarminRequest(url, { method: "DELETE" }).kind).toBe("forbidden");
  });

  it.each([
    `${SSO}/portal/api/other`,
    `${SSO}/portal/api/login/..;/x`,
    `${API}/oauth-service/oauth/..;/..;/activity-service/activity/5`,
    `${API}/oauth-service/oauth/..%252f..%252factivity-service%252factivity%252f5`,
    `${API}/di-oauth2-service/oauth/grant/service_ticket`,
    "https://diauth.garmin.com/anything",
  ])("forbids a POST to %s", (url) => {
    expect(classifyGarminRequest(url, { method: "POST" }).kind).toBe("forbidden");
  });

  // Each path is compared whole: what starts with it is another request.
  it.each([
    `${SSO}/mobile/api/login`,
    `${SSO}/mobile/api/mfa/verifyCode`,
    `${SSO}/portal/api/login`,
    `${SSO}/portal/api/mfa/verifyCode`,
    "https://diauth.garmin.com/di-oauth2-service/oauth/token",
    `${API}/oauth-service/oauth/exchange/user/2.0`,
  ])("forbids a POST below or beside %s", (url) => {
    for (const tail of ["/", "/revoke", "s", ".json"]) expect(classifyGarminRequest(url + tail, { method: "POST" }).kind, tail).toBe("forbidden");
  });

  it.each(["X-HTTP-Method", "X-Method-Override"])("forbids the header %s", (name) => {
    expect(classifyGarminRequest(`${API}/activity-service/activity/5`, { method: "GET", headers: { [name]: "DELETE" } }).kind).toBe("forbidden");
  });

  it("forbids a method named in the query", () => {
    expect(classifyGarminRequest(`${API}/activity-service/activity/5?_method=DELETE`).kind).toBe("forbidden");
  });
});

// The two writes pass only as the engine sends them.
describe("classifyGarminRequest: the two writes, exactly", () => {
  const sets = "/activity-service/activity/5/exerciseSets";
  const meta = "/activity-service/activity/5";
  const kind = (url: string, body: unknown) => classifyGarminRequest(url, put(body)).kind;

  it.each(["https://connectapi.garmin.com", "https://connectapi.garmin.cn"])("pass to %s", (host) => {
    expect(kind(`${host}${sets}`, { activityId: 5, exerciseSets: [] })).toBe("write");
    expect(kind(`${host}${meta}`, { activityId: "5", description: "x" })).toBe("write");
  });

  it.each(["https://connect.garmin.com", "https://sso.garmin.com", "https://connectapi.garmin.com.", "https://connectapi.garmin.com:8443", "http://connectapi.garmin.com"])(
    "are refused to %s",
    (host) => {
      expect(kind(`${host}${sets}`, { activityId: 5, exerciseSets: [] })).toBe("forbidden");
      expect(kind(`${host}${meta}`, { activityId: 5, description: "x" })).toBe("forbidden");
    },
  );

  it.each([[[5]], ["5.0"], [" 5 "], ["0x5"], ["05"], [true], [null], [undefined]])("are refused with the activityId %j", (activityId) => {
    expect(kind(`${API}${sets}`, { activityId, exerciseSets: [] })).toBe("forbidden");
    expect(kind(`${API}${meta}`, { activityId, description: "x" })).toBe("forbidden");
  });

  it("are refused when the body names another activity further down", () => {
    const body = (inner: unknown) => ({ activityId: 5, exerciseSets: [{ setType: "ACTIVE", exercises: [inner] }] });
    expect(kind(`${API}${sets}`, body({ activityId: 6 }))).toBe("forbidden");
    for (const key of ["activityID", "activity_id", "ACTIVITY_ID", "activityid"]) {
      expect(kind(`${API}${sets}`, body({ [key]: "6" })), key).toBe("forbidden");
      expect(kind(`${API}${sets}`, body({ [key]: "5" })), key).toBe("write");
    }
    // What a backup may hold: the same id, or an empty one.
    expect(kind(`${API}${sets}`, body({ activityId: 5 }))).toBe("write");
    expect(kind(`${API}${sets}`, body({ activityId: null }))).toBe("write");
  });

  it("follow no redirect; a read may", async () => {
    const seen: Array<RequestInit | undefined> = [];
    const f = createStrictFetch((async (_u: unknown, init?: RequestInit) => {
      seen.push(init);
      return new Response(null, { status: 204 });
    }) as unknown as typeof fetch);
    const init = put({ activityId: 5, exerciseSets: [] });
    const named = put({ activityId: 5, activityName: "Push", description: "x" });
    await withGarminWriteCapability({ activityId: 5, allow: new Set(["exercise_sets"]) }, () => f(`${API}${sets}`, init));
    await withGarminWriteCapability({ activityId: 5, allow: new Set(["metadata"]) }, () => f(`${API}${meta}`, named));
    await f(`${API}${sets}`);
    expect(seen).toEqual([{ ...init, redirect: "error" }, { ...named, redirect: "error" }, undefined]);
  });
});

describe("classifyGarminRequest: a sign-in request with another method in its header", () => {
  it.each(["DELETE", "PUT"])("is refused: %s", (method) => {
    const init = { method: "POST", headers: { "X-HTTP-Method-Override": method }, body: "{}" };
    expect(classifyGarminRequest("https://sso.garmin.com/mobile/api/login", init).kind).toBe("forbidden");
    expect(classifyGarminRequest("https://diauth.garmin.com/di-oauth2-service/oauth/token", init).kind).toBe("forbidden");
  });
});

// The engine can edit a workout on Hevy (HevyClient.updateWorkout). In strict mode Hevy is the source and is only read.
describe("Hevy is only read", () => {
  const HEVY = "https://api.hevyapp.com/v1/workouts/w1";

  it.each(["PUT", "POST", "PATCH", "DELETE", "put", "OPTIONS"])("refuses %s before it reaches the network", async (method) => {
    const base = vi.fn(async () => new Response("{}"));
    await expect(createStrictFetch(base as unknown as typeof fetch)(HEVY, { method, body: "{}" })).rejects.toThrow("Hevy request refused by strict mode firewall: Hevy is only read in strict mode");
    expect(base).not.toHaveBeenCalled();
  });

  it.each([
    ["a write named in the header", HEVY, { headers: { "X-HTTP-Method-Override": "PUT" } }],
    ["a write named in another header", HEVY, { headers: { "X-Method-Override": "PUT" } }],
    ["a write named in the query", `${HEVY}?_method=PUT`, {}],
    ["the same host with a trailing dot", "https://API.hevyapp.com./v1/workouts/w1", { method: "PUT" }],
    ["another host of the domain", "https://hevyapp.com/v1/workouts/w1", { method: "PUT" }],
    ["a Request object", new Request(HEVY, { method: "PUT", body: "{}" }), undefined],
  ])("refuses %s", (_name, input, init) => {
    expect(classifyGarminRequest(input, init as RequestInit | undefined).kind).toBe("forbidden");
  });

  it("passes the reads, and a write to a host that only looks alike is not Hevy's", () => {
    for (const method of [undefined, "GET", "HEAD"]) expect(classifyGarminRequest(HEVY, { method, headers: { "api-key": "k" } }).kind).toBe("not_garmin");
    expect(classifyGarminRequest("https://nothevyapp.com/x", { method: "POST" }).kind).toBe("not_garmin");
  });

  it("stops the client's own workout edit; its reads go on", async () => {
    const sent: string[] = [];
    const target = { fetch: (async (_u: unknown, init?: RequestInit) => (sent.push(init?.method ?? "GET"), new Response(JSON.stringify({ workout_count: 1 })))) as unknown as typeof fetch };
    installStrictGarminFirewall(target);
    const client = new HevyClient("synthetic", "https://api.hevyapp.com/v1", { fetchImpl: target.fetch, callDelayMs: 0, retryBackoffMs: 0 });
    await expect(client.updateWorkout("w1", { workout: {} })).rejects.toBeInstanceOf(StrictModeViolation);
    expect(sent).toEqual([]);
    await client.getWorkoutCount();
    expect(sent).toEqual(["GET"]);
  });
});
