import type { SyncState, SyncStateKind } from "../status/SyncState";

/**
 * Compact sync indicator. Deliberately quiet: one short label, details in the
 * tooltip, and no element at all when the user turns the indicator off.
 */
export class SyncStatusBar {
  private readonly el: HTMLElement;
  private visible = true;

  constructor(el: HTMLElement, onClick: () => void) {
    this.el = el;
    this.el.addClass("excalidraw-relay-sync-status", "mod-clickable");
    // The indicator is a button, so it must also be reachable and usable
    // without a mouse.
    this.el.setAttribute("role", "button");
    this.el.tabIndex = 0;
    this.el.addEventListener("click", onClick);
    this.el.addEventListener("keydown", (event) => {
      if (event.key !== "Enter" && event.key !== " ") return;
      event.preventDefault();
      onClick();
    });
  }

  setVisible(visible: boolean): void {
    this.visible = visible;
    this.el.toggleClass("is-hidden", !visible);
  }

  setState(state: SyncState): void {
    if (!this.visible) return;
    this.el.setText(state.text);
    this.el.setAttribute("aria-label", state.tooltip);
    this.el.setAttribute("title", state.tooltip);
    for (const kind of [
      "active",
      "inactive",
      "warning",
      "error",
      "unavailable",
    ] as const satisfies readonly SyncStateKind[]) {
      this.el.toggleClass(`is-${kind}`, state.kind === kind);
    }
  }

  destroy(): void {
    this.el.remove();
  }
}
