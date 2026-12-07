/**
 * Session-only control of Excalidraw's "Compress Excalidraw JSON in Markdown".
 *
 * Decompressing a file once is not enough: `ExcalidrawView` decides on every
 * save from `plugin.settings.compress` whether to write a `compressed-json`
 * ladder again (`src/view/ExcalidrawView.ts`, `src/core/settingsDefaults.ts`).
 * While Auto-decompress is active and Relay is installed, this policy keeps
 * that value `false` in memory and re-asserts it on every refresh.
 *
 * It deliberately never writes `true` back. When the feature is switched off,
 * the current value can be `false` because this plugin turned it off, because
 * the user turned it off, or both; the public setting cannot tell those apart.
 * Re-enabling compression could therefore override an explicit user choice and
 * make the next save unmergeable again. Leaving it off only keeps the text
 * mergeable; the user can turn it on in Excalidraw's settings.
 *
 * The policy never calls Excalidraw's settings save. Excalidraw can still
 * persist its live settings object when the user changes one of its settings
 * during the session; the plugin setting is the opt-out.
 */

import {
  ensureExcalidrawCompressionDisabled,
  readExcalidrawCompression,
} from "./ExcalidrawCompression";
import type { LogSink } from "../utils/Logger";

export type CompressionPolicyStatus =
  | "off"
  | "already-off"
  | "disabled"
  | "re-disabled"
  | "unsupported"
  | "failed";

export interface CompressionPolicyDeps {
  /** Read fresh: Excalidraw may reload and replace its plugin instance. */
  getExcalidrawPlugin(): unknown;
  log: LogSink;
}

interface CompressionOverride {
  plugin: unknown;
  /** True when this plugin turned compression off and left it off. */
  disabledByPlugin: boolean;
}

export class CompressionPolicy {
  private readonly deps: CompressionPolicyDeps;
  private override: CompressionOverride | null = null;

  constructor(deps: CompressionPolicyDeps) {
    this.deps = deps;
  }

  /**
   * Enforce or release the session override.
   *
   * `active` is the user's Auto-decompress setting combined with Relay being
   * installed; the caller owns that decision.
   */
  apply(active: boolean): CompressionPolicyStatus {
    const plugin = this.deps.getExcalidrawPlugin();
    if (!active || !plugin) return this.release();

    if (this.override) {
      if (this.override.plugin === plugin) {
        // Re-read instead of assuming the value written earlier. Excalidraw's
        // settings migration, a settings reload or another plugin can turn it
        // back on during the session.
        const result = ensureExcalidrawCompressionDisabled(plugin);
        if (result === "disabled") {
          this.override.disabledByPlugin = true;
          this.deps.log.info("re-disabled Excalidraw JSON compression after it changed");
          return "re-disabled";
        }
        return result;
      }
      // Excalidraw was reloaded. Release the old instance's bookkeeping and
      // take over the new one; the old instance keeps its in-memory value.
      this.release();
    }

    const current = readExcalidrawCompression(plugin);
    if (current === null) return "unsupported";
    const result = ensureExcalidrawCompressionDisabled(plugin);
    if (result === "unsupported" || result === "failed") return result;
    this.override = {
      plugin,
      disabledByPlugin: result === "disabled",
    };
    if (result === "disabled") {
      this.deps.log.info(
        "temporarily disabled Excalidraw JSON compression for file-text sync",
      );
    }
    return result;
  }

  /**
   * Release the override. Compression is left at its current value, which is
   * `false` while this plugin held it off; see the module comment for why it is
   * never switched back on automatically.
   */
  release(): CompressionPolicyStatus {
    const override = this.override;
    if (!override) return "off";
    this.override = null;
    if (override.disabledByPlugin) {
      this.deps.log.info(
        "left Excalidraw JSON compression off for the rest of the session",
      );
    }
    return "off";
  }
}
