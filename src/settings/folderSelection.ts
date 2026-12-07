import { logFileName } from "../relay/LogLocation";
import { DEFAULT_SETTINGS, normalizeLogPath } from "./Settings";

/**
 * Build the log path for a folder selection. A complete `.md` draft keeps its
 * own file name; a folder-name query or empty draft keeps the configured name.
 */
export function folderSelectionPath(
  folderPath: string,
  draft: string | null,
  configuredPath: string,
): string {
  const draftPath = draft?.trim() ?? "";
  const source = draftPath.toLowerCase().endsWith(".md")
    ? normalizeLogPath(draftPath)
    : normalizeLogPath(configuredPath);
  const name = logFileName(source) || DEFAULT_SETTINGS.transportLogPath;
  const folder = folderPath.replace(/\/+$/, "");
  return folder.length === 0 ? name : `${folder}/${name}`;
}
