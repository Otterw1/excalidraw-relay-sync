import { isRecord } from "../utils/records";

export interface Settings {
  /**
   * Markdown file that carries the Yjs update log. It must live in a folder
   * Relay shares; Relay's public API cannot tell whether a folder is shared.
   */
  transportLogPath: string;
  /** Open the transport view in the right sidebar on startup. */
  openTransportOnStart: boolean;
  showStatusBar: boolean;
  /**
   * Compact the log once the last Excalidraw pane closes. Off by default:
   * a clear rewrites the shared log and can replace another device's unsent
   * edits, and only this device's panes can be observed.
   */
  clearLogWhenIdle: boolean;
  /** Schema version, so a pre-backup configuration can opt in again. */
  settingsVersion: number;
}

/**
 * 2 made auto-clear opt-in and added local backups. A stored version 1 (or an
 * object without a version) had auto-clear on by default, so it is disabled
 * once instead of silently keeping a background rewrite the user never chose.
 */
export const SETTINGS_VERSION = 2;

export const DEFAULT_SETTINGS: Settings = {
  transportLogPath: "synqra-relay-log.md",
  openTransportOnStart: true,
  showStatusBar: true,
  clearLogWhenIdle: false,
  settingsVersion: SETTINGS_VERSION,
};

/**
 * Normalize a user-entered vault path. Backslashes become slashes, leading and
 * repeated slashes are removed, and a `.md` extension is enforced because the
 * transport rides on a Markdown text view.
 */
export function normalizeLogPath(value: string): string {
  const collapsed = value
    .trim()
    .replaceAll("\\", "/")
    .replace(/^\/+/, "")
    .replace(/\/+/g, "/")
    .replace(/\/+$/, "");
  if (collapsed.length === 0) return DEFAULT_SETTINGS.transportLogPath;
  return collapsed.toLowerCase().endsWith(".md") ? collapsed : `${collapsed}.md`;
}

export function normalizeSettings(raw: unknown): Settings {
  const record = isRecord(raw) ? raw : {};
  const version = settingsVersionOf(raw) ?? 1;
  return {
    transportLogPath:
      typeof record.transportLogPath === "string"
        ? normalizeLogPath(record.transportLogPath)
        : DEFAULT_SETTINGS.transportLogPath,
    openTransportOnStart:
      typeof record.openTransportOnStart === "boolean"
        ? record.openTransportOnStart
        : DEFAULT_SETTINGS.openTransportOnStart,
    showStatusBar:
      typeof record.showStatusBar === "boolean"
        ? record.showStatusBar
        : DEFAULT_SETTINGS.showStatusBar,
    clearLogWhenIdle:
      version >= SETTINGS_VERSION && record.clearLogWhenIdle === true,
    settingsVersion: SETTINGS_VERSION,
  };
}

/** Stored schema version; null when nothing has been saved yet. */
export function settingsVersionOf(raw: unknown): number | null {
  if (!isRecord(raw)) return null;
  return typeof raw.settingsVersion === "number" ? raw.settingsVersion : 1;
}

/** True when the old default had left auto-clear on in stored settings. */
export function autoClearWasEnabled(raw: unknown): boolean {
  return isRecord(raw) && raw.clearLogWhenIdle === true;
}
