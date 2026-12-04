import { describe, expect, test } from "bun:test";
import { RelayTextViewRegistration } from "../src/relay/RelayTextViewRegistration";
import type { Api, ApiV0 } from "../src/relay/relay-plugin-api";
import { Logger } from "../src/utils/Logger";

interface Calls {
  registered: string[];
  unregistered: string[];
}

function createApi(
  calls: Calls,
  overrides: Partial<ApiV0> = {},
): Api {
  return {
    v0: {
      getUsers: () => [],
      getCurrentUser: () => null,
      registerTextView: (pluginId, viewType) => {
        calls.registered.push(`${pluginId}/${viewType}`);
      },
      unregisterTextView: (pluginId, viewType) => {
        calls.unregistered.push(`${pluginId}/${viewType}`);
      },
      ...overrides,
    },
  };
}

function createRegistration(): RelayTextViewRegistration {
  return new RelayTextViewRegistration("excalidraw-relay-sync", "excalidraw", new Logger("[test]"));
}

describe("RelayTextViewRegistration", () => {
  test("registers exactly once while the setting stays on", () => {
    const calls: Calls = { registered: [], unregistered: [] };
    const registration = createRegistration();
    const api = createApi(calls);

    expect(registration.sync(api, true)).toEqual({ active: true, error: null });
    expect(registration.sync(api, true)).toEqual({ active: true, error: null });
    expect(calls.registered).toHaveLength(1);

    expect(calls.registered).toEqual(["excalidraw-relay-sync/excalidraw"]);
    expect(registration.isActive()).toBe(true);
  });

  test("unregisters when live sync is turned off", () => {
    const calls: Calls = { registered: [], unregistered: [] };
    const registration = createRegistration();
    const api = createApi(calls);
    registration.sync(api, true);

    expect(registration.sync(api, false)).toEqual({ active: false, error: null });
    expect(calls.unregistered).toHaveLength(1);
    expect(calls.unregistered).toEqual(["excalidraw-relay-sync/excalidraw"]);
    expect(registration.isActive()).toBe(false);
  });

  test("is a no-op without an api", () => {
    const registration = createRegistration();
    expect(registration.sync(null, true)).toEqual({ active: false, error: null });
    expect(registration.isActive()).toBe(false);
  });

  test("reports inactive while Relay is gone instead of claiming a live registration", () => {
    const calls: Calls = { registered: [], unregistered: [] };
    const registration = createRegistration();
    registration.sync(createApi(calls), true);

    const state = registration.sync(null, false);
    expect(state).toEqual({ active: false, error: null });
    expect(registration.isActive()).toBe(false);
    expect(calls.unregistered).toEqual([]);
  });

  test("registers again when Relay returns after being gone", () => {
    const calls: Calls = { registered: [], unregistered: [] };
    const registration = createRegistration();
    registration.sync(createApi(calls), true);
    registration.sync(null, true);

    const state = registration.sync(createApi(calls), true);
    expect(state.active).toBe(true);
    expect(calls.registered).toHaveLength(2);
  });

  test("reports a rejected registration without throwing", () => {
    const calls: Calls = { registered: [], unregistered: [] };
    const registration = createRegistration();
    const api = createApi(calls, {
      registerTextView: () => {
        throw new Error("relay is unloading");
      },
    });

    const state = registration.sync(api, true);
    expect(state.active).toBe(false);
    expect(state.error).toBe("relay is unloading");
    expect(registration.isActive()).toBe(false);
  });

  test("re-registers after a failed attempt once Relay is healthy again", () => {
    const calls: Calls = { registered: [], unregistered: [] };
    const registration = createRegistration();
    registration.sync(
      createApi(calls, {
        registerTextView: () => {
          throw new Error("boom");
        },
      }),
      true,
    );
    const state = registration.sync(createApi(calls), true);
    expect(state.active).toBe(true);
    expect(calls.registered).toHaveLength(1);
  });

  test("re-asserts the registration when Relay publishes a new api object", () => {
    const calls: Calls = { registered: [], unregistered: [] };
    const registration = createRegistration();
    registration.sync(createApi(calls), true);

    // Relay reloaded: the old object would throw if it were used again.
    const reloaded = createApi(calls);
    const state = registration.sync(reloaded, true);

    expect(state.active).toBe(true);
    expect(calls.registered).toHaveLength(2);
  });
});
