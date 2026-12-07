import { describe, expect, test } from "bun:test";
import { folderSelectionPath } from "../src/settings/folderSelection";

const configured = "SynqraSmoke/synqra-relay-log.md";

describe("folderSelectionPath", () => {
  test("keeps the configured name after a folder-name query", () => {
    expect(folderSelectionPath("SynqraSmoke/alt", "SynqraSmoke", configured)).toBe(
      "SynqraSmoke/alt/synqra-relay-log.md",
    );
  });

  test("keeps an explicitly typed file name", () => {
    expect(
      folderSelectionPath("SynqraSmoke/alt", "Custom/my-log.md", configured),
    ).toBe("SynqraSmoke/alt/my-log.md");
  });

  test("handles the vault root and trailing slashes", () => {
    expect(folderSelectionPath("/", null, configured)).toBe(
      "synqra-relay-log.md",
    );
    expect(folderSelectionPath("Archive/", null, configured)).toBe(
      "Archive/synqra-relay-log.md",
    );
  });
});
