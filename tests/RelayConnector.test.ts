import { describe, expect, test } from "bun:test";
import { RelayConnector, RelayConnectorHost } from "../src/relay/RelayConnector";
import type { Api } from "../src/relay/relay-plugin-api";
import type { RelayApi } from "../src/relay/RelayCompatibility";
import { Logger } from "../src/utils/Logger";

function createApi(name: string): Api {
  return {
    v0: {
      getUsers: () => [{ id: name, name }],
      getCurrentUser: () => ({ id: name, name }),
      registerTextView: () => undefined,
      unregisterTextView: () => undefined,
    },
  };
}

class FakeHost implements RelayConnectorHost {
  plugin: unknown = undefined;
  private readonly ready = new Set<() => void>();

  getPlugin(): unknown {
    return this.plugin;
  }

  onApiReady(callback: () => void): () => void {
    this.ready.add(callback);
    return () => this.ready.delete(callback);
  }

  emitReady(): void {
    for (const callback of [...this.ready]) callback();
  }

  get listenerCount(): number {
    return this.ready.size;
  }
}

describe("RelayConnector", () => {
  test("resolves the api fresh on every call", () => {
    const host = new FakeHost();
    const connector = new RelayConnector(host, new Logger("[test]"));
    const first = createApi("first");
    host.plugin = { api: first };
    expect(connector.resolve()).toBe(first as unknown as RelayApi);

    const second = createApi("second");
    host.plugin = { api: second };
    expect(connector.resolve()).toBe(second as unknown as RelayApi);
    expect(connector.resolve()).not.toBe(first as unknown as RelayApi);
    connector.dispose();
  });

  test("returns null while Relay is absent or unloaded", () => {
    const host = new FakeHost();
    const connector = new RelayConnector(host, new Logger("[test]"));
    expect(connector.resolve()).toBeNull();

    host.plugin = { api: createApi("relay") };
    expect(connector.resolve()).not.toBeNull();

    host.plugin = undefined; // Relay unloaded mid-session
    expect(connector.resolve()).toBeNull();
    connector.dispose();
  });

  test("notifies listeners with the newly published api", () => {
    const host = new FakeHost();
    const connector = new RelayConnector(host, new Logger("[test]"));
    const seen: (RelayApi | null)[] = [];
    connector.start();
    connector.onReady((api) => seen.push(api));

    host.plugin = { api: createApi("relay") };
    host.emitReady();
    expect(seen).toHaveLength(1);
    expect(seen[0]?.v0.getCurrentUser?.()?.name).toBe("relay");
    connector.dispose();
  });

  test("stops delivering after dispose and unsubscribes from the host", () => {
    const host = new FakeHost();
    const connector = new RelayConnector(host, new Logger("[test]"));
    let calls = 0;
    connector.start();
    connector.onReady(() => {
      calls += 1;
    });
    connector.dispose();
    expect(host.listenerCount).toBe(0);
    host.emitReady();
    expect(calls).toBe(0);
  });

  test("survives an api that throws when queried", () => {
    const host = new FakeHost();
    const connector = new RelayConnector(host, new Logger("[test]"));
    host.plugin = {
      api: createApi("relay") satisfies Api,
    };
    host.plugin = {
      api: {
        v0: {
          getUsers: () => {
            throw new Error("Relay plugin unloaded");
          },
          getCurrentUser: () => {
            throw new Error("Relay plugin unloaded");
          },
          registerTextView: () => undefined,
          unregisterTextView: () => undefined,
        },
      },
    };
    expect(connector.getCurrentUser()).toBeNull();
    connector.dispose();
  });

});
