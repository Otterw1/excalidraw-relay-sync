import { App, Modal, Notice, Setting } from "obsidian";
import { diagnosticRows, diagnosticsText } from "../status/Diagnostics";
import type { DiagnosticsInput, DiagnosticsRow } from "../status/Diagnostics";

/**
 * The detailed sync state in a real window instead of a notice that scrolls
 * away, with one button that puts the same rows on the clipboard.
 */
export class DiagnosticsModal extends Modal {
  private readonly input: DiagnosticsInput;

  constructor(app: App, input: DiagnosticsInput) {
    super(app);
    this.input = input;
  }

  override onOpen(): void {
    this.titleEl.setText("Relay sync diagnostics");
    const rows = diagnosticRows(this.input);
    for (const row of rows) {
      new Setting(this.contentEl).setName(row.label).setDesc(row.value);
    }
    new Setting(this.contentEl).addButton((button) =>
      button.setButtonText("Copy diagnostics").onClick(() => {
        void this.copy(rows);
      }),
    );
  }

  override onClose(): void {
    this.contentEl.empty();
  }

  private async copy(rows: readonly DiagnosticsRow[]): Promise<void> {
    try {
      await navigator.clipboard.writeText(diagnosticsText(rows));
      new Notice("Diagnostics copied to the clipboard.");
    } catch {
      new Notice("Could not copy the diagnostics to the clipboard.");
    }
  }
}