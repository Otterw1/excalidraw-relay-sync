import { describe, expect, test } from "bun:test";
import { diagnosticsText } from "../src/status/Diagnostics";
import { statusText, statusTooltip } from "../src/status/Status";

const base = {
  relayAvailable: true,
  registrationRequested: true,
  viewOpen: true,
  loaded: true,
  docs: 2,
  skipped: 0,
  dropped: 0,
};

describe("statusText", () => {
  test("reports a missing Relay", () => {
    expect(statusText({ ...base, relayAvailable: false })).toBe(
      "Synqra Relay: Relay not found",
    );
  });

  test("reports missing registration", () => {
    expect(statusText({ ...base, registrationRequested: false })).toBe(
      "Synqra Relay: Relay registration missing",
    );
  });

  test("reports a closed transport", () => {
    expect(statusText({ ...base, viewOpen: false })).toBe(
      "Synqra Relay: transport closed",
    );
  });

  test("reports a loading log", () => {
    expect(statusText({ ...base, loaded: false })).toBe(
      "Synqra Relay: loading log",
    );
  });

  test("reports unreadable lines", () => {
    expect(statusText({ ...base, skipped: 3 })).toBe(
      "Synqra Relay: log open, 3 unreadable lines",
    );
  });

  test("reports dropped local lines", () => {
    expect(statusText({ ...base, dropped: 2 })).toBe(
      "Synqra Relay: log open, 2 dropped lines",
    );
  });

  test("pluralizes drawings", () => {
    expect(statusText(base)).toBe("Synqra Relay: log open, 2 drawings");
    expect(statusText({ ...base, docs: 1 })).toBe(
      "Synqra Relay: log open, 1 drawing",
    );
  });
});

describe("statusTooltip", () => {
  test("states registration, attachment uncertainty and the click target", () => {
    const tooltip = statusTooltip(base);
    expect(tooltip).toContain("Registration: requested");
    expect(tooltip).toContain("does not confirm");
    expect(tooltip).toContain("Click for diagnostics.");
  });
});

describe("diagnosticsText", () => {
  test("names the API, transport and runtime gap", () => {
    const text = diagnosticsText({
      version: "0.1.0",
      relayAvailable: true,
      relayReason: null,
      relayUser: "A",
      registrationRequested: true,
      viewOpen: true,
      loaded: true,
      logPath: "synqra-relay-log.md",
      lines: 10,
      docs: 2,
      applied: 8,
      skipped: 0,
      retries: 0,
      dropped: 0,
      repaired: 2,
      stuckRepairs: 1,
      unsentDocuments: 0,
      unsentTombstones: 0,
      unsentUnresolved: 0,
      pending: 0,
      clearLogWhenIdle: true,
      backupCount: 2,
      backupUnreadable: 1,
      backupLatest: "2026-12-07 12:03:04 (before a clear, 4 records)",
      backupFolder: ".obsidian/plugins/synqra-relay/backups",
    });
    expect(text).toContain("API: available");
    expect(text).toContain("not verified by this panel");
    expect(text).toContain("Auto-clear: on (enabled in settings)");
    expect(text).toContain("Backups: 2 local for this log, 1 unreadable");
    expect(text).toContain("Repaired lines: 2");
    expect(text).toContain(
      "Unsent history: 0 documents, 0 tombstone ranges, 0 unresolved",
    );
    expect(text).toContain("Stuck repairs: 1");
    expect(text).toContain("Latest backup: 2026-12-07 12:03:04");
    expect(text).toContain("before a clear");
  });

  test("reports an unavailable API", () => {
    const text = diagnosticsText({
      version: "0.1.0",
      relayAvailable: false,
      relayReason: "not installed",
      relayUser: null,
      registrationRequested: false,
      viewOpen: false,
      loaded: false,
      logPath: "synqra-relay-log.md",
      lines: 0,
      docs: 0,
      applied: 0,
      skipped: 0,
      retries: 0,
      dropped: 0,
      pending: 0,
      clearLogWhenIdle: false,
      backupCount: 0,
      backupLatest: null,
      backupFolder: ".obsidian/plugins/synqra-relay/backups",
    });
    expect(text).toContain("not installed");
    expect(text).toContain("Auto-clear: off (multi-device safe default)");
    expect(text).toContain("Backups: 0 local for this log");
    expect(text).toContain("Latest backup: none");
    expect(text).toContain(
      "Unsent history: unknown (transport log not loaded)",
    );
  });
});
