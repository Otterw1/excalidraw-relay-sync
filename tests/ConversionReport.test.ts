import { describe, expect, test } from "bun:test";
import type { AutoDecompressReason, AutoDecompressResult } from "../src/excalidraw/AutoDecompress";
import {
  claimUnreportedResults,
  conversionNotices,
  ConversionReporter,
} from "../src/status/ConversionReport";

function decompressed(path: string, elementCount = 2): AutoDecompressResult {
  return {
    path,
    status: "decompressed",
    reason: null,
    source: "",
    elementCount,
    retried: false,
  };
}

function failed(path: string, reason: AutoDecompressReason = "corrupted"): AutoDecompressResult {
  return {
    path,
    status: "failed",
    reason,
    source: null,
    elementCount: null,
    retried: false,
  };
}

function saved(path: string, elementCount = 2): AutoDecompressResult {
  return {
    path,
    status: "saved",
    reason: null,
    source: "",
    elementCount,
    retried: false,
  };
}

function skipped(path: string): AutoDecompressResult {
  return {
    path,
    status: "skipped",
    reason: "not-compressed",
    source: null,
    elementCount: null,
    retried: false,
  };
}

function unavailable(path: string): AutoDecompressResult {
  return {
    path,
    status: "skipped",
    reason: "dirty-check-unavailable",
    source: null,
    elementCount: null,
    retried: false,
  };
}

describe("conversionNotices", () => {
  test("details the focused success and summarizes the others", () => {
    const notices = conversionNotices(
      [decompressed("a.excalidraw.md"), decompressed("b.excalidraw.md"), decompressed("c.excalidraw.md")],
      "a.excalidraw.md",
      false,
    );

    expect(notices).toHaveLength(2);
    expect(notices[0]?.text).toContain('Decompressed "a.excalidraw.md"');
    expect(notices[0]?.text).toContain("Excalidraw now saves it uncompressed");
    expect(notices[0]?.durationMs).toBe(8000);
    expect(notices[1]?.text).toBe(
      "Decompressed 2 other open drawings to plain JSON for Relay (4 elements) so they can be merged as text. Excalidraw now saves them uncompressed; Relay picks up the new file text when it next syncs the file.",
    );
    expect(notices[1]?.durationMs).toBe(8000);
  });

  test("does not call background drawings other when none is focused", () => {
    const notices = conversionNotices(
      [decompressed("a.excalidraw.md"), decompressed("b.excalidraw.md")],
      null,
      false,
    );

    expect(notices).toHaveLength(1);
    expect(notices[0]?.text).toContain("Decompressed 2 open drawings to plain JSON for Relay");
    expect(notices[0]?.text).not.toContain("other open drawings");
  });

  test("details a single background success", () => {
    const notices = conversionNotices([decompressed("b.excalidraw.md", 7)], "a.excalidraw.md", false);

    expect(notices).toHaveLength(1);
    expect(notices[0]?.text).toContain('Decompressed "b.excalidraw.md" for Relay (7 elements)');
  });

  test("reports a view save without claiming the plugin rewrote the file", () => {
    const notices = conversionNotices([saved("a.excalidraw.md", 5)], "a.excalidraw.md", false);

    expect(notices).toHaveLength(1);
    expect(notices[0]?.text).toContain(
      'Saved "a.excalidraw.md" through Excalidraw as plain JSON (5 elements)',
    );
    expect(notices[0]?.text).not.toContain("Decompressed");
    expect(notices[0]?.durationMs).toBe(8000);
  });

  test("calls a mixed direct and view-save batch Converted", () => {
    const notices = conversionNotices(
      [decompressed("a.excalidraw.md", 2), saved("b.excalidraw.md", 3), decompressed("c.excalidraw.md", 4)],
      "a.excalidraw.md",
      false,
    );

    expect(notices).toHaveLength(2);
    expect(notices[1]?.text).toContain("Converted 2 other open drawings to plain JSON for Relay (7 elements)");
  });

  test("summarizes several view saves", () => {
    const notices = conversionNotices(
      [saved("a.excalidraw.md", 2), saved("b.excalidraw.md", 3), saved("c.excalidraw.md", 4)],
      "a.excalidraw.md",
      false,
    );

    expect(notices).toHaveLength(2);
    expect(notices[1]?.text).toContain("Saved 2 other open drawings to plain JSON for Relay (7 elements)");
  });

  test("warns in the success notice when compression is still on", () => {
    const notices = conversionNotices([decompressed("a.excalidraw.md")], "a.excalidraw.md", true);

    expect(notices[0]?.text).toContain("compression is still on; a save may compress it again");
  });

  test("says when the compression setting could not be read", () => {
    const notices = conversionNotices([decompressed("a.excalidraw.md")], "a.excalidraw.md", null);

    expect(notices[0]?.text).toContain("compression setting could not be read");
  });

  test("details the focused failure and summarizes the others", () => {
    const notices = conversionNotices(
      [
        failed("a.excalidraw.md"),
        failed("b.excalidraw.md"),
        failed("c.excalidraw.md"),
      ],
      "a.excalidraw.md",
      false,
    );

    expect(notices).toHaveLength(2);
    expect(notices[0]?.text).toBe(
      'Could not decompress "a.excalidraw.md": the compressed scene is corrupted. Relay cannot merge it as text.',
    );
    expect(notices[0]?.durationMs).toBe(12000);
    expect(notices[1]?.text).toBe(
      "Could not decompress 2 other open drawings. Relay cannot merge them as text; see the developer console for details.",
    );
    expect(notices[1]?.durationMs).toBe(12000);
  });

  test("details a single background failure", () => {
    const notices = conversionNotices([failed("b.excalidraw.md")], "a.excalidraw.md", false);

    expect(notices).toHaveLength(1);
    expect(notices[0]?.text).toContain('Could not decompress "b.excalidraw.md"');
  });

  test("does not call multiple failures other when none is focused", () => {
    const notices = conversionNotices(
      [failed("a.excalidraw.md"), failed("b.excalidraw.md")],
      null,
      false,
    );

    expect(notices).toHaveLength(1);
    expect(notices[0]?.text).toContain("Could not decompress 2 open drawings");
    expect(notices[0]?.text).not.toContain("other open drawings");
  });

  test("names the reason for every failure kind", () => {
    const cases: [AutoDecompressReason, string][] = [
      ["corrupted", "the compressed scene is corrupted"],
      ["not-an-excalidraw-scene", "the data is not a valid Excalidraw scene"],
      ["read-error", "the file could not be read"],
      ["write-error", "the file could not be rewritten"],
      ["save-error", "Excalidraw could not save the open view"],
      ["save-did-not-decompress", "the file is still compressed after Excalidraw's save"],
      ["unexpected-error", "an unexpected error occurred"],
    ];
    for (const [reason, text] of cases) {
      const notices = conversionNotices([failed("x.excalidraw.md", reason)], null, false);
      expect(notices[0]?.text).toContain(text);
    }
  });

  test("reports a success and a failure in the same batch", () => {
    const notices = conversionNotices(
      [
        decompressed("a.excalidraw.md", 3),
        failed("b.excalidraw.md", "not-an-excalidraw-scene"),
      ],
      "a.excalidraw.md",
      false,
    );

    expect(notices).toHaveLength(2);
    expect(notices[0]?.text).toContain('Decompressed "a.excalidraw.md"');
    expect(notices[1]?.text).toContain('Could not decompress "b.excalidraw.md"');
    expect(notices[1]?.text).toContain("not a valid Excalidraw scene");
  });

  test("ignores skipped results", () => {
    expect(conversionNotices([skipped("a.excalidraw.md")], "a.excalidraw.md", false)).toEqual([]);
  });

  test("does not turn a transient Excalidraw save skip into a failure", () => {
    const result: AutoDecompressResult = {
      ...skipped("a.excalidraw.md"),
      reason: "save-skipped",
    };
    expect(conversionNotices([result], "a.excalidraw.md", false)).toEqual([]);
  });

  test("returns nothing for an empty batch", () => {
    expect(conversionNotices([], null, false)).toEqual([]);
  });
});

describe("ConversionReporter", () => {
  function reporter(): { notices: string[]; reporter: ConversionReporter } {
    const notices: string[] = [];
    return {
      notices,
      reporter: new ConversionReporter({
        notify: (text) => notices.push(text),
        compression: () => false,
      }),
    };
  }

  test("reports overlapping batches of the same result once", () => {
    const { notices, reporter: report } = reporter();
    const result = decompressed("a.excalidraw.md");

    report.report([result], "a.excalidraw.md");
    report.report([result, skipped("a.excalidraw.md")], "a.excalidraw.md");

    expect(notices).toHaveLength(1);
    expect(notices[0]).toContain('Decompressed "a.excalidraw.md"');
  });

  test("summarizes several unreadable dirty checks into one notice", () => {
    const { notices, reporter: report } = reporter();

    const outcome = report.report(
      [unavailable("a.excalidraw.md"), unavailable("b.excalidraw.md")],
      null,
    );

    expect(notices).toHaveLength(1);
    expect(notices[0]).toContain("left 2 open drawings untouched");
    expect(notices[0]).toContain("do not report unsaved changes");
    expect([...outcome.dirtyCheckUnavailable].sort()).toEqual([
      "a.excalidraw.md",
      "b.excalidraw.md",
    ]);
  });

  test("does not repeat the dirty-check notice but keeps suppressing the warning", () => {
    const { notices, reporter: report } = reporter();
    const result = unavailable("a.excalidraw.md");

    report.report([result], null);
    const outcome = report.report([result], null);

    expect(notices).toHaveLength(1);
    expect(outcome.dirtyCheckUnavailable.has("a.excalidraw.md")).toBe(true);
  });

  test("reset() lets the dirty-check notice appear again", () => {
    const { notices, reporter: report } = reporter();
    const result = unavailable("a.excalidraw.md");

    report.report([result], null);
    report.reset();
    report.report([result], null);

    expect(notices).toHaveLength(2);
  });

  test("reports a success and an unavailable dirty check in one batch", () => {
    const { notices, reporter: report } = reporter();

    report.report(
      [decompressed("a.excalidraw.md"), unavailable("b.excalidraw.md")],
      "a.excalidraw.md",
    );

    expect(notices).toHaveLength(2);
    expect(notices[0]).toContain('Decompressed "a.excalidraw.md"');
    expect(notices[1]).toContain('Auto-decompress left "b.excalidraw.md" untouched');
  });
});

describe("claimUnreportedResults", () => {
  test("claims each result object once across overlapping batches", () => {
    const first = decompressed("a.excalidraw.md");
    const second = failed("b.excalidraw.md");
    const reported = new WeakSet<AutoDecompressResult>();

    expect(claimUnreportedResults([first, second], reported)).toEqual([first, second]);
    expect(claimUnreportedResults([first, second], reported)).toEqual([]);
  });

  test("keeps a new result for the same path reportable", () => {
    const first = decompressed("a.excalidraw.md");
    const reported = new WeakSet<AutoDecompressResult>();
    claimUnreportedResults([first], reported);

    const retry = decompressed("a.excalidraw.md");
    expect(claimUnreportedResults([first, retry], reported)).toEqual([retry]);
  });
});
