/**
 * The auto-decompress state machine, with no Obsidian imports.
 *
 * The vault and the Excalidraw views are injected, so every decision that can
 * lose data is testable without an app:
 *
 * - A dirty view is never overwritten. If it is the only dirty pane, the file
 *   is compressed and Excalidraw's own compression is off, the view is asked
 *   to save itself: Excalidraw then writes its current scene as plain JSON,
 *   so the edits survive and the file becomes mergeable. Two dirty panes of
 *   one file are skipped, because saving one would discard the other's scene.
 *   The dirty check runs again inside the read-modify-write callback. The
 *   save path verifies the payload, the view's file and loaded text, the live
 *   view set and the file on disk before the view is allowed to write.
 * - A file that changed between the read and the write is left alone. The
 *   callback sees `current`; a mismatch aborts the write.
 * - A drawing that was already converted this session may be converted again
 *   only a bounded number of times, and only while Excalidraw's own JSON
 *   compression is off. That is the state this plugin established; a user who
 *   turned compression back on is respected.
 * - A corrupted or invalid payload is a hard failure. Retrying cannot heal it,
 *   so it is not retried until the user toggles the feature.
 *
 * The controller converts the supplied drawings, active first (by default
 * every open drawing; the plugin may limit this to the focused one).
 * Relay's ordinary document sync covers files in shared folders, and its
 * public API does not
 * say which folders are shared; a drawing in a background pane can be shared
 * too. Converting only the focused drawing would leave that pane compressed
 * and unmergeable. A single dirty background view is saved through Excalidraw
 * exactly like a dirty focused one; only multiple dirty panes of one file are
 * skipped.
 */

import type { DrawingViewLike, OpenDrawing } from "./ExcalidrawAdapter";
import {
  dirtyDrawingViews,
  drawingDirtyState,
  drawingViewData,
  drawingViewPath,
  drawingViewSaveRequest,
  type DrawingDirtyState,
} from "./ExcalidrawAdapter";
import { readExcalidrawCompression } from "./ExcalidrawCompression";
import { decompressDrawingMarkdown } from "./SceneDecompress";
import { analyzeExcalidrawMarkdown, extractDrawingSection } from "./SceneFormat";
import { isRecord } from "../utils/records";
import type { LogSink } from "../utils/Logger";

/** Automatic conversions after the first one, per path and session. */
export const MAX_AUTOMATIC_RETRIES = 2;

export type DecompressProcessResult = "written" | "unchanged" | "missing";

/**
 * The vault operations this module needs.
 *
 * `process` has the same read-modify-write shape as Obsidian's `Vault.process`:
 * the update callback sees the current text, and its return value is what is
 * saved. Returning the current text unchanged is how this module declines a
 * write; Obsidian documents the callback's atomicity, not a skipped adapter
 * write for identical content, so the dirty and concurrency guards are what
 * protect the data. A same-content write would leave the file unchanged.
 * The adapter in `main.ts` maps this onto `getAbstractFileByPath`, `cachedRead`,
 * `vault.read` (fresh) and `vault.process`.
 */
export interface DecompressVault {
  /** The file's text, or `null` when it does not exist or is not a file. */
  read(path: string): Promise<string | null>;
  /**
   * A fresh read that bypasses the vault cache. Used to confirm that a save
   * this module asked Excalidraw to perform actually reached the file.
   */
  readFresh(path: string): Promise<string | null>;
  process(
    path: string,
    update: (current: string) => string,
  ): Promise<DecompressProcessResult>;
}

export type AutoDecompressReason =
  | "disabled"
  | "failed-earlier"
  | "retry-limit"
  | "compression-on"
  | "file-missing"
  | "dirty"
  | "dirty-check-unavailable"
  | "not-compressed"
  | "changed-during-write"
  | "corrupted"
  | "not-an-excalidraw-scene"
  | "read-error"
  | "write-error"
  | "save-error"
  | "save-skipped"
  | "save-did-not-decompress"
  | "unexpected-error";

export interface AutoDecompressResult {
  path: string;
  /**
   * `saved` means the drawing's own Excalidraw view saved its scene as plain
   * JSON. The file is mergeable, but this plugin did not rewrite it.
   */
  status: "decompressed" | "saved" | "skipped" | "failed";
  reason: AutoDecompressReason | null;
  /** File text observed by this attempt; the new text after a write. */
  source: string | null;
  elementCount: number | null;
  /** True when this converted a drawing that was already converted once. */
  retried: boolean;
}

/** Reasons worth remembering for diagnostics; the others say nothing new. */
export type AutoDecompressRecordedReason = Exclude<
  AutoDecompressReason,
  "disabled" | "failed-earlier" | "not-compressed"
>;

/**
 * The per-path diagnostic record. It deliberately omits `source`: keeping the
 * text of every open drawing for the session would retain megabytes on mobile.
 */
export interface AutoDecompressSummary {
  status: AutoDecompressResult["status"];
  reason: AutoDecompressRecordedReason | null;
}

export interface AutoDecompressGate {
  /** The plugin has been unloaded; no conversion may start or write. */
  unloaded: boolean;
  autoDecompress: boolean;
  relayInstalled: boolean;
}

/** Whether an automatic conversion may start or write right now. */
export function autoDecompressEnabled(gate: AutoDecompressGate): boolean {
  return !gate.unloaded && gate.autoDecompress && gate.relayInstalled;
}

export interface AutoDecompressDeps {
  vault: DecompressVault;
  /** Read fresh: Excalidraw may reload and replace its settings object. */
  getExcalidrawPlugin(): unknown;
  /** The plugin is loaded, the user's setting is on and Relay is installed. */
  isEnabled(): boolean;
  /** Current retry limit; defaults to `MAX_AUTOMATIC_RETRIES` when absent. */
  retryLimit?(): number;
  /**
   * Every view currently open for `path`, or `null` when the drawing is no
   * longer open. Re-read immediately before a save: the `OpenDrawing` a
   * conversion started with is only a snapshot, and a pane opened while that
   * attempt was awaiting the disk must block the save too. Absent only in
   * unit tests that exercise the earlier guards.
   */
  currentViews?(path: string): readonly DrawingViewLike[] | null;
  log: LogSink;
}

function skipped(
  path: string,
  reason: AutoDecompressReason,
  source: string | null = null,
): AutoDecompressResult {
  return {
    path,
    status: "skipped",
    reason,
    source,
    elementCount: null,
    retried: false,
  };
}

function failed(
  path: string,
  reason: AutoDecompressReason,
  source: string | null = null,
): AutoDecompressResult {
  return {
    path,
    status: "failed",
    reason,
    source,
    elementCount: null,
    retried: false,
  };
}

export class AutoDecompressor {
  private readonly deps: AutoDecompressDeps;
  /** Paths converted successfully in this session. */
  private readonly converted = new Set<string>();
  /** Paths whose payload was rejected; retrying cannot heal them. */
  private readonly failedPaths = new Set<string>();
  /** Successful re-conversions after an external recompression. */
  private readonly retries = new Map<string, number>();
  /** One promise per path, so overlapping refreshes share an attempt. */
  private readonly inFlight = new Map<
    string,
    { generation: number; promise: Promise<AutoDecompressResult> }
  >();
  /** Last attempt that told the user something, for the diagnostics window. */
  private readonly lastResults = new Map<string, AutoDecompressSummary>();
  /** Incremented by `reset()`; an older attempt must not repopulate state. */
  private generation = 0;

  constructor(deps: AutoDecompressDeps) {
    this.deps = deps;
  }

  /**
   * Convert the supplied drawings, active first, once per path.
   *
   * Sequential on purpose: each write makes Excalidraw reload that view, and
   * parallel writes would make several views reload at the same time for no
   * gain.
   */
  async convertAll(drawings: readonly OpenDrawing[]): Promise<AutoDecompressResult[]> {
    const unique = new Map<string, OpenDrawing>();
    for (const drawing of drawings) {
      const existing = unique.get(drawing.path);
      if (!existing) {
        unique.set(drawing.path, drawing);
        continue;
      }
      if (existing === drawing) continue;
      // Defensive merge: the adapter already returns one entry per path, but a
      // caller that passes the same file twice must not hide one pane's dirty
      // state from the guard.
      unique.set(drawing.path, {
        path: drawing.path,
        isActive: existing.isActive || drawing.isActive,
        views: [
          ...existing.views,
          ...drawing.views.filter((view) => !existing.views.includes(view)),
        ],
      });
    }
    const ordered = [...unique.values()].sort(
      (left, right) => Number(right.isActive) - Number(left.isActive),
    );
    const results: AutoDecompressResult[] = [];
    for (const drawing of ordered) {
      results.push(await this.convert(drawing));
    }
    return results;
  }

  /**
   * One attempt for one drawing.
   *
   * An attempt already running for the path is returned instead of started
   * again: a second refresh would otherwise read the old text and fight the
   * first attempt. An attempt from before a `reset()` is allowed to settle
   * first, then the new generation starts its own attempt instead of adopting
   * the stale result.
   */
  convert(drawing: OpenDrawing): Promise<AutoDecompressResult> {
    const running = this.inFlight.get(drawing.path);
    if (running) {
      if (running.generation === this.generation) return running.promise;
      return running.promise.then(
        () => this.convert(drawing),
        () => this.convert(drawing),
      );
    }

    const generation = this.generation;
    const promise = this.run(drawing, generation)
      .catch((error: unknown) => {
        // A conversion must never reject the whole batch. An unexpected error
        // is surfaced once as a failure and then treated like any other hard
        // failure until the user resets the feature.
        if (generation === this.generation) this.failedPaths.add(drawing.path);
        this.deps.log.error("auto-decompress failed unexpectedly", drawing.path, error);
        return failed(drawing.path, "unexpected-error");
      })
      .then((result) => {
        // Diagnostics read the last attempt. An older generation must not
        // write into the state the user just reset.
        if (generation === this.generation) this.remember(result);
        return result;
      })
      .finally(() => {
        if (this.inFlight.get(drawing.path)?.promise === promise) {
          this.inFlight.delete(drawing.path);
        }
      });
    this.inFlight.set(drawing.path, { generation, promise });
    return promise;
  }

  /**
   * Forget the session's conversions, failures and retry budget.
   *
   * Called when the user switches Auto-decompress back on or Relay becomes
   * available: that is an explicit request to try again. A running attempt is
   * not cancelled; it re-checks `isEnabled()` before it writes, so an unloaded
   * plugin cannot start another conversion or another direct write.
   */
  reset(): void {
    // A conversion that was already running when the user toggled the feature
    // must not write its old retry/failure bookkeeping into the new session.
    this.generation += 1;
    this.converted.clear();
    this.failedPaths.clear();
    this.retries.clear();
    this.lastResults.clear();
  }

  /** The last attempt that told the user something, or `null`. */
  lastResult(path: string): AutoDecompressSummary | null {
    return this.lastResults.get(path) ?? null;
  }

  /**
   * Keep the outcome for diagnostics, except states that say nothing new:
   * disabled, already plain, or blocked by an earlier failure (whose detailed
   * result is already stored).
   */
  private remember(result: AutoDecompressResult): void {
    const reason = result.reason;
    if (
      reason === "disabled" ||
      reason === "not-compressed" ||
      reason === "failed-earlier"
    ) {
      return;
    }
    this.lastResults.set(result.path, {
      status: result.status,
      reason,
    });
  }

  private async run(
    drawing: OpenDrawing,
    generation: number,
  ): Promise<AutoDecompressResult> {
    const { path } = drawing;
    if (!this.deps.isEnabled()) return skipped(path, "disabled");
    if (this.failedPaths.has(path)) return skipped(path, "failed-earlier");

    const wasConverted = this.converted.has(path);
    if (wasConverted) {
      const configuredLimit =
        this.deps.retryLimit?.() ?? MAX_AUTOMATIC_RETRIES;
      const retryLimit = Number.isFinite(configuredLimit)
        ? Math.max(0, Math.trunc(configuredLimit))
        : MAX_AUTOMATIC_RETRIES;
      if ((this.retries.get(path) ?? 0) >= retryLimit) {
        return skipped(path, "retry-limit");
      }
      // Only retry when this plugin established the uncompressed save path.
      // With Excalidraw's compression on (or unreadable), a retry would be
      // overwritten by the next save and could fight the user's setting.
      if (readExcalidrawCompression(this.deps.getExcalidrawPlugin()) !== false) {
        return skipped(path, "compression-on");
      }
    }

    let source: string | null;
    try {
      source = await this.deps.vault.read(path);
    } catch (error) {
      // Treated as a hard failure like a rejected payload: a repeated read
      // error would otherwise produce a notice on every workspace refresh.
      if (generation === this.generation) this.failedPaths.add(path);
      this.deps.log.error("auto-decompress could not read the drawing", path, error);
      return failed(path, "read-error");
    }

    // The setting or Relay's availability can change while the read is pending.
    if (!this.deps.isEnabled()) return skipped(path, "disabled", source);
    if (source === null) return skipped(path, "file-missing");
    const dirty = drawingDirtyState(drawing);
    if (dirty !== "clean") {
      if (dirty === "dirty") {
        // Excalidraw marks a view dirty when the file's storage form does not
        // match its compression setting. That is exactly the state a
        // compressed drawing is in after this plugin turns compression off.
        // The view owns the in-memory scene, so let it save that scene rather
        // than writing the file underneath it.
        const saved = await this.saveDirtyDrawing(drawing, source, generation);
        if (saved) return saved;
      }
      const reason = dirty === "dirty" ? "dirty" : "dirty-check-unavailable";
      this.deps.log.debug("auto-decompress skipped the drawing", path, reason);
      return skipped(path, reason, source);
    }

    const decompressed = decompressDrawingMarkdown(source);
    if (decompressed.status === "not-compressed") {
      return skipped(path, "not-compressed", source);
    }
    if (decompressed.status !== "decompressed") {
      if (generation === this.generation) this.failedPaths.add(path);
      this.deps.log.error("auto-decompress rejected the drawing", {
        path,
        reason: decompressed.status,
      });
      return failed(path, decompressed.status, source);
    }

    let outcome: DecompressProcessResult;
    /** The text seen by the write callback, for an accurate skip status. */
    let observed: string | null = null;
    try {
      // `current` is the text at write time, not the text read above. The
      // dirty check is repeated here because a user can start drawing while
      // the read or the decompression above was pending. The live view list is
      // checked too: the `OpenDrawing` snapshot predates the read, and a pane
      // opened since then could hold an unsaved scene that this write would
      // overwrite. `undefined` means the caller supplied no live source (unit
      // tests); production always supplies it.
      outcome = await this.deps.vault.process(path, (current) => {
        observed = current;
        if (current !== source) return current;
        if (!this.deps.isEnabled()) return current;
        if (drawingDirtyState(drawing) !== "clean") return current;
        const liveViews = this.deps.currentViews?.(path);
        if (liveViews !== undefined) {
          if (liveViews === null || !sameViewSet(drawing.views, liveViews)) {
            return current;
          }
          if (
            drawingDirtyState({
              path,
              isActive: drawing.isActive,
              views: [...liveViews],
            }) !== "clean"
          ) {
            return current;
          }
        }
        return decompressed.source;
      });
    } catch (error) {
      if (generation === this.generation) this.failedPaths.add(path);
      this.deps.log.error("auto-decompress could not write the drawing", path, error);
      return failed(path, "write-error", source);
    }

    if (outcome !== "written") {
      // The callback can decline the write for three reasons. Distinguish them
      // so a dirty view is reported as dirty and a disabled feature as
      // disabled, not as a mysterious concurrent change.
      const dirtyAfter = drawingDirtyState(drawing);
      const reason = !this.deps.isEnabled()
        ? "disabled"
        : dirtyAfter === "dirty"
          ? "dirty"
          : dirtyAfter === "unknown"
            ? "dirty-check-unavailable"
            : outcome === "missing"
              ? "file-missing"
              : "changed-during-write";
      this.deps.log.debug("auto-decompress skipped", path, reason);
      // A concurrent change or a vanished file consumed no retry: nothing was
      // written, and the next refresh gets a fresh read. Report the text the
      // write callback actually saw, not the stale text from the first read.
      return skipped(path, reason, observed ?? source);
    }

    this.recordConversion(path, wasConverted, generation);
    this.deps.log.info("auto-decompressed drawing for Relay", {
      path,
      elements: decompressed.elementCount,
      retry: wasConverted,
    });
    return {
      path,
      status: "decompressed",
      reason: null,
      source: decompressed.source,
      elementCount: decompressed.elementCount,
      retried: wasConverted,
    };
  }

  /**
   * Ask the drawing's own Excalidraw view to save a dirty compressed file.
   *
   * This is the safe path for the dirty state Excalidraw itself creates when
   * `settings.compress` does not match the file's storage form
   * (`ExcalidrawView.loadDrawing` compares both and calls `setDirty()`). The
   * view's `save(true, true)` is the same public method Excalidraw's autosave
   * uses, with the two options this conversion needs: suppress the reload of
   * its own write and force persistence. With compression off it serializes
   * the current scene as plain JSON, so no unsaved edit is lost and the file
   * becomes mergeable.
   *
   * Returns `null` when this path does not apply, so the caller can report the
   * ordinary dirty skip. More than one dirty pane is deliberately left alone:
   * each pane has its own scene, and saving one would discard the other.
   */
  private async saveDirtyDrawing(
    drawing: OpenDrawing,
    source: string,
    generation: number,
  ): Promise<AutoDecompressResult | null> {
    const { path } = drawing;
    if (!this.deps.isEnabled()) return skipped(path, "disabled", source);
    if (extractDrawingSection(source).storage !== "compressed-json") return null;

    // A save with Excalidraw's compression still on would write the same kind
    // of blob again. Only the state this plugin established (off) turns the
    // save into a conversion.
    if (readExcalidrawCompression(this.deps.getExcalidrawPlugin()) !== false) {
      return null;
    }

    const dirtyViews = dirtyDrawingViews(drawing);
    if (!dirtyViews || dirtyViews.length !== 1) return null;
    const view = dirtyViews[0];
    if (!view) return null;
    const saveRequest = drawingViewSaveRequest(view);
    if (!saveRequest) return null;

    // Pin the save to this file and to the text the view actually loaded.
    // `data` is `TextFileView.data`, the text the view last read or wrote, and
    // `file` is the view's current target. A retargeted pane or a newer
    // external load must not be saved under this path.
    const viewPath = drawingViewPath(view);
    const loaded = drawingViewData(view);
    if (viewPath !== path || loaded === null) return null;
    if (normalizeLineEndings(loaded) !== normalizeLineEndings(source)) return null;

    // A save must not replace a payload the direct path would reject. Validate
    // the exact text the view loaded before asking Excalidraw to write it.
    const decompressed = decompressDrawingMarkdown(source);
    if (decompressed.status === "not-compressed") return null;
    if (decompressed.status !== "decompressed") {
      if (generation === this.generation) this.failedPaths.add(path);
      this.deps.log.error("auto-decompress rejected the drawing", {
        path,
        reason: decompressed.status,
      });
      return failed(path, decompressed.status, source);
    }

    // Confirm that the disk still holds the text this decision was based on.
    // The check cannot be atomic with Excalidraw's write; the pane identity
    // and the second check after the read narrow the window.
    let current: string | null;
    try {
      current = await this.deps.vault.readFresh(path);
    } catch (error) {
      if (generation === this.generation) this.failedPaths.add(path);
      this.deps.log.error("auto-decompress could not re-read the drawing", path, error);
      return failed(path, "read-error", source);
    }
    if (current === null) return skipped(path, "file-missing", source);
    if (current !== source) {
      return skipped(path, "changed-during-write", current);
    }
    // The read above was asynchronous; the pane may have been retargeted, the
    // feature may have been switched off, or the user may have turned
    // Excalidraw's compression back on.
    if (!this.deps.isEnabled()) return skipped(path, "disabled", source);
    if (readExcalidrawCompression(this.deps.getExcalidrawPlugin()) !== false) {
      return skipped(path, "compression-on", source);
    }
    // The conversion started from an `OpenDrawing` snapshot. A pane opened
    // while this attempt was reading the disk is not in that snapshot, and
    // saving the old pane would make the new pane's edits invisible. Re-list
    // the live views and re-check their dirty state immediately before the
    // save. `undefined` means the caller supplied no live source (unit tests);
    // production always supplies it.
    const currentViews = this.deps.currentViews?.(path);
    if (currentViews !== undefined) {
      if (currentViews === null || !sameViewSet(drawing.views, currentViews)) {
        return skipped(path, "changed-during-write", source);
      }
      const currentDirty = dirtyDrawingViews({
        path,
        isActive: drawing.isActive,
        views: [...currentViews],
      });
      if (!currentDirty || currentDirty.length !== 1 || currentDirty[0] !== view) {
        return skipped(path, "changed-during-write", source);
      }
    }
    const reloaded = drawingViewData(view);
    if (
      drawingViewPath(view) !== path ||
      reloaded === null ||
      normalizeLineEndings(reloaded) !== normalizeLineEndings(source)
    ) {
      return skipped(path, "changed-during-write", source);
    }

    const wasConverted = this.converted.has(path);
    let outcome: unknown = null;
    let threw = false;
    try {
      outcome = await saveRequest();
    } catch (error) {
      threw = true;
      this.deps.log.error(
        "auto-decompress could not ask Excalidraw to save the drawing",
        path,
        error,
      );
    }

    // Excalidraw reports a skipped save by resolving, and another save may
    // have written the file concurrently. The file, not the return value, is
    // the source of truth.
    let after: string | null;
    try {
      after = await this.deps.vault.readFresh(path);
    } catch (error) {
      if (generation === this.generation) this.failedPaths.add(path);
      this.deps.log.error("auto-decompress could not read the saved drawing", path, error);
      return failed(path, "read-error", source);
    }
    if (after === null) return skipped(path, "file-missing", source);

    const analysis = analyzeExcalidrawMarkdown(after);
    if (analysis.storage === "json" && analysis.elementCount !== null) {
      this.recordConversion(path, wasConverted, generation);
      this.deps.log.info("Excalidraw saved the drawing as plain JSON for Relay", {
        path,
        elements: analysis.elementCount,
        retry: wasConverted,
      });
      return {
        path,
        status: "saved",
        reason: null,
        source: after,
        elementCount: analysis.elementCount,
        retried: wasConverted,
      };
    }

    if (threw) {
      if (generation === this.generation) this.failedPaths.add(path);
      return failed(path, "save-error", source);
    }
    const status = saveOutcomeStatus(outcome);
    if (status === "failed") {
      if (generation === this.generation) this.failedPaths.add(path);
      return failed(path, "save-error", source);
    }
    if (status === "persisted") {
      // Excalidraw explicitly reports a persisted write, yet the file is not
      // plain JSON. That is an inconsistency, not a transient busy skip.
      if (generation === this.generation) this.failedPaths.add(path);
      this.deps.log.error(
        "Excalidraw saved the drawing but it is still not mergeable",
        path,
      );
      return failed(path, "save-did-not-decompress", source);
    }

    if (status === "transient") {
      // Excalidraw named the reason itself (busy, unchanged, handed off). The
      // next refresh may succeed; a hard failure would block the drawing.
      this.deps.log.debug("Excalidraw did not save the drawing", path);
      return skipped(path, "save-skipped", source);
    }

    // A void `save()` or an unknown outcome shape: the file did not become
    // plain JSON. If the view is nevertheless clean, Excalidraw believes it
    // persisted; that is a real failure, not a busy skip. If it is still dirty
    // (or cannot report), the save yielded or did not run and the next refresh
    // may succeed without consuming a retry.
    if (this.currentDirtyState(drawing) === "clean") {
      if (generation === this.generation) this.failedPaths.add(path);
      this.deps.log.error(
        "Excalidraw saved the drawing but it is still not mergeable",
        path,
      );
      return failed(path, "save-did-not-decompress", source);
    }
    this.deps.log.debug("Excalidraw did not save the drawing", path);
    return skipped(path, "save-skipped", source);
  }

  /**
   * Dirty state of the live views, falling back to the attempt's snapshot.
   * A changed view set is `unknown`: a pane opened or closed during the save,
   * so its clean/dirty state cannot be attributed to the attempt's guard.
   */
  private currentDirtyState(drawing: OpenDrawing): DrawingDirtyState {
    const views = this.deps.currentViews?.(drawing.path);
    if (views === undefined) return drawingDirtyState(drawing);
    // The drawing was closed while the save was pending; its old view's dirty
    // flag no longer describes the file.
    if (views === null) return "unknown";
    if (!sameViewSet(drawing.views, views)) return "unknown";
    return drawingDirtyState({
      path: drawing.path,
      isActive: drawing.isActive,
      views: [...views],
    });
  }

  /** Mark a path as handled, counting a re-conversion against its budget. */
  private recordConversion(
    path: string,
    wasConverted: boolean,
    generation: number,
  ): void {
    if (generation !== this.generation) return;
    if (wasConverted) {
      this.retries.set(path, (this.retries.get(path) ?? 0) + 1);
    }
    this.converted.add(path);
  }
}

function normalizeLineEndings(text: string): string {
  return text.replaceAll(/\r\n?/g, "\n");
}

/** Whether the live view list is exactly the snapshot, by view identity. */
function sameViewSet(
  snapshot: readonly DrawingViewLike[],
  current: readonly DrawingViewLike[],
): boolean {
  return (
    snapshot.length === current.length &&
    snapshot.every((view) => current.includes(view))
  );
}

/**
 * Excalidraw's save-with-outcome status, used only for the fallback view that
 * exposes no `save`. A missing or unknown shape means the file itself is the
 * only reliable evidence of what happened.
 */
function saveOutcomeStatus(
  value: unknown,
): "persisted" | "failed" | "transient" | null {
  if (!isRecord(value)) return null;
  const status = value.status;
  if (status === "persisted") return "persisted";
  if (status === "failed") return "failed";
  // `skipped`, `unchanged` and Excalidraw's window-migration/persistence
  // handoff statuses all mean this view did not write the file. They are
  // transient, not errors; the file read decides whether the save happened.
  if (
    status === "skipped" ||
    status === "unchanged" ||
    status === "window-migration-handed-off" ||
    status === "window-migration-persisted" ||
    status === "persistence-handed-off"
  ) {
    return "transient";
  }
  return null;
}
