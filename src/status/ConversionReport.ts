/**
 * Notice text for auto-decompress results, kept pure.
 *
 * The all-open-drawings policy can produce several conversions at once, so the
 * rules are explicit:
 *
 * - The focused drawing gets its own detailed success notice.
 * - One background success gets its own notice; several are summarized.
 * - Only the focused failure is detailed. A single background failure is
 *   detailed too; several failures are summarized so a vault with many broken
 *   drawings cannot produce a notice burst.
 * - Every result is claimed at most once, even when two refreshes await the
 *   same in-flight conversion.
 */

import type {
  AutoDecompressRecordedReason,
  AutoDecompressResult,
} from "../excalidraw/AutoDecompress";

export interface ConversionNotice {
  text: string;
  durationMs: number;
}

const SUCCESS_MS = 8000;
const FAILURE_MS = 12000;
const DIRTY_CHECK_MS = 12000;

/** One notice for every path whose view cannot report unsaved changes. */
export function dirtyCheckUnavailableText(paths: readonly string[]): string {
  if (paths.length === 1) {
    return `Auto-decompress left "${paths[0] ?? ""}" untouched: its Excalidraw view does not report unsaved changes. See the diagnostics window.`;
  }
  return `Auto-decompress left ${paths.length} open drawings untouched because their Excalidraw views do not report unsaved changes. See the diagnostics window.`;
}

const REASON_LABELS: Record<AutoDecompressRecordedReason, string> = {
  "retry-limit": "retry limit reached",
  "compression-on": "Excalidraw compression is on",
  "file-missing": "file not found",
  dirty: "unsaved changes",
  "dirty-check-unavailable": "the view does not report unsaved changes",
  "changed-during-write": "file changed during the write",
  corrupted: "corrupted payload",
  "not-an-excalidraw-scene": "not an Excalidraw scene",
  "read-error": "read error",
  "write-error": "write error",
  "save-error": "Excalidraw could not save it",
  "save-skipped": "Excalidraw did not write the file",
  "save-did-not-decompress": "the file is still compressed after Excalidraw's save",
  "unexpected-error": "unexpected error",
};

/** The shared vocabulary for the diagnostics row. */
export function conversionReasonLabel(
  reason: AutoDecompressRecordedReason,
): string {
  return REASON_LABELS[reason];
}

/**
 * Claim the results that have not produced a notice yet.
 *
 * `convertAll` is sequential, so a workspace refresh can start while an earlier
 * batch is still converting. Both batches then await the same in-flight
 * promises and receive the same result objects. Claiming by identity makes the
 * notices independent of which batch finishes last, so a conversion cannot
 * happen without a notice.
 */
export function claimUnreportedResults(
  results: readonly AutoDecompressResult[],
  reported: WeakSet<AutoDecompressResult>,
): AutoDecompressResult[] {
  return results.filter((result) => {
    if (reported.has(result)) return false;
    reported.add(result);
    return true;
  });
}

export function conversionNotices(
  results: readonly AutoDecompressResult[],
  activePath: string | null,
  compression: boolean | null,
): ConversionNotice[] {
  const notices: ConversionNotice[] = [];

  const successes = results.filter(
    (result) => result.status === "decompressed" || result.status === "saved",
  );
  const active = successes.find((result) => result.path === activePath) ?? null;
  if (active) notices.push({ text: successNotice(active, compression), durationMs: SUCCESS_MS });

  const others = successes.filter((result) => result !== active);
  if (others.length === 1) {
    const only = others[0];
    if (only) notices.push({ text: successNotice(only, compression), durationMs: SUCCESS_MS });
  } else if (others.length > 1) {
    const elements = others.reduce(
      (total, result) => total + (result.elementCount ?? 0),
      0,
    );
    const label = activePath
      ? `${others.length} other open drawings`
      : `${others.length} open drawings`;
    notices.push({
      text: `${batchVerb(others)} ${label} to plain JSON for Relay (${elements} elements) so they can be merged as text. ${compressionTail(true, compression)}`,
      durationMs: SUCCESS_MS,
    });
  }

  const failures = results.filter((result) => result.status === "failed");
  const activeFailure = failures.find((result) => result.path === activePath) ?? null;
  if (activeFailure) {
    notices.push({ text: failureNotice(activeFailure), durationMs: FAILURE_MS });
  }
  const otherFailures = failures.filter((result) => result !== activeFailure);
  if (otherFailures.length === 1) {
    const only = otherFailures[0];
    if (only) notices.push({ text: failureNotice(only), durationMs: FAILURE_MS });
  } else if (otherFailures.length > 1) {
    const label = activeFailure
      ? `${otherFailures.length} other open drawings`
      : `${otherFailures.length} open drawings`;
    notices.push({
      text: `Could not decompress ${label}. Relay cannot merge them as text; see the developer console for details.`,
      durationMs: FAILURE_MS,
    });
  }

  return notices;
}

function successNotice(
  result: AutoDecompressResult,
  compression: boolean | null,
): string {
  const action =
    result.status === "saved"
      ? `Saved "${result.path}" through Excalidraw as plain JSON`
      : `Decompressed "${result.path}" for Relay`;
  return `${action} (${result.elementCount ?? 0} elements). ${compressionTail(false, compression)}`;
}

/** Batch wording that stays true when a batch mixes direct and view saves. */
function batchVerb(results: readonly AutoDecompressResult[]): string {
  if (results.every((result) => result.status === "saved")) return "Saved";
  if (results.every((result) => result.status === "decompressed")) return "Decompressed";
  return "Converted";
}

function compressionTail(plural: boolean, compression: boolean | null): string {
  if (compression === false) {
    return plural
      ? "Excalidraw now saves them uncompressed; Relay picks up the new file text when it next syncs the file."
      : "Excalidraw now saves it uncompressed; Relay picks up the new file text when it next syncs the file.";
  }
  const subject = plural ? "The files are" : "The file is";
  const object = plural ? "them" : "it";
  if (compression === true) {
    return `${subject} plain JSON, but Excalidraw's compression is still on; a save may compress ${object} again.`;
  }
  return `${subject} plain JSON, but Excalidraw's compression setting could not be read; a save may compress ${object} again.`;
}

export interface ConversionReporterDeps {
  notify(text: string, durationMs: number): void;
  /** Excalidraw's current compression value, read at report time. */
  compression(): boolean | null;
}

export interface ConversionReportOutcome {
  /**
   * Paths in this batch whose dirty state could not be read. Their generic
   * compression warning must be suppressed: it would tell the user to check
   * unsaved changes, which is exactly what the view cannot report.
   */
  dirtyCheckUnavailable: ReadonlySet<string>;
}

/**
 * Reports conversion results exactly once and explains an unreadable dirty
 * guard once per path and session.
 *
 * The once-only state lives here rather than in the plugin class, so two
 * overlapping refreshes and repeated dirty skips are testable with a fake
 * `notify`.
 */
export class ConversionReporter {
  private readonly deps: ConversionReporterDeps;
  private reported = new WeakSet<AutoDecompressResult>();
  private toldDirtyCheck = new Set<string>();

  constructor(deps: ConversionReporterDeps) {
    this.deps = deps;
  }

  report(
    results: readonly AutoDecompressResult[],
    activePath: string | null,
  ): ConversionReportOutcome {
    const fresh = claimUnreportedResults(results, this.reported);
    if (fresh.length > 0) {
      const compression = this.deps.compression();
      for (const notice of conversionNotices(fresh, activePath, compression)) {
        this.deps.notify(notice.text, notice.durationMs);
      }
    }

    const unavailable = new Set<string>();
    for (const result of results) {
      if (result.reason === "dirty-check-unavailable") unavailable.add(result.path);
    }
    const firstTime = [...unavailable].filter(
      (path) => !this.toldDirtyCheck.has(path),
    );
    if (firstTime.length > 0) {
      for (const path of firstTime) this.toldDirtyCheck.add(path);
      this.deps.notify(dirtyCheckUnavailableText(firstTime), DIRTY_CHECK_MS);
    }

    return { dirtyCheckUnavailable: unavailable };
  }

  /** Forget every claim and warning, e.g. when the feature is switched on again. */
  reset(): void {
    this.reported = new WeakSet<AutoDecompressResult>();
    this.toldDirtyCheck.clear();
  }
}

function failureNotice(result: AutoDecompressResult): string {
  const reason =
    result.reason === "corrupted"
      ? "the compressed scene is corrupted"
      : result.reason === "not-an-excalidraw-scene"
        ? "the data is not a valid Excalidraw scene"
        : result.reason === "read-error"
          ? "the file could not be read"
          : result.reason === "save-error"
            ? "Excalidraw could not save the open view"
            : result.reason === "save-did-not-decompress"
              ? "the file is still compressed after Excalidraw's save"
              : result.reason === "unexpected-error"
                ? "an unexpected error occurred (see the developer console)"
                : "the file could not be rewritten";
  return `Could not decompress "${result.path}": ${reason}. Relay cannot merge it as text.`;
}
