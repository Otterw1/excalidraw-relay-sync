import { describe, expect, test } from "bun:test";
import {
  DEFAULT_SETTINGS,
  normalizeLogPath,
  normalizeSettings,
} from "../src/settings/Settings";

describe("normalizeLogPath", () => {
  test("adds the Markdown extension", () => {
    expect(normalizeLogPath("folder\\drawing")).toBe("folder/drawing.md");
  });

  test("removes surrounding slashes", () => {
    expect(normalizeLogPath("  /My Folder/  ")).toBe("My Folder.md");
  });

  test("falls back to the default for an empty value", () => {
    expect(normalizeLogPath("")).toBe(DEFAULT_SETTINGS.transportLogPath);
  });

  test("keeps an existing extension", () => {
    expect(normalizeLogPath("a.MD")).toBe("a.MD");
  });
});

describe("normalizeSettings", () => {
  test("returns defaults for missing data", () => {
    expect(normalizeSettings(null)).toEqual(DEFAULT_SETTINGS);
  });

  test("ignores values of the wrong type", () => {
    expect(
      normalizeSettings({
        transportLogPath: 42,
        openTransportOnStart: "yes",
        showStatusBar: 0,
        clearLogWhenIdle: "yes",
      }),
    ).toEqual(DEFAULT_SETTINGS);
  });

  test("keeps valid values", () => {
    expect(
      normalizeSettings({
        transportLogPath: "relay/log",
        openTransportOnStart: false,
        showStatusBar: false,
        clearLogWhenIdle: false,
      }),
    ).toEqual({
      transportLogPath: "relay/log.md",
      openTransportOnStart: false,
      showStatusBar: false,
      clearLogWhenIdle: false,
    });
  });
});
