import * as Y from "yjs";
import {
  LOG_HEADER,
  encodeLine,
  encodeUpdate,
  type LogRecord,
} from "./RelayLogCodec";

export interface CompactableDoc {
  /** Vault path encoded into the log line. */
  docId: string;
  doc: Y.Doc;
}

export interface CompactedLog {
  text: string;
  /** Number of documents that contributed a full-state line. */
  docs: number;
  /** Records in `text`, already parsed so callers need not walk it again. */
  records: LogRecord[];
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
  const records: LogRecord[] = [];

  for (const { docId, doc } of docs) {
    const update = Y.encodeStateAsUpdate(doc);
    if (update.length <= EMPTY_UPDATE_BYTES) continue;
    lines.push(encodeLine(docId, update));
    records.push({ docId, update, key: encodeUpdate(update) });
  }

  const text = `${lines.join("\n")}\n`;
  return { text, docs: records.length, records };
}
