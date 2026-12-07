import { describe, expect, test } from "bun:test";
import {
  inspectRelayApi,
  requestTextViewRegistration,
  requestTextViewRemoval,
} from "../src/relay/RelayApi";

describe("inspectRelayApi", () => {
  test("reports an unpublished API", () => {
    const snapshot = inspectRelayApi(null);
    expect(snapshot.available).toBe(false);
    expect(snapshot.canRegister).toBe(false);
    expect(snapshot.canUnregister).toBe(false);
    expect(snapshot.reason).toContain("not published");
  });

  test("accepts the two required methods and an optional user", () => {
    const snapshot = inspectRelayApi({
      registerTextView: () => undefined,
      unregisterTextView: () => undefined,
      getCurrentUser: () => ({ id: "u1", name: "Ada" }),
    });
    expect(snapshot.available).toBe(true);
    expect(snapshot.canRegister).toBe(true);
    expect(snapshot.canUnregister).toBe(true);
    expect(snapshot.currentUser).toEqual({ id: "u1", name: "Ada" });
    expect(snapshot.reason).toBeNull();
  });

  test("names a missing method", () => {
    const snapshot = inspectRelayApi({ registerTextView: () => undefined });
    expect(snapshot.canRegister).toBe(true);
    expect(snapshot.canUnregister).toBe(false);
    expect(snapshot.reason).toContain("unregisterTextView");
  });

  test("treats a throwing getCurrentUser as absent", () => {
    const snapshot = inspectRelayApi({
      registerTextView: () => undefined,
      unregisterTextView: () => undefined,
      getCurrentUser: () => {
        throw new Error("Relay unloaded");
      },
    });
    expect(snapshot.available).toBe(true);
    expect(snapshot.currentUser).toBeNull();
  });
});

describe("registration calls", () => {
  test("forwards the plugin id and view type", () => {
    const calls: string[] = [];
    const api = {
      registerTextView: (pluginId: string, viewType: string) => {
        calls.push(`${pluginId}:${viewType}`);
      },
      unregisterTextView: (pluginId: string, viewType: string) => {
        calls.push(`-${pluginId}:${viewType}`);
      },
    };

    expect(
      requestTextViewRegistration(api, "synqra-relay", "transport"),
    ).toBe(true);
    expect(requestTextViewRemoval(api, "synqra-relay", "transport")).toBe(
      true,
    );
    expect(calls).toEqual([
      "synqra-relay:transport",
      "-synqra-relay:transport",
    ]);
  });

  test("does nothing when the method is missing", () => {
    expect(requestTextViewRegistration(null, "p", "v")).toBe(false);
    expect(requestTextViewRegistration({}, "p", "v")).toBe(false);
    expect(requestTextViewRemoval({}, "p", "v")).toBe(false);
  });
});
