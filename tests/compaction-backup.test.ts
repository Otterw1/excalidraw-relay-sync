import { describe, expect, test } from "bun:test";
import * as Y from "yjs";
import {
  CompactionBackups,
  backupFileName,
  backupLogHash,
  mergeLogText,
  parseBackupName,
  type BackupStorage,
} from "../src/relay/CompactionBackup";
import { LOG_HEADER, encodeLine, parseLog } from "../src/relay/RelayLogCodec";

class MemoryStorage implements BackupStorage {
  readonly files = new Map<string, string>();

  async list(): Promise<string[]> {
    return [...this.files.keys()];
  }

  async read(name: string): Promise<string | null> {
    return this.files.get(name) ?? null;
  }

  async write(name: string, text: string): Promise<void> {
    this.files.set(name, text);
  }

  async remove(name: string): Promise<void> {
    this.files.delete(name);
  }
}

/** Stores a truncated copy, like a full disk or a failed adapter write. */
class TruncatingStorage extends MemoryStorage {
  override async write(name: string, text: string): Promise<void> {
    await super.write(name, text.slice(0, Math.max(0, text.length - 1)));
  }
}

/** Leaves a partial file behind, then reports a failed write. */
class FailingWriteStorage extends MemoryStorage {
  override async write(name: string, text: string): Promise<void> {
    this.files.set(name, text.slice(0, Math.min(5, text.length)));
    throw new Error("write failed");
  }
}

/** A file that exists but cannot be read, like a locked or corrupt copy. */
class FailingReadStorage extends MemoryStorage {
  throwFor: string | null = null;

  override async read(name: string): Promise<string | null> {
    if (name === this.throwFor) throw new Error("read failed");
    return await super.read(name);
  }
}

function logText(value: string, docId = "drawing.md"): string {
  const doc = new Y.Doc();
  doc.getText("content").insert(0, value);
  return `${LOG_HEADER}\n${encodeLine(docId, Y.encodeStateAsUpdate(doc))}\n`;
}

const STAMPED = new Date(Date.UTC(2026, 11, 7, 12, 3, 4, 5));

describe("backup file names", () => {
  test("names are stamped, sortable and flatten the log path", () => {
    const hash = backupLogHash("folder/my log.md");
    const name = `20261207-120304-005__compact__${hash}__folder-my-log.md`;

    expect(backupFileName("folder/my log.md", "compact", STAMPED)).toBe(name);
    expect(parseBackupName(name)).toEqual({
      name,
      reason: "compact",
      logHash: hash,
      logLabel: "folder-my-log",
      createdAt: "2026-12-07 12:03:04",
    });
    expect(backupLogHash("a/log.md")).not.toBe(backupLogHash("b/log.md"));
  });

  test("foreign names, including traversal, are refused", () => {
    expect(parseBackupName("../evil.md")).toBeNull();
    expect(parseBackupName("notes.md")).toBeNull();
    expect(parseBackupName("20261207-120304-005__other__log.md")).toBeNull();
    expect(
      parseBackupName("20261207-120304-005__compact__not-a-hash__log.md"),
    ).toBeNull();
  });
});

describe("CompactionBackups", () => {
  test("writes the whole log and reports what the copy holds", async () => {
    const storage = new MemoryStorage();
    const backups = new CompactionBackups(storage);
    const text = logText("hello");

    const entry = await backups.create(
      text,
      "folder/my log.md",
      "compact",
      STAMPED,
    );

    expect([...storage.files.values()]).toEqual([text]);
    expect(entry.records).toBe(1);
    expect(entry.bytes).toBe(text.length);
    expect(entry.createdAt).toBe("2026-12-07 12:03:04");
    expect(entry.reason).toBe("compact");
  });

  test("a copy that does not read back verbatim is refused and removed", async () => {
    const storage = new TruncatingStorage();
    const backups = new CompactionBackups(storage);

    await expect(
      backups.create(logText("hello"), "log.md", "compact", STAMPED),
    ).rejects.toThrow("did not read back");

    expect(storage.files.size).toBe(0);
  });

  test("a throwing write removes its partial file", async () => {
    const storage = new FailingWriteStorage();
    const backups = new CompactionBackups(storage);

    await expect(
      backups.create(logText("hello"), "log.md", "compact", STAMPED),
    ).rejects.toThrow("write failed");

    expect(storage.files.size).toBe(0);
  });

  test("keeps the newest copies and drops the rest", async () => {
    const storage = new MemoryStorage();
    const backups = new CompactionBackups(storage, 3);

    for (let second = 0; second < 5; second += 1) {
      await backups.create(
        logText(`v${second}`),
        "log.md",
        "compact",
        new Date(Date.UTC(2026, 0, 1, 0, 0, second)),
      );
    }

    expect(storage.files.size).toBe(3);
    const entries = (await backups.listWithSkipped()).entries;
    expect(entries.map((entry) => entry.createdAt)).toEqual([
      "2026-01-01 00:00:04",
      "2026-01-01 00:00:03",
      "2026-01-01 00:00:02",
    ]);
  });

  test("a pre-restore copy never prunes the backup being restored", async () => {
    const storage = new MemoryStorage();
    const backups = new CompactionBackups(storage);
    const names: string[] = [];
    for (let second = 0; second < 5; second += 1) {
      const entry = await backups.create(
        logText(`v${second}`),
        "log.md",
        "compact",
        new Date(Date.UTC(2026, 0, 1, 0, 0, second)),
      );
      names.push(entry.name);
    }
    const oldest = names[0]!;

    await backups.create(
      logText("current"),
      "log.md",
      "restore",
      new Date(Date.UTC(2026, 0, 1, 0, 1)),
      oldest,
    );

    expect(storage.files.has(oldest)).toBe(true);
    expect(storage.files.size).toBe(6);

    await backups.create(
      logText("later"),
      "log.md",
      "compact",
      new Date(Date.UTC(2026, 0, 1, 0, 2)),
    );

    expect(storage.files.has(oldest)).toBe(false);
    expect(storage.files.size).toBe(5);
  });

  test("retention is per source log", async () => {
    const storage = new MemoryStorage();
    const backups = new CompactionBackups(storage, 2);

    for (let second = 0; second < 3; second += 1) {
      await backups.create(
        logText(`a${second}`),
        "a/log.md",
        "compact",
        new Date(Date.UTC(2026, 0, 1, 0, 0, second)),
      );
      await backups.create(
        logText(`b${second}`),
        "b/log.md",
        "compact",
        new Date(Date.UTC(2026, 0, 1, 0, 1, second)),
      );
    }

    const entries = (await backups.listWithSkipped()).entries;
    expect(entries.filter((entry) => entry.logLabel === "a-log")).toHaveLength(
      2,
    );
    expect(entries.filter((entry) => entry.logLabel === "b-log")).toHaveLength(
      2,
    );
  });

  test("lists newest first with record counts and skips foreign files", async () => {
    const storage = new MemoryStorage();
    const backups = new CompactionBackups(storage);
    await backups.create(logText("old"), "log.md", "compact", new Date(Date.UTC(2026, 0, 1)));
    await backups.create(logText("new"), "log.md", "restore", new Date(Date.UTC(2026, 0, 2)));
    storage.files.set("notes.md", "not a backup");

    const entries = (await backups.listWithSkipped()).entries;

    expect(entries).toHaveLength(2);
    expect(entries[0]?.reason).toBe("restore");
    expect(entries[0]?.records).toBe(1);
    expect(entries[1]?.createdAt).toBe("2026-01-01 00:00:00");
    expect(entries[0]?.name).not.toBe("notes.md");
  });

  test("lists readable copies and names the ones it could not read", async () => {
    const storage = new FailingReadStorage();
    const backups = new CompactionBackups(storage);
    const kept = await backups.create(
      logText("old"),
      "log.md",
      "compact",
      new Date(Date.UTC(2026, 0, 1)),
    );
    const broken = await backups.create(
      logText("new"),
      "log.md",
      "compact",
      new Date(Date.UTC(2026, 0, 2)),
    );
    storage.throwFor = broken.name;

    const listing = await backups.listWithSkipped();

    expect(listing.entries.map((entry) => entry.name)).toEqual([kept.name]);
    expect(listing.unreadable).toEqual([broken.name]);
    expect((await backups.listWithSkipped()).entries).toHaveLength(1);
  });

  test("reads only its own file names", async () => {
    const backups = new CompactionBackups(new MemoryStorage());

    await expect(backups.read("../evil.md")).rejects.toThrow(
      "not a Synqra Relay backup",
    );
  });
});

describe("mergeLogText", () => {
  test("restores every record into an empty log", () => {
    const backup = logText("restored");

    const merged = mergeLogText("", backup);

    expect(merged.added).toBe(1);
    expect(merged.text.startsWith(LOG_HEADER)).toBe(true);
    expect(parseLog(merged.text).records).toHaveLength(1);
  });

  test("a log that already holds the record is left byte for byte", () => {
    const text = logText("same");

    const merged = mergeLogText(text, text);

    expect(merged.added).toBe(0);
    expect(merged.text).toBe(text);
  });

  test("appends only the missing records after the current text", () => {
    const current = logText("current", "current.md");
    const backup = `${logText("old", "old.md")}${logText("newer", "new.md")}`;

    const merged = mergeLogText(current, backup);

    expect(merged.added).toBe(2);
    expect(merged.text.startsWith(current)).toBe(true);
    expect(parseLog(merged.text).records).toHaveLength(3);
  });

  test("deduplicates repeated lines within the backup", () => {
    const text = logText("once", "old.md");

    const merged = mergeLogText("", `${text}${text}`);

    expect(merged.added).toBe(1);
    expect(parseLog(merged.text).records).toHaveLength(1);
  });

  test("adds the missing newline before appending", () => {
    const merged = mergeLogText(LOG_HEADER, logText("x"));

    expect(merged.text.startsWith(`${LOG_HEADER}\n`)).toBe(true);
    expect(parseLog(merged.text).records).toHaveLength(1);
  });

  test("counts unreadable backup lines instead of appending them", () => {
    const backup = `${LOG_HEADER}\nnot-a-record\n${logText("good")}`;

    const merged = mergeLogText("", backup);

    expect(merged.added).toBe(1);
    expect(merged.usable).toBe(1);
    expect(merged.skipped).toBe(1);
    expect(merged.text).not.toContain("not-a-record");
    expect(parseLog(merged.text).skipped).toBe(0);
  });

  test("counts a valid line with unusable Yjs bytes as skipped", () => {
    const bad = encodeLine(
      "bad.md",
      new Uint8Array([1, 2, 3, 4, 5, 6, 7, 8]),
    );
    const backup = `${LOG_HEADER}\n${bad}\nnot-a-record\n${logText("good")}`;

    const merged = mergeLogText("", backup);

    expect(merged.added).toBe(1);
    expect(merged.usable).toBe(1);
    expect(merged.skipped).toBe(2);
    expect(parseLog(merged.text).records.map((record) => record.docId)).toEqual([
      "drawing.md",
    ]);
  });
});
