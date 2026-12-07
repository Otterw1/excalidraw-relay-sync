/**
 * The part of the log-path field that should filter folders.
 *
 * The field normally holds a complete `.md` path, so using the whole value
 * would filter out every folder. With a complete path, match the parent
 * directory instead; with a partial folder name, match that name.
 */
export function folderQuery(value: string): string {
  const normalized = value.trim().replaceAll("\\", "/");
  if (normalized.toLowerCase().endsWith(".md")) {
    const slash = normalized.lastIndexOf("/");
    return slash >= 0 ? normalized.slice(0, slash) : "";
  }
  return normalized.replace(/\/+$/, "");
}
