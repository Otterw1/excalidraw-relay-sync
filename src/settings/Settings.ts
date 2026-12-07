import { isRecord } from "../utils/records";

/**
 * Persisted plugin settings.
 *
 * `coerceSettings` is deliberately total: a `data.json` written by an older or
 * newer build, or hand-edited by a user, must never be able to break loading.
 *
 * `liveSync` from 0.1.0 is intentionally ignored. That build registered the
 * Excalidraw view type with Relay, but an open Excalidraw view cannot be driven
 * by Relay's text pipeline: its autosave bypasses `TextFileView.requestSave`
 * and its `setViewData` ignores the already-loaded file. The plugin now leaves
 * the view type unregistered and relies on Relay's ordinary document sync.
 */
export interface RelaySyncSettings {
  /** Show the compact sync state in the status bar. */
  showStatusBar: boolean;
  /** Verbose console logging. */
  debugLogging: boolean;
  /** Explain why a compressed drawing cannot be merged live. */
  warnOnCompressed: boolean;
  /** Convert compressed scenes to plain JSON so Relay can merge the text. */
  autoDecompress: boolean;
}

export const DEFAULT_SETTINGS: RelaySyncSettings = {
  showStatusBar: true,
  debugLogging: false,
  warnOnCompressed: true,
  autoDecompress: true,
};

const BOOLEAN_KEYS = [
  "showStatusBar",
  "debugLogging",
  "warnOnCompressed",
  "autoDecompress",
] as const satisfies readonly (keyof RelaySyncSettings)[];

/** Merge stored data over the defaults, ignoring values of the wrong type. */
export function coerceSettings(raw: unknown): RelaySyncSettings {
  const next: RelaySyncSettings = { ...DEFAULT_SETTINGS };
  if (!isRecord(raw)) return next;
  for (const key of BOOLEAN_KEYS) {
    const value = raw[key];
    if (typeof value === "boolean") next[key] = value;
  }
  return next;
}
