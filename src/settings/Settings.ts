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
   * Compact the log once the last Excalidraw pane closes. Only this device's
   * panes can be observed; the setting is documented with that limit.
   */
  clearLogWhenIdle: boolean;
}

export const DEFAULT_SETTINGS: Settings = {
  transportLogPath: "synqra-relay-log.md",
  openTransportOnStart: true,
  showStatusBar: true,
  clearLogWhenIdle: true,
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
      typeof record.clearLogWhenIdle === "boolean"
        ? record.clearLogWhenIdle
        : DEFAULT_SETTINGS.clearLogWhenIdle,
  };
}
