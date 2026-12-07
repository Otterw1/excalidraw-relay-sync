import { beforeEach, describe, expect, test } from "bun:test";
import type { TFile } from "obsidian";
import * as Y from "yjs";
import type { TransportLogProvisioning } from "../src/relay/LogProvisioning";
import { LOG_HEADER, encodeLine } from "../src/relay/RelayLogCodec";
import {
  FakeNotice,
  FakeVault,
  loadProvisioningModule,
} from "./harness/fakeObsidian";

// Must run after the harness registered its fake "obsidian" module.
const { ensureTransportLog } = await loadProvisioningModule();

const CONFIGURED = "Synqra/synqra-relay-log.md";
const MOVED = "Archive/synqra-relay-log.md";
const HEADER_ONLY = `${LOG_HEADER}\n`;

function recordLine(): string {
  const doc = new Y.Doc();
  const updates: Uint8Array[] = [];
  doc.on("update", (update: Uint8Array) => updates.push(update));
  doc.getText("content").insert(0, "x");
  const update = updates[0];
  if (!update) throw new Error("Yjs produced no update");
  return encodeLine("a.excalidraw.md", update);
}

const LOG_TEXT = `${HEADER_ONLY}${recordLine()}\n`;
const FOREIGN_NOTE = "# Shopping\nmilk\n";

interface Harness {
  request: TransportLogProvisioning;
  persisted: string[];
  warnings: unknown[][];
  errors: unknown[][];
}

function harness(vault: FakeVault, configuredPath = CONFIGURED): Harness {
  const persisted: string[] = [];
  const warnings: unknown[][] = [];
  const errors: unknown[][] = [];
  const request: TransportLogProvisioning = {
    configuredPath,
    vault,
    logger: {
      warn: (...args: unknown[]) => {
        warnings.push(args);
      },
      error: (...args: unknown[]) => {
        errors.push(args);
      },
    },
    persistPath: async (path: string) => {
      persisted.push(path);
    },
  };
  return { request, persisted, warnings, errors };
}

/**
 * Remove the file after the lookup that read it, before its adoption. The
 * returned counter proves the failed adoption was actually attempted.
 */
function vanishOnSecondLookup(vault: FakeVault, path: string): () => number {
  let lookups = 0;
  vault.onLookup = (lookedUp) => {
    if (lookedUp !== path) return;
    lookups += 1;
    if (lookups === 2) vault.removeFile(path);
  };
  return () => lookups;
}

async function fileOf(promise: Promise<TFile | null>): Promise<string | null> {
  const file = await promise;
  return file?.path ?? null;
}

beforeEach(() => {
  FakeNotice.reset();
});

describe("ensureTransportLog", () => {
  test("uses an established log without touching settings or the vault", async () => {
    const vault = new FakeVault();
    vault.addFile(CONFIGURED, LOG_TEXT);
    const h = harness(vault);

    await expect(fileOf(ensureTransportLog(h.request))).resolves.toBe(
      CONFIGURED,
    );
    expect(h.persisted).toEqual([]);
    expect(FakeNotice.records).toEqual([]);
    expect(vault.created).toEqual([]);
  });

  test("uses a header-only file when nothing moved", async () => {
    const vault = new FakeVault();
    vault.addFile(CONFIGURED, HEADER_ONLY);
    const h = harness(vault);

    await expect(fileOf(ensureTransportLog(h.request))).resolves.toBe(
      CONFIGURED,
    );
    expect(h.persisted).toEqual([]);
    expect(FakeNotice.records).toEqual([]);
    expect(vault.created).toEqual([]);
  });

  test("adopts the one moved log, saving before the notice", async () => {
    const vault = new FakeVault();
    vault.addFile(MOVED, LOG_TEXT);
    const h = harness(vault);
    let noticesWhenSaved = -1;
    h.request.persistPath = async (path: string) => {
      noticesWhenSaved = FakeNotice.records.length;
      h.persisted.push(path);
    };

    await expect(fileOf(ensureTransportLog(h.request))).resolves.toBe(MOVED);
    expect(h.persisted).toEqual([MOVED]);
    expect(noticesWhenSaved).toBe(0);
    expect(FakeNotice.records).toEqual([
      {
        message: `Synqra Relay: found the transport log at "${MOVED}" after it moved; using it. Keep it inside a folder Relay shares.`,
        timeout: 8000,
      },
    ]);
    expect(vault.created).toEqual([]);
  });

  test("adopts the moved log over a stale header-only file", async () => {
    const vault = new FakeVault();
    vault.addFile(CONFIGURED, HEADER_ONLY);
    vault.addFile(MOVED, LOG_TEXT);
    const h = harness(vault);

    await expect(fileOf(ensureTransportLog(h.request))).resolves.toBe(MOVED);
    expect(h.persisted).toEqual([MOVED]);
    expect(vault.texts.get(CONFIGURED)).toBe(HEADER_ONLY);
    expect(vault.created).toEqual([]);
  });

  test("adopts the moved log instead of appending to a foreign note", async () => {
    const vault = new FakeVault();
    vault.addFile(CONFIGURED, FOREIGN_NOTE);
    vault.addFile(MOVED, LOG_TEXT);
    const h = harness(vault);

    await expect(fileOf(ensureTransportLog(h.request))).resolves.toBe(MOVED);
    expect(vault.texts.get(CONFIGURED)).toBe(FOREIGN_NOTE);
    expect(vault.created).toEqual([]);
  });

  test("keeps a header-only file when the candidate disappears", async () => {
    const vault = new FakeVault();
    vault.addFile(CONFIGURED, HEADER_ONLY);
    vault.addFile(MOVED, LOG_TEXT);
    const lookups = vanishOnSecondLookup(vault, MOVED);
    const h = harness(vault);

    await expect(fileOf(ensureTransportLog(h.request))).resolves.toBe(
      CONFIGURED,
    );
    expect(lookups()).toBe(2);
    expect(h.persisted).toEqual([]);
    expect(FakeNotice.records).toEqual([]);
    expect(vault.created).toEqual([]);
  });

  test("refuses a vanished candidate over a foreign note", async () => {
    const vault = new FakeVault();
    vault.addFile(CONFIGURED, FOREIGN_NOTE);
    vault.addFile(MOVED, LOG_TEXT);
    const lookups = vanishOnSecondLookup(vault, MOVED);
    const h = harness(vault);

    await expect(ensureTransportLog(h.request)).resolves.toBeNull();
    expect(lookups()).toBe(2);
    expect(h.persisted).toEqual([]);
    expect(FakeNotice.records).toEqual([
      {
        message: `Synqra Relay: could not open the moved log "${MOVED}".`,
        timeout: 8000,
      },
    ]);
    expect(vault.texts.get(CONFIGURED)).toBe(FOREIGN_NOTE);
    expect(vault.created).toEqual([]);
  });

  test("creates when the only candidate disappears and nothing is configured", async () => {
    const vault = new FakeVault();
    vault.addFile(MOVED, LOG_TEXT);
    const lookups = vanishOnSecondLookup(vault, MOVED);
    const h = harness(vault);

    await expect(fileOf(ensureTransportLog(h.request))).resolves.toBe(
      CONFIGURED,
    );
    expect(lookups()).toBe(2);
    expect(h.persisted).toEqual([]);
    expect(FakeNotice.records).toEqual([]);
    expect(vault.createdFolders).toEqual(["Synqra"]);
    expect(vault.created).toEqual([
      { path: CONFIGURED, data: HEADER_ONLY },
    ]);
  });

  test("refuses two record-bearing candidates and creates nothing", async () => {
    const vault = new FakeVault();
    vault.addFile("One/synqra-relay-log.md", LOG_TEXT);
    vault.addFile("Two/synqra-relay-log.md", LOG_TEXT);
    const h = harness(vault);

    await expect(ensureTransportLog(h.request)).resolves.toBeNull();
    expect(h.persisted).toEqual([]);
    expect(FakeNotice.records).toEqual([
      {
        message:
          'Synqra Relay: several files are named "synqra-relay-log.md". Set Transport log file to the one to use; no new log was created.',
        timeout: 10000,
      },
    ]);
    expect(vault.created).toEqual([]);
  });

  test("refuses a foreign file and leaves it untouched", async () => {
    const vault = new FakeVault();
    vault.addFile(CONFIGURED, FOREIGN_NOTE);
    const h = harness(vault);

    await expect(ensureTransportLog(h.request)).resolves.toBeNull();
    expect(FakeNotice.records).toEqual([
      {
        message: `Synqra Relay: "${CONFIGURED}" is not a Synqra Relay log. Set Transport log file to a new Markdown file.`,
        timeout: 10000,
      },
    ]);
    expect(vault.texts.get(CONFIGURED)).toBe(FOREIGN_NOTE);
    expect(vault.created).toEqual([]);
  });

  test("refuses an unreadable file without scanning for moved logs", async () => {
    const vault = new FakeVault();
    vault.addFile(CONFIGURED, LOG_TEXT);
    vault.unreadable.add(CONFIGURED);
    vault.addFile(MOVED, LOG_TEXT);
    const lookedUp: string[] = [];
    vault.onLookup = (path) => {
      lookedUp.push(path);
    };
    const h = harness(vault);

    await expect(ensureTransportLog(h.request)).resolves.toBeNull();
    expect(h.warnings).toHaveLength(1);
    expect(h.warnings[0]?.[0]).toBe("reading the transport log failed");
    expect(lookedUp).not.toContain(MOVED);
    expect(h.persisted).toEqual([]);
    expect(FakeNotice.records).toEqual([
      {
        message: `Synqra Relay: could not read "${CONFIGURED}". Check its permissions or set another Transport log file.`,
        timeout: 10000,
      },
    ]);
    expect(vault.created).toEqual([]);
  });

  test("refuses a folder at the configured path", async () => {
    const vault = new FakeVault();
    vault.addFolder(CONFIGURED);
    const h = harness(vault);

    await expect(ensureTransportLog(h.request)).resolves.toBeNull();
    expect(FakeNotice.messages()).toEqual([
      `Synqra Relay: "${CONFIGURED}" is a folder, not a file.`,
    ]);
    expect(FakeNotice.records[0]?.timeout).toBeUndefined();
    expect(vault.created).toEqual([]);
  });

  test("creates the log and only the missing folders", async () => {
    const vault = new FakeVault();
    vault.addFolder("Logs");
    const h = harness(vault, "Logs/Synqra/synqra-relay-log.md");

    await expect(fileOf(ensureTransportLog(h.request))).resolves.toBe(
      "Logs/Synqra/synqra-relay-log.md",
    );
    expect(vault.createdFolders).toEqual(["Logs/Synqra"]);
    expect(vault.created).toEqual([
      { path: "Logs/Synqra/synqra-relay-log.md", data: HEADER_ONLY },
    ]);
    expect(FakeNotice.records).toEqual([]);
    expect(h.persisted).toEqual([]);
  });

  test("creates at the vault root without a folder", async () => {
    const vault = new FakeVault();
    const h = harness(vault, "synqra-relay-log.md");

    await expect(fileOf(ensureTransportLog(h.request))).resolves.toBe(
      "synqra-relay-log.md",
    );
    expect(vault.createdFolders).toEqual([]);
    expect(vault.created).toEqual([
      { path: "synqra-relay-log.md", data: HEADER_ONLY },
    ]);
  });

  test("normalizes the configured path before creating", async () => {
    const vault = new FakeVault();
    const h = harness(vault, "/Logs//synqra-relay-log.md");

    await expect(fileOf(ensureTransportLog(h.request))).resolves.toBe(
      "Logs/synqra-relay-log.md",
    );
    expect(vault.created).toEqual([
      { path: "Logs/synqra-relay-log.md", data: HEADER_ONLY },
    ]);
  });

  test("reports a folder that cannot be created and creates no file", async () => {
    const vault = new FakeVault();
    vault.folderError = new Error("read-only");
    const h = harness(vault, "Logs/Synqra/synqra-relay-log.md");

    await expect(ensureTransportLog(h.request)).resolves.toBeNull();
    expect(h.errors[0]?.[0]).toBe("creating the transport log folder failed");
    expect(FakeNotice.messages()).toEqual([
      'Synqra Relay: could not create the folder for "Logs/Synqra/synqra-relay-log.md".',
    ]);
    expect(FakeNotice.records[0]?.timeout).toBeUndefined();
    expect(vault.created).toEqual([]);
  });

  test("refuses to create when a file occupies a folder segment", async () => {
    const vault = new FakeVault();
    vault.addFile("Logs", "not a folder");
    const h = harness(vault, "Logs/Synqra/synqra-relay-log.md");

    await expect(ensureTransportLog(h.request)).resolves.toBeNull();
    expect(h.errors[0]?.[0]).toBe("creating the transport log folder failed");
    expect(FakeNotice.messages()).toEqual([
      'Synqra Relay: could not create the folder for "Logs/Synqra/synqra-relay-log.md".',
    ]);
    expect(FakeNotice.records[0]?.timeout).toBeUndefined();
    expect(vault.createdFolders).toEqual([]);
    expect(vault.created).toEqual([]);
  });

  test("continues when a folder exists despite a reported failure", async () => {
    const vault = new FakeVault();
    vault.folderErrorOnce = new Error("already exists");
    const h = harness(vault, "Logs/Synqra/synqra-relay-log.md");

    await expect(fileOf(ensureTransportLog(h.request))).resolves.toBe(
      "Logs/Synqra/synqra-relay-log.md",
    );
    expect(vault.createdFolders).toEqual(["Logs", "Logs/Synqra"]);
    expect(vault.created).toEqual([
      { path: "Logs/Synqra/synqra-relay-log.md", data: HEADER_ONLY },
    ]);
    expect(h.errors).toEqual([]);
    expect(FakeNotice.records).toEqual([]);
  });

  test("reports a log that cannot be created", async () => {
    const vault = new FakeVault();
    vault.createError = new Error("disk full");
    const h = harness(vault);

    await expect(ensureTransportLog(h.request)).resolves.toBeNull();
    expect(h.errors[0]?.[0]).toBe("creating the transport log failed");
    expect(FakeNotice.messages()).toEqual([
      `Synqra Relay: could not create "${CONFIGURED}".`,
    ]);
    expect(FakeNotice.records[0]?.timeout).toBeUndefined();
    expect(vault.created).toEqual([]);
  });

  test("propagates a failed settings save before showing the adopt notice", async () => {
    const vault = new FakeVault();
    vault.addFile(MOVED, LOG_TEXT);
    const h = harness(vault);
    const failure = new Error("save failed");
    h.request.persistPath = async () => {
      throw failure;
    };

    await expect(ensureTransportLog(h.request)).rejects.toBe(failure);
    expect(FakeNotice.records).toEqual([]);
    expect(vault.created).toEqual([]);
  });
});
