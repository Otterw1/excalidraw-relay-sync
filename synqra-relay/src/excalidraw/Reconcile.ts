/**
 * Element reconciliation derived from Synqra (MIT),
 * https://github.com/MaksVyte/Synqra-obsidian, `src/editor/excalidrawReconcile.ts`.
 *
 * Excalidraw's own collaboration model compares versions. The same rules apply
 * here because the transport is our own Yjs document, not Excalidraw's.
 */
export interface ExcalidrawElementStub {
  id: string;
  version: number;
  versionNonce: number;
  isDeleted?: boolean;
  updated?: number;
  [key: string]: unknown;
}

/**
 * Merge local and remote elements.
 * - Higher `version` wins.
 * - Equal versions with different nonces use the nonce as a deterministic tie-breaker.
 * - Elements the local pointer is actively drawing/dragging stay local.
 * - Remote deletions win unless the local element is active.
 * - Remote-only elements are appended; remote-only tombstones are dropped.
 */
export function reconcileExcalidrawElements<T extends ExcalidrawElementStub>(
  localElements: readonly T[],
  remoteElements: readonly T[],
  activeLocalElementIds?: ReadonlySet<string> | string,
): T[] {
  const activeSet =
    activeLocalElementIds instanceof Set
      ? activeLocalElementIds
      : typeof activeLocalElementIds === "string"
        ? new Set([activeLocalElementIds])
        : new Set<string>();

  const remoteMap = new Map<string, T>();
  for (const element of remoteElements) remoteMap.set(element.id, element);

  const reconciled: T[] = [];
  const visitedIds = new Set<string>();

  for (const local of localElements) {
    visitedIds.add(local.id);
    const remote = remoteMap.get(local.id);

    if (!remote) {
      reconciled.push(local);
      continue;
    }

    if (activeSet.has(local.id)) {
      reconciled.push(local);
      continue;
    }

    if (remote.isDeleted) {
      reconciled.push(remote);
      continue;
    }

    if (local.isDeleted) {
      reconciled.push(local);
      continue;
    }

    if (remote.version > local.version) {
      reconciled.push(remote);
    } else if (local.version > remote.version) {
      reconciled.push(local);
    } else if (remote.versionNonce !== local.versionNonce) {
      reconciled.push(
        remote.versionNonce > local.versionNonce ? remote : local,
      );
    } else {
      // Identical version and nonce (live freedraw): keep the longer stroke.
      const localPoints = Array.isArray(local.points)
        ? local.points.length
        : 0;
      const remotePoints = Array.isArray(remote.points)
        ? remote.points.length
        : 0;
      reconciled.push(localPoints >= remotePoints ? local : remote);
    }
  }

  for (const remote of remoteElements) {
    if (!visitedIds.has(remote.id) && !remote.isDeleted) {
      reconciled.push(remote);
    }
  }

  return reconciled;
}

/**
 * The reconciled elements that are the remote object itself, not the local
 * object. Only those may be marked as already seen by the local broadcaster:
 * tracking a local winner or a local-only element would suppress the next
 * local broadcast and leave the other client behind.
 */
export function remoteWinnerIds<T extends ExcalidrawElementStub>(
  reconciled: readonly T[],
  remote: readonly T[],
): Set<string> {
  const remoteById = new Map<string, T>();
  for (const element of remote) remoteById.set(element.id, element);

  const winners = new Set<string>();
  for (const element of reconciled) {
    if (remoteById.get(element.id) === element) winners.add(element.id);
  }
  return winners;
}

export function isElementStub(value: unknown): value is ExcalidrawElementStub {
  if (!value || typeof value !== "object") return false;
  const record = value as Record<string, unknown>;
  return (
    typeof record.id === "string" &&
    record.id.length > 0 &&
    typeof record.version === "number" &&
    typeof record.versionNonce === "number"
  );
}
