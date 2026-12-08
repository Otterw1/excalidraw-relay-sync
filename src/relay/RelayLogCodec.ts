/**
 * Wire format of the Relay transport log.
 *
 * Every line is a self-delimiting HTML comment:
 *
 *   <!--synqra-relay:<docId base64url>:u:<Yjs update base64>-->
 *
 * Yjs updates are commutative and idempotent, so every record can be applied
 * in log order. `planReplay` keeps every record for a document; nothing is
 * skipped or compacted.
 *
 * The log rides in a Markdown file that Relay syncs as one Y.Text. Nothing
 * outside this file is touched.
 */

export interface LogRecord {
  docId: string;
  update: Uint8Array;
  /** Base64 payload, used as a deduplication key. */
  key: string;
}

export const LOG_HEADER =
  "<!-- synqra-relay transport v1 - do not edit; Yjs updates follow -->";

/**
 * Reserved document id for the compaction protocol's own state.
 *
 * A NUL byte cannot occur in an Obsidian vault path, so this document can
 * never collide with a drawing. It travels as an ordinary record, which keeps
 * the line grammar unchanged and lets old clients snapshot it without knowing
 * what it means. Nothing reads or writes this document yet: it is reserved for
 * the protocol's later phases.
 */
export const CONTROL_DOC_ID = "\u0000synqra-relay/control";

export function isControlDoc(docId: string): boolean {
  return docId === CONTROL_DOC_ID;
}

const LINE_RE = /^<!--synqra-relay:([A-Za-z0-9_-]+):u:([A-Za-z0-9+/=]+)-->$/;

function bytesToBase64(bytes: Uint8Array): string {
  let binary = "";
  const chunkSize = 0x8000;
  for (let index = 0; index < bytes.length; index += chunkSize) {
    const chunk = bytes.subarray(
      index,
      Math.min(index + chunkSize, bytes.length),
    );
    binary += String.fromCharCode(...chunk);
  }
  return btoa(binary);
}

function base64ToBytes(value: string): Uint8Array | null {
  try {
    const binary = atob(value);
    return Uint8Array.from(binary, (char) => char.charCodeAt(0));
  } catch {
    return null;
  }
}

/**
 * Document IDs are vault paths. Base64url keeps spaces, umlauts and `:` out of
 * the line grammar while still being decodable without a dependency.
 */
export function encodeDocId(docId: string): string {
  const bytes = new TextEncoder().encode(docId);
  return bytesToBase64(bytes)
    .replaceAll("+", "-")
    .replaceAll("/", "_")
    .replace(/=+$/, "");
}

export function decodeDocId(value: string): string | null {
  const base64 = value.replaceAll("-", "+").replaceAll("_", "/");
  const padded = base64 + "=".repeat((4 - (base64.length % 4)) % 4);
  const bytes = base64ToBytes(padded);
  if (!bytes) return null;
  try {
    return new TextDecoder().decode(bytes);
  } catch {
    return null;
  }
}

export function encodeUpdate(update: Uint8Array): string {
  return bytesToBase64(update);
}

export function encodeLine(docId: string, update: Uint8Array): string {
  return `<!--synqra-relay:${encodeDocId(docId)}:u:${encodeUpdate(update)}-->`;
}

export interface ParsedLog {
  records: LogRecord[];
  /** Non-empty lines that are neither the header nor a valid record. */
  skipped: number;
}

export function parseLog(text: string): ParsedLog {
  const records: LogRecord[] = [];
  let skipped = 0;

  for (const rawLine of text.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (line.length === 0 || line === LOG_HEADER) continue;

    const match = LINE_RE.exec(line);
    if (!match) {
      skipped += 1;
      continue;
    }

    const docId = decodeDocId(match[1] ?? "");
    const payload = match[2] ?? "";
    const update = base64ToBytes(payload);
    if (!docId || !update || update.length === 0) {
      skipped += 1;
      continue;
    }

    records.push({ docId, update, key: payload });
  }

  return { records, skipped };
}

/**
 * Group every record by document, preserving log order. Replaying all records
 * is safe because Yjs applies duplicate and older updates idempotently.
 */
export function planReplay(
  records: readonly LogRecord[],
): Map<string, LogRecord[]> {
  const plan = new Map<string, LogRecord[]>();
  for (const record of records) {
    const list = plan.get(record.docId);
    if (list) {
      list.push(record);
    } else {
      plan.set(record.docId, [record]);
    }
  }
  return plan;
}
