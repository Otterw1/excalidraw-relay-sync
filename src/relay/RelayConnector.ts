/**
 * Relay discovery and lifecycle.
 *
 * Relay's contract is explicit: do not cache the API object across a Relay
 * unload, because calls through a retained object throw a terminal lifecycle
 * error. Every read therefore resolves the API fresh from the plugin registry,
 * and `system3-relay:api-ready` is the only signal that a new object exists.
 */
import type { User } from "./relay-plugin-api";
import { asRelayApi, RELAY_PLUGIN_ID } from "./RelayCompatibility";
import type { RelayApi } from "./RelayCompatibility";
import type { Logger } from "../utils/Logger";

/** The two host capabilities this module needs, injected for testability. */
export interface RelayConnectorHost {
  /** Return the installed plugin instance for an id, or undefined. */
  getPlugin(id: string): unknown;
  /** Subscribe to Relay's readiness event; returns an unsubscribe function. */
  onApiReady(callback: () => void): () => void;
}

export type RelayReadyListener = (api: RelayApi | null) => void;

export class RelayConnector {
  private readonly host: RelayConnectorHost;
  private readonly logger: Logger;
  private readonly listeners = new Set<RelayReadyListener>();
  private unsubscribeApiReady: (() => void) | null = null;
  private disposed = false;

  constructor(host: RelayConnectorHost, logger: Logger) {
    this.host = host;
    this.logger = logger;
  }

  /** Begin listening for Relay reloads. Idempotent. */
  start(): void {
    if (this.disposed || this.unsubscribeApiReady) return;
    this.unsubscribeApiReady = this.host.onApiReady(() => {
      if (this.disposed) return;
      const api = this.resolve();
      this.logger.debug("Relay API became ready", { available: api !== null });
      for (const listener of [...this.listeners]) {
        try {
          listener(api);
        } catch (error) {
          this.logger.error("Relay ready listener failed", error);
        }
      }
    });
  }

  /** Resolve the current API object. Never cached, per Relay's contract. */
  resolve(): RelayApi | null {
    return asRelayApi(this.host.getPlugin(RELAY_PLUGIN_ID));
  }

  onReady(listener: RelayReadyListener): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  getCurrentUser(): User | null {
    const api = this.resolve();
    if (!api || typeof api.v0.getCurrentUser !== "function") return null;
    try {
      return api.v0.getCurrentUser();
    } catch (error) {
      this.logger.debug("getCurrentUser failed", error);
      return null;
    }
  }

  dispose(): void {
    this.disposed = true;
    this.unsubscribeApiReady?.();
    this.unsubscribeApiReady = null;
    this.listeners.clear();
  }
}
