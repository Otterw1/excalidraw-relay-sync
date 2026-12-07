import { Modal, Notice, Setting, type App } from "obsidian";

export class DiagnosticsModal extends Modal {
  constructor(
    app: App,
    private readonly text: string,
  ) {
    super(app);
  }

  override onOpen(): void {
    this.titleEl.setText("Synqra Relay diagnostics");
    this.contentEl.createEl("pre", {
      cls: "synqra-relay-diagnostics",
      text: this.text,
    });

    new Setting(this.contentEl).addButton((button) =>
      button
        .setButtonText("Copy diagnostics")
        .setCta()
        .onClick(async () => {
          try {
            await navigator.clipboard.writeText(this.text);
            new Notice("Synqra Relay: diagnostics copied.");
          } catch (error) {
            console.error("[Synqra Relay] copying diagnostics failed", error);
            new Notice("Synqra Relay: could not copy diagnostics.");
          }
        }),
    );
  }

  override onClose(): void {
    this.contentEl.empty();
  }
}
