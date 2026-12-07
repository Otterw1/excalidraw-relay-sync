import * as Y from "yjs";
import { LOG_HEADER, encodeLine, parseLog } from "./RelayLogCodec";

export interface CompactableDoc {
  /** Vault path encoded into the log line. */
  docId: string;
  doc: Y.Doc;
}

export interface CompactedLog {
  text: string;
  /** Number of documents that contributed a full-state line. */
  docs: number;
  /** Number of log records in `text` (one per non-empty document). */
  records: number;
}

/**
 * An empty document encodes to two bytes. Spending a log line on it would
 * make every idle compaction look busy and gain nothing.
 */
const EMPTY_UPDATE_BYTES = 2;

/**
 * Replace an append-only history with one full-state update per document.
 *
 * Yjs updates are idempotent and commute, so a client that already has the
 * history applies these lines as a no-op; a client that starts from this text
 * rebuilds the same document. The rewrite keeps deletions as tombstones and
 * does not touch the drawing files.
 */
export function buildCompactedLog(
  docs: readonly CompactableDoc[],
): CompactedLog {
  const lines = [LOG_HEADER];
  let documents = 0;

  for (const { docId, doc } of docs) {
    const update = Y.encodeStateAsUpdate(doc);
    if (update.length <= EMPTY_UPDATE_BYTES) continue;
    lines.push(encodeLine(docId, update));
    documents += 1;
  }

  const text = `${lines.join("\n")}\n`;
  return { text, docs: documents, records: parseLog(text).records.length };
}
