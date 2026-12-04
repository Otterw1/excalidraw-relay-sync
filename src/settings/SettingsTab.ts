import { App, PluginSettingTab, Setting } from "obsidian";
import type ExcalidrawRelaySyncPlugin from "../main";
import { diagnosticRows } from "../status/Diagnostics";

export class RelaySyncSettingTab extends PluginSettingTab {
  private readonly plugin: ExcalidrawRelaySyncPlugin;

  constructor(app: App, plugin: ExcalidrawRelaySyncPlugin) {
    super(app, plugin);
    this.plugin = plugin;
  }

  override display(): void {
    const { containerEl } = this;
    containerEl.empty();

    containerEl.createEl("h2", { text: "Excalidraw Relay Sync" });
    containerEl.createEl("p", {
      text: "Relay drives live collaboration, not this plugin. Enabling live sync registers the Excalidraw view type with Relay, which then shares the drawing file's text between collaborators.",
      cls: "setting-item-description",
    });
    containerEl.createEl("p", {
      text: "Live cursors are not available: Relay's public plugin API exposes no presence, pointer or selection channel. This plugin can synchronize the drawing file's text, not the canvas pointers.",
      cls: "setting-item-description",
    });

    new Setting(containerEl)
      .setName("Live sync")
      .setDesc(
        "Hand Excalidraw drawings to Relay. Requires Relay 0.8.12 or later. Drawings keep working normally when this is off.",
      )
      .addToggle((toggle) =>
        toggle.setValue(this.plugin.settings.liveSync).onChange(async (value) => {
          await this.plugin.updateSettings({ liveSync: value });
          this.display();
        }),
      );

    new Setting(containerEl)
      .setName("Auto-decompress drawings")
      .setDesc(
        "Convert a compressed Excalidraw scene to plain JSON when Relay is syncing it, so Relay can merge it as text. This applies to every open drawing while live sync is on, not only the focused one: Relay attaches open views and its public API does not say which folders are shared. A clean drawing is rewritten by the plugin. If exactly one view of a compressed drawing has unsaved changes, the plugin asks Excalidraw to save that view, so the edits are kept and the file becomes plain JSON; if several views are dirty, the file is left alone. While Auto-decompress and Live Sync are on, the plugin keeps Excalidraw's \"Compress Excalidraw JSON in Markdown\" setting off in memory for the session and re-checks it, because Excalidraw's autosave would otherwise compress a drawing again on a background view. The plugin never saves that setting; turn Auto-decompress off to stop the override. Turning it off leaves compression off for the rest of the session so a later save cannot silently compress the file again; enable it in Excalidraw's settings if you want it back. Excalidraw may save its live settings object if you change its settings during the session.",
      )
      .addToggle((toggle) =>
        toggle.setValue(this.plugin.settings.autoDecompress).onChange(async (value) => {
          await this.plugin.updateSettings({ autoDecompress: value });
          this.display();
        }),
      );

    new Setting(containerEl)
      .setName("Show sync status")
      .setDesc("Display the sync state in the status bar.")
      .addToggle((toggle) =>
        toggle.setValue(this.plugin.settings.showStatusBar).onChange(async (value) => {
          await this.plugin.updateSettings({ showStatusBar: value });
          this.display();
        }),
      );

    new Setting(containerEl)
      .setName("Warn about compressed drawings")
      .setDesc(
        "Show one notice per drawing and session when the focused drawing is stored as compressed JSON, which Relay cannot merge as text.",
      )
      .addToggle((toggle) =>
        toggle.setValue(this.plugin.settings.warnOnCompressed).onChange(async (value) => {
          await this.plugin.updateSettings({ warnOnCompressed: value });
          this.display();
        }),
      );

    new Setting(containerEl)
      .setName("Debug logging")
      .setDesc("Write detailed diagnostics to the developer console.")
      .addToggle((toggle) =>
        toggle.setValue(this.plugin.settings.debugLogging).onChange(async (value) => {
          await this.plugin.updateSettings({ debugLogging: value });
          this.display();
        }),
      );

    containerEl.createEl("h3", { text: "Status" });
    // Same rows as the diagnostics window, read fresh instead of from whatever
    // the last workspace event left behind.
    const list = containerEl.createEl("ul");
    for (const row of diagnosticRows(this.plugin.getDiagnostics())) {
      list.createEl("li", { text: `${row.label}: ${row.value}` });
    }
  }
}
