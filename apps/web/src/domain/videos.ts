// Videos from any platform. YouTube plays inside ONE (nocookie embed, no suggestions);
// every other platform (X, Instagram, Vimeo, ...) is saved as a link and opens on its own site,
// because their embeds load third-party scripts and feeds (CSP and the no-distraction rule).
import { youtubeId } from "./thumbs.js";

export type VideoPlatform = "youtube" | "x" | "instagram" | "vimeo" | "tiktok" | "linkedin" | "facebook" | "other";

const LABEL: Record<VideoPlatform, string> = {
  youtube: "YouTube",
  x: "X",
  instagram: "Instagram",
  vimeo: "Vimeo",
  tiktok: "TikTok",
  linkedin: "LinkedIn",
  facebook: "Facebook",
  other: "Web",
};

export const platformLabel = (p: string | null | undefined): string =>
  LABEL[(p ?? "other") as VideoPlatform] ?? LABEL.other;

/** A clean http(s) URL, or null. */
export function httpUrl(input: string): string | null {
  const s = input.trim();
  try {
    const u = new URL(s);
    return u.protocol === "https:" || u.protocol === "http:" ? u.toString() : null;
  } catch {
    return null;
  }
}

export function videoPlatform(input: string): VideoPlatform {
  if (youtubeId(input)) return "youtube";
  let host = "";
  try {
    host = new URL(input.trim()).hostname.replace(/^(www|m|mobile)\./, "");
  } catch {
    return "other";
  }
  if (host === "x.com" || host === "twitter.com" || host === "fxtwitter.com") return "x";
  if (host.endsWith("instagram.com")) return "instagram";
  if (host.endsWith("vimeo.com")) return "vimeo";
  if (host.endsWith("tiktok.com")) return "tiktok";
  if (host.endsWith("linkedin.com")) return "linkedin";
  if (host.endsWith("facebook.com") || host === "fb.watch") return "facebook";
  return "other";
}

/** What a video row needs to point somewhere: a YouTube id, or a URL for any other platform. */
export interface VideoRef {
  youtube_id?: string | null;
  url?: string | null;
  platform?: string | null;
}

/**
 * Make youtube_id / url / platform consistent from whatever was given
 * (a YouTube URL in url, a full URL in youtube_id, any other link). Null when there is no usable link.
 */
export function normalizeVideoRef(
  v: VideoRef,
): { youtube_id: string | null; url: string | null; platform: string } | null {
  const raw = [v.youtube_id, v.url].filter((x): x is string => typeof x === "string" && !!x.trim());
  for (const r of raw) {
    const id = youtubeId(r);
    if (id) return { youtube_id: id, url: null, platform: "youtube" };
  }
  for (const r of raw) {
    const u = httpUrl(r);
    if (u) return { youtube_id: null, url: u, platform: videoPlatform(u) };
  }
  return null;
}

/** Where the video lives on the web. */
export function videoHref(v: VideoRef): string {
  if (v.youtube_id) return `https://www.youtube.com/watch?v=${encodeURIComponent(v.youtube_id)}`;
  return v.url ?? "";
}

/** Plays inside ONE (YouTube) or opens on its own site. */
export const playsInOne = (v: VideoRef): boolean => !!v.youtube_id;
