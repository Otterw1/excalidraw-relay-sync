export interface StatusInput {
  relayAvailable: boolean;
  registrationRequested: boolean;
  viewOpen: boolean;
  loaded: boolean;
  docs: number;
  skipped: number;
  dropped: number;
}

function count(value: number, singular: string): string {
  return `${value} ${singular}${value === 1 ? "" : "s"}`;
}

export function statusText(input: StatusInput): string {
  if (!input.relayAvailable) return "Synqra Relay: Relay not found";
  if (!input.registrationRequested) {
    return "Synqra Relay: Relay registration missing";
  }
  if (!input.viewOpen) return "Synqra Relay: transport closed";
  if (!input.loaded) return "Synqra Relay: loading log";
  if (input.dropped > 0) {
    return `Synqra Relay: log open, ${count(input.dropped, "dropped line")}`;
  }
  if (input.skipped > 0) {
    return `Synqra Relay: log open, ${count(input.skipped, "unreadable line")}`;
  }
  return `Synqra Relay: log open, ${count(input.docs, "drawing")}`;
}

export function statusTooltip(input: StatusInput): string {
  const lines = [
    "Synqra Relay — Excalidraw live updates through Relay's public text-view API.",
    `Relay API: ${input.relayAvailable ? "available" : "not available"}`,
    `Registration: ${input.registrationRequested ? "requested" : "not requested"}`,
    `Transport view: ${input.viewOpen ? "open" : "closed"}`,
    `Log loaded: ${input.loaded ? "yes" : "no"}`,
    `Drawings in log: ${input.docs}`,
    `Unreadable log lines: ${input.skipped}`,
    `Dropped local lines: ${input.dropped}`,
    "Relay does not confirm that a view is attached; 'requested' is not proof of sync.",
    "Click for diagnostics.",
  ];
  return lines.join("\n");
}
