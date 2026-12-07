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
  pending: number;
  clearLogWhenIdle: boolean;
}

export function diagnosticsText(input: DiagnosticsInput): string {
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
    `  Drawings in log: ${input.docs}`,
    `  Auto-clear: ${input.clearLogWhenIdle ? "when no drawing is open" : "off"}`,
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
