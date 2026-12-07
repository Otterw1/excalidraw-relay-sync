import { describe, expect, test } from "bun:test";
import { diagnosticRows, diagnosticsText } from "../src/status/Diagnostics";
import type { DiagnosticsInput } from "../src/status/Diagnostics";

const base: DiagnosticsInput = {
  pluginVersion: "0.1.1.1",
  relayInstalled: true,
  relayApiStatus: "available",
  presentMethods: ["getUsers", "getCurrentUser", "registerTextView", "unregisterTextView"],
  missingMethods: [],
  relayUser: { name: "Anna", id: "u1" },
  excalidrawInstalled: true,
  excalidrawVersion: "2.20.5",
  legacyRegistration: { status: "requested", error: null },
  warnOnCompressed: true,
  autoDecompress: true,
  decompressAllOpenDrawings: true,
  decompressRetryLimit: 2,
  excalidrawCompression: false,
  drawing: null,
};

describe("diagnosticRows", () => {
  test("reports the facts the settings tab and notices rely on", () => {
    const values = Object.fromEntries(diagnosticRows(base).map((row) => [row.label, row.value]));
    expect(values["Plugin version"]).toBe("0.1.1.1");
    expect(values["Relay API"]).toBe("available");
    expect(values["Relay user"]).toBe("Anna (u1)");
    expect(values["Excalidraw version"]).toBe("2.20.5");
    expect(values["Sync mode"]).toBe("file text after each save (no live view registration)");
    expect(values["Legacy view registration"]).toBe(
      "requested (Relay does not confirm whether a row existed or the view detached)",
    );
    expect(values["Auto-decompress drawings"]).toBe("on");
    expect(values["Auto-decompress scope"]).toBe("all open drawings");
    expect(values["Automatic decompress retries"]).toBe("2");
  });

  test("adds the missing-methods row only when methods are missing", () => {
    const labels = diagnosticRows(base).map((row) => row.label);
    expect(labels).not.toContain("Relay API missing");

    const rows = diagnosticRows({ ...base, missingMethods: ["unregisterTextView"] });
    const missing = rows.find((row) => row.label === "Relay API missing");
    expect(missing?.value).toBe("unregisterTextView");
  });

  test("falls back to none and unknown instead of inventing values", () => {
    const values = Object.fromEntries(
      diagnosticRows({
        ...base,
        relayInstalled: false,
        presentMethods: [],
        relayUser: null,
        excalidrawVersion: null,
        legacyRegistration: { status: "unavailable", error: null },
        warnOnCompressed: false,
        autoDecompress: false,
        decompressAllOpenDrawings: false,
        decompressRetryLimit: 0,
        excalidrawCompression: null,
      }).map((row) => [row.label, row.value]),
    );
    expect(values["Relay installed"]).toBe("no");
    expect(values["Relay API methods"]).toBe("none");
    expect(values["Relay user"]).toBe("none");
    expect(values["Excalidraw version"]).toBe("unknown");
    expect(values["Legacy view registration"]).toBe("not requested (Relay API unavailable)");
    expect(values["Auto-decompress drawings"]).toBe("off");
    expect(values["Auto-decompress scope"]).toBe("focused drawing only");
    expect(values["Automatic decompress retries"]).toBe("0");
    expect(values["Excalidraw JSON compression"]).toBe("unknown");
    expect(values["Compressed-drawing warning"]).toBe("off");
  });

  test("explains compression, missing live collaboration and the missing presence channel", () => {
    const on = Object.fromEntries(
      diagnosticRows({ ...base, excalidrawCompression: true }).map((row) => [row.label, row.value]),
    );
    expect(on["Auto-decompress drawings"]).toBe("on");
    expect(on["Excalidraw JSON compression"]).toBe("on (Excalidraw recompresses on save)");
    expect(on["Live drawing collaboration"]).toContain("not supported");
    expect(on["Live cursors"]).toContain("not available");
    expect(on["Live cursors"]).toContain("no presence channel");

    const off = Object.fromEntries(
      diagnosticRows({ ...base, excalidrawCompression: false }).map((row) => [
        row.label,
        row.value,
      ]),
    );
    expect(off["Excalidraw JSON compression"]).toBe("off");
  });

  test("keeps a failed legacy cleanup visible", () => {
    const values = Object.fromEntries(
      diagnosticRows({
        ...base,
        legacyRegistration: { status: "error", error: "relay is unloading" },
      }).map((row) => [row.label, row.value]),
    );
    expect(values["Legacy view registration"]).toBe("failed: relay is unloading");
  });

  test("adds the focused drawing's format when a drawing is known", () => {
    const values = Object.fromEntries(
      diagnosticRows({
        ...base,
        drawing: {
          path: "Skizze.excalidraw.md",
          storage: "compressed-json",
          elementCount: null,
          mergeable: false,
        },
      }).map((row) => [row.label, row.value]),
    );
    expect(values["Focused drawing"]).toBe("Skizze.excalidraw.md");
    expect(values["Drawing storage"]).toBe("compressed-json");
    expect(values["Drawing elements"]).toBe("unreadable");
    expect(values["Drawing mergeable through Relay"]).toBe("no");
  });

  test("names the last auto-decompress attempt for the focused drawing", () => {
    const drawing = {
      path: "Skizze.excalidraw.md",
      storage: "compressed-json" as const,
      elementCount: null,
      mergeable: false,
    };

    const skipped = diagnosticRows({
      ...base,
      drawing: {
        ...drawing,
        autoDecompress: { status: "skipped", reason: "dirty-check-unavailable" },
      },
    });
    expect(
      skipped.find((row) => row.label === "Auto-decompress last attempt")?.value,
    ).toBe("skipped: the view does not report unsaved changes");

    const decompressed = diagnosticRows({
      ...base,
      drawing: {
        ...drawing,
        autoDecompress: { status: "decompressed", reason: null },
      },
    });
    expect(
      decompressed.find((row) => row.label === "Auto-decompress last attempt")?.value,
    ).toBe("decompressed");
  });

  test("renders one label: value line per row", () => {
    const rows = diagnosticRows(base);
    const text = diagnosticsText(rows);
    expect(text.split("\n")).toHaveLength(rows.length);
    expect(text).toContain("Sync mode: file text after each save");
    expect(text).toContain("Legacy view registration: requested");
  });
});
