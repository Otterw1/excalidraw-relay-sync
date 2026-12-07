import { Notice, Plugin, TFile, type WorkspaceLeaf } from "obsidian";
import { ExcalidrawBinding } from "./excalidraw/ExcalidrawBinding";
import { countExcalidrawViews } from "./excalidraw/ExcalidrawApi";
import {
  inspectRelay,
  requestTextViewRegistration,
  requestTextViewRemoval,
  resolveRelayApi,
  type RelayApiV0,
} from "./relay/RelayApi";
import {
  IdleLogClear,
  type LogClearOutcome,
} from "./relay/IdleLogClear";
import { ensureTransportLog } from "./relay/LogProvisioning";
import {
  RelayLogView,
  RELAY_TRANSPORT_VIEW_TYPE,
} from "./relay/RelayLogView";
import { RelayTransport } from "./relay/RelayTransport";
import {
  DEFAULT_SETTINGS,
  normalizeSettings,
  type Settings,
} from "./settings/Settings";
import { SettingsTab } from "./settings/SettingsTab";
import { diagnosticsText } from "./status/Diagnostics";
import { statusText, statusTooltip } from "./status/Status";
import { DiagnosticsModal } from "./ui/DiagnosticsModal";
import { Logger } from "./utils/Logger";

const PLUGIN_ID = "synqra-relay";
const STATUS_REFRESH_MS = 2000;
/**
 * Give a pane switch a moment to settle before compacting. Opening another
 * drawing within this window cancels the clear when the timer fires.
 */
const IDLE_CLEAR_DELAY_MS = 3000;

export type LogPathSwitchResult = "switched" | "no-view" | "failed";

export default class SynqraRelayPlugin extends Plugin {
  override settings: Settings = DEFAULT_SETTINGS;

  private transport!: RelayTransport;
  private binding: ExcalidrawBinding | null = null;
  private logger!: Logger;
  private statusBar: HTMLElement | null = null;
  private registeredApi: RelayApiV0 | null = null;
  private relayRegistrationRequested = false;
  private started = false;
  private idleClear!: IdleLogClear;
  private clearingLog = false;
  private sawDrawing = false;
  private pathChangeQueue: Promise<unknown> = Promise.resolve();

  override async onload(): Promise<void> {
    this.settings = normalizeSettings(await this.loadData());
    this.logger = new Logger();
    this.transport = new RelayTransport();
    this.idleClear = new IdleLogClear({
      delayMs: IDLE_CLEAR_DELAY_MS,
      maxRetries: 5,
      isDrawingOpen: () => countExcalidrawViews(this.app) > 0,
      hasOpenedDrawing: () => this.sawDrawing,
      viewState: () => {
        const stats = this.transport.stats();
        if (!stats.sinkOpen) return "closed";
        return stats.loaded ? "ready" : "loading";
      },
      clear: () => this.compactTransportLog(false),
      timer: {
        schedule: (callback, delayMs) => window.setTimeout(callback, delayMs),
        cancel: (handle) => window.clearTimeout(handle),
      },
    });

    this.registerView(
      RELAY_TRANSPORT_VIEW_TYPE,
      (leaf) =>
        new RelayLogView(leaf, this.transport, () => this.scheduleIdleClear()),
    );
    this.addSettingTab(new SettingsTab(this.app, this));

    this.addCommand({
      id: "open-transport",
      name: "Open transport view",
      callback: () => {
        void this.openTransport().catch((error: unknown) => {
          this.logger.error("opening the transport view failed", error);
          new Notice("Synqra Relay: could not open the transport view.");
        });
      },
    });
    this.addCommand({
      id: "show-diagnostics",
      name: "Show diagnostics",
      callback: () => this.showDiagnostics(),
    });
    this.addCommand({
      id: "clear-transport-log",
      name: "Clear transport log",
      callback: () => {
        void this.clearTransportLog(true);
      },
    });

    this.registerEvent(
      this.app.workspace.on("system3-relay:api-ready", () => {
        this.syncRelayRegistration(true);
        this.updateStatus();
      }),
    );
    this.registerEvent(
      this.app.workspace.on("file-open", () => this.activate()),
    );
    this.registerEvent(
      this.app.workspace.on("active-leaf-change", () => this.activate()),
    );
    this.registerEvent(
      this.app.workspace.on("layout-change", () => this.scheduleIdleClear()),
    );

    const statusBar = this.addStatusBarItem();
    this.statusBar = statusBar;
    statusBar.addClass("synqra-relay-status");
    this.registerDomEvent(statusBar, "click", () => this.showDiagnostics());
    this.applyStatusVisibility();
    this.updateStatus();

    this.registerInterval(
      window.setInterval(() => this.updateStatus(), STATUS_REFRESH_MS),
    );

    this.app.workspace.onLayoutReady(() => {
      void this.start().catch((error: unknown) => {
        this.logger.error("startup failed", error);
        new Notice("Synqra Relay: startup failed. See the developer console.");
      });
    });
  }

  override onunload(): void {
    this.cancelIdleClear();
    this.binding?.destroy();
    this.binding = null;

    if (this.registeredApi) {
      try {
        requestTextViewRemoval(
          this.registeredApi,
          PLUGIN_ID,
          RELAY_TRANSPORT_VIEW_TYPE,
        );
      } catch (error) {
        this.logger.warn("unregistering the transport view failed", error);
      }
      this.registeredApi = null;
    }

    this.app.workspace.detachLeavesOfType(RELAY_TRANSPORT_VIEW_TYPE);
    this.transport.destroy();
  }

  async saveSettings(): Promise<void> {
    await this.saveData(this.settings);
    this.applyStatusVisibility();
    this.updateStatus();
    this.scheduleIdleClear();
  }

  /**
   * Replace the append-only log with one full-state line per drawing.
   *
   * Automatic compaction only runs while no Excalidraw pane is open on this
   * device and the transport view is loaded; otherwise a rewrite could
   * overwrite a line that is still in flight. The manual command uses the
   * same guard and explains why it refused. Drawing files are never touched.
   */
  async clearTransportLog(manual: boolean): Promise<boolean> {
    return (await this.compactTransportLog(manual)) === "cleared";
  }

  private async compactTransportLog(
    manual: boolean,
  ): Promise<LogClearOutcome> {
    if (this.clearingLog) return "busy";
    if (
      !manual &&
      (!this.settings.clearLogWhenIdle || !this.sawDrawing)
    ) {
      return "unchanged";
    }

    const stats = this.transport.stats();
    if (!stats.sinkOpen) {
      if (manual) {
        new Notice(
          "Synqra Relay: open the transport view before clearing the log.",
        );
      }
      return "unavailable";
    }
    if (!stats.loaded) {
      if (manual) {
        new Notice(
          "Synqra Relay: the transport view is still loading; try again in a moment.",
        );
      }
      return "unavailable";
    }

    this.clearingLog = true;
    try {
      const outcome = this.transport.compact();
      if (outcome === "compacted") {
        if (manual) {
          new Notice(
            "Synqra Relay: transport log compacted. Drawing files are unchanged.",
          );
        }
        this.updateStatus();
        return "cleared";
      }
      if (outcome === "already-compact") {
        if (manual) {
          new Notice("Synqra Relay: the transport log is already compact.");
        }
        return "unchanged";
      }
      if (outcome === "busy") {
        if (manual) {
          new Notice(
            "Synqra Relay: a line is still unconfirmed. Try again in a moment.",
          );
        }
        return "busy";
      }
      if (manual) {
        new Notice(
          "Synqra Relay: open the transport view before clearing the log.",
        );
      }
      return "unavailable";
    } catch (error) {
      this.logger.error("compacting the transport log failed", error);
      if (manual) {
        new Notice(
          "Synqra Relay: could not clear the transport log. See the developer console.",
        );
      }
      return "failed";
    } finally {
      this.clearingLog = false;
    }
  }

  async openTransport(): Promise<void> {
    const file = await this.ensureLogFile();
    if (!file) return;

    const existing =
      this.app.workspace.getLeavesOfType(RELAY_TRANSPORT_VIEW_TYPE)[0];
    if (existing) {
      const openFile = (existing.view as { file?: TFile | null }).file;
      if (openFile?.path !== file.path) {
        const switched = await this.switchTransportLeaf(
          existing,
          file.path,
          openFile?.path,
          true,
        );
        if (!switched) return;
      }
      await this.app.workspace.revealLeaf(existing);
      this.finishOpening();
      return;
    }

    const leaf =
      this.app.workspace.getRightLeaf(false) ??
      this.app.workspace.getRightLeaf(true);
    if (!leaf) {
      new Notice("Synqra Relay: no sidebar leaf is available.");
      return;
    }

    // A closed transport view leaves the drawing binding alive. Release it
    // before a new view loads; the view itself resets documents only when the
    // log path actually changed, so queued updates for the same log survive.
    this.binding?.destroy();
    this.binding = null;

    try {
      await leaf.setViewState({
        type: RELAY_TRANSPORT_VIEW_TYPE,
        active: false,
        state: { file: file.path },
      });
    } catch (error) {
      this.logger.error("opening the transport view failed", error);
      this.ensureBinding();
      this.activate();
      this.updateStatus();
      new Notice("Synqra Relay: could not open the transport view.");
      return;
    }
    await this.app.workspace.revealLeaf(leaf);
    this.finishOpening();
  }

  /**
   * Save a new log path and apply it to an already-open transport view.
   * Changes are serialized so a second edit cannot overtake the first, and a
   * refused path restores the previous setting instead of leaving the view on
   * one log and the settings on another.
   */
  changeTransportLogPath(next: string): Promise<LogPathSwitchResult> {
    const run = this.pathChangeQueue.then(() =>
      this.changeTransportLogPathNow(next),
    );
    // Keep the queue alive after a rejected change; the caller still sees it.
    this.pathChangeQueue = run.then(
      () => undefined,
      () => undefined,
    );
    return run;
  }

  private async changeTransportLogPathNow(
    next: string,
  ): Promise<LogPathSwitchResult> {
    const previous = this.settings.transportLogPath;
    if (next === previous) return await this.applyTransportLogPathNow();

    // If the setting and the open view ever diverged, roll back to the file
    // that is actually loaded so the two cannot stay inconsistent.
    const open = this.app.workspace.getLeavesOfType(RELAY_TRANSPORT_VIEW_TYPE)[0];
    const openPath = (open?.view as { file?: TFile | null } | undefined)?.file
      ?.path;
    const restorePath = openPath ?? previous;

    this.settings.transportLogPath = next;
    try {
      await this.saveSettings();
    } catch (error) {
      this.logger.error("saving the new transport log path failed", error);
      this.settings.transportLogPath = previous;
      new Notice("Synqra Relay: could not save the new log path.");
      return "failed";
    }

    let result: LogPathSwitchResult;
    try {
      result = await this.applyTransportLogPathNow();
    } catch (error) {
      this.logger.error("applying the transport log path failed", error);
      result = "failed";
    }
    if (result === "failed") {
      this.settings.transportLogPath = restorePath;
      try {
        await this.saveSettings();
      } catch (error) {
        this.logger.error("restoring the transport log path failed", error);
      }
    }
    return result;
  }

  /**
   * Switch an already-open transport view to the configured log, without
   * revealing the sidebar. The caller has already saved the setting.
   */
  private async applyTransportLogPathNow(): Promise<LogPathSwitchResult> {
    const existing =
      this.app.workspace.getLeavesOfType(RELAY_TRANSPORT_VIEW_TYPE)[0];
    if (!existing) return "no-view";

    try {
      const file = await this.ensureLogFile();
      if (!file) return "failed";

      const openFile = (existing.view as { file?: TFile | null }).file;
      if (openFile?.path !== file.path) {
        const previousDrawing = this.binding?.boundPath() ?? null;
        const switched = await this.switchTransportLeaf(
          existing,
          file.path,
          openFile?.path,
          false,
        );
        if (!switched) {
          this.rebindDrawing(previousDrawing);
          return "failed";
        }
        this.finishOpening();
        this.rebindDrawing(previousDrawing);
        return "switched";
      }
      this.finishOpening();
      return "switched";
    } catch (error) {
      this.logger.error("applying the transport log path failed", error);
      new Notice(
        "Synqra Relay: could not switch the transport log. See the developer console.",
      );
      return "failed";
    }
  }

  /**
   * Reuse `leaf` for `path`. The previous documents are released before the
   * file changes. On failure the previous file and setting are restored and
   * the binding is rebuilt, so the open view is never left half-switched.
   */
  private async switchTransportLeaf(
    leaf: WorkspaceLeaf,
    path: string,
    previousPath: string | undefined,
    active: boolean,
  ): Promise<boolean> {
    this.binding?.destroy();
    this.binding = null;
    this.transport.reset();
    try {
      await leaf.setViewState({
        type: RELAY_TRANSPORT_VIEW_TYPE,
        active,
        state: { file: path },
      });
      return true;
    } catch (error) {
      this.logger.error("switching the transport log failed", error);
      if (previousPath) {
        try {
          await leaf.setViewState({
            type: RELAY_TRANSPORT_VIEW_TYPE,
            active,
            state: { file: previousPath },
          });
        } catch (restoreError) {
          this.logger.error(
            "restoring the previous transport log failed",
            restoreError,
          );
        }
        // Restore the setting even if the old view could not be reloaded; the
        // notice must not claim a path the setting does not hold.
        this.settings.transportLogPath = previousPath;
        try {
          await this.saveSettings();
        } catch (saveError) {
          this.logger.error(
            "saving the restored transport log path failed",
            saveError,
          );
        }
      }
      this.ensureBinding();
      this.activate();
      this.updateStatus();
      new Notice(
        previousPath
          ? "Synqra Relay: could not open the new transport log; kept the previous one. Reload Obsidian if the view looks stale."
          : "Synqra Relay: could not open the transport log. Reload Obsidian and try again.",
      );
      return false;
    }
  }

  /** Rebind the drawing that was active before a settings-initiated switch. */
  private rebindDrawing(path: string | null): void {
    if (!path) return;
    const file = this.app.vault.getAbstractFileByPath(path);
    if (!(file instanceof TFile)) return;
    const binding = this.binding;
    if (!binding) return;
    void binding.activateForFile(file).catch((error: unknown) => {
      this.logger.warn("rebinding the drawing after the log switch failed", error);
    });
  }

  /** Register the view and bind whatever file is active after opening it. */
  private finishOpening(): void {
    this.syncRelayRegistration(true);
    this.ensureBinding();
    this.activate();
    this.updateStatus();
    // The view may have opened after the last drawing closed. Now that it is
    // loading, the idle scheduler can wait for it and compact.
    this.scheduleIdleClear();
  }

  showDiagnostics(): void {
    const relay = inspectRelay(this.app);
    const stats = this.transport.stats();
    const text = diagnosticsText({
      version: this.manifest.version,
      relayAvailable: relay.available,
      relayReason: relay.reason,
      relayUser: relay.currentUser?.name ?? null,
      registrationRequested: this.relayRegistrationRequested,
      viewOpen: stats.sinkOpen,
      loaded: stats.loaded,
      logPath: this.settings.transportLogPath,
      lines: stats.lines,
      docs: stats.docs,
      applied: stats.applied,
      skipped: stats.skipped,
      retries: stats.retries,
      dropped: stats.dropped,
      pending: stats.pending,
      clearLogWhenIdle: this.settings.clearLogWhenIdle,
    });
    new DiagnosticsModal(this.app, text).open();
  }

  private async start(): Promise<void> {
    if (this.started) return;
    this.started = true;

    if (this.settings.openTransportOnStart) {
      await this.openTransport();
    } else {
      await this.ensureLogFile();
      this.syncRelayRegistration(true);
    }

    this.ensureBinding();
    this.activate();
    this.updateStatus();
    this.scheduleIdleClear();
  }

  private ensureBinding(): ExcalidrawBinding {
    if (!this.binding) {
      this.binding = new ExcalidrawBinding(
        this.app,
        this.transport,
        this.logger,
      );
    }
    return this.binding;
  }

  private activate(): void {
    const binding = this.binding;
    if (!binding) return;
    const file = this.app.workspace.getActiveFile();
    void binding
      .activateForFile(file)
      .then(() => this.updateStatus())
      .catch((error: unknown) => {
        this.logger.warn("activating the drawing binding failed", error);
      });
  }

  private syncRelayRegistration(force: boolean): void {
    const snapshot = inspectRelay(this.app);
    if (!snapshot.available || !snapshot.canRegister) {
      this.relayRegistrationRequested = false;
      return;
    }

    const api = resolveRelayApi(this.app);
    if (!api) {
      this.relayRegistrationRequested = false;
      return;
    }
    if (!force && api === this.registeredApi) return;

    try {
      const requested = requestTextViewRegistration(
        api,
        PLUGIN_ID,
        RELAY_TRANSPORT_VIEW_TYPE,
      );
      this.relayRegistrationRequested = requested;
      if (requested) this.registeredApi = api;
    } catch (error) {
      this.relayRegistrationRequested = false;
      this.logger.warn("registering the transport view failed", error);
    }
  }

  /** Resolve or create the log; refusals are explained by the seam. */
  private async ensureLogFile(): Promise<TFile | null> {
    return await ensureTransportLog({
      configuredPath: this.settings.transportLogPath,
      vault: this.app.vault,
      logger: this.logger,
      persistPath: async (path: string) => {
        this.settings.transportLogPath = path;
        await this.saveSettings();
      },
    });
  }

  private updateStatus(): void {
    if (countExcalidrawViews(this.app) > 0) this.sawDrawing = true;
    const statusBar = this.statusBar;
    if (!statusBar) return;

    const relay = inspectRelay(this.app);
    const stats = this.transport.stats();
    const input = {
      relayAvailable: relay.available,
      registrationRequested: this.relayRegistrationRequested,
      viewOpen: stats.sinkOpen,
      loaded: stats.loaded,
      docs: stats.docs,
      skipped: stats.skipped,
      dropped: stats.dropped,
    };
    statusBar.setText(statusText(input));
    statusBar.setAttribute("aria-label", statusTooltip(input));
    this.applyStatusVisibility();
  }

  private applyStatusVisibility(): void {
    if (!this.statusBar) return;
    this.statusBar.style.display = this.settings.showStatusBar ? "" : "none";
  }

  private scheduleIdleClear(): void {
    if (!this.settings.clearLogWhenIdle) {
      this.idleClear.cancel();
      return;
    }
    if (countExcalidrawViews(this.app) > 0) this.sawDrawing = true;
    this.idleClear.request();
  }

  private cancelIdleClear(): void {
    this.idleClear?.cancel();
  }
}
