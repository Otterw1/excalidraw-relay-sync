import { describe, expect, test } from "bun:test";
import { folderQuery } from "../src/settings/folderQuery";

describe("folderQuery", () => {
  test("uses the parent folder for a complete log path", () => {
    expect(folderQuery("SynqraSmoke/synqra-relay-log.md")).toBe("SynqraSmoke");
    expect(folderQuery("synqra-relay-log.md")).toBe("");
  });

  test("keeps a partial folder name", () => {
    expect(folderQuery("Synqra")).toBe("Synqra");
    expect(folderQuery("Archive/")).toBe("Archive");
  });

  test("normalizes backslashes and surrounding whitespace", () => {
    expect(folderQuery("  Smokes\\Alt  ")).toBe("Smokes/Alt");
  });
});
