import { LOG_HEADER } from "./RelayLogCodec";
import { hasLogHeader } from "./LogLocation";
import type { MovedLogResult } from "./LogLookup";

/** What the configured path currently holds. */
export type LogFileKind = "log" | "empty" | "unreadable" | "foreign";

/**
 * Header plus BOM, CRLF or one blank line. A real Yjs record is much longer,
 * so anything above this is treated as an established log.
 */
const EMPTY_LOG_SLACK = 8;

/**
 * Classify the text of the configured file. A header-only file is a fresh log,
 * not drawing history; a header followed by records is an established log. A
 * file without the header is somebody else's note and must not be appended to.
 */
export function classifyLogText(text: string): LogFileKind {
  if (hasLogHeader(text)) {
    return text.length <= LOG_HEADER.length + EMPTY_LOG_SLACK
      ? "empty"
      : "log";
  }
  return text.trim().length === 0 ? "empty" : "foreign";
}

export type LogResolution =
  | { action: "use"; path: string }
  | { action: "adopt"; path: string }
  | { action: "create" }
  | { action: "refuse"; reason: "ambiguous" | "unreadable" | "foreign" };

/**
 * Decide what to do with the configured path. A valid log always wins. A
 * moved log is adopted over a stale header-only file, which is how a stray
 * log created by an earlier reload stops blocking the real one. An unreadable
 * or foreign file is refused; creating or appending there would be destructive.
 */
export function resolveLogFile(
  configuredPath: string,
  existing: LogFileKind | null,
  moved: MovedLogResult,
): LogResolution {
  if (existing === "log") return { action: "use", path: configuredPath };
  if (existing === "unreadable") {
    return { action: "refuse", reason: "unreadable" };
  }
  if (moved.path) return { action: "adopt", path: moved.path };
  if (moved.ambiguous) return { action: "refuse", reason: "ambiguous" };
  if (existing === "empty") return { action: "use", path: configuredPath };
  if (existing === "foreign") return { action: "refuse", reason: "foreign" };
  return { action: "create" };
}
