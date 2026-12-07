import {
  AbstractInputSuggest,
  Notice,
  PluginSettingTab,
  Setting,
  TFolder,
  type App,
} from "obsidian";
import type SynqraRelayPlugin from "../main";
import { BACKUP_LIMIT } from "../relay/CompactionBackup";
import { backupDirectory } from "../relay/VaultBackups";
import { ConfirmModal } from "../ui/ConfirmModal";
import { folderQuery } from "./folderQuery";
import { folderSelectionPath } from "./folderSelection";
import { DEFAULT_SETTINGS, normalizeLogPath } from "./Settings";

/** Pick a folder; the current log file name is kept inside it. */
class FolderSuggest extends AbstractInputSuggest<TFolder> {
  constructor(
    app: App,
    inputEl: HTMLInputElement,
    private readonly choose: (folder: TFolder) => void,
  ) {
    super(app, inputEl);
  }

  protected override getSuggestions(query: string): TFolder[] {
    const needle = folderQuery(query).toLowerCase();
    const folders = this.app.vault
      .getAllLoadedFiles()
      .filter((file): file is TFolder => file instanceof TFolder)
      .filter(
        (folder) =>
          needle.length === 0 || folder.path.toLowerCase().includes(needle),
      );
    folders.sort((a, b) => a.path.localeCompare(b.path));
    return folders.slice(0, 50);
  }

  override renderSuggestion(folder: TFolder, el: HTMLElement): void {
    el.setText(folder.path === "/" ? "/ (vault root)" : folder.path);
  }

  override selectSuggestion(folder: TFolder): void {
    this.choose(folder);
    this.close();
  }
}

type PathInput = { setValue(value: string): void };

export class SettingsTab extends PluginSettingTab {
  private draftLogPath: string | null = null;
  private folderSuggest: FolderSuggest | null = null;
  private pathRequest = 0;

  constructor(
    app: App,
    private readonly plugin: SynqraRelayPlugin,
  ) {
    super(app, plugin);
  }

  override display(): void {
    const { containerEl } = this;
    containerEl.empty();

    new Setting(containerEl).setName("Transport").setHeading();

    const warning = containerEl.createDiv({ cls: "synqra-relay-warning" });
    warning.createEl("strong", {
      text: "The log file must live in a folder Relay shares.",
    });
    warning.createEl("p", {
      text: "Relay's public API cannot tell this plugin which folders are shared. If the log is outside a shared folder, the view still saves locally but nothing reaches another device. The log contains base64-encoded drawing data; anyone who can read the shared folder can read it.",
    });

    new Setting(containerEl)
      .setName("Transport log file")
      .setDesc(
        "Markdown file that carries the Yjs updates. Type a path or pick a folder below; the current file name is kept. The path is normalized when you leave the field, and an already-open transport view switches to it immediately. If the file is missing or holds only a header at startup, a same-named log with the transport header elsewhere in the vault is adopted. A file without that header is refused rather than appended to.",
      )
      .addText((text) => {
        text
          .setPlaceholder(DEFAULT_SETTINGS.transportLogPath)
          .setValue(this.draftLogPath ?? this.plugin.settings.transportLogPath)
          .onChange((value) => {
            // Do not normalize on every keystroke: `folder/` would become
            // `folder.md` before the user can finish typing.
            this.draftLogPath = value;
          });
        text.inputEl.addEventListener("blur", () => {
          this.commitLogPath(text);
        });

        this.folderSuggest?.close();
        this.folderSuggest = new FolderSuggest(
          this.app,
          text.inputEl,
          (folder) => {
            this.draftLogPath = folderSelectionPath(
              folder.path,
              this.draftLogPath,
              this.plugin.settings.transportLogPath,
            );
            text.setValue(this.draftLogPath);
            this.commitLogPath(text);
          },
        );
      });

    new Setting(containerEl)
      .setName("Open transport view on startup")
      .setDesc(
        "Opens a sidebar view that Relay can drive. Closing it stops live updates until it is reopened.",
      )
      .addToggle((toggle) =>
        toggle
          .setValue(this.plugin.settings.openTransportOnStart)
          .onChange((value) => {
            this.plugin.settings.openTransportOnStart = value;
            void this.plugin.saveSettings();
          }),
      );

    new Setting(containerEl)
      .setName("Show status bar")
      .setDesc("Shows the transport state in the status bar.")
      .addToggle((toggle) =>
        toggle
          .setValue(this.plugin.settings.showStatusBar)
          .onChange((value) => {
            this.plugin.settings.showStatusBar = value;
            void this.plugin.saveSettings();
          }),
      );

    new Setting(containerEl).setName("Log size").setHeading();
    containerEl.createEl("p", {
      cls: "setting-item-description",
      text: "Every change appends a line. Compaction replaces that history with one full drawing state per document, so the file stays small without dropping the current scene. It cannot see other devices: if another device still has a drawing open, its unsent history can be replaced by this device's snapshot. Every clear therefore writes and reads back a local backup first, verifies the new log against the live drawings, and rolls back if the rewrite does not verify. Compact when the other clients are idle.",
    });

    new Setting(containerEl)
      .setName("Clear log when no drawing is open")
      .setDesc(
        "Off by default for multi-device use: a clear can replace another device's unsent edits. When enabled, it runs a few seconds after the last Excalidraw pane on this device closes, but only after a drawing has been opened in this session. A verified local backup is written first; a closed or loading view and unconfirmed lines are skipped.",
      )
      .addToggle((toggle) =>
        toggle
          .setValue(this.plugin.settings.clearLogWhenIdle)
          .onChange((value) => {
            if (!value) {
              this.plugin.settings.clearLogWhenIdle = false;
              void this.plugin.saveSettings();
              return;
            }
            // Keep the switch off until the consequence is acknowledged.
            toggle.setValue(false);
            new ConfirmModal(this.app, {
              title: "Enable automatic log clearing?",
              body: "This rewrites the shared transport log a few seconds after the last local drawing closes. Another device's unsent edits can be replaced by this device's snapshot. A verified local backup is written before every clear and Settings > Restore from backup can merge it back, but only this device's open panes can be observed. Enable it only when no other device edits this log.",
              confirmText: "Enable auto-clear",
              onConfirm: () => {
                toggle.setValue(true);
                this.plugin.settings.clearLogWhenIdle = true;
                void this.plugin.saveSettings();
              },
            }).open();
          }),
      );

    new Setting(containerEl)
      .setName("Clear transport log now")
      .setDesc(
        "Runs the same compaction immediately, after writing and verifying a local backup of the current log. The drawing files are not changed; the current scenes stay in the log as full-state lines.",
      )
      .addButton((button) =>
        button
          .setButtonText("Clear log")
          .setWarning()
          .onClick(async () => {
            await this.plugin.clearTransportLog(true);
          }),
      );

    new Setting(containerEl).setName("Backups").setHeading();
    containerEl.createEl("p", {
      cls: "setting-item-description",
      text: `Local copies of the whole transport log, written before every clear or restore and verified by reading them back. They stay in this plugin's configuration folder (${backupDirectory(this.app.vault.configDir)}), which normally sits outside the folders Relay shares; Relay's API cannot confirm which folders those are, so keep this folder unshared. Removing the plugin removes them. The newest ${BACKUP_LIMIT} per log are kept. A restore merges only the records the current log is missing; it never replaces the current log or another device's newer records.`,
    });

    new Setting(containerEl)
      .setName("Restore from backup")
      .setDesc(
        "Choose a local backup; its missing records are appended to the open log and applied to the drawings. A pre-restore backup is written first.",
      )
      .addButton((button) =>
        button.setButtonText("Choose backup...").onClick(async () => {
          await this.plugin.restoreTransportLog();
        }),
      );

    new Setting(containerEl)
      .setName("Transport view")
      .setDesc("Open it now. It is safe to leave it in the sidebar.")
      .addButton((button) =>
        button
          .setButtonText("Open transport view")
          .setCta()
          .onClick(async () => {
            await this.plugin.openTransport();
          }),
      );

    new Setting(containerEl).setName("Limits").setHeading();
    containerEl.createEl("p", {
      cls: "setting-item-description",
      text: "This is a fork of Synqra 0.1.7's Excalidraw engine, not of its note collaboration. Notes stay with Relay's own text views. Live cursors are not available because Relay's public API exposes no awareness channel. The live two-client path has not been observed; run the README checklist on two devices before relying on it.",
    });
  }

  override hide(): void {
    this.commitLogPath();
    this.folderSuggest?.close();
    this.folderSuggest = null;
    super.hide();
  }

  private commitLogPath(input?: PathInput): void {
    const draft = this.draftLogPath;
    if (draft === null) return;
    this.draftLogPath = null;
    const next = normalizeLogPath(draft);
    // Show the normalized target immediately; the queued save must not make
    // the field look like it reverted to the old path.
    input?.setValue(next);
    // Always queue, even when this equals the stored value: an earlier change
    // may still be in flight, and this edit must run after it.
    const request = ++this.pathRequest;
    void this.plugin
      .changeTransportLogPath(next)
      .then((result) => {
        if (request !== this.pathRequest) return;
        // Adoption can change the stored path; show what is actually stored.
        input?.setValue(this.plugin.settings.transportLogPath);
        if (result === "switched") {
          new Notice(
            "Synqra Relay: log path switched in the open transport view.",
          );
        } else if (result === "no-view") {
          new Notice(
            "Synqra Relay: log path saved. Open the transport view to use it.",
          );
        }
      })
      .catch((error: unknown) => {
        if (request !== this.pathRequest) return;
        input?.setValue(this.plugin.settings.transportLogPath);
        console.error("Synqra Relay: changing the log path failed", error);
      });
  }
}
