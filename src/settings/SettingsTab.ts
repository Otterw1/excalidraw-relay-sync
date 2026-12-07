import {
  AbstractInputSuggest,
  Notice,
  PluginSettingTab,
  Setting,
  TFolder,
  type App,
} from "obsidian";
import type SynqraRelayPlugin from "../main";
import { logFileName } from "../relay/LogLocation";
import { folderQuery } from "./folderQuery";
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
            const current = normalizeLogPath(
              this.draftLogPath ?? this.plugin.settings.transportLogPath,
            );
            const name = logFileName(current) || DEFAULT_SETTINGS.transportLogPath;
            this.draftLogPath =
              folder.path === "/" || folder.path.length === 0
                ? name
                : `${folder.path}/${name}`;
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
      text: "Every change appends a line. Compaction replaces that history with one full drawing state per document, so the file stays small without dropping the current scene. Only this device can be observed: if another device still has a drawing open, its in-flight history may be replaced by this device's snapshot. Compact when the other clients are idle.",
    });

    new Setting(containerEl)
      .setName("Clear log when no drawing is open")
      .setDesc(
        "Runs the compaction a few seconds after the last Excalidraw pane on this device closes, but only after a drawing has been opened in this session. This avoids rewriting the log before Relay has merged it at startup. Skipped while a line is unconfirmed or the transport view is closed.",
      )
      .addToggle((toggle) =>
        toggle
          .setValue(this.plugin.settings.clearLogWhenIdle)
          .onChange((value) => {
            this.plugin.settings.clearLogWhenIdle = value;
            void this.plugin.saveSettings();
          }),
      );

    new Setting(containerEl)
      .setName("Clear transport log now")
      .setDesc(
        "Runs the same compaction immediately. The drawing files are not changed; the current scenes stay in the log as full-state lines.",
      )
      .addButton((button) =>
        button
          .setButtonText("Clear log")
          .setWarning()
          .onClick(async () => {
            await this.plugin.clearTransportLog(true);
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
