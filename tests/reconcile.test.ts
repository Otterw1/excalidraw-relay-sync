import { describe, expect, test } from "bun:test";
import {
  isElementStub,
  reconcileExcalidrawElements,
  type ExcalidrawElementStub,
} from "../src/excalidraw/Reconcile";

function element(
  id: string,
  version: number,
  versionNonce = 1,
  extra: Partial<ExcalidrawElementStub> = {},
): ExcalidrawElementStub {
  return {
    id,
    type: "rectangle",
    version,
    versionNonce,
    ...extra,
  };
}

describe("reconcileExcalidrawElements", () => {
  test("a higher remote version wins", () => {
    const merged = reconcileExcalidrawElements(
      [element("a", 2)],
      [element("a", 3)],
    );
    expect(merged[0]?.version).toBe(3);
  });

  test("a higher local version wins", () => {
    const merged = reconcileExcalidrawElements(
      [element("a", 4)],
      [element("a", 3)],
    );
    expect(merged[0]?.version).toBe(4);
  });

  test("a remote tombstone wins", () => {
    const merged = reconcileExcalidrawElements(
      [element("a", 2)],
      [element("a", 3, 1, { isDeleted: true })],
    );
    expect(merged[0]?.isDeleted).toBe(true);
  });

  test("a local tombstone wins over a live remote element", () => {
    const merged = reconcileExcalidrawElements(
      [element("a", 3, 1, { isDeleted: true })],
      [element("a", 4)],
    );
    expect(merged[0]?.isDeleted).toBe(true);
    expect(merged[0]?.version).toBe(3);
  });

  test("the element being drawn stays local", () => {
    const merged = reconcileExcalidrawElements(
      [element("active", 1)],
      [element("active", 9)],
      "active",
    );
    expect(merged[0]?.version).toBe(1);
  });

  test("remote-only elements are appended, remote-only tombstones are not", () => {
    const merged = reconcileExcalidrawElements(
      [element("local", 1)],
      [
        element("new", 1),
        element("gone", 1, 1, { isDeleted: true }),
      ],
    );
    expect(merged.map((item) => item.id)).toEqual(["local", "new"]);
  });

  test("equal versions use the higher nonce", () => {
    const merged = reconcileExcalidrawElements(
      [element("a", 2, 5)],
      [element("a", 2, 9)],
    );
    expect(merged[0]?.versionNonce).toBe(9);
  });

  test("equal version and nonce keep the longer freedraw stroke", () => {
    const merged = reconcileExcalidrawElements(
      [element("a", 2, 1, { points: [[0, 0]] })],
      [
        element("a", 2, 1, {
          points: [
            [0, 0],
            [1, 1],
            [2, 2],
          ],
        }),
      ],
    );
    expect(Array.isArray(merged[0]?.points)).toBe(true);
    expect((merged[0]?.points as unknown[]).length).toBe(3);
  });
});

describe("isElementStub", () => {
  test("accepts a minimal element", () => {
    expect(isElementStub(element("a", 1))).toBe(true);
  });

  test("rejects a value without version nonce", () => {
    expect(isElementStub({ id: "a", version: 1 })).toBe(false);
  });

  test("rejects primitives", () => {
    expect(isElementStub("a")).toBe(false);
    expect(isElementStub(null)).toBe(false);
  });
});
