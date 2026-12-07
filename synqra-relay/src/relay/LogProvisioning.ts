import {
  Notice,
  TFile,
  TFolder,
  normalizePath,
  type TAbstractFile,
} from "obsidian";
import type { Logger } from "../utils/Logger";
import { logFileName } from "./LogLocation";
import { findMovedLog, type LogVault, type MovedLogResult } from "./LogLookup";
import { LOG_HEADER } from "./RelayLogCodec";
import {
  classifyLogText,
  resolveLogFile,
  type LogFileKind,
} from "./LogResolution";

/**
 * The vault operations provisioning performs. Obsidian's `Vault` satisfies it
 * as-is; the tests provide the fake vault from `tests/harness/fakeObsidian.ts`.
 */
export interface LogProvisioningVault {
  getAbstractFileByPath(path: string): TAbstractFile | null;
  cachedRead(file: TFile): Promise<string>;
  create(path: string, data: string): Promise<TFile>;
  createFolder(path: string): Promise<unknown>;
  getMarkdownFiles(): TFile[];
}

export interface TransportLogProvisioning {
  /** The configured Transport log file, before normalization. */
  configuredPath: string;
  vault: LogProvisioningVault;
  logger: Pick<Logger, "warn" | "error">;
  /** Persist a path change after a moved log is adopted. */
  persistPath(path: string): Promise<void>;
}

const NO_MOVED_LOG: MovedLogResult = Object.freeze({
  path: null,
  ambiguous: false,
});

/**
 * Resolve the transport log for this session: use an existing log, adopt the
 * one the user moved, refuse a file that is not ours, or create a fresh log.
 * Every refusal explains itself in a notice so the setting can be corrected
 * instead of the plugin appending to, or overwriting, somebody else's note.
 */
export async function ensureTransportLog(
  input: TransportLogProvisioning,
): Promise<TFile | null> {
  const { vault, logger } = input;
  const path = normalizePath(input.configuredPath);
  const existing = vault.getAbstractFileByPath(path);
  if (existing instanceof TFolder) {
    new Notice(`Synqra Relay: "${path}" is a folder, not a file.`);
    return null;
  }

  const file = existing instanceof TFile ? existing : null;
  const kind = file ? await classifyLogFile(input, file) : null;
  // A valid log is already the answer. Otherwise look for a moved copy: it
  // may replace a stale header-only file left at the old path, and must be
  // preferred over appending to a mistyped note.
  const moved =
    kind === "log" || kind === "unreadable"
      ? NO_MOVED_LOG
      : await findMovedLog(path, movedLogVault(vault));
  const resolution = resolveLogFile(path, kind, moved);

  if (resolution.action === "use") return file;

  if (resolution.action === "adopt") {
    const adopted = await adoptMovedLog(input, resolution.path);
    if (adopted) return adopted;
    // The candidate disappeared between reading it and opening it. A valid
    // or empty configured file is still safe; a foreign one is not.
    if (file && (kind === "log" || kind === "empty")) return file;
    if (file) {
      new Notice(
        `Synqra Relay: could not open the moved log "${resolution.path}".`,
        8000,
      );
      return null;
    }
    // No configured file: fall through and create one at the configured path.
  }

  if (resolution.action === "refuse") {
    if (resolution.reason === "ambiguous") {
      new Notice(
        `Synqra Relay: several files are named "${logFileName(path)}". Set Transport log file to the one to use; no new log was created.`,
        10000,
      );
    } else if (resolution.reason === "unreadable") {
      new Notice(
        `Synqra Relay: could not read "${path}". Check its permissions or set another Transport log file.`,
        10000,
      );
    } else {
      new Notice(
        `Synqra Relay: "${path}" is not a Synqra Relay log. Set Transport log file to a new Markdown file.`,
        10000,
      );
    }
    return null;
  }

  const slash = path.lastIndexOf("/");
  if (slash > 0) {
    try {
      await ensureFolder(vault, path.slice(0, slash));
    } catch (error) {
      logger.error("creating the transport log folder failed", error);
      new Notice(`Synqra Relay: could not create the folder for "${path}".`);
      return null;
    }
  }

  try {
    return await vault.create(path, `${LOG_HEADER}\n`);
  } catch (error) {
    logger.error("creating the transport log failed", error);
    new Notice(`Synqra Relay: could not create "${path}".`);
    return null;
  }
}

async function classifyLogFile(
  input: TransportLogProvisioning,
  file: TFile,
): Promise<LogFileKind> {
  try {
    return classifyLogText(await input.vault.cachedRead(file));
  } catch (error) {
    input.logger.warn("reading the transport log failed", error);
    return "unreadable";
  }
}

/** The vault adapter the vault-independent moved-log lookup expects. */
function movedLogVault(vault: LogProvisioningVault): LogVault {
  return {
    listMarkdownFiles: () => vault.getMarkdownFiles(),
    read: async (filePath: string) => {
      const file = vault.getAbstractFileByPath(filePath);
      if (!(file instanceof TFile)) return null;
      return await vault.cachedRead(file);
    },
  };
}

/** Switch the setting to a moved log and explain why. */
async function adoptMovedLog(
  input: TransportLogProvisioning,
  foundPath: string,
): Promise<TFile | null> {
  const adopted = input.vault.getAbstractFileByPath(foundPath);
  if (!(adopted instanceof TFile)) return null;

  await input.persistPath(adopted.path);
  new Notice(
    `Synqra Relay: found the transport log at "${adopted.path}" after it moved; using it. Keep it inside a folder Relay shares.`,
    8000,
  );
  return adopted;
}

async function ensureFolder(
  vault: LogProvisioningVault,
  path: string,
): Promise<void> {
  let current = "";
  for (const part of path.split("/")) {
    if (part.length === 0) continue;
    current = current.length > 0 ? `${current}/${part}` : part;
    const existing = vault.getAbstractFileByPath(current);
    if (existing instanceof TFolder) continue;
    if (existing) {
      throw new Error(`"${current}" exists and is not a folder`);
    }
    try {
      await vault.createFolder(current);
    } catch (error) {
      const created = vault.getAbstractFileByPath(current);
      if (!(created instanceof TFolder)) throw error;
    }
  }
}
