import { isRecord } from "../utils/records";

/**
 * Persisted plugin settings.
 *
 * `coerceSettings` is deliberately total: a `data.json` written by an older or
 * newer build, or hand-edited by a user, must never be able to break loading.
 */
export interface RelaySyncSettings {
  /** Hand Excalidraw views over to Relay's live text collaboration. */
  liveSync: boolean;
  /** Show the compact sync state in the status bar. */
  showStatusBar: boolean;
  /** Verbose console logging. */
  debugLogging: boolean;
  /** Explain why a compressed drawing cannot be merged live. */
  warnOnCompressed: boolean;
  /** Convert compressed scenes to plain JSON before Relay shares them. */
  autoDecompress: boolean;
}

export const DEFAULT_SETTINGS: RelaySyncSettings = {
  liveSync: true,
  showStatusBar: true,
  debugLogging: false,
  warnOnCompressed: true,
  autoDecompress: true,
};

const BOOLEAN_KEYS = [
  "liveSync",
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
