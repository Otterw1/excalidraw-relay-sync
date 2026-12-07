import "./harness/fakeObsidian";
import { describe, expect, test } from "bun:test";
import type { DataAdapter } from "obsidian";

class FakeAdapter {
  readonly files = new Map<string, string>();
  readonly dirs = new Set<string>();

  async exists(path: string): Promise<boolean> {
    if (this.files.has(path) || this.dirs.has(path)) return true;
    const prefix = `${path}/`;
    return (
      [...this.files.keys()].some((file) => file.startsWith(prefix)) ||
      [...this.dirs].some((dir) => dir.startsWith(prefix))
    );
  }

  async list(dir: string): Promise<{ files: string[]; folders: string[] }> {
    const prefix = `${dir}/`;
    const inside = (path: string): boolean =>
      path.startsWith(prefix) && !path.slice(prefix.length).includes("/");
    return {
      files: [...this.files.keys()].filter(inside),
      folders: [...this.dirs].filter(inside),
    };
  }

  async read(path: string): Promise<string> {
    const text = this.files.get(path);
    if (text === undefined) throw new Error(`cannot read "${path}"`);
    return text;
  }

  async write(path: string, text: string): Promise<void> {
    this.files.set(path, text);
  }

  async remove(path: string): Promise<void> {
    this.files.delete(path);
  }

  async mkdir(path: string): Promise<void> {
    this.dirs.add(path);
  }
}

describe("AdapterBackupStorage", () => {
  test("creates the folder, lists names, reads and removes copies", async () => {
    const { AdapterBackupStorage, backupDirectory } = await import(
      "../src/relay/VaultBackups"
    );
    const adapter = new FakeAdapter();
    const directory = backupDirectory(".obsidian");
    const storage = new AdapterBackupStorage(
      adapter as unknown as DataAdapter,
      directory,
    );

    expect(await storage.list()).toEqual([]);
    expect(await storage.read("missing.md")).toBeNull();

    await storage.write("20261207-120304-005__compact__log.md", "log text");

    expect(adapter.dirs.has(directory)).toBe(true);
    expect(await storage.read("20261207-120304-005__compact__log.md")).toBe(
      "log text",
    );
    expect(await storage.list()).toEqual([
      "20261207-120304-005__compact__log.md",
    ]);

    await storage.remove("20261207-120304-005__compact__log.md");
    expect(await storage.list()).toEqual([]);
  });

  test("ignores nested entries in the backup folder", async () => {
    const { AdapterBackupStorage, backupDirectory } = await import(
      "../src/relay/VaultBackups"
    );
    const adapter = new FakeAdapter();
    const directory = backupDirectory(".obsidian");
    adapter.files.set(`${directory}/nested/copy.md`, "x");
    adapter.files.set(`${directory}/copy.md`, "y");
    const storage = new AdapterBackupStorage(
      adapter as unknown as DataAdapter,
      directory,
    );

    expect(await storage.list()).toEqual(["copy.md"]);
  });
});
