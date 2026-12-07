import { describe, expect, test } from "bun:test";
import {
  reconcileExcalidrawElements,
  remoteWinnerIds,
  type ExcalidrawElementStub,
} from "../src/excalidraw/Reconcile";

function element(
  id: string,
  version: number,
  overrides: Partial<ExcalidrawElementStub> = {},
): ExcalidrawElementStub {
  return { id, version, versionNonce: 1, ...overrides };
}

describe("remoteWinnerIds", () => {
  test("does not mark a local winner as seen", () => {
    const local = element("a", 2);
    const remote = element("a", 1);
    const reconciled = reconcileExcalidrawElements([local], [remote]);
    expect(remoteWinnerIds(reconciled, [remote]).has("a")).toBe(false);
  });

  test("marks a remote winner and a remote-only element", () => {
    const local = element("a", 1);
    const remote = element("a", 2);
    const onlyRemote = element("b", 1);
    const reconciled = reconcileExcalidrawElements(
      [local],
      [remote, onlyRemote],
    );
    const winners = remoteWinnerIds(reconciled, [remote, onlyRemote]);
    expect(winners.has("a")).toBe(true);
    expect(winners.has("b")).toBe(true);
  });

  test("does not mark a local-only element", () => {
    const local = element("local", 1);
    const reconciled = reconcileExcalidrawElements([local], []);
    expect(remoteWinnerIds(reconciled, []).has("local")).toBe(false);
  });

  test("marks a winning remote tombstone", () => {
    const local = element("a", 1);
    const remote = element("a", 2, { isDeleted: true });
    const reconciled = reconcileExcalidrawElements([local], [remote]);
    expect(remoteWinnerIds(reconciled, [remote]).has("a")).toBe(true);
  });
});
