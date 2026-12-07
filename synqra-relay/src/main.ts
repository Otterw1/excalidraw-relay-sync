import {
  Notice,
  Plugin,
  TFile,
  TFolder,
  normalizePath,
} from "obsidian";
import { ExcalidrawBinding } from "./excalidraw/ExcalidrawBinding";
import {
  inspectRelay,
  requestTextViewRegistration,
  requestTextViewRemoval,
  resolveRelayApi,
  type RelayApiV0,
} from "./relay/RelayApi";
import { LOG_HEADER } from "./relay/RelayLogCodec";
import { logFileName } from "./relay/LogLocation";
import {
  findMovedLog as findMovedLogInVault,
  type MovedLogResult,
} from "./relay/LogLookup";
import {
  classifyLogText,
  resolveLogFile,
  type LogFileKind,
} from "./relay/LogResolution";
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

export default class SynqraRelayPlugin extends Plugin {
  override settings: Settings = DEFAULT_SETTINGS;

  private transport!: RelayTransport;
  private binding: ExcalidrawBinding | null = null;
  private logger!: Logger;
  private statusBar: HTMLElement | null = null;
  private registeredApi: RelayApiV0 | null = null;
  private relayRegistrationRequested = false;
  private started = false;

  override async onload(): Promise<void> {
    this.settings = normalizeSettings(await this.loadData());
    this.logger = new Logger();
    this.transport = new RelayTransport();

    this.registerView(
      RELAY_TRANSPORT_VIEW_TYPE,
      (leaf) => new RelayLogView(leaf, this.transport),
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
  }

  async openTransport(): Promise<void> {
    const file = await this.ensureLogFile();
    if (!file) return;

    const existing =
      this.app.workspace.getLeavesOfType(RELAY_TRANSPORT_VIEW_TYPE)[0];
    if (existing) {
      const openFile = (existing.view as { file?: TFile | null }).file;
      if (openFile?.path !== file.path) {
        const previousPath = openFile?.path;
        // The configured path changed while the view was open. Release the old
        // documents, then reuse the view with the new file.
        this.binding?.destroy();
        this.binding = null;
        this.transport.reset();
        try {
          await existing.setViewState({
            type: RELAY_TRANSPORT_VIEW_TYPE,
            active: true,
            state: { file: file.path },
          });
        } catch (error) {
          this.logger.error("switching the transport log failed", error);
          if (previousPath) {
            try {
              await existing.setViewState({
                type: RELAY_TRANSPORT_VIEW_TYPE,
                active: true,
                state: { file: previousPath },
              });
              this.settings.transportLogPath = previousPath;
              await this.saveSettings();
            } catch (restoreError) {
              this.logger.error(
                "restoring the previous transport log failed",
                restoreError,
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
          return;
        }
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

  /** Register the view and bind whatever file is active after opening it. */
  private finishOpening(): void {
    this.syncRelayRegistration(true);
    this.ensureBinding();
    this.activate();
    this.updateStatus();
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

  private async ensureLogFile(): Promise<TFile | null> {
    const path = normalizePath(this.settings.transportLogPath);
    const existing = this.app.vault.getAbstractFileByPath(path);
    if (existing instanceof TFolder) {
      new Notice(`Synqra Relay: "${path}" is a folder, not a file.`);
      return null;
    }

    const file = existing instanceof TFile ? existing : null;
    const kind = file ? await this.classifyLogFile(file) : null;
    // A valid log is already the answer. Otherwise look for a moved copy: it
    // may replace a stale header-only file left at the old path, and must be
    // preferred over appending to a mistyped note.
    const moved =
      kind === "log" || kind === "unreadable"
        ? { path: null, ambiguous: false }
        : await this.findMovedLog(path);
    const resolution = resolveLogFile(path, kind, moved);

    if (resolution.action === "use") return file;

    if (resolution.action === "adopt") {
      const adopted = await this.adoptLog(resolution.path);
      if (adopted) return adopted;
      // The candidate disappeared between reading it and opening it. A valid
      // or empty configured file is still safe; a foreign one is not.
      if (file && (kind === "log" || kind === "empty")) return file;
      if (file) {
        new Notice(
          `Synqra Relay: could not open the moved log "${resolution.path}".`,
          8000,
        );
        return null;
      }
      // No configured file: fall through and create one at the configured path.
    }

    if (resolution.action === "refuse") {
      if (resolution.reason === "ambiguous") {
        new Notice(
          `Synqra Relay: several files are named "${logFileName(path)}". Set Transport log file to the one to use; no new log was created.`,
          10000,
        );
      } else if (resolution.reason === "unreadable") {
        new Notice(
          `Synqra Relay: could not read "${path}". Check its permissions or set another Transport log file.`,
          10000,
        );
      } else {
        new Notice(
          `Synqra Relay: "${path}" is not a Synqra Relay log. Set Transport log file to a new Markdown file.`,
          10000,
        );
      }
      return null;
    }

    const slash = path.lastIndexOf("/");
    if (slash > 0) {
      try {
        await this.ensureFolder(path.slice(0, slash));
      } catch (error) {
        this.logger.error("creating the transport log folder failed", error);
        new Notice(
          `Synqra Relay: could not create the folder for "${path}".`,
        );
        return null;
      }
    }

    try {
      return await this.app.vault.create(path, `${LOG_HEADER}\n`);
    } catch (error) {
      this.logger.error("creating the transport log failed", error);
      new Notice(`Synqra Relay: could not create "${path}".`);
      return null;
    }
  }

  private async classifyLogFile(file: TFile): Promise<LogFileKind> {
    try {
      return classifyLogText(await this.app.vault.cachedRead(file));
    } catch (error) {
      this.logger.warn("reading the transport log failed", error);
      return "unreadable";
    }
  }

  /** Switch the setting to a moved log and explain why. */
  private async adoptLog(foundPath: string): Promise<TFile | null> {
    const adopted = this.app.vault.getAbstractFileByPath(foundPath);
    if (!(adopted instanceof TFile)) return null;

    this.settings.transportLogPath = adopted.path;
    await this.saveSettings();
    new Notice(
      `Synqra Relay: found the transport log at "${adopted.path}" after it moved; using it. Keep it inside a folder Relay shares.`,
      8000,
    );
    return adopted;
  }

  /**
   * Find a log the user moved elsewhere. The lookup is vault-independent and
   * tested; this wrapper only supplies Obsidian's vault.
   */
  private async findMovedLog(
    configuredPath: string,
  ): Promise<MovedLogResult> {
    return await findMovedLogInVault(configuredPath, {
      listMarkdownFiles: () => this.app.vault.getMarkdownFiles(),
      read: async (filePath: string) => {
        const file = this.app.vault.getAbstractFileByPath(filePath);
        if (!(file instanceof TFile)) return null;
        return await this.app.vault.cachedRead(file);
      },
    });
  }

  private async ensureFolder(path: string): Promise<void> {
    let current = "";
    for (const part of path.split("/")) {
      if (part.length === 0) continue;
      current = current.length > 0 ? `${current}/${part}` : part;
      const existing = this.app.vault.getAbstractFileByPath(current);
      if (existing instanceof TFolder) continue;
      if (existing) {
        throw new Error(`"${current}" exists and is not a folder`);
      }
      try {
        await this.app.vault.createFolder(current);
      } catch (error) {
        const created = this.app.vault.getAbstractFileByPath(current);
        if (!(created instanceof TFolder)) throw error;
      }
    }
  }

  private updateStatus(): void {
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
}
