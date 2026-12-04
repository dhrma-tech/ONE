// GitHub side of the sync hub: read every repo of the owner (stats + .one/project.json) and plan the writes.
// With GITHUB_TOKEN: one GraphQL request. Without: public REST (repo list, raw manifests, commit counts
// for repos pushed in the last 30 days only), so the sync still works on a fresh deploy.
import { createHash } from "node:crypto";
import { canonical, manifestToProject, parseManifest } from "../../src/domain/manifest.js";
import { BOARD_STATUS, repoFullName } from "../../src/domain/projectOwner.js";

export interface RepoInfo {
  full_name: string; // owner/name
  url: string;
  private: boolean;
  fork: boolean;
  archived: boolean;
  stars: number;
  pushed_at: string | null;
  description: string | null;
  homepage: string | null;
  language: string | null;
  commits_7d: number;
  commits_30d: number;
  manifest: string | null; // raw .one/project.json text
}

type Fetch = typeof fetch;
const DAY = 86_400_000;
const UA = "ONE-sync/1.0 (github.com/dhrma-tech/ONE)";

// ---------------- GraphQL (token) ----------------
const QUERY = `query($login: String!, $cursor: String, $s7: GitTimestamp!, $s30: GitTimestamp!) {
  user(login: $login) {
    repositories(first: 100, after: $cursor, ownerAffiliations: [OWNER], orderBy: {field: PUSHED_AT, direction: DESC}) {
      pageInfo { hasNextPage endCursor }
      nodes {
        nameWithOwner url isPrivate isFork isArchived stargazerCount pushedAt description homepageUrl
        primaryLanguage { name }
        manifest: object(expression: "HEAD:.one/project.json") { ... on Blob { text } }
        defaultBranchRef { target { ... on Commit {
          h7: history(since: $s7) { totalCount }
          h30: history(since: $s30) { totalCount }
        } } }
      }
    }
  }
}`;

interface GqlNode {
  nameWithOwner: string;
  url: string;
  isPrivate: boolean;
  isFork: boolean;
  isArchived: boolean;
  stargazerCount: number;
  pushedAt: string | null;
  description: string | null;
  homepageUrl: string | null;
  primaryLanguage: { name: string } | null;
  manifest: { text?: string } | null;
  defaultBranchRef: { target: { h7?: { totalCount: number }; h30?: { totalCount: number } } } | null;
}

export function mapGraphqlNode(n: GqlNode): RepoInfo {
  const t = n.defaultBranchRef?.target;
  return {
    full_name: n.nameWithOwner,
    url: n.url,
    private: n.isPrivate,
    fork: n.isFork,
    archived: n.isArchived,
    stars: n.stargazerCount,
    pushed_at: n.pushedAt,
    description: n.description || null,
    homepage: n.homepageUrl || null,
    language: n.primaryLanguage?.name ?? null,
    commits_7d: t?.h7?.totalCount ?? 0,
    commits_30d: t?.h30?.totalCount ?? 0,
    manifest: n.manifest?.text ?? null,
  };
}

export async function fetchReposGraphql(
  login: string,
  token: string,
  now: Date,
  f: Fetch = fetch,
): Promise<RepoInfo[]> {
  const out: RepoInfo[] = [];
  let cursor: string | null = null;
  for (let page = 0; page < 5; page++) {
    const r = await f("https://api.github.com/graphql", {
      method: "POST",
      headers: { authorization: `Bearer ${token}`, "user-agent": UA, "content-type": "application/json" },
      body: JSON.stringify({
        query: QUERY,
        variables: {
          login,
          cursor,
          s7: new Date(now.getTime() - 7 * DAY).toISOString(),
          s30: new Date(now.getTime() - 30 * DAY).toISOString(),
        },
      }),
      signal: AbortSignal.timeout(20_000),
    });
    if (!r.ok) throw new Error(`github_graphql_${r.status}`);
    const j = (await r.json()) as {
      data?: { user?: { repositories: { pageInfo: { hasNextPage: boolean; endCursor: string }; nodes: GqlNode[] } } };
      errors?: { message: string }[];
    };
    const repos = j.data?.user?.repositories;
    if (!repos) throw new Error(j.errors?.[0]?.message ?? "github_user_not_found");
    out.push(...repos.nodes.map(mapGraphqlNode));
    if (!repos.pageInfo.hasNextPage) break;
    cursor = repos.pageInfo.endCursor;
  }
  return out;
}

// ---------------- REST (no token, public repos only) ----------------
/** Count from a per_page=1 list: the "last" page number in the Link header, else the body length. */
export function countFromLink(link: string | null, bodyLength: number): number {
  const m = link?.match(/[?&]page=(\d+)>;\s*rel="last"/);
  return m ? Number(m[1]) : bodyLength;
}

interface RestRepo {
  full_name: string;
  html_url: string;
  private: boolean;
  fork: boolean;
  archived: boolean;
  stargazers_count: number;
  pushed_at: string | null;
  description: string | null;
  homepage: string | null;
  language: string | null;
}

export async function fetchReposRest(login: string, now: Date, f: Fetch = fetch): Promise<RepoInfo[]> {
  const h = { "user-agent": UA, accept: "application/vnd.github+json" };
  const r = await f(
    `https://api.github.com/users/${encodeURIComponent(login)}/repos?per_page=100&type=owner&sort=pushed`,
    {
      headers: h,
      signal: AbortSignal.timeout(10_000),
    },
  );
  if (!r.ok) throw new Error(`github_rest_${r.status}`);
  const list = (await r.json()) as RestRepo[];
  const s7 = new Date(now.getTime() - 7 * DAY).toISOString();
  const s30 = new Date(now.getTime() - 30 * DAY).toISOString();
  const count = async (full: string, since: string) => {
    const c = await f(`https://api.github.com/repos/${full}/commits?since=${since}&per_page=1`, {
      headers: h,
      signal: AbortSignal.timeout(10_000),
    });
    if (c.status === 409) return 0; // empty repository
    if (!c.ok) throw new Error(`github_rest_commits_${c.status}`);
    return countFromLink(c.headers.get("link"), ((await c.json()) as unknown[]).length);
  };
  const one = async (x: RestRepo): Promise<RepoInfo> => {
    const recent = !!x.pushed_at && x.pushed_at >= s30 && !x.fork;
    const [manifest, c30, c7] = await Promise.all([
      x.fork
        ? Promise.resolve(null)
        : f(`https://raw.githubusercontent.com/${x.full_name}/HEAD/.one/project.json`, {
            headers: { "user-agent": UA },
            signal: AbortSignal.timeout(10_000),
          }).then((m) => (m.ok ? m.text() : null)),
      recent ? count(x.full_name, s30) : Promise.resolve(0),
      recent && x.pushed_at! >= s7 ? count(x.full_name, s7) : Promise.resolve(0),
    ]);
    return {
      full_name: x.full_name,
      url: x.html_url,
      private: x.private,
      fork: x.fork,
      archived: x.archived,
      stars: x.stargazers_count,
      pushed_at: x.pushed_at,
      description: x.description || null,
      homepage: x.homepage || null,
      language: x.language,
      commits_7d: c7,
      commits_30d: c30,
      manifest,
    };
  };
  const out: RepoInfo[] = [];
  for (let i = 0; i < list.length; i += 6) out.push(...(await Promise.all(list.slice(i, i + 6).map(one))));
  return out;
}

// ---------------- plan (pure) ----------------
type Row = Record<string, unknown> & { id: string };
export interface SyncError {
  repo?: string;
  step: string;
  message: string;
}
export interface SyncPlan {
  reposSeen: number;
  manifestsFound: number;
  projectInserts: Record<string, unknown>[];
  projectPatches: { id: string; values: Record<string, unknown> }[];
  statInserts: Record<string, unknown>[];
  statPatches: { id: string; values: Record<string, unknown> }[];
  errors: SyncError[];
}

const norm = (v: unknown): unknown => {
  if (v === undefined || v === "") return null;
  if (typeof v === "string" && /^\d{4}-\d{2}-\d{2}T/.test(v)) return new Date(v).toISOString();
  return v;
};
const same = (a: unknown, b: unknown) => JSON.stringify(norm(a)) === JSON.stringify(norm(b));
function diff(existing: Record<string, unknown>, want: Record<string, unknown>): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(want)) if (!same(existing[k], v)) out[k] = v;
  return out;
}

export const manifestHash = (text: unknown) => createHash("sha256").update(canonical(text)).digest("hex");

export function planSync(
  repos: RepoInfo[],
  existing: { projects: Row[]; stats: Row[] },
  now: string,
  newId: () => string,
): SyncPlan {
  const plan: SyncPlan = {
    reposSeen: 0,
    manifestsFound: 0,
    projectInserts: [],
    projectPatches: [],
    statInserts: [],
    statPatches: [],
    errors: [],
  };
  const live = existing.projects.filter((p) => !p.deleted_at);
  let maxOrder = Math.max(0, ...live.map((p) => Number(p.order_no) || 0));
  const seenSlugs = new Map<string, string>();

  for (const r of repos.filter((x) => !x.fork)) {
    plan.reposSeen++;
    // stats
    const want = {
      repo: r.full_name,
      stars: r.stars,
      last_push: r.pushed_at,
      commits_7d: r.commits_7d,
      commits_30d: r.commits_30d,
      is_private: r.private,
      archived: r.archived,
      description: r.description,
      homepage: r.homepage,
      primary_language: r.language,
      is_public: !r.private,
    };
    const st = existing.stats.find((s) => String(s.repo).toLowerCase() === r.full_name.toLowerCase());
    if (!st) plan.statInserts.push({ id: newId(), ...want });
    else {
      const d = diff(st, want);
      if (st.deleted_at) d.deleted_at = null;
      if (Object.keys(d).length) plan.statPatches.push({ id: st.id, values: d });
    }

    // manifest → project
    if (r.manifest === null) continue;
    plan.manifestsFound++;
    const parsed = parseManifest(r.manifest);
    if (!parsed.ok) {
      plan.errors.push({ repo: r.full_name, step: "manifest", message: parsed.error });
      continue;
    }
    const m = parsed.manifest;
    if (seenSlugs.has(m.slug)) {
      plan.errors.push({
        repo: r.full_name,
        step: "manifest",
        message: `slug "${m.slug}" is already used by ${seenSlugs.get(m.slug)}`,
      });
      continue;
    }
    seenSlugs.set(m.slug, r.full_name);
    const fields = {
      ...manifestToProject(m),
      repo: r.url,
      source: "manifest",
      manifest_hash: manifestHash(m),
    };
    const repoKey = r.full_name.toLowerCase();
    const match =
      live.find((p) => p.slug === m.slug) ??
      live.find((p) => repoFullName(p.repo as string)?.toLowerCase() === repoKey) ??
      live.find((p) => !p.slug && String(p.name).toLowerCase() === m.name.toLowerCase());
    if (match) {
      const d = diff(match, fields);
      if (Object.keys(d).length) plan.projectPatches.push({ id: match.id, values: { ...d, github_synced_at: now } });
    } else {
      plan.projectInserts.push({
        id: newId(),
        ...fields,
        status: BOARD_STATUS[m.status] ?? "idea",
        progress: m.status === "Shipped" ? 100 : 0,
        is_public: !r.private,
        order_no: ++maxOrder,
        github_synced_at: now,
      });
    }
  }
  return plan;
}

export const planWrites = (p: SyncPlan) =>
  p.projectInserts.length + p.projectPatches.length + p.statInserts.length + p.statPatches.length;
