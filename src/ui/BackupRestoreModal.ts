import { Modal, Setting, type App } from "obsidian";
import {
  backupReasonLabel,
  type BackupEntry,
} from "../relay/CompactionBackup";

function sizeText(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

/** Lists the local pre-clear and pre-restore copies, newest first. */
export class BackupRestoreModal extends Modal {
  constructor(
    app: App,
    private readonly entries: readonly BackupEntry[],
    private readonly currentLogHash: string,
    private readonly choose: (entry: BackupEntry) => void,
  ) {
    super(app);
  }

  override onOpen(): void {
    this.titleEl.setText("Restore transport log from backup");
    this.contentEl.createEl("p", {
      text: "A restore appends only the records the current log is missing. It keeps everything already in the log, writes a verified pre-restore backup first, and refuses while a line is unconfirmed.",
    });

    if (this.entries.some((entry) => entry.logHash !== this.currentLogHash)) {
      this.contentEl.createEl("p", {
        cls: "setting-item-description",
        text: "Copies marked 'from a different log path' belong to another transport log. Merging one adds its records to this log and can bring back old drawing state; use it only to recover that log.",
      });
    }

    for (const entry of this.entries) {
      const fromOtherLog = entry.logHash !== this.currentLogHash;
      const details = [
        backupReasonLabel(entry.reason),
        `${entry.records} records`,
        entry.skipped > 0 ? `${entry.skipped} unreadable` : null,
        sizeText(entry.bytes),
        fromOtherLog
          ? `from a different log path (file: ${entry.logLabel})`
          : entry.logLabel,
      ]
        .filter((part): part is string => part !== null)
        .join(" - ");
      new Setting(this.contentEl)
        .setName(`${entry.createdAt} UTC`)
        .setDesc(details)
        .addButton((button) =>
          button
            .setButtonText(fromOtherLog ? "Merge anyway" : "Merge")
            .setCta()
            .onClick(() => {
              this.close();
              this.choose(entry);
            }),
        );
    }

    this.contentEl.createEl("p", {
      cls: "setting-item-description",
      text: "Backups stay on this device in the plugin's configuration folder and are not synced by Relay.",
    });
  }

  override onClose(): void {
    this.contentEl.empty();
  }
}
