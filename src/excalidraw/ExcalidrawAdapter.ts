/**
 * Access to Excalidraw's public view surface.
 *
 * Only what the Excalidraw plugin already exposes is used: the view type
 * constant, the file and text a view is showing, and `isDirty()` for the write
 * guard. A save is never performed here; `drawingViewSaveRequest` only hands
 * the view's own public `save`/`saveWithOutcome` back to the caller, so
 * Excalidraw remains the writer. No scene API, no monkey patching, no reach
 * into `excalidrawData`.
 *
 * `ExcalidrawView.getViewData()` is deliberately not used: it returns
 * `preparedSaveText`, which stays `""` until that view has prepared a save, so
 * it says nothing reliable about an unedited drawing. Format decisions read the
 * vault file instead (see `main.ts`).
 *
 * View type and base class verified in obsidian-excalidraw-plugin:
 * `src/constants/constants.ts` (`VIEW_TYPE_EXCALIDRAW = "excalidraw"`,
 * `PLUGIN_ID = "obsidian-excalidraw-plugin"`) and
 * `src/view/ExcalidrawView.ts` (`export default class ExcalidrawView extends
 * TextFileView`).
 */

import { asRecord } from "../utils/records";

export const EXCALIDRAW_PLUGIN_ID = "obsidian-excalidraw-plugin";
export const EXCALIDRAW_VIEW_TYPE = "excalidraw";

export interface DrawingViewLike {
  /** `ExcalidrawView.isDirty()`; absent on other or older views. */
  isDirty?: () => unknown;
  /**
   * `ExcalidrawView.save(suppressReloadFromOwnWrite, forcePersistence)`.
   * Public on the view and used by Excalidraw's own autosave; absent on other
   * or older views.
   */
  save?: (
    suppressReloadFromOwnWrite?: boolean,
    forcePersistence?: boolean,
  ) => unknown;
  /**
   * `ExcalidrawView.saveWithOutcome()`. Fallback for a view that exposes no
   * `save`; it reports whether Excalidraw persisted, skipped or failed.
   */
  saveWithOutcome?: () => unknown;
  /** The file the view is showing, as exposed by `FileView.file`. */
  file?: { path?: unknown } | null;
  /** The text the view last loaded or saved (`TextFileView.data`). */
  data?: unknown;
}

export interface OpenDrawing {
  path: string;
  isActive: boolean;
  /**
   * Every open view of this path, the active one first when there is one.
   * The file is shared state: it is dirty when any of these views is dirty.
   */
  views: DrawingViewLike[];
}

export interface LeafLike {
  view: unknown;
}

export interface WorkspaceLike {
  iterateAllLeaves(callback: (leaf: LeafLike) => void): void;
  activeLeaf?: LeafLike | null;
}

interface ViewLike extends DrawingViewLike {
  getViewType?: () => unknown;
  file?: { path?: unknown } | null;
}

interface PluginLike {
  manifest?: { version?: unknown };
}

function viewOf(leaf: LeafLike | null | undefined): ViewLike | null {
  const view = asRecord(leaf?.view);
  return view ? (view as ViewLike) : null;
}

/** True when the view is an Excalidraw drawing view holding a file. */
function asDrawingView(view: ViewLike | null): { path: string; view: ViewLike } | null {
  if (!view) return null;
  if (typeof view.getViewType !== "function") return null;
  if (view.getViewType() !== EXCALIDRAW_VIEW_TYPE) return null;
  const path = view.file?.path;
  if (typeof path !== "string" || path.length === 0) return null;
  return { path, view };
}

/** All open Excalidraw drawings, with the active one flagged. */
export function listOpenDrawings(workspace: WorkspaceLike): OpenDrawing[] {
  const activeLeaf = workspace.activeLeaf ?? null;
  const activeView = viewOf(activeLeaf);
  // Path equality is not enough: the same file can be open in two panes, and
  // only the active leaf's view owns the dirty state that protects an edit.
  const activeIsDrawing = asDrawingView(activeView) !== null;
  const drawings = new Map<string, OpenDrawing>();

  workspace.iterateAllLeaves((leaf) => {
    const leafView = viewOf(leaf);
    const drawing = asDrawingView(leafView);
    if (!drawing) return;
    const isActive =
      activeIsDrawing && (leaf === activeLeaf || leafView === activeView);
    const existing = drawings.get(drawing.path);
    if (!existing) {
      drawings.set(drawing.path, {
        path: drawing.path,
        isActive,
        views: [drawing.view],
      });
      return;
    }
    // The same file can be open in two panes. Both views share the file, so a
    // write must be guarded by both; dropping the background view would make
    // its unsaved edits invisible.
    if (!existing.views.includes(drawing.view)) existing.views.push(drawing.view);
    if (isActive) {
      existing.isActive = true;
      // Keep the active view first for readable diagnostics and stable tests.
      const index = existing.views.indexOf(drawing.view);
      if (index > 0) {
        existing.views.splice(index, 1);
        existing.views.unshift(drawing.view);
      }
    }
  });

  return [...drawings.values()];
}

/** The file path a view is showing, or `null` when it does not expose one. */
export function drawingViewPath(view: DrawingViewLike): string | null {
  const path = view.file?.path;
  return typeof path === "string" && path.length > 0 ? path : null;
}

/** The text the view last loaded or saved, or `null` when it exposes none. */
export function drawingViewData(view: DrawingViewLike): string | null {
  return typeof view.data === "string" ? view.data : null;
}

/**
 * A function that asks the view to save itself, or `null` when the view
 * exposes neither save method. The caller decides when to invoke it, so the
 * save cannot start before the caller's own guards have run.
 *
 * `save` is preferred because its public options let this caller ask for the
 * two things the conversion needs: suppress Excalidraw's reload of its own
 * write (which would interrupt the open view) and force persistence even when
 * Excalidraw's queue believes nothing changed. `saveWithOutcome` has no such
 * options and always reloads after its forced write, so it is only the
 * fallback for a view that exposes no `save`.
 */
export function drawingViewSaveRequest(
  view: DrawingViewLike,
): (() => Promise<unknown>) | null {
  const save = view.save;
  if (typeof save === "function") {
    return () => Promise.resolve(save.call(view, true, true));
  }
  const withOutcome = view.saveWithOutcome;
  if (typeof withOutcome === "function") {
    return () => Promise.resolve(withOutcome.call(view));
  }
  return null;
}

export type DrawingDirtyState = "clean" | "dirty" | "unknown";

/**
 * The dirty views of a drawing, or `null` when any view cannot report.
 *
 * `isDirty` is the only reliable signal. `TextFileView.data` is the text the
 * view last loaded or saved, not a live dirty flag: a view without `isDirty`
 * could still hold edits that are not on disk. Returning `null` is therefore
 * not the same as returning an empty list: nothing may be written either way,
 * but the caller can name the unavailable guard instead of leaving a silent
 * dead end.
 *
 * The individual views matter when a caller wants the owner of the edits to
 * save them: saving one pane of a file that has two dirty panes would discard
 * the other pane's scene.
 */
export function dirtyDrawingViews(drawing: OpenDrawing): DrawingViewLike[] | null {
  if (drawing.views.length === 0) return null;
  const dirty: DrawingViewLike[] = [];
  for (const view of drawing.views) {
    const isDirty = view.isDirty;
    if (typeof isDirty !== "function") return null;
    try {
      if (Boolean(isDirty.call(view))) dirty.push(view);
    } catch {
      return null;
    }
  }
  return dirty;
}

/** Whether the drawing has unsaved edits in any of its views. */
export function drawingDirtyState(drawing: OpenDrawing): DrawingDirtyState {
  const dirty = dirtyDrawingViews(drawing);
  if (dirty === null) return "unknown";
  return dirty.length > 0 ? "dirty" : "clean";
}

/** Whether the Excalidraw plugin is installed, and its version when declared. */
export function inspectExcalidrawPlugin(
  plugin: unknown,
): { installed: boolean; version: string | null } {
  const record = asRecord(plugin);
  if (!record) return { installed: false, version: null };
  const manifest = (record as PluginLike).manifest;
  const version = asRecord(manifest)?.version;
  return {
    installed: true,
    version: typeof version === "string" ? version : null,
  };
}
