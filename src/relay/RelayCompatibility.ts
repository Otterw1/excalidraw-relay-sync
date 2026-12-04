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
 */
import type { Api } from "./relay-plugin-api";
import { isRecord } from "../utils/records";

export const RELAY_PLUGIN_ID = "system3-relay";
export const RELAY_API_READY_EVENT = "system3-relay:api-ready";
/** Everything `ApiV0` must provide for this plugin to do anything. */
export const REQUIRED_V0_METHODS = [
  "getUsers",
  "getCurrentUser",
  "registerTextView",
  "unregisterTextView",
] as const;

export type RequiredV0Method = (typeof REQUIRED_V0_METHODS)[number];

export type CompatibilityStatus =
  | "available"
  | "missing-plugin"
  | "missing-api"
  | "incomplete-api";

export interface CompatibilityReport {
  status: CompatibilityStatus;
  /** `registerTextView` is present: Relay can drive Excalidraw views live. */
  canRegisterTextView: boolean;
  presentMethods: RequiredV0Method[];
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
  const presentMethods: RequiredV0Method[] = [];
  const missingMethods: RequiredV0Method[] = [];

  if (!isRecord(plugin)) {
    return {
      status: "missing-plugin",
      canRegisterTextView: false,
      presentMethods,
      missingMethods: [...REQUIRED_V0_METHODS],
    };
  }

  const v0 = readApiV0(plugin);
  if (!v0) {
    return {
      status: "missing-api",
      canRegisterTextView: false,
      presentMethods,
      missingMethods: [...REQUIRED_V0_METHODS],
    };
  }

  for (const method of REQUIRED_V0_METHODS) {
    if (isFunction(v0[method])) presentMethods.push(method);
    else missingMethods.push(method);
  }

  return {
    status: missingMethods.length === 0 ? "available" : "incomplete-api",
    canRegisterTextView: presentMethods.includes("registerTextView"),
    presentMethods,
    missingMethods,
  };
}

/**
 * Narrow a Relay plugin instance to the documented `Api` type.
 *
 * The cast is the deliberate verification boundary: the members were checked
 * individually above, and Relay's own typings cannot be enforced on a build
 * that is already installed in the vault.
 */
export function asRelayApi(plugin: unknown): Api | null {
  const report = inspectRelayPlugin(plugin);
  if (report.status !== "available") return null;
  const api = (plugin as { api: unknown }).api;
  return api as Api;
}
