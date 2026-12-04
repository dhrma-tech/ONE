// Public, read-only data for the portfolio and the GitHub profile README (Phase 19).
// Explicit column whitelists (never select=*): no notes, board status, order, source, hash, lock-in date,
// timezone, photo, tagline or target title. Only rows with is_public = true. CORS: PORTFOLIO_ORIGIN, GET only.
import { env, json, type ApiResponse, type Handler } from "../http.js";
import { supabaseConfigured } from "../auth.js";
import { select } from "../supabaseAdmin.js";
import { corsFor } from "./publicStats.js";
import { repoFullName } from "../../src/domain/projectOwner.js";

type Row = Record<string, unknown>;

export const PROFILE_FIELDS = [
  "name",
  "handle",
  "legal_name",
  "role",
  "headline",
  "positioning",
  "location",
  "availability",
  "public_email",
  "socials",
  "site_url",
  "now_building",
  "skills",
  "updated_at",
] as const;
export const EXPERIENCE_FIELDS = ["id", "org", "title", "start_date", "end_date", "bullets"] as const;
export const EDUCATION_FIELDS = ["id", "school", "degree", "start_date", "end_date", "detail"] as const;
export const CERT_FIELDS = ["id", "name", "issuer", "issued_on", "credential_id", "url"] as const;
export const PROJECT_FIELDS = [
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
  "progress",
  "repo",
  "updated_at",
] as const;
export const STATS_FIELDS = ["repo", "stars", "last_push", "commits_7d", "commits_30d"] as const;

const CACHE = "public, s-maxage=300, stale-while-revalidate=86400";
const pick = (r: Row, keys: readonly string[]) => Object.fromEntries(keys.map((k) => [k, r[k] ?? null]));
const latest = (rows: Row[]) =>
  rows.reduce<string | null>((m, r) => {
    const u = typeof r.updated_at === "string" ? r.updated_at : null;
    return u && (!m || u > m) ? u : m;
  }, null);

async function serve(origin: string | undefined, load: (uid: string) => Promise<Row>): Promise<ApiResponse> {
  const headers = { ...corsFor(origin), "cache-control": CACHE };
  const uid = env("ONE_OWNER_USER_ID");
  if (!supabaseConfigured() || !uid) return json({ v: 1, updated_at: null, configured: false }, 200, headers);
  try {
    return json({ v: 1, ...(await load(uid)) }, 200, headers);
  } catch {
    return json({ v: 1, updated_at: null, error: "unavailable" }, 503, {
      ...corsFor(origin),
      "cache-control": "public, s-maxage=60",
    });
  }
}

const live = (uid: string, cols: readonly string[], extra = "") =>
  `user_id=eq.${uid}&deleted_at=is.null&is_public=is.true${extra}&select=${cols.join(",")}`;

export const publicProfile: Handler = async (req) =>
  serve(req.headers.origin, async (uid) => {
    const [profile, experience, education, certifications] = await Promise.all([
      select<Row>("profile", `${live(uid, PROFILE_FIELDS)}&limit=1`),
      select<Row>("experience", live(uid, [...EXPERIENCE_FIELDS, "updated_at"], "&order=order_no.asc,start_date.desc")),
      select<Row>("education", live(uid, [...EDUCATION_FIELDS, "updated_at"], "&order=order_no.asc")),
      select<Row>("certifications", live(uid, [...CERT_FIELDS, "updated_at"], "&order=order_no.asc")),
    ]);
    const p = profile[0];
    return {
      updated_at: latest([...profile, ...experience, ...education, ...certifications]),
      profile: p
        ? pick(
            p,
            PROFILE_FIELDS.filter((k) => k !== "updated_at"),
          )
        : null,
      experience: experience.map((r) => pick(r, EXPERIENCE_FIELDS)),
      education: education.map((r) => pick(r, EDUCATION_FIELDS)),
      certifications: certifications.map((r) => pick(r, CERT_FIELDS)),
    };
  });

export const publicProjects: Handler = async (req) =>
  serve(req.headers.origin, async (uid) => {
    const [projects, stats] = await Promise.all([
      select<Row>(
        "projects",
        live(uid, PROJECT_FIELDS, "&slug=not.is.null&order=featured_order.asc.nullslast,name.asc"),
      ),
      select<Row>("repo_stats", live(uid, [...STATS_FIELDS, "updated_at"])),
    ]);
    const byRepo = new Map(stats.map((s) => [String(s.repo).toLowerCase(), s]));
    return {
      updated_at: latest([...projects, ...stats]),
      projects: projects.map((p) => {
        const full = repoFullName(p.repo as string);
        const st = full ? byRepo.get(full.toLowerCase()) : undefined;
        return {
          ...pick(
            p,
            PROJECT_FIELDS.filter((k) => k !== "updated_at" && k !== "repo"),
          ),
          // Repo link only when the repo itself is public (its stats row is public).
          repo: st ? p.repo : null,
          stats: st ? { stars: st.stars, last_push: st.last_push, commits_30d: st.commits_30d } : null,
        };
      }),
    };
  });

export const publicOptions: Handler = async (req) => ({
  status: 204,
  headers: { ...corsFor(req.headers.origin), "access-control-max-age": "86400" },
});
