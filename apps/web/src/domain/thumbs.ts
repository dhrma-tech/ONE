// No clickbait thumbnails: use YouTube's auto-captured in-video frames under i.ytimg.com/vi/<id>/.
// Verified 2026-11-27: 1/2/3.jpg (120x90), mq1-3 (320x180), hq1-3 (480x360), sd1-3, maxres1-3 exist; missing → 404.

export type ThumbSize = "card" | "poster";

/**
 * A random in-video frame (1-3) for a video, picked once per video: a hash of its id, so each card
 * shows a different moment but the same card never flickers between renders or visits.
 */
export function pickFrame(id: string): number {
  let h = 2166136261;
  for (let i = 0; i < id.length; i++) h = Math.imul(h ^ id.charCodeAt(i), 16777619);
  return ((h >>> 0) % 3) + 1;
}

/**
 * Ordered candidates for a video: the chosen frame first, then the other frames. Both sizes start at
 * hq (480x360, letterboxed; the 16:9 crop removes the bars) so grid cards stay sharp, then fall back to mq.
 */
export function frameCandidates(id: string, frame = pickFrame(id), size: ThumbSize = "card"): string[] {
  const order = [frame, ...[2, 1, 3].filter((f) => f !== frame)];
  const prefixes = size === "card" ? ["hq", "mq"] : ["hq", "mq", ""];
  const base = `https://i.ytimg.com/vi/${encodeURIComponent(id)}/`;
  return prefixes.flatMap((p) => order.map((f) => `${base}${p}${f}.jpg`));
}

/** Extract an 11-char video id from any common YouTube URL (or a bare id). */
export function youtubeId(input: string): string | null {
  const s = input.trim();
  if (/^[\w-]{11}$/.test(s)) return s;
  try {
    const u = new URL(s);
    const host = u.hostname.replace(/^www\.|^m\./, "");
    if (host === "youtu.be") {
      const m = u.pathname.match(/^\/([\w-]{11})(?:\/|$)/);
      return m ? m[1] : null;
    }
    if (host.endsWith("youtube.com") || host.endsWith("youtube-nocookie.com")) {
      const v = u.searchParams.get("v");
      if (v && /^[\w-]{11}$/.test(v)) return v;
      const m = u.pathname.match(/\/(?:embed|shorts|live|v)\/([\w-]{11})/);
      if (m) return m[1];
    }
  } catch {
    /* not a URL */
  }
  return null;
}

export const fmtDuration = (s: number | null | undefined): string => {
  if (s === null || s === undefined || !Number.isFinite(s) || s <= 0) return "";
  const total = Math.floor(s);
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const x = total % 60;
  return h ? `${h}:${String(m).padStart(2, "0")}:${String(x).padStart(2, "0")}` : `${m}:${String(x).padStart(2, "0")}`;
};
