import {
  hasLogRecords,
  logFileName,
  movedLogCandidates,
  type LogCandidate,
} from "./LogLocation";

export interface LogVaultFile {
  path: string;
  /** File name including `.md`, as Obsidian's `TFile.name` provides it. */
  name: string;
}

/** The part of Obsidian's vault the moved-log lookup needs. */
export interface LogVault {
  listMarkdownFiles(): readonly LogVaultFile[];
  /** Resolves null when the file cannot be read. */
  read(path: string): Promise<string | null>;
}

export interface MovedLogResult {
  /** The one moved log to adopt, or null. */
  path: string | null;
  /** More than one plausible log exists; creating another would split them. */
  ambiguous: boolean;
}

/**
 * Decide whether a missing configured log was moved elsewhere in the vault.
 * Only same-named Markdown files that start with the transport header qualify.
 * A single match is adopted; several matches are reported as ambiguous so the
 * caller can ask instead of creating a third log.
 */
export async function findMovedLog(
  configuredPath: string,
  vault: LogVault,
): Promise<MovedLogResult> {
  const name = logFileName(configuredPath).toLowerCase();
  if (name.length === 0) return { path: null, ambiguous: false };

  // Filtering by name before reading is only an optimization: unrelated notes
  // must not be read just to reject them. `movedLogCandidates` remains the
  // authority on which files qualify.
  const files = vault
    .listMarkdownFiles()
    .filter(
      (file) =>
        file.path !== configuredPath && file.name.toLowerCase() === name,
    );
  if (files.length === 0) return { path: null, ambiguous: false };

  const candidates: LogCandidate[] = [];
  for (const file of files) {
    let text: string | null = null;
    try {
      text = await vault.read(file.path);
    } catch {
      // An unreadable candidate simply cannot be adopted.
      text = null;
    }
    candidates.push({ path: file.path, text });
  }

  const matches = movedLogCandidates(configuredPath, candidates);
  const textByPath = new Map(
    candidates.map((candidate) => [candidate.path, candidate.text]),
  );
  // A header-only file is a fresh log, not drawing history. When one moved
  // candidate has records and the others only have headers, the record-bearing
  // one is the log to keep; refusing all of them would strand the history.
  const withRecords = matches.filter((path) =>
    hasLogRecords(textByPath.get(path) ?? null),
  );
  if (withRecords.length === 1) {
    return { path: withRecords[0] ?? null, ambiguous: false };
  }
  if (withRecords.length > 1) {
    return { path: null, ambiguous: true };
  }
  if (matches.length === 1) {
    return { path: matches[0] ?? null, ambiguous: false };
  }
  return { path: null, ambiguous: matches.length > 1 };
}
