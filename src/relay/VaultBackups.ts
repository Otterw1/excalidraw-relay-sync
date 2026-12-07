import { normalizePath, type DataAdapter } from "obsidian";
import type { BackupStorage } from "./CompactionBackup";

/**
 * Backups live in this plugin's own configuration folder: local to the device
 * and outside any Relay-shared folder, so Relay never syncs them. The config
 * folder is configurable in Obsidian, hence the parameter instead of a
 * hard-coded `.obsidian` path.
 */
export function backupDirectory(configDir: string): string {
  return normalizePath(`${configDir}/plugins/synqra-relay/backups`);
}

/** `BackupStorage` over the vault adapter, so it works on desktop and mobile. */
export class AdapterBackupStorage implements BackupStorage {
  constructor(
    private readonly adapter: DataAdapter,
    private readonly directory: string,
  ) {}

  async list(): Promise<string[]> {
    if (!(await this.adapter.exists(this.directory))) return [];
    const listing = await this.adapter.list(this.directory);
    return listing.files
      .map((path) => path.slice(this.directory.length + 1))
      .filter((name) => name.length > 0 && !name.includes("/"));
  }

  async read(name: string): Promise<string | null> {
    const path = this.path(name);
    if (!(await this.adapter.exists(path))) return null;
    return await this.adapter.read(path);
  }

  async write(name: string, text: string): Promise<void> {
    if (!(await this.adapter.exists(this.directory))) {
      await this.adapter.mkdir(this.directory);
    }
    await this.adapter.write(this.path(name), text);
  }

  async remove(name: string): Promise<void> {
    const path = this.path(name);
    if (await this.adapter.exists(path)) await this.adapter.remove(path);
  }

  private path(name: string): string {
    return `${this.directory}/${name}`;
  }
}
