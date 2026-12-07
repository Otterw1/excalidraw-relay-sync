/**
 * Remove the view-type registration that 0.1.0 wrote into Relay.
 *
 * 0.1.0 called `api.v0.registerTextView("excalidraw-relay-sync", "excalidraw")`
 * to make Relay treat an open drawing as a shared text document. That cannot
 * work with an Excalidraw view:
 *
 * - Excalidraw's autosave calls `ExcalidrawView.save()` directly (through
 *   `ViewSaveCoordinator`), not `TextFileView.requestSave()`, which is the only
 *   method Relay patches to diff local text into the `Y.Text` (`TextViewPlugin`
 *   `install()`).
 * - Relay pushes remote text through `view.setViewData(data, false)`.
 *   `ExcalidrawView.setViewData` returns immediately when the same file is
 *   already loaded (`textFileViewLoadedFile === targetFile`), so the scene is
 *   never redrawn.
 * - While Relay has an active text view, its merge machine handles a disk
 *   change with `storeDiskMetadataOnly`; the local save never enters the CRDT.
 *
 * The registration is therefore not merely useless, it *prevents* Relay's
 * ordinary idle document sync from seeing changes. This module never registers
 * anything again; it idempotently asks Relay to drop the row 0.1.0 persisted.
 *
 * Relay's API returns `void` and persists asynchronously, and its live-view
 * refresh is not awaited. A returned call therefore proves only that the
 * request was made, not that a row existed or that an attached view detached.
 * The state says so instead of claiming "removed".
 *
 * Contract used: `api.v0.unregisterTextView(pluginId, viewType)` from
 * `relay-plugin-api.d.ts`.
 */
import type { RelayApi } from "./RelayCompatibility";
import type { Logger } from "../utils/Logger";

export type TextViewCleanupStatus = "requested" | "unavailable" | "error";

export interface TextViewCleanupState {
  status: TextViewCleanupStatus;
  error: string | null;
}

function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

export class RelayTextViewCleanup {
  private readonly pluginId: string;
  private readonly viewType: string;
  private readonly logger: Logger;
  /** The API object the request was last sent to. */
  private requestedWith: RelayApi | null = null;
  /** Requests sent against `requestedWith`; capped to avoid a refresh loop. */
  private requests = 0;
  private state: TextViewCleanupState = { status: "unavailable", error: null };

  /**
   * A second request is sent once, on the next refresh, to cover a live-view
   * refresh that Relay had to queue behind its current one. Relay skips the
   * settings write when the row is already absent.
   */
  private static readonly MAX_REQUESTS_PER_API = 2;

  constructor(pluginId: string, viewType: string, logger: Logger) {
    this.pluginId = pluginId;
    this.viewType = viewType;
    this.logger = logger;
  }

  /** The last observed state, without sending another request. */
  current(): TextViewCleanupState {
    return this.state;
  }

  /**
   * Ask Relay to remove this plugin's persisted view registration.
   *
   * `unregisterTextView` is idempotent: removing an absent row is not an error.
   * A normal refresh does not write Relay's settings over and over: at most two
   * requests are sent per API object, and a new API object starts a new pair.
   */
  cleanup(api: RelayApi | null): TextViewCleanupState {
    if (!api) {
      this.requestedWith = null;
      this.requests = 0;
      this.state = { status: "unavailable", error: null };
      return this.state;
    }
    if (
      this.requestedWith === api &&
      this.requests >= RelayTextViewCleanup.MAX_REQUESTS_PER_API
    ) {
      return this.state;
    }
    try {
      api.v0.unregisterTextView(this.pluginId, this.viewType);
      if (this.requestedWith !== api) {
        this.requestedWith = api;
        this.requests = 1;
        this.logger.debug(
          `requested removal of legacy text-view registration "${this.viewType}"`,
        );
      } else {
        this.requests += 1;
        this.logger.debug("repeated legacy text-view cleanup request");
      }
      this.state = { status: "requested", error: null };
    } catch (error) {
      // A rejected call must not break the plugin; the next api-ready signal
      // or refresh retries it.
      this.requestedWith = null;
      this.requests = 0;
      this.state = { status: "error", error: messageOf(error) };
      this.logger.error("unregisterTextView cleanup failed", error);
    }
    return this.state;
  }
}
