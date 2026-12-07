import { describe, expect, test } from "bun:test";
import { RelayTextViewCleanup } from "../src/relay/RelayTextViewCleanup";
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

function createCleanup(): RelayTextViewCleanup {
  return new RelayTextViewCleanup(
    "excalidraw-relay-sync",
    "excalidraw",
    new Logger("[test]"),
  );
}

describe("RelayTextViewCleanup", () => {
  test("requests the legacy registration removal and never registers", () => {
    const calls: Calls = { registered: [], unregistered: [] };
    const cleanup = createCleanup();

    expect(cleanup.cleanup(createApi(calls))).toEqual({
      status: "requested",
      error: null,
    });
    expect(calls.unregistered).toEqual(["excalidraw-relay-sync/excalidraw"]);
    expect(calls.registered).toEqual([]);
  });

  test("sends at most two requests per api object", () => {
    const calls: Calls = { registered: [], unregistered: [] };
    const cleanup = createCleanup();
    const api = createApi(calls);

    cleanup.cleanup(api);
    cleanup.cleanup(api);
    cleanup.cleanup(api);
    cleanup.cleanup(api);

    expect(calls.unregistered).toHaveLength(2);
  });

  test("starts a new pair of requests when Relay publishes a new api object", () => {
    const calls: Calls = { registered: [], unregistered: [] };
    const cleanup = createCleanup();

    cleanup.cleanup(createApi(calls));
    cleanup.cleanup(createApi(calls));

    expect(calls.unregistered).toHaveLength(2);
  });

  test("reports an unavailable API without pretending the row is gone", () => {
    const cleanup = createCleanup();
    expect(cleanup.cleanup(null)).toEqual({ status: "unavailable", error: null });
  });

  test("keeps the last state for read-only diagnostics", () => {
    const calls: Calls = { registered: [], unregistered: [] };
    const cleanup = createCleanup();

    expect(cleanup.current()).toEqual({ status: "unavailable", error: null });
    cleanup.cleanup(createApi(calls));
    expect(cleanup.current()).toEqual({ status: "requested", error: null });
  });

  test("reports an error and retries on the next call", () => {
    const calls: Calls = { registered: [], unregistered: [] };
    const cleanup = createCleanup();
    const failing = createApi(calls, {
      unregisterTextView: () => {
        throw new Error("relay is unloading");
      },
    });

    expect(cleanup.cleanup(failing)).toEqual({
      status: "error",
      error: "relay is unloading",
    });
    expect(cleanup.cleanup(createApi(calls)).status).toBe("requested");
    expect(calls.unregistered).toEqual(["excalidraw-relay-sync/excalidraw"]);
  });
});
