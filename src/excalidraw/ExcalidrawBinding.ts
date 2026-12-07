import { Notice, type App, type TFile } from "obsidian";
import * as Y from "yjs";
import type { Logger } from "../utils/Logger";
import type { RelayTransport } from "../relay/RelayTransport";
import {
  findExcalidrawView,
  isExcalidrawPath,
  sceneElements,
  type ExcalidrawApi,
  type ExcalidrawViewLike,
} from "./ExcalidrawApi";
import {
  isElementStub,
  reconcileExcalidrawElements,
  remoteWinnerIds,
  type ExcalidrawElementStub,
} from "./Reconcile";

const SYNC_INTERVAL_MS = 40;
const SETTLE_MS = 600;
const VIEW_WAIT_ATTEMPTS = 20;
const VIEW_WAIT_MS = 100;

function numberText(value: unknown): string {
  return typeof value === "number" ? String(value) : "";
}

/**
 * Element fingerprint used to notice local mutations without reading the whole
 * scene on every 40 ms tick. Derived from Synqra's `getElementFingerprint`.
 */
function elementFingerprint(element: ExcalidrawElementStub): string {
  const points = Array.isArray(element.points) ? element.points.length : 0;
  const text = typeof element.text === "string" ? element.text : "";
  return [
    element.id,
    element.version,
    element.versionNonce,
    numberText(element.x),
    numberText(element.y),
    numberText(element.width),
    numberText(element.height),
    points,
    element.isDeleted ? 1 : 0,
    text,
  ].join("_");
}

function wait(ms: number): Promise<void> {
  return new Promise((resolve) => window.setTimeout(resolve, ms));
}

/**
 * Binds the active Excalidraw view to its Yjs element map. The transport
 * carries those updates through Relay; this class only translates between the
 * Y.Map and Excalidraw's public scene API.
 *
 * It never writes the drawing file on a remote update. Excalidraw owns that
 * file and Relay syncs it; writing here would create a second writer and an
 * echo loop. The scene is persisted once when the binding lets go of a view.
 */
export class ExcalidrawBinding {
  private currentPath: string | null = null;
  private currentView: ExcalidrawViewLike | null = null;
  private currentApi: ExcalidrawApi | null = null;
  private yElements: Y.Map<string> | null = null;
  private active = false;

  private activationGen = 0;
  private yElementsObserver:
    | ((event: Y.YMapEvent<string>, transaction: Y.Transaction) => void)
    | null = null;
  private domCleanup: (() => void) | null = null;
  private syncIntervalTimer: number | null = null;
  private settlingTimer: number | null = null;
  private remoteApplyQueued = false;

  private isApplyingRemote = false;
  private isPointerDown = false;
  private hasPendingRemote = false;
  private isSettling = false;
  private needsInitialReconcile = false;

  private readonly lastBroadcastFingerprints = new Map<string, string>();
  private readonly lastElementVersions = new Map<string, number>();
  private readonly notifiedPaths = new Set<string>();

  constructor(
    private readonly app: App,
    private readonly transport: RelayTransport,
    private readonly logger: Logger,
  ) {}

  /** The drawing path this binding currently drives, or null when idle. */
  boundPath(): string | null {
    return this.currentPath;
  }

  async activateForFile(file: TFile | null): Promise<boolean> {
    if (!file || !isExcalidrawPath(file.path)) {
      // Keep driving the open drawing while the user reads a note or the
      // transport log. Switching focus is not closing the drawing pane, and
      // unbinding here would stop remote elements exactly while the counters
      // are being watched. Do not bump the generation on this path: a queued
      // remote apply must still run. Unbind only when that pane is gone.
      if (this.active && this.currentView?.contentEl?.isConnected) return true;
      this.activationGen += 1;
      this.unbind(true);
      return false;
    }

    const gen = ++this.activationGen;

    let found = findExcalidrawView(this.app, file.path);
    for (
      let attempt = 0;
      attempt < VIEW_WAIT_ATTEMPTS && !found;
      attempt += 1
    ) {
      await wait(VIEW_WAIT_MS);
      if (gen !== this.activationGen) return false;
      found = findExcalidrawView(this.app, file.path);
    }

    if (!found) {
      this.unbind(true);
      return false;
    }

    if (
      this.active &&
      this.currentPath === file.path &&
      this.currentView === found.view &&
      this.currentApi === found.api
    ) {
      return true;
    }

    if (
      this.currentPath !== file.path ||
      this.currentView !== found.view ||
      this.currentApi !== found.api
    ) {
      this.unbind(true);
    }

    this.currentPath = file.path;
    this.currentView = found.view;
    this.currentApi = found.api;

    const handle = this.transport.getDoc(file.path);
    try {
      await this.transport.waitForSync();
    } catch (error) {
      if (gen !== this.activationGen) return false;
      if (!this.notifiedPaths.has(file.path)) {
        this.notifiedPaths.add(file.path);
        new Notice(
          "Synqra Relay: the transport log is not open. Run 'Synqra Relay: Open transport view'.",
          8000,
        );
      }
      this.logger.warn("sync wait failed", error);
      this.unbind(false);
      return false;
    }

    if (gen !== this.activationGen) return false;

    const api = found.api;
    const yElements = handle.doc.getMap<string>("excalidraw_elements");
    this.yElements = yElements;
    const initial = sceneElements(api);
    this.needsInitialReconcile = yElements.size > 0;
    // Deliberately left set after the reconcile below: Excalidraw can load the
    // drawing file after its API appears. The first non-empty scene tick
    // overlays the log again so that later file load cannot win. It costs one
    // extra scene update on activation.

    if (yElements.size === 0 && initial.length > 0) {
      handle.doc.transact(() => {
        for (const element of initial) {
          yElements.set(element.id, JSON.stringify(element));
          this.trackElement(element);
        }
      }, "initial_seed");
    } else if (yElements.size > 0) {
      const remote = this.readRemoteElements(yElements);
      const activeId = api.getAppState?.()?.editingElement?.id ?? undefined;
      const reconciled = reconcileExcalidrawElements(
        initial,
        remote,
        activeId,
      );
      const winners = remoteWinnerIds(reconciled, remote);

      this.isApplyingRemote = true;
      try {
        api.updateScene({
          elements: reconciled.filter((element) => !element.isDeleted),
          commitToHistory: false,
        });
        for (const element of reconciled) {
          if (element.id !== activeId && winners.has(element.id)) {
            this.trackElement(element);
          }
        }
      } finally {
        this.isApplyingRemote = false;
      }
    }

    this.isSettling = true;
    if (this.settlingTimer !== null) window.clearTimeout(this.settlingTimer);
    this.settlingTimer = window.setTimeout(() => {
      this.isSettling = false;
      this.settlingTimer = null;
    }, SETTLE_MS);

    this.yElementsObserver = (_event, transaction) => {
      if (
        transaction.origin === "local" ||
        transaction.origin === "initial_seed"
      ) {
        return;
      }
      if (!this.currentView || !this.currentApi) return;
      if (this.isPointerDown) {
        this.hasPendingRemote = true;
        return;
      }
      this.scheduleRemoteApply();
    };
    yElements.observe(this.yElementsObserver);

    const viewDom = found.view.contentEl;
    if (viewDom) {
      const onPointerDown = () => {
        this.isPointerDown = true;
      };
      const onPointerUp = () => {
        this.isPointerDown = false;
        const currentApi = this.currentApi;
        if (currentApi) {
          this.syncLocalChanges(currentApi, yElements);
          // The stroke is complete: send its last version now instead of
          // waiting for the batch window.
          this.transport.flushNow();
          if (this.hasPendingRemote) {
            this.hasPendingRemote = false;
            this.applyRemoteUpdate(currentApi, yElements);
          }
        }
      };
      const onBlur = () => {
        if (!this.isPointerDown) return;
        this.isPointerDown = false;
        const currentApi = this.currentApi;
        if (currentApi) {
          this.syncLocalChanges(currentApi, yElements);
          this.transport.flushNow();
          if (this.hasPendingRemote) {
            this.hasPendingRemote = false;
            this.applyRemoteUpdate(currentApi, yElements);
          }
        }
      };

      viewDom.addEventListener("pointerdown", onPointerDown, {
        passive: true,
      });
      viewDom.addEventListener("touchstart", onPointerDown, {
        passive: true,
      });
      window.addEventListener("pointerup", onPointerUp, { passive: true });
      window.addEventListener("touchend", onPointerUp, { passive: true });
      window.addEventListener("pointercancel", onPointerUp, { passive: true });
      window.addEventListener("blur", onBlur);

      this.domCleanup = () => {
        viewDom.removeEventListener("pointerdown", onPointerDown);
        viewDom.removeEventListener("touchstart", onPointerDown);
        window.removeEventListener("pointerup", onPointerUp);
        window.removeEventListener("touchend", onPointerUp);
        window.removeEventListener("pointercancel", onPointerUp);
        window.removeEventListener("blur", onBlur);
      };
    }

    this.syncIntervalTimer = window.setInterval(() => {
      const currentApi = this.currentApi;
      if (currentApi) this.syncLocalChanges(currentApi, yElements);
    }, SYNC_INTERVAL_MS);

    this.active = true;
    return true;
  }

  destroy(): void {
    this.activationGen += 1;
    this.unbind(true);
  }

  /**
   * Apply a remote batch in a microtask. One Relay text update can carry many
   * Yjs records; applying each one would call updateScene once per record and
   * multiply renders when a backlog arrives. A microtask, unlike setTimeout,
   * is not clamped to one second when the window is in the background.
   */
  private scheduleRemoteApply(): void {
    if (this.remoteApplyQueued) return;
    this.remoteApplyQueued = true;
    const gen = this.activationGen;
    queueMicrotask(() => {
      if (!this.remoteApplyQueued) return;
      this.remoteApplyQueued = false;
      if (gen !== this.activationGen) return;
      const api = this.currentApi;
      const yElements = this.yElements;
      if (!api || !yElements) return;
      this.applyRemoteUpdate(api, yElements);
    });
  }

  private applyRemoteUpdate(api: ExcalidrawApi, yElements: Y.Map<string>): void {
    // A direct apply covers the latest map, so a queued one would duplicate it.
    this.remoteApplyQueued = false;
    if (this.isApplyingRemote || !this.currentPath) return;
    this.hasPendingRemote = false;

    const local = sceneElements(api);
    const activeIds = this.activeElementIds(api);
    const remote = this.readRemoteElements(yElements);
    const reconciled = reconcileExcalidrawElements(local, remote, activeIds);
    const winners = remoteWinnerIds(reconciled, remote);

    this.isApplyingRemote = true;
    try {
      api.updateScene({
        elements: reconciled.filter((element) => !element.isDeleted),
        commitToHistory: false,
      });
      for (const element of reconciled) {
        if (!activeIds.has(element.id) && winners.has(element.id)) {
          this.trackElement(element);
        }
      }
    } finally {
      this.isApplyingRemote = false;
    }
  }

  private syncLocalChanges(api: ExcalidrawApi, yElements: Y.Map<string>): void {
    if (this.isApplyingRemote || !this.currentPath) return;

    const viewDom = this.currentView?.contentEl;
    if (!viewDom || !viewDom.isConnected) return;

    const elements = sceneElements(api);
    const appState = api.getAppState?.();
    const newElement = appState?.newElement ?? null;
    const activeDrawingId = newElement?.id;

    if (this.isPointerDown && newElement && activeDrawingId) {
      if (!elements.some((element) => element.id === activeDrawingId)) {
        elements.push(newElement);
      }
    }

    // An empty scene while the log has elements is a load/reset, never a
    // deletion of every drawing. Reapply remote instead of broadcasting it.
    if (elements.length === 0) {
      if (yElements.size > 0 && !this.isSettling) {
        this.applyRemoteUpdate(api, yElements);
      }
      return;
    }

    // Excalidraw loads the file asynchronously. If the log was already present,
    // overlay it once after the scene appears so a stale file cannot win over
    // newer transport state.
    if (this.needsInitialReconcile) {
      this.needsInitialReconcile = false;
      this.applyRemoteUpdate(api, yElements);
      return;
    }

    const deletedLocal = new Map<string, ExcalidrawElementStub>();
    const changed: ExcalidrawElementStub[] = [];
    const deletedIds: string[] = [];

    for (const element of elements) {
      if (element.isDeleted) deletedLocal.set(element.id, element);

      // The fingerprint is cheap; reading and parsing the transport value is
      // not. Most elements are unchanged on a 40 ms tick, so stop before the
      // JSON parse. A remote-only change is applied by the map observer, not
      // here.
      const fingerprint = elementFingerprint(element);
      if (this.lastBroadcastFingerprints.get(element.id) === fingerprint) {
        continue;
      }

      const raw = yElements.get(element.id);
      let remoteDeleted = false;
      let remoteVersion = 0;
      if (raw) {
        try {
          const parsed: unknown = JSON.parse(raw);
          if (parsed && typeof parsed === "object") {
            const record = parsed as Record<string, unknown>;
            remoteDeleted = record.isDeleted === true;
            if (typeof record.version === "number") {
              remoteVersion = record.version;
            }
          }
        } catch {
          // Ignore an unreadable entry; the next local change overwrites it.
        }
      }

      if (element.isDeleted) {
        if (!remoteDeleted) deletedIds.push(element.id);
        this.lastBroadcastFingerprints.set(element.id, fingerprint);
        continue;
      }

      const localVersion =
        typeof element.version === "number" ? element.version : 0;
      this.lastBroadcastFingerprints.set(element.id, fingerprint);
      if (remoteDeleted && localVersion <= remoteVersion) {
        // Local view still shows a tombstone that the transport already has.
        continue;
      }

      const lastVersion = this.lastElementVersions.get(element.id);
      const activelyDrawing =
        this.isPointerDown && activeDrawingId === element.id;
      const newLocal = lastVersion === undefined && raw === undefined;
      const locallyMutated = localVersion > (lastVersion ?? remoteVersion);

      if (activelyDrawing || newLocal || locallyMutated) {
        changed.push(element);
      }
    }

    if (changed.length === 0 && deletedIds.length === 0) return;

    const doc = yElements.doc;
    if (!doc) return;

    doc.transact(() => {
      for (const element of changed) {
        const lastVersion =
          this.lastElementVersions.get(element.id) ??
          (typeof element.version === "number" ? element.version : 1);
        const localVersion =
          typeof element.version === "number" ? element.version : 1;
        const nextVersion = Math.max(lastVersion + 1, localVersion + 1);
        element.version = nextVersion;
        this.lastElementVersions.set(element.id, nextVersion);
        yElements.set(element.id, JSON.stringify(element));
      }

      for (const id of deletedIds) {
        let base: Record<string, unknown> = {};
        const raw = yElements.get(id);
        let remoteVersion = 0;
        if (raw) {
          try {
            const parsed: unknown = JSON.parse(raw);
            if (parsed && typeof parsed === "object") {
              base = parsed as Record<string, unknown>;
              if (typeof base.version === "number") {
                remoteVersion = base.version;
              }
            }
          } catch {
            // Ignore; the tombstone below is still valid.
          }
        }

        const local = deletedLocal.get(id);
        const localVersion =
          typeof local?.version === "number" ? local.version : 0;
        const trackedVersion = this.lastElementVersions.get(id) ?? 0;
        const nextVersion =
          Math.max(remoteVersion, localVersion, trackedVersion) + 1;

        this.lastElementVersions.set(id, nextVersion);
        const tombstone: ExcalidrawElementStub = {
          ...base,
          ...(local ?? {}),
          id,
          isDeleted: true,
          version: nextVersion,
          versionNonce: Math.floor(Math.random() * 1_000_000),
          updated: Date.now(),
        };
        this.lastBroadcastFingerprints.set(
          id,
          elementFingerprint(tombstone),
        );
        yElements.set(id, JSON.stringify(tombstone));
      }
    }, "local");
  }

  private readRemoteElements(yElements: Y.Map<string>): ExcalidrawElementStub[] {
    const elements: ExcalidrawElementStub[] = [];
    for (const raw of yElements.values()) {
      try {
        const parsed: unknown = JSON.parse(raw);
        if (isElementStub(parsed)) elements.push(parsed);
      } catch {
        // Skip one corrupt entry rather than failing the whole reconcile.
      }
    }
    return elements;
  }

  private activeElementIds(api: ExcalidrawApi): Set<string> {
    const ids = new Set<string>();
    // `editingElement` stays set after pointer-up while a text editor is open;
    // it must be protected then too. Dragging and resizing can likewise outlive
    // the pointer-down flag for a frame.
    const appState = api.getAppState?.();
    if (!appState) return ids;
    const candidates = [
      appState.newElement?.id,
      appState.editingElement?.id,
      appState.draggingElement?.id,
      appState.resizingElement?.id,
    ];
    for (const id of candidates) {
      if (typeof id === "string" && id.length > 0) ids.add(id);
    }
    return ids;
  }

  private trackElement(element: ExcalidrawElementStub): void {
    this.lastBroadcastFingerprints.set(
      element.id,
      elementFingerprint(element),
    );
    this.lastElementVersions.set(
      element.id,
      typeof element.version === "number" ? element.version : 1,
    );
  }

  private persist(view: ExcalidrawViewLike | null): void {
    if (!view || typeof view.save !== "function") return;
    try {
      const result = view.save(true, true, true);
      void Promise.resolve(result).catch((error: unknown) => {
        this.logger.warn("saving the drawing after unbind failed", error);
      });
    } catch (error) {
      this.logger.warn("saving the drawing after unbind failed", error);
    }
  }

  private unbind(saveScene: boolean): void {
    this.remoteApplyQueued = false;
    if (this.settlingTimer !== null) {
      window.clearTimeout(this.settlingTimer);
      this.settlingTimer = null;
    }
    this.isSettling = false;

    if (this.syncIntervalTimer !== null) {
      window.clearInterval(this.syncIntervalTimer);
      this.syncIntervalTimer = null;
    }

    if (this.domCleanup) {
      this.domCleanup();
      this.domCleanup = null;
    }

    const view = this.currentView;

    if (this.yElementsObserver && this.yElements) {
      this.yElements.unobserve(this.yElementsObserver);
    }
    this.yElementsObserver = null;
    this.yElements = null;

    if (saveScene) this.persist(view);
    // Keep the per-drawing Y.Doc in the transport for the whole session. The
    // next activation must see the log state; destroying it here and merely
    // re-creating an empty doc would lose every update already in the log.
    this.transport.flushNow();

    this.currentPath = null;
    this.currentView = null;
    this.currentApi = null;
    this.active = false;
    this.isPointerDown = false;
    this.hasPendingRemote = false;
    this.isApplyingRemote = false;
    this.needsInitialReconcile = false;
    this.lastBroadcastFingerprints.clear();
    this.lastElementVersions.clear();
  }
}
