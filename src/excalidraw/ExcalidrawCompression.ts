/**
 * Read and temporarily change Excalidraw's JSON-compression setting.
 *
 * Why this is needed: `ExcalidrawView.prepareGetViewDataFromSnapshot` decides
 * on every save whether to write a `compressed-json` or a `json` fence from
 * `this.plugin.settings.compress` (`src/view/ExcalidrawView.ts`,
 * `src/core/settingsDefaults.ts`). Decompressing a file once is therefore not
 * enough: the next Excalidraw save would compress it again and Relay would
 * again receive an opaque blob.
 *
 * `ExcalidrawPlugin.settings` is a public property
 * (`declare public settings: ExcalidrawSettings` in `src/core/main.ts`).
 * This module only reads and writes `settings.compress` in memory and never
 * calls Excalidraw's settings save. Excalidraw can still persist its live
 * settings object when the user changes an Excalidraw setting during the
 * session. It never touches Excalidraw internals such as
 * `excalidrawData.disableCompression`.
 */

import { asRecord } from "../utils/records";

interface ExcalidrawSettingsLike {
  compress: boolean;
}

function settingsOf(plugin: unknown): ExcalidrawSettingsLike | null {
  try {
    const settings = asRecord(asRecord(plugin)?.settings);
    if (!settings) return null;
    if (typeof settings.compress !== "boolean") return null;
    return settings as unknown as ExcalidrawSettingsLike;
  } catch {
    // A getter on another plugin instance must not break this plugin.
    return null;
  }
}

/** The current value, or `null` when this Excalidraw build does not expose it. */
export function readExcalidrawCompression(plugin: unknown): boolean | null {
  return settingsOf(plugin)?.compress ?? null;
}

/**
 * Set the in-memory value. Returns whether the build exposed the setting.
 * The caller decides when to stop enforcing it; the compression policy
 * deliberately never switches it back on (see `CompressionPolicy.ts`). This
 * module does not persist the change, but Excalidraw may serialize its live
 * settings object itself.
 */
export function setExcalidrawCompression(plugin: unknown, compress: boolean): boolean {
  const settings = settingsOf(plugin);
  if (!settings) return false;
  try {
    settings.compress = compress;
    return true;
  } catch {
    // A frozen or accessor-only settings object must not break the plugin.
    return false;
  }
}

export type CompressionDisableResult =
  | "disabled"
  | "already-off"
  | "unsupported"
  | "failed";

/**
 * Re-read and enforce the session value. Used on every refresh so an Excalidraw
 * settings migration or reload cannot silently turn compression back on after
 * this plugin disabled it. The plugin setting is the opt-out, not a one-shot
 * write.
 */
export function ensureExcalidrawCompressionDisabled(
  plugin: unknown,
): CompressionDisableResult {
  const current = readExcalidrawCompression(plugin);
  if (current === null) return "unsupported";
  if (!current) return "already-off";
  return setExcalidrawCompression(plugin, false) ? "disabled" : "failed";
}
