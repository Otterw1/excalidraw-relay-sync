import { describe, expect, test } from "bun:test";
import { diagnosticRows, diagnosticsText } from "../src/status/Diagnostics";
import type { DiagnosticsInput } from "../src/status/Diagnostics";

const base: DiagnosticsInput = {
  pluginVersion: "0.1.0",
  relayInstalled: true,
  relayApiStatus: "available",
  presentMethods: ["getUsers", "getCurrentUser", "registerTextView", "unregisterTextView"],
  missingMethods: [],
  relayUser: { name: "Anna", id: "u1" },
  excalidrawInstalled: true,
  excalidrawVersion: "2.20.5",
  registrationActive: true,
  registrationError: null,
  liveSync: true,
  warnOnCompressed: true,
  autoDecompress: true,
  excalidrawCompression: false,
  drawing: null,
};

describe("diagnosticRows", () => {
  test("reports the facts the settings tab and notices rely on", () => {
    const values = Object.fromEntries(diagnosticRows(base).map((row) => [row.label, row.value]));
    expect(values["Plugin version"]).toBe("0.1.0");
    expect(values["Relay API"]).toBe("available");
    expect(values["Relay user"]).toBe("Anna (u1)");
    expect(values["Excalidraw version"]).toBe("2.20.5");
    expect(values["View registration"]).toBe("active");
    expect(values["Live sync"]).toBe("on");
  });

  test("adds the missing-methods row only when methods are missing", () => {
    const labels = diagnosticRows(base).map((row) => row.label);
    expect(labels).not.toContain("Relay API missing");

    const rows = diagnosticRows({ ...base, missingMethods: ["registerTextView"] });
    const missing = rows.find((row) => row.label === "Relay API missing");
    expect(missing?.value).toBe("registerTextView");
  });

  test("falls back to none and unknown instead of inventing values", () => {
    const values = Object.fromEntries(
      diagnosticRows({
        ...base,
        relayInstalled: false,
        presentMethods: [],
        relayUser: null,
        excalidrawVersion: null,
        registrationActive: false,
        liveSync: false,
        warnOnCompressed: false,
        autoDecompress: false,
        excalidrawCompression: null,
      }).map((row) => [row.label, row.value]),
    );
    expect(values["Relay installed"]).toBe("no");
    expect(values["Relay API methods"]).toBe("none");
    expect(values["Relay user"]).toBe("none");
    expect(values["Excalidraw version"]).toBe("unknown");
    expect(values["View registration"]).toBe("inactive");
    expect(values["Auto-decompress drawings"]).toBe("off");
    expect(values["Excalidraw JSON compression"]).toBe("unknown");
    expect(values["Compressed-drawing warning"]).toBe("off");
  });

  test("explains compression and the missing presence channel", () => {
    const on = Object.fromEntries(
      diagnosticRows({ ...base, excalidrawCompression: true }).map((row) => [row.label, row.value]),
    );
    expect(on["Auto-decompress drawings"]).toBe("on");
    expect(on["Excalidraw JSON compression"]).toBe("on (Excalidraw recompresses on save)");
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

    const saved = diagnosticRows({
      ...base,
      drawing: {
        ...drawing,
        autoDecompress: { status: "saved", reason: null },
      },
    });
    expect(
      saved.find((row) => row.label === "Auto-decompress last attempt")?.value,
    ).toBe("saved");
  });

  test("renders one label: value line per row and keeps the error last", () => {
    const rows = diagnosticRows({ ...base, registrationError: "boom" });
    const text = diagnosticsText(rows);
    expect(text.split("\n")).toHaveLength(rows.length);
    expect(text).toContain("View registration: active");
    expect(text.endsWith("Last registration error: boom")).toBe(true);
  });
});