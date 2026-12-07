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
import { RelayTextViewCleanup } from "./relay/RelayTextViewCleanup";
import {
  EXCALIDRAW_PLUGIN_ID,
  EXCALIDRAW_VIEW_TYPE,
  inspectExcalidrawPlugin,
  listOpenDrawings,
  OpenDrawing,
} from "./excalidraw/ExcalidrawAdapter";
import { analyzeExcalidrawMarkdown } from "./excalidraw/SceneFormat";
import type { SceneAnalysis } from "./excalidraw/SceneFormat";
import {
  AutoDecompressor,
  autoDecompressEnabled,
} from "./excalidraw/AutoDecompress";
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
  /** Removes the view-type row that 0.1.0 wrote into Relay. Never registers. */
  private registrationCleanup: RelayTextViewCleanup | null = null;
  /** Set before the asynchronous teardown; no later conversion may write. */
  private unloaded = false;
  private statusBar: SyncStatusBar | null = null;
  private ribbonIcon: HTMLElement | null = null;
  private refreshTimer: number | null = null;
  private compatibility: CompatibilityReport = inspectRelayPlugin(undefined);
  /** Drawings already warned about in this session. */
  private readonly warnedCompressedPaths = new Set<string>();
  /** Converts compressed drawings, with per-session retry state. */
  private readonly autoDecompressor = new AutoDecompressor({
    vault: this.createDecompressVault(),
    getExcalidrawPlugin: () => getPluginInstance(this.app, EXCALIDRAW_PLUGIN_ID),
    // Relay's ordinary document sync works without its plugin API. The API is
    // only needed for the Relay user row and for the legacy-registration
    // cleanup, so a missing API must not block preparing drawings.
    isEnabled: () =>
      autoDecompressEnabled({
        unloaded: this.unloaded,
        autoDecompress: this.settings.autoDecompress,
        relayInstalled: this.compatibility.status !== "missing-plugin",
      }),
    currentViews: (path) =>
      this.openDrawings().find((drawing) => drawing.path === path)?.views ?? null,
    retryLimit: () => this.settings.decompressRetryLimit,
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
    notify: (text, durationMs) => {
      if (this.settings.showConversionNotices) new Notice(text, durationMs);
    },
    compression: () =>
      readExcalidrawCompression(getPluginInstance(this.app, EXCALIDRAW_PLUGIN_ID)),
  });

  override async onload(): Promise<void> {
    this.unloaded = false;
    await this.loadSettings();

    this.statusBar = new SyncStatusBar(this.addStatusBarItem(), () => void this.showDiagnostics());
    this.applyRibbonVisibility();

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

    // 0.1.0 registered the Excalidraw view type here. That made Relay attach a
    // text pipeline an Excalidraw view cannot feed, and it suppressed Relay's
    // disk ingest while the drawing was open. The plugin now asks Relay to
    // remove that row and leaves the file to Relay's ordinary document sync.
    this.registrationCleanup = new RelayTextViewCleanup(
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
    this.unloaded = true;
    if (this.refreshTimer !== null) {
      window.clearTimeout(this.refreshTimer);
      this.refreshTimer = null;
    }
    this.analysisToken += 1;
    // One last idempotent request in case an earlier attempt failed. The row
    // belongs to this plugin whether or not this session got to clean it up.
    this.registrationCleanup?.cleanup(this.connector?.resolve() ?? null);
    this.compressionPolicy.release();
    this.connector?.dispose();
    this.ribbonIcon?.remove();
    this.ribbonIcon = null;
    this.statusBar?.destroy();
    this.statusBar = null;
  }

  async updateSettings(patch: Partial<RelaySyncSettings>): Promise<void> {
    this.settings = { ...this.settings, ...patch };
    // Turning the warning back on is a request to be told again, even about a
    // drawing that was already warned about before the setting was switched off.
    if (patch.warnOnCompressed === true) this.warnedCompressedPaths.clear();
    // Re-enabling auto-decompress is a request to try again on the next open.
    if (patch.autoDecompress === true) {
      this.autoDecompressor.reset();
      this.conversionReporter.reset();
    }
    this.logger.setDebugEnabled(this.settings.debugLogging);
    this.applyRibbonVisibility();
    await this.saveData(this.settings);
    this.refresh();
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
      legacyRegistration: this.registrationCleanup?.current() ?? {
        status: "unavailable",
        error: null,
      },
      warnOnCompressed: this.settings.warnOnCompressed,
      autoDecompress: this.settings.autoDecompress,
      decompressAllOpenDrawings: this.settings.decompressAllOpenDrawings,
      decompressRetryLimit: this.settings.decompressRetryLimit,
      excalidrawCompression: facts.excalidrawCompression,
      drawing,
    };
  }

  private async loadSettings(): Promise<void> {
    this.settings = coerceSettings(await this.loadData());
    this.logger.setDebugEnabled(this.settings.debugLogging);
  }

  /** Add or remove the diagnostics ribbon icon without a reload. */
  private applyRibbonVisibility(): void {
    if (this.settings.showRibbonIcon && !this.ribbonIcon) {
      this.ribbonIcon = this.addRibbonIcon(
        "radio-tower",
        "Relay sync diagnostics",
        () => void this.showDiagnostics(),
      );
    } else if (!this.settings.showRibbonIcon && this.ribbonIcon) {
      this.ribbonIcon.remove();
      this.ribbonIcon = null;
    }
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

  /** Re-evaluate Relay capability, the legacy row and the active drawing. */
  refresh(): void {
    if (!this.connector || !this.statusBar) return;

    const facts = this.collectFacts();
    // Safe on every refresh: the cleanup class repeats the API request only
    // after an API change or a failure.
    this.registrationCleanup?.cleanup(this.connector.resolve() ?? null);
    const drawings = this.openDrawings();
    const drawing = drawings.find((candidate) => candidate.isActive) ?? null;
    // Only the file text is prepared. Relay's file sync works with its API
    // absent, but nothing is written when Relay itself is not installed.
    this.compressionPolicy.apply(
      this.settings.autoDecompress && facts.relayInstalled,
    );
    const input: SyncStateInput = {
      relayInstalled: facts.relayInstalled,
      relayApiStatus: this.compatibility.status,
      excalidrawInstalled: facts.excalidrawInstalled,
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
   * By default every open drawing is offered to the converter, active first;
   * the scope setting can limit this to the focused drawing. Relay syncs every
   * file in a shared folder, including one open in a background pane; leaving
   * it compressed would leave it unmergeable. The status line and the warning
   * describe the focused drawing only.
   */
  private async applyDrawingAnalysis(
    drawing: OpenDrawing | null,
    input: SyncStateInput,
    drawings: readonly OpenDrawing[],
  ): Promise<void> {
    const token = (this.analysisToken += 1);

    // Auto-decompress must run even when both output surfaces are hidden.
    const needsStatus = this.settings.showStatusBar && input.relayInstalled;
    const needsWarning = this.settings.warnOnCompressed && input.relayInstalled;
    const needsAutoDecompress = input.autoDecompress && input.relayInstalled;
    if (!needsStatus && !needsWarning && !needsAutoDecompress) return;

    const conversionTargets = this.settings.decompressAllOpenDrawings
      ? drawings
      : drawing
        ? [drawing]
        : [];
    const conversions = needsAutoDecompress
      ? await this.autoDecompressor.convertAll(conversionTargets)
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
      input.relayInstalled,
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
    relayAvailable: boolean,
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
        relayAvailable,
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
    // Unloaded while the file was being read; do not open a window against a
    // torn-down plugin.
    if (!this.statusBar) return;
    new DiagnosticsModal(this.app, this.getDiagnostics(facts)).open();
  }
}
