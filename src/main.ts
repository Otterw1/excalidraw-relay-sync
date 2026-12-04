import { App, Notice, Plugin, TFile } from "obsidian";
import { DEFAULT_SETTINGS, coerceSettings, RelaySyncSettings } from "./settings/Settings";
import { RelaySyncSettingTab } from "./settings/SettingsTab";
import { Logger } from "./utils/Logger";
import { RelayConnector } from "./relay/RelayConnector";
import {
  CompatibilityReport,
  inspectRelayPlugin,
  RELAY_API_READY_EVENT,
  RELAY_PLUGIN_ID,
} from "./relay/RelayCompatibility";
import { RelayTextViewRegistration } from "./relay/RelayTextViewRegistration";
import {
  EXCALIDRAW_PLUGIN_ID,
  EXCALIDRAW_VIEW_TYPE,
  inspectExcalidrawPlugin,
  listOpenDrawings,
  OpenDrawing,
} from "./excalidraw/ExcalidrawAdapter";
import { analyzeExcalidrawMarkdown } from "./excalidraw/SceneFormat";
import type { SceneAnalysis } from "./excalidraw/SceneFormat";
import { AutoDecompressor } from "./excalidraw/AutoDecompress";
import type { AutoDecompressResult, DecompressVault } from "./excalidraw/AutoDecompress";
import { CompressionPolicy } from "./excalidraw/CompressionPolicy";
import { ConversionReporter } from "./status/ConversionReport";
import { readExcalidrawCompression } from "./excalidraw/ExcalidrawCompression";
import { computeSyncState, compressedWarningText, shouldWarnCompressed } from "./status/SyncState";
import type { SyncStateInput } from "./status/SyncState";
import type { DiagnosticsDrawing, DiagnosticsInput } from "./status/Diagnostics";
import { drawingReportText } from "./status/DrawingReport";
import type { User } from "./relay/relay-plugin-api";
import { SyncStatusBar } from "./ui/StatusBar";
import { DiagnosticsModal } from "./ui/DiagnosticsModal";

/**
 * Obsidian exposes installed plugins on `app.plugins`. It is not in the public
 * type definitions, but it is the only way for one plugin to discover another,
 * and it is what Relay's own documentation directs consumers to read
 * (`app.plugins.plugins["system3-relay"]?.api`).
 */
interface PluginRegistryAccess {
  plugins?: { plugins?: Record<string, unknown> };
}

function getPluginInstance(app: App, id: string): unknown {
  const registry = (app as unknown as PluginRegistryAccess).plugins?.plugins;
  return registry ? registry[id] : undefined;
}

export default class ExcalidrawRelaySyncPlugin extends Plugin {
  override settings: RelaySyncSettings = { ...DEFAULT_SETTINGS };

  private readonly logger = new Logger("[excalidraw-relay-sync]");
  private connector: RelayConnector | null = null;
  private registration: RelayTextViewRegistration | null = null;
  private statusBar: SyncStatusBar | null = null;
  private refreshTimer: number | null = null;
  private compatibility: CompatibilityReport = inspectRelayPlugin(undefined);
  private registrationError: string | null = null;
  /** Drawings already warned about in this session. */
  private readonly warnedCompressedPaths = new Set<string>();
  /** Converts compressed drawings, with per-session retry state. */
  private readonly autoDecompressor = new AutoDecompressor({
    vault: this.createDecompressVault(),
    getExcalidrawPlugin: () => getPluginInstance(this.app, EXCALIDRAW_PLUGIN_ID),
    isEnabled: () => this.settings.autoDecompress && this.currentRegistrationActive(),
    currentViews: (path) =>
      this.openDrawings().find((drawing) => drawing.path === path)?.views ?? null,
    log: this.logger,
  });
  /** Keeps Excalidraw from recompressing what auto-decompress converted. */
  private readonly compressionPolicy = new CompressionPolicy({
    getExcalidrawPlugin: () => getPluginInstance(this.app, EXCALIDRAW_PLUGIN_ID),
    log: this.logger,
  });
  /** Discards an analysis whose drawing is no longer the active one. */
  private analysisToken = 0;
  /** Turns conversion results into notices; owns the once-only state. */
  private readonly conversionReporter = new ConversionReporter({
    notify: (text, durationMs) => new Notice(text, durationMs),
    compression: () =>
      readExcalidrawCompression(getPluginInstance(this.app, EXCALIDRAW_PLUGIN_ID)),
  });

  override async onload(): Promise<void> {
    await this.loadSettings();

    this.statusBar = new SyncStatusBar(this.addStatusBarItem(), () => void this.showDiagnostics());
    this.addRibbonIcon(
      "radio-tower",
      "Relay sync diagnostics",
      () => void this.showDiagnostics(),
    );

    this.connector = new RelayConnector(
      {
        getPlugin: (id) => getPluginInstance(this.app, id),
        onApiReady: (callback) => {
          const ref = this.app.workspace.on(RELAY_API_READY_EVENT, callback);
          this.registerEvent(ref);
          return () => this.app.workspace.offref(ref);
        },
      },
      this.logger,
    );
    this.connector.start();
    this.connector.onReady(() => this.refresh());

    this.registration = new RelayTextViewRegistration(
      this.manifest.id,
      EXCALIDRAW_VIEW_TYPE,
      this.logger,
    );

    this.addSettingTab(new RelaySyncSettingTab(this.app, this));

    this.addCommand({
      id: "check-current-drawing",
      name: "Check the focused drawing's relay compatibility",
      // Hidden from the palette when no drawing is focused, like other
      // commands: an entry that can only report "cannot do that" is noise.
      checkCallback: (checking) => {
        const drawing = this.activeDrawing();
        if (!drawing) return false;
        if (!checking) void this.showDrawingReport(drawing);
        return true;
      },
    });

    this.addCommand({
      id: "show-relay-diagnostics",
      name: "Show Relay sync diagnostics",
      callback: () => void this.showDiagnostics(),
    });

    this.registerEvent(this.app.workspace.on("layout-change", () => this.scheduleRefresh()));
    this.registerEvent(
      this.app.workspace.on("active-leaf-change", () => this.scheduleRefresh()),
    );
    this.registerEvent(this.app.workspace.on("file-open", () => this.scheduleRefresh()));
    // Excalidraw saves asynchronously and Relay can replace the view data
    // without a workspace event. A modify event is the only moment at which a
    // drawing that was skipped as dirty (or recompressed) can be reconsidered.
    this.registerEvent(
      this.app.vault.on("modify", (file) => {
        if (file instanceof TFile && file.path.endsWith(".excalidraw.md")) {
          this.scheduleRefresh();
        }
      }),
    );

    this.app.workspace.onLayoutReady(() => this.refresh());
  }

  override onunload(): void {
    if (this.refreshTimer !== null) {
      window.clearTimeout(this.refreshTimer);
      this.refreshTimer = null;
    }
    this.analysisToken += 1;
    // Hand the view type back so Relay stops treating drawings as shared
    // documents when this plugin is gone.
    const api = this.connector?.resolve() ?? null;
    this.registration?.sync(api, false);
    this.compressionPolicy.release();
    this.connector?.dispose();
    this.statusBar?.destroy();
    this.statusBar = null;
  }

  async updateSettings(patch: Partial<RelaySyncSettings>): Promise<void> {
    this.settings = { ...this.settings, ...patch };
    // Turning the warning back on is a request to be told again, even about a
    // drawing that was already warned about before the setting was switched off.
    if (patch.warnOnCompressed === true) this.warnedCompressedPaths.clear();
    // Re-enabling either feature is a request to try again on the next open.
    if (patch.autoDecompress === true || patch.liveSync === true) {
      this.autoDecompressor.reset();
    }
    if (patch.autoDecompress === true) this.conversionReporter.reset();
    this.logger.setDebugEnabled(this.settings.debugLogging);
    await this.saveData(this.settings);
    this.refresh();
    if (patch.liveSync === true && this.compatibility.status === "missing-plugin") {
      new Notice("Relay is not installed. Live sync starts once Relay is available.");
    }
  }

  /**
   * The facts the settings tab and the diagnostics window show. `drawing` adds
   * the focused drawing. Both consumers render these rows, so the two cannot
   * disagree about the state of the same plugin.
   */
  getDiagnostics(drawing: DiagnosticsDrawing | null = null): DiagnosticsInput {
    // Re-read the local snapshot, so neither consumer can show state that a
    // workspace event has since overtaken. This reads Relay's public API for
    // the current user; it changes no Relay state.
    const facts = this.collectFacts();
    return {
      pluginVersion: this.manifest.version,
      relayInstalled: facts.relayInstalled,
      relayApiStatus: this.compatibility.status,
      presentMethods: this.compatibility.presentMethods,
      missingMethods: this.compatibility.missingMethods,
      relayUser: facts.relayUser,
      excalidrawInstalled: facts.excalidrawInstalled,
      excalidrawVersion: facts.excalidrawVersion,
      registrationActive: this.currentRegistrationActive(),
      registrationError: this.compatibility.canRegisterTextView ? this.registrationError : null,
      liveSync: this.settings.liveSync,
      warnOnCompressed: this.settings.warnOnCompressed,
      autoDecompress: this.settings.autoDecompress,
      excalidrawCompression: facts.excalidrawCompression,
      drawing,
    };
  }

  private async loadSettings(): Promise<void> {
    this.settings = coerceSettings(await this.loadData());
    this.logger.setDebugEnabled(this.settings.debugLogging);
  }

  private scheduleRefresh(): void {
    if (this.refreshTimer !== null) window.clearTimeout(this.refreshTimer);
    this.refreshTimer = window.setTimeout(() => {
      this.refreshTimer = null;
      this.refresh();
    }, 120);
  }

  /**
   * Re-read Relay's capability and the local plugin facts. It reads both
   * plugins' public surfaces but changes no state, so a read-only caller
   * (diagnostics window, settings tab) cannot change Relay state.
   */
  private collectFacts(): {
    relayInstalled: boolean;
    excalidrawInstalled: boolean;
    excalidrawVersion: string | null;
    excalidrawCompression: boolean | null;
    relayUser: User | null;
  } {
    this.compatibility = inspectRelayPlugin(getPluginInstance(this.app, RELAY_PLUGIN_ID));
    const excalidrawPlugin = getPluginInstance(this.app, EXCALIDRAW_PLUGIN_ID);
    const excalidraw = inspectExcalidrawPlugin(excalidrawPlugin);
    return {
      relayInstalled: this.compatibility.status !== "missing-plugin",
      excalidrawInstalled: excalidraw.installed,
      excalidrawVersion: excalidraw.version,
      excalidrawCompression: readExcalidrawCompression(excalidrawPlugin),
      relayUser: this.connector?.getCurrentUser() ?? null,
    };
  }

  /**
   * Reconcile the registration with the capability just read.
   * Returns whether Relay is currently driving Excalidraw views.
   */
  private syncRegistration(): boolean {
    if (!this.registration) return false;
    const desired = this.settings.liveSync && this.compatibility.canRegisterTextView;
    const state = this.registration.sync(this.connector?.resolve() ?? null, desired);
    this.registrationError = state.error;
    return state.active;
  }

  /** What the session can honestly claim, without touching Relay. */
  private currentRegistrationActive(): boolean {
    const registered = this.registration?.isActive() ?? false;
    return registered && this.compatibility.canRegisterTextView;
  }

  /** Re-evaluate Relay capability, registration and the active drawing. */
  refresh(): void {
    if (!this.connector || !this.registration || !this.statusBar) return;

    const facts = this.collectFacts();
    const registrationActive = this.syncRegistration();
    const drawings = this.openDrawings();
    const drawing = drawings.find((candidate) => candidate.isActive) ?? null;
    this.compressionPolicy.apply(this.settings.autoDecompress && registrationActive);
    const input: SyncStateInput = {
      relayInstalled: facts.relayInstalled,
      relayApiStatus: this.compatibility.status,
      canRegisterTextView: this.compatibility.canRegisterTextView,
      excalidrawInstalled: facts.excalidrawInstalled,
      liveSync: this.settings.liveSync,
      registrationActive,
      registrationError: this.registrationError,
      relayUserName: facts.relayUser?.name ?? null,
      autoDecompress: this.settings.autoDecompress,
      drawing: null,
    };

    this.statusBar.setVisible(this.settings.showStatusBar);
    this.statusBar.setState(computeSyncState(input));
    void this.applyDrawingAnalysis(drawing, input, drawings);
  }

  /** Every open Excalidraw drawing, one per path. */
  private openDrawings(): OpenDrawing[] {
    return listOpenDrawings({
      iterateAllLeaves: (callback) => this.app.workspace.iterateAllLeaves(callback),
      activeLeaf: this.app.workspace.activeLeaf,
    });
  }

  /** The drawing in the focused leaf, if there is one. */
  private activeDrawing(): OpenDrawing | null {
    return this.openDrawings().find((drawing) => drawing.isActive) ?? null;
  }

  /**
   * Read the drawing from the vault rather than from the Excalidraw view.
   *
   * `ExcalidrawView.getViewData()` returns its last *prepared save* text, which
   * is empty until that view has saved once, so a drawing opened for reading
   * would look like an unreadable file. The stored bytes are what decides
   * whether Relay can merge the file, so the file is the source of truth.
   */
  private async readDrawingSource(drawing: OpenDrawing): Promise<string> {
    const file = this.app.vault.getAbstractFileByPath(drawing.path);
    if (!(file instanceof TFile)) return "";
    try {
      return await this.app.vault.cachedRead(file);
    } catch (error) {
      this.logger.debug("cachedRead failed", error);
      return "";
    }
  }

  /**
   * Convert compressed drawings and update the focused drawing's status.
   *
   * Every open drawing is offered to the converter, active first. Relay
   * registers a view type and attaches already open views, so a background
   * drawing can be shared too; leaving it compressed would leave it
   * unmergeable. The status line and the warning describe the focused drawing
   * only.
   */
  private async applyDrawingAnalysis(
    drawing: OpenDrawing | null,
    input: SyncStateInput,
    drawings: readonly OpenDrawing[],
  ): Promise<void> {
    const token = (this.analysisToken += 1);

    // Auto-decompress must run even when both output surfaces are hidden.
    const needsStatus = this.settings.showStatusBar && input.registrationActive;
    const needsWarning = this.settings.warnOnCompressed && input.registrationActive;
    const needsAutoDecompress = input.autoDecompress && input.registrationActive;
    if (!needsStatus && !needsWarning && !needsAutoDecompress) return;

    const conversions = needsAutoDecompress
      ? await this.autoDecompressor.convertAll(drawings)
      : [];

    // Notices belong to the result, not to this refresh. A workspace event can
    // start a newer refresh while this batch is still converting; that refresh
    // awaits the same in-flight promises. The token only decides who owns the
    // status line, so a conversion is never left unreported.
    if (!this.statusBar) return;
    const dirtyCheckUnavailable =
      conversions.length > 0
        ? this.reportConversions(conversions, drawing?.path ?? null)
        : new Set<string>();
    if (token !== this.analysisToken) return;
    if (!drawing) return;

    const conversion = conversions.find((result) => result.path === drawing.path);
    const source = conversion?.source ?? (await this.readDrawingSource(drawing));
    if (token !== this.analysisToken || !this.statusBar) return;

    const analysis = analyzeExcalidrawMarkdown(source);
    if (conversion?.status === "failed") {
      // The failure notice explains the problem; do not put the generic
      // compression warning on top of it.
      this.warnedCompressedPaths.add(drawing.path);
    }
    this.warnAboutCompressed(
      drawing,
      analysis,
      input.registrationActive,
      dirtyCheckUnavailable.has(drawing.path),
    );
    this.statusBar.setState(
      computeSyncState({ ...input, drawing: { path: drawing.path, analysis } }),
    );
  }

  /**
   * The vault adapter the converter uses.
   *
   * `vault.process` (public since Obsidian 1.1.0) hands the callback the text
   * at write time, so a save that landed after the read wins. The callback's
   * return value is saved; returning the current text is how the converter
   * declines. Obsidian does not document identical content skipping the
   * adapter write, so the guards rather than that optimization protect the
   * data. The file is looked up again here because it can be renamed or
   * deleted while a read is pending.
   */
  private createDecompressVault(): DecompressVault {
    return {
      read: async (path) => {
        const file = this.app.vault.getAbstractFileByPath(path);
        if (!(file instanceof TFile)) return null;
        return this.app.vault.cachedRead(file);
      },
      readFresh: async (path) => {
        const file = this.app.vault.getAbstractFileByPath(path);
        if (!(file instanceof TFile)) return null;
        // `read` may come from Obsidian's cache. A save this plugin asked
        // Excalidraw to perform must be judged from what actually reached the
        // disk, so this one bypasses the cache.
        return this.app.vault.read(file);
      },
      process: async (path, update) => {
        const file = this.app.vault.getAbstractFileByPath(path);
        if (!(file instanceof TFile)) return "missing";
        let written = false;
        await this.app.vault.process(file, (current) => {
          const next = update(current);
          if (next === current) return current;
          written = true;
          return next;
        });
        return written ? "written" : "unchanged";
      },
    };
  }

  /** Notices for the focused drawing and a bounded summary for the others. */
  private reportConversions(
    results: readonly AutoDecompressResult[],
    activePath: string | null,
  ): ReadonlySet<string> {
    return this.conversionReporter.report(results, activePath).dirtyCheckUnavailable;
  }

  /**
   * Warn once per drawing and session when its scene cannot be merged as text.
   * A drawing that becomes mergeable is forgotten again, so re-compressing it
   * later warns anew.
   */
  private warnAboutCompressed(
    drawing: OpenDrawing,
    analysis: SceneAnalysis,
    syncActive: boolean,
    dirtyCheckUnavailable: boolean,
  ): void {
    if (analysis.storage !== "compressed-json") {
      this.warnedCompressedPaths.delete(drawing.path);
    }
    // The specific "cannot read unsaved changes" notice already explains the
    // skip; the generic warning would tell the user to check unsaved changes,
    // which is exactly what this view cannot report.
    if (dirtyCheckUnavailable) return;
    if (
      !shouldWarnCompressed({
        storage: analysis.storage,
        warnOnCompressed: this.settings.warnOnCompressed,
        syncActive,
        alreadyWarned: this.warnedCompressedPaths.has(drawing.path),
      })
    ) {
      return;
    }
    this.warnedCompressedPaths.add(drawing.path);
    new Notice(compressedWarningText(drawing.path, this.settings.autoDecompress), 12000);
  }

  private async showDrawingReport(drawing: OpenDrawing): Promise<void> {
    const analysis = analyzeExcalidrawMarkdown(await this.readDrawingSource(drawing));
    new Notice(
      drawingReportText(drawing.path, analysis, this.settings.autoDecompress),
      12000,
    );
  }

  private async showDiagnostics(): Promise<void> {
    const drawing = this.activeDrawing();
    let facts: DiagnosticsDrawing | null = null;
    if (drawing) {
      const analysis = analyzeExcalidrawMarkdown(await this.readDrawingSource(drawing));
      const last = this.autoDecompressor.lastResult(drawing.path);
      facts = {
        path: drawing.path,
        storage: analysis.storage,
        elementCount: analysis.elementCount,
        mergeable: analysis.mergeable,
        autoDecompress: last ? { status: last.status, reason: last.reason } : null,
      };
    }
    // Unloaded while the file was being read. Also keeps `getDiagnostics` from
    // registering the view type again after `onunload` released it.
    if (!this.statusBar) return;
    new DiagnosticsModal(this.app, this.getDiagnostics(facts)).open();
  }
}
