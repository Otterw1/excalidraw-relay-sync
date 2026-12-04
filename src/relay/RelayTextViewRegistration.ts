/**
 * The single collaboration handover point to Relay.
 *
 * Relay drives live edits into any *text-file view* whose view type is
 * registered with it. `ExcalidrawView extends TextFileView` and reports the
 * view type `"excalidraw"` (verified in obsidian-excalidraw-plugin
 * `src/view/ExcalidrawView.ts` and `src/constants/constants.ts`), so
 * registering `"excalidraw"` is what makes Relay treat an open drawing as a
 * shared document: Relay attaches its text-file pipeline, binds the file's text
 * to a `Y.Text` named `contents`, forwards local saves as text diffs, and pushes
 * remote text back through `setViewData`.
 *
 * Registration is per view *type*, not per file, and Relay persists it in its
 * own settings, so this class only tracks whether *we* have registered during
 * this session and keeps the call idempotent.
 */
import type { Api } from "./relay-plugin-api";
import type { Logger } from "../utils/Logger";

export interface RegistrationState {
  /** This session's registration is in force against the current Relay API. */
  active: boolean;
  /** Set when the API call failed; the plugin never throws to the caller. */
  error: string | null;
}

function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

export class RelayTextViewRegistration {
  private readonly pluginId: string;
  private readonly viewType: string;
  private readonly logger: Logger;
  private active = false;
  /**
   * The API object this session registered against. Relay hands out a new one
   * after every reload, and calls through a stale one throw, so an identity
   * change means the registration must be re-asserted (it is idempotent).
   */
  private registeredWith: Api | null = null;

  constructor(pluginId: string, viewType: string, logger: Logger) {
    this.pluginId = pluginId;
    this.viewType = viewType;
    this.logger = logger;
  }

  isActive(): boolean {
    return this.active;
  }

  /**
   * Bring the registration in line with `desired`.
   *
   * `api` may be null (Relay missing, unloading, or not yet ready); the call is
   * then a no-op that reports the remaining state rather than an error the user
   * needs to see.
   */
  sync(api: Api | null, desired: boolean): RegistrationState {
    if (!api) {
      // Relay is gone, so nothing is driving drawings any more and the old API
      // object must never be reused. The persisted row in Relay's settings is
      // Relay's to prune; `active` describes this session only.
      this.active = false;
      this.registeredWith = null;
      return { active: false, error: null };
    }
    if (desired) {
      if (this.active && this.registeredWith === api) {
        return { active: true, error: null };
      }
      try {
        api.v0.registerTextView(this.pluginId, this.viewType);
        this.active = true;
        this.registeredWith = api;
        this.logger.info(`registered view type "${this.viewType}" with Relay`);
        return { active: true, error: null };
      } catch (error) {
        this.logger.error("registerTextView failed", error);
        return { active: this.active, error: messageOf(error) };
      }
    }

    if (!this.active) return { active: false, error: null };
    try {
      api.v0.unregisterTextView(this.pluginId, this.viewType);
      this.active = false;
      this.registeredWith = null;
      this.logger.info(`unregistered view type "${this.viewType}" from Relay`);
      return { active: false, error: null };
    } catch (error) {
      this.logger.error("unregisterTextView failed", error);
      return { active: this.active, error: messageOf(error) };
    }
  }
}
