import { describe, expect, test } from "bun:test";
import {
  asRelayApi,
  inspectRelayPlugin,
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
      expect(report.canRegisterTextView).toBe(false);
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
    expect(report.canRegisterTextView).toBe(true);
    expect(report.missingMethods).toEqual([]);
    expect(report.presentMethods).toEqual([...REQUIRED_V0_METHODS]);
  });

  test("keeps a usable subset when a method is missing", () => {
    // An identity-only build, as described in Relay's own 0.8.12 rollout.
    const api = createApi();
    const withoutRegistration = {
      api: { v0: { getUsers: api.v0.getUsers, getCurrentUser: api.v0.getCurrentUser } },
    };
    const report = inspectRelayPlugin(withoutRegistration);
    expect(report.status).toBe("incomplete-api");
    expect(report.canRegisterTextView).toBe(false);
    expect(report.missingMethods).toEqual(["registerTextView", "unregisterTextView"]);
  });

  test("ignores non-function members", () => {
    const report = inspectRelayPlugin({
      api: { v0: { ...createApi().v0, registerTextView: "yes" } },
    });
    expect(report.status).toBe("incomplete-api");
    expect(report.canRegisterTextView).toBe(false);
  });
});

describe("asRelayApi", () => {
  test("returns the api object for a complete build", () => {
    const api = createApi();
    expect(asRelayApi({ api })).toBe(api as unknown as Api);
  });

  test("returns null rather than a partial object", () => {
    expect(asRelayApi({ api: createApi() })).not.toBeNull();
    expect(asRelayApi({ api: { v0: { getUsers: () => [] } } })).toBeNull();
    expect(asRelayApi(undefined)).toBeNull();
  });
});

