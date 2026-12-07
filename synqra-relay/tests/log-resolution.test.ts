import { describe, expect, test } from "bun:test";
import { LOG_HEADER } from "../src/relay/RelayLogCodec";
import {
  classifyLogText,
  resolveLogFile,
  type LogFileKind,
} from "../src/relay/LogResolution";

const headerOnly = `${LOG_HEADER}\n`;
const established = `${LOG_HEADER}\n<!--synqra-relay:ZG9j:u:AAAA-->${"x".repeat(40)}\n`;
const none = { path: null, ambiguous: false };

describe("classifyLogText", () => {
  test("a header-only file is an empty log", () => {
    expect(classifyLogText(headerOnly)).toBe("empty");
    expect(classifyLogText(`\uFEFF${LOG_HEADER}\r\n`)).toBe("empty");
  });

  test("a header followed by records is an established log", () => {
    expect(classifyLogText(established)).toBe("log");
  });

  test("a genuinely empty or whitespace-only file is empty", () => {
    expect(classifyLogText("")).toBe("empty");
    expect(classifyLogText(" \r\n\t")).toBe("empty");
  });

  test("a file without the header is foreign", () => {
    expect(classifyLogText("# Shopping\nmilk\n")).toBe("foreign");
    expect(classifyLogText(`some text\n${LOG_HEADER}\n`)).toBe("foreign");
  });
});

describe("resolveLogFile", () => {
  const cases: {
    name: string;
    existing: LogFileKind | null;
    moved: { path: string | null; ambiguous: boolean };
    expected: ReturnType<typeof resolveLogFile>;
  }[] = [
    {
      name: "a valid configured log wins over a moved candidate",
      existing: "log",
      moved: { path: "new/log.md", ambiguous: false },
      expected: { action: "use", path: "old/log.md" },
    },
    {
      name: "a stale header-only file is replaced by the moved log",
      existing: "empty",
      moved: { path: "new/log.md", ambiguous: false },
      expected: { action: "adopt", path: "new/log.md" },
    },
    {
      name: "a header-only file with no candidate is used as a fresh log",
      existing: "empty",
      moved: none,
      expected: { action: "use", path: "old/log.md" },
    },
    {
      name: "a header-only file plus two candidates is refused",
      existing: "empty",
      moved: { path: null, ambiguous: true },
      expected: { action: "refuse", reason: "ambiguous" },
    },
    {
      name: "a foreign file is replaced by the moved log",
      existing: "foreign",
      moved: { path: "new/log.md", ambiguous: false },
      expected: { action: "adopt", path: "new/log.md" },
    },
    {
      name: "a foreign file with no candidate is refused, not appended to",
      existing: "foreign",
      moved: none,
      expected: { action: "refuse", reason: "foreign" },
    },
    {
      name: "an unreadable file is refused even if a candidate exists",
      existing: "unreadable",
      moved: { path: "new/log.md", ambiguous: false },
      expected: { action: "refuse", reason: "unreadable" },
    },
    {
      name: "a missing path adopts the single moved log",
      existing: null,
      moved: { path: "new/log.md", ambiguous: false },
      expected: { action: "adopt", path: "new/log.md" },
    },
    {
      name: "a missing path with two candidates is refused",
      existing: null,
      moved: { path: null, ambiguous: true },
      expected: { action: "refuse", reason: "ambiguous" },
    },
    {
      name: "a missing path with no candidate is created",
      existing: null,
      moved: none,
      expected: { action: "create" },
    },
  ];

  for (const item of cases) {
    test(item.name, () => {
      expect(
        resolveLogFile("old/log.md", item.existing, item.moved),
      ).toEqual(item.expected);
    });
  }
});
