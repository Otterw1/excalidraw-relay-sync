/**
 * Relay identification and API capability probing.
 *
 * Relay publishes a versioned, read-only object on its plugin instance. This
 * module never imports Relay source and never reaches into Relay internals; it
 * treats the plugin instance as `unknown` and only accepts the documented
 * `api.v0` shape.
 *
 * Contract reference: `relay-plugin-api.d.ts` in
 * https://github.com/No-Instructions/Relay (copied in this repo next to this
 * file), plus the `system3-relay:api-ready` workspace event.
 *
 * The plugin no longer registers a view type. It needs `unregisterTextView`
 * to request removal of the row 0.1.0 persisted. `getCurrentUser` is optional
 * (diagnostics only), and `getUsers`/`registerTextView` are listed when
 * present: a Relay build that omits any of them can still be repaired.
 */
import type { ApiV0 } from "./relay-plugin-api";
import { isRecord } from "../utils/records";

export const RELAY_PLUGIN_ID = "system3-relay";
export const RELAY_API_READY_EVENT = "system3-relay:api-ready";

/** Every `api.v0` method this plugin knows about, for the diagnostics row. */
export const KNOWN_V0_METHODS = [
  "getUsers",
  "getCurrentUser",
  "registerTextView",
  "unregisterTextView",
] as const;

/** The method this plugin cannot work without. */
export const REQUIRED_V0_METHODS = ["unregisterTextView"] as const;

export type KnownV0Method = (typeof KNOWN_V0_METHODS)[number];
export type RequiredV0Method = (typeof REQUIRED_V0_METHODS)[number];

/**
 * The part of Relay's API this plugin uses. Keeping this narrow means the
 * compatibility gate cannot reject a Relay build over a method the plugin
 * never calls.
 */
export interface RelayApi {
  v0: Pick<ApiV0, RequiredV0Method> &
    Partial<Pick<ApiV0, "getCurrentUser">>;
}

export type CompatibilityStatus =
  | "available"
  | "missing-plugin"
  | "missing-api"
  | "incomplete-api";

export interface CompatibilityReport {
  status: CompatibilityStatus;
  presentMethods: KnownV0Method[];
  missingMethods: RequiredV0Method[];
}

function isFunction(value: unknown): value is (...args: never[]) => unknown {
  return typeof value === "function";
}

/** Read `plugin.api.v0` without trusting anything about it. */
function readApiV0(plugin: unknown): Record<string, unknown> | null {
  if (!isRecord(plugin)) return null;
  const api = plugin.api;
  if (!isRecord(api)) return null;
  const v0 = api.v0;
  return isRecord(v0) ? v0 : null;
}

/**
 * Inspect a Relay plugin instance. Safe for any value, including `undefined`.
 */
export function inspectRelayPlugin(plugin: unknown): CompatibilityReport {
  const presentMethods: KnownV0Method[] = [];
  const missingMethods: RequiredV0Method[] = [];

  if (!isRecord(plugin)) {
    return {
      status: "missing-plugin",
      presentMethods,
      missingMethods: [...REQUIRED_V0_METHODS],
    };
  }

  const v0 = readApiV0(plugin);
  if (!v0) {
    return {
      status: "missing-api",
      presentMethods,
      missingMethods: [...REQUIRED_V0_METHODS],
    };
  }

  for (const method of KNOWN_V0_METHODS) {
    if (isFunction(v0[method])) presentMethods.push(method);
  }
  for (const method of REQUIRED_V0_METHODS) {
    if (!isFunction(v0[method])) missingMethods.push(method);
  }

  return {
    status: missingMethods.length === 0 ? "available" : "incomplete-api",
    presentMethods,
    missingMethods,
  };
}

/**
 * Narrow a Relay plugin instance to the documented `RelayApi` type.
 *
 * The cast is the deliberate verification boundary: the required members were
 * checked individually above, and Relay's own typings cannot be enforced on a
 * build that is already installed in the vault.
 */
export function asRelayApi(plugin: unknown): RelayApi | null {
  const report = inspectRelayPlugin(plugin);
  if (report.status !== "available") return null;
  const api = (plugin as { api: unknown }).api;
  return api as RelayApi;
}
