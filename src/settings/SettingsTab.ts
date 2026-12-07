import { App, PluginSettingTab, Setting } from "obsidian";
import type ExcalidrawRelaySyncPlugin from "../main";
import { MAX_DECOMPRESS_RETRY_LIMIT } from "./Settings";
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
      text: "Relay syncs a shared drawing the same way it syncs a note: as the drawing file's text. It cannot drive an open Excalidraw canvas live. An Excalidraw autosave bypasses the text-view save hook Relay uses, and Excalidraw ignores Relay's remote text for a file that is already open. This plugin therefore does not register the Excalidraw view type; it keeps drawings in a text form Relay can merge and asks Relay to remove the view registration left by version 0.1.0.",
      cls: "setting-item-description",
    });
    containerEl.createEl("p", {
      text: "What you get: after Excalidraw saves, Relay merges the file text between devices, and the other device applies the changed elements when the new text reaches its disk. What you do not get: element-level CRDT merging, live co-editing while both drawings are open, or cursors. Relay's public plugin API exposes neither a structured drawing document nor a presence channel.",
      cls: "setting-item-description",
    });

    new Setting(containerEl)
      .setName("Auto-decompress drawings")
      .setDesc(
        "Convert a compressed Excalidraw scene to plain JSON whenever Relay is installed, so Relay can merge the file as text. By default this applies to every open drawing, not only the focused one: Relay's public API does not say which folders are shared, and a background drawing can be shared too. Use the scope setting below to limit it to the focused drawing. A clean drawing is rewritten by the plugin. If exactly one view of a compressed drawing has unsaved changes, the plugin asks Excalidraw to save that view, so the edits are kept and the file becomes plain JSON; if several views are dirty, the file is left alone. While this is on, the plugin keeps Excalidraw's \"Compress Excalidraw JSON in Markdown\" setting off in memory and re-checks it, because Excalidraw's autosave would otherwise compress a drawing again. The plugin never saves that setting; turn Auto-decompress off to stop the override. Turning it off leaves compression off for the rest of the session so a later save cannot silently compress the file again; enable it in Excalidraw's settings if you want it back. Excalidraw may save its live settings object if you change its settings during the session.",
      )
      .addToggle((toggle) =>
        toggle.setValue(this.plugin.settings.autoDecompress).onChange(async (value) => {
          await this.plugin.updateSettings({ autoDecompress: value });
          this.display();
        }),
      );

    new Setting(containerEl)
      .setName("Auto-decompress all open drawings")
      .setDesc(
        "When on, every open compressed drawing is converted, including background panes; Relay's public API cannot say which folders are shared, and a background drawing can be shared too. When off, only the focused drawing is converted; a background drawing stays compressed and unmergeable until it is focused.",
      )
      .addToggle((toggle) =>
        toggle
          .setValue(this.plugin.settings.decompressAllOpenDrawings)
          .onChange(async (value) => {
            await this.plugin.updateSettings({ decompressAllOpenDrawings: value });
            this.display();
          }),
      );

    new Setting(containerEl)
      .setName("Automatic decompress retries")
      .setDesc(
        "How many times one drawing may be converted again in this session after another client compresses it. 0 disables automatic re-conversion. This is separate from retries after a transient save skip, which are not counted here. Turn Auto-decompress off and on to reset the per-session state.",
      )
      .addSlider((slider) =>
        slider
          .setLimits(0, MAX_DECOMPRESS_RETRY_LIMIT, 1)
          .setValue(this.plugin.settings.decompressRetryLimit)
          .setDynamicTooltip()
          .onChange(async (value) => {
            await this.plugin.updateSettings({ decompressRetryLimit: value });
          }),
      );

    new Setting(containerEl)
      .setName("Show auto-decompress notices")
      .setDesc(
        "Show notices for conversions, failures and views that cannot report unsaved changes. Turning this off hides the notices; the diagnostics window still records the focused drawing's last attempt.",
      )
      .addToggle((toggle) =>
        toggle
          .setValue(this.plugin.settings.showConversionNotices)
          .onChange(async (value) => {
            await this.plugin.updateSettings({ showConversionNotices: value });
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
      .setName("Show ribbon icon")
      .setDesc(
        "Show the radio-tower ribbon icon that opens the diagnostics window. The command 'Show Relay sync diagnostics' remains available when the icon is hidden.",
      )
      .addToggle((toggle) =>
        toggle
          .setValue(this.plugin.settings.showRibbonIcon)
          .onChange(async (value) => {
            await this.plugin.updateSettings({ showRibbonIcon: value });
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
