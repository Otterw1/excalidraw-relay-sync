export interface DiagnosticsInput {
  version: string;
  relayAvailable: boolean;
  relayReason: string | null;
  relayUser: string | null;
  registrationRequested: boolean;
  viewOpen: boolean;
  loaded: boolean;
  logPath: string;
  lines: number;
  docs: number;
  applied: number;
  skipped: number;
  retries: number;
  dropped: number;
  /** Local lines published by the repair pass this session. */
  repaired?: number;
  /** Documents whose repair budget was exhausted. */
  stuckRepairs?: number;
  /** Documents the log does not fully carry. */
  unsentDocuments?: number;
  unsentTombstones?: number;
  unsentUnresolved?: number;
  pending: number;
  clearLogWhenIdle: boolean;
  backupCount: number;
  /** Backup files for this log that exist but could not be read. */
  backupUnreadable?: number;
  /** `createdAt`, reason and record count of the newest local backup. */
  backupLatest: string | null;
  backupFolder: string;
}

export function diagnosticsText(input: DiagnosticsInput): string {
  const unsent =
    input.unsentDocuments === undefined
      ? "  Unsent history: unknown (transport log not loaded)"
      : `  Unsent history: ${input.unsentDocuments} documents, ${
          input.unsentTombstones ?? 0
        } tombstone ranges, ${input.unsentUnresolved ?? 0} unresolved`;

  return [
    `Synqra Relay ${input.version} (fork of Synqra 0.1.7)`,
    "",
    "Relay",
    `  API: ${input.relayAvailable ? "available" : "not available"}`,
    `  Detail: ${input.relayReason ?? "registerTextView and unregisterTextView are callable"}`,
    `  User: ${input.relayUser ?? "not exposed"}`,
    `  Text-view registration: ${
      input.registrationRequested
        ? "requested (Relay does not confirm attachment)"
        : "not requested"
    }`,
    "",
    "Transport",
    `  View: ${input.viewOpen ? "open" : "closed"}`,
    `  Log loaded: ${input.loaded ? "yes" : "no"}`,
    `  Log file: ${input.logPath}`,
    `  Data lines: ${input.lines}`,
    `  Pending batches: ${input.pending}`,
    `  Applied updates: ${input.applied}`,
    `  Unreadable lines: ${input.skipped}`,
    `  Retried lines: ${input.retries}`,
    `  Dropped lines: ${input.dropped}`,
    `  Repaired lines: ${input.repaired ?? 0}`,
    unsent,
    `  Stuck repairs: ${input.stuckRepairs ?? 0}`,
    `  Drawings in log: ${input.docs}`,
    `  Auto-clear: ${
      input.clearLogWhenIdle
        ? "on (enabled in settings)"
        : "off (multi-device safe default)"
    }`,
    `  Backups: ${input.backupCount} local for this log${
      (input.backupUnreadable ?? 0) > 0
        ? `, ${input.backupUnreadable} unreadable`
        : ""
    }`,
    `  Latest backup: ${input.backupLatest ?? "none"}`,
    `  Backup folder: ${input.backupFolder}`,
    "",
    "Mode",
    "  Excalidraw elements travel as Yjs updates inside one Relay-synced Markdown text view.",
    "  No WebSocket, no Synqra server, no room, no password, no Relay document access.",
    "  The log file must be inside a folder Relay shares; Relay's API cannot verify that.",
    "  Notes are left to Relay's own text views; this fork does not bind Markdown editors.",
    "  Live cursors are not available: Relay's public API has no awareness channel.",
    "  Live two-client test: not verified by this panel (see README checklist).",
  ].join("\n");
}
