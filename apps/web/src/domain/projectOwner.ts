// Who owns which project field (Phase 19). One function, used by the Build board, the connector and the sync.
// - Manifest (.one/project.json in the repo): public facts, once source = 'manifest'.
// - GitHub sync: repo link, manifest hash, github_synced_at, source.
// - ONE: status, progress, notes, order_no, is_public.

export const MANIFEST_FIELDS = [
  "slug",
  "name",
  "one_liner",
  "description",
  "stack",
  "category",
  "public_status",
  "live_url",
  "screenshot_url",
  "featured",
  "featured_order",
  "dates",
  "facts",
] as const;
export const SYNC_FIELDS = ["manifest_hash", "github_synced_at", "source"] as const;
export const ONE_FIELDS = ["status", "progress", "notes", "order_no", "is_public"] as const;

export const CATEGORY_OPTIONS = ["AI", "Web", "Hardware", "Tool", "Other"] as const;
export const PUBLIC_STATUS_OPTIONS = ["In progress", "Shipped", "Archived"] as const;

/** Public status → board column, for rows created by the seed or the sync. */
export const BOARD_STATUS: Record<string, string> = {
  Shipped: "shipped",
  "In progress": "building",
  Archived: "paused",
};

interface ProjectLike {
  source?: string | null;
  repo?: string | null;
}

/** Fields nobody may edit by hand on this row (UI read-only, connector error). */
export function lockedFields(row: ProjectLike): string[] {
  return row.source === "manifest" ? [...MANIFEST_FIELDS, ...SYNC_FIELDS, "repo"] : [...SYNC_FIELDS];
}

const same = (a: unknown, b: unknown) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);

/** Locked fields a patch would actually change (unchanged values are fine, e.g. a full-row save). */
export function blockedChanges(row: ProjectLike & Record<string, unknown>, patch: Record<string, unknown>): string[] {
  const locked = new Set(lockedFields(row));
  return Object.keys(patch).filter((k) => locked.has(k) && !same(row[k], patch[k]));
}

/** "https://github.com/dhrma-tech/ONE" → "dhrma-tech/ONE"; anything else → null. */
export function repoFullName(url: string | null | undefined): string | null {
  const m = (url ?? "").trim().match(/^https?:\/\/(?:www\.)?github\.com\/([\w.-]+)\/([\w.-]+?)(?:\.git)?\/?$/i);
  return m ? `${m[1]}/${m[2]}` : null;
}

/** Link to the manifest file, for "Edit in repo". */
export function manifestEditUrl(repo: string | null | undefined): string | null {
  const full = repoFullName(repo);
  return full ? `https://github.com/${full}/blob/HEAD/.one/project.json` : null;
}
