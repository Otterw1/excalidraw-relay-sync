import { PluginSettingTab, Setting, type App } from "obsidian";
import type SynqraRelayPlugin from "../main";
import { DEFAULT_SETTINGS, normalizeLogPath } from "./Settings";

export class SettingsTab extends PluginSettingTab {
  private draftLogPath: string | null = null;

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
        "Markdown file that carries the Yjs updates. The path is normalized when you leave the field; reopening the transport view switches to it. If the file is missing or holds only a header at startup, a same-named log with the transport header elsewhere in the vault is adopted. A file without that header is refused rather than appended to.",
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
          this.commitLogPath();
          text.setValue(this.plugin.settings.transportLogPath);
        });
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
      text: "This is a fork of Synqra 0.1.7's Excalidraw engine, not of its note collaboration. Notes stay with Relay's own text views. Live cursors are not available because Relay's public API exposes no awareness channel. The live two-client path has not been observed; run the README checklist on two devices before relying on it. The transport log grows with every change; reset it manually when it becomes large, with all other clients closed.",
    });
  }

  override hide(): void {
    this.commitLogPath();
    super.hide();
  }

  private commitLogPath(): void {
    const draft = this.draftLogPath;
    if (draft === null) return;
    this.draftLogPath = null;
    const next = normalizeLogPath(draft);
    if (next === this.plugin.settings.transportLogPath) return;
    this.plugin.settings.transportLogPath = next;
    void this.plugin.saveSettings();
  }
}
