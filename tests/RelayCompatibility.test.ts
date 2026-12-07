import { describe, expect, test } from "bun:test";
import {
  asRelayApi,
  inspectRelayPlugin,
  KNOWN_V0_METHODS,
  REQUIRED_V0_METHODS,
} from "../src/relay/RelayCompatibility";
import type { Api, ApiV0 } from "../src/relay/relay-plugin-api";

function createApi(overrides: Partial<ApiV0> = {}): Api {
  return {
    v0: {
      getUsers: () => [],
      getCurrentUser: () => null,
      registerTextView: () => undefined,
      unregisterTextView: () => undefined,
      ...overrides,
    },
  };
}

describe("inspectRelayPlugin", () => {
  test("reports a missing plugin for absent values", () => {
    for (const value of [undefined, null, 42, "relay"]) {
      const report = inspectRelayPlugin(value);
      expect(report.status).toBe("missing-plugin");
      expect(report.presentMethods).toEqual([]);
      expect(report.missingMethods).toEqual([...REQUIRED_V0_METHODS]);
    }
  });

  test("reports a missing API when Relay has not published one", () => {
    expect(inspectRelayPlugin({}).status).toBe("missing-api");
    expect(inspectRelayPlugin({ api: null }).status).toBe("missing-api");
    expect(inspectRelayPlugin({ api: {} }).status).toBe("missing-api");
    expect(inspectRelayPlugin({ api: { v0: "nope" } }).status).toBe("missing-api");
    // Relay internals must never be mistaken for the public contract.
    expect(inspectRelayPlugin({ _liveViews: new Map() }).status).toBe("missing-api");
  });

  test("accepts the documented surface", () => {
    const report = inspectRelayPlugin({ api: createApi() });
    expect(report.status).toBe("available");
    expect(report.missingMethods).toEqual([]);
    expect(report.presentMethods).toEqual([...KNOWN_V0_METHODS]);
  });

  test("accepts an API that lacks the registration methods the plugin does not call", () => {
    const api = createApi();
    const report = inspectRelayPlugin({
      api: {
        v0: {
          getCurrentUser: api.v0.getCurrentUser,
          unregisterTextView: api.v0.unregisterTextView,
        },
      },
    });
    expect(report.status).toBe("available");
    expect(report.presentMethods).toEqual(["getCurrentUser", "unregisterTextView"]);
    expect(report.missingMethods).toEqual([]);
    expect(asRelayApi({ api })).not.toBeNull();
  });

  test("accepts an api that can clean up without reporting the user", () => {
    const report = inspectRelayPlugin({
      api: { v0: { unregisterTextView: () => undefined } },
    });
    expect(report.status).toBe("available");
    expect(report.missingMethods).toEqual([]);
    expect(report.presentMethods).toEqual(["unregisterTextView"]);
  });

  test("reports only the methods the plugin needs as missing", () => {
    const api = createApi();
    const report = inspectRelayPlugin({
      api: { v0: { getUsers: api.v0.getUsers, getCurrentUser: api.v0.getCurrentUser } },
    });
    expect(report.status).toBe("incomplete-api");
    expect(report.missingMethods).toEqual(["unregisterTextView"]);
    expect(report.presentMethods).toEqual(["getUsers", "getCurrentUser"]);
  });

  test("ignores non-function members", () => {
    const report = inspectRelayPlugin({
      api: { v0: { ...createApi().v0, unregisterTextView: "yes" } },
    });
    expect(report.status).toBe("incomplete-api");
    expect(report.missingMethods).toEqual(["unregisterTextView"]);
  });
});

describe("asRelayApi", () => {
  test("returns the api object for a complete build", () => {
    const api = createApi();
    expect(asRelayApi({ api })).toBe(api as never);
  });

  test("returns null rather than a partial object", () => {
    expect(asRelayApi({ api: createApi() })).not.toBeNull();
    expect(asRelayApi({ api: { v0: { getUsers: () => [] } } })).toBeNull();
    expect(asRelayApi(undefined)).toBeNull();
  });
});
