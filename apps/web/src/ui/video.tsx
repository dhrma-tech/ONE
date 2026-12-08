import { useState, type CSSProperties } from "react";
import { Link } from "react-router-dom";
import { frameCandidates, fmtDuration, pickFrame } from "@/domain/thumbs";
import { platformLabel } from "@/domain/videos";
import { Stars } from "./primitives";

export interface VideoCardData {
  id: string;
  youtube_id?: string | null;
  url?: string | null;
  platform?: string | null;
  title: string;
  channel?: string | null;
  duration_s?: number | null;
  rating?: number | null;
  topic?: string | null;
  section: string;
  status?: string;
  position_s?: number;
}

/** Channel line: channel for YouTube, "Platform · channel" for the rest. */
function byline(v: VideoCardData): string {
  return v.youtube_id ? (v.channel ?? "") : [platformLabel(v.platform), v.channel].filter(Boolean).join(" · ");
}

/**
 * Thumbnail from a random in-video frame (never the uploader's thumbnail), with a fallback chain,
 * then a generated accent card. Non-YouTube videos (X, Instagram, ...) get the generated card.
 */
export function FrameThumb({
  v,
  size = "card",
  badge,
}: {
  v: VideoCardData;
  size?: "card" | "poster";
  badge?: string;
}) {
  const cands = v.youtube_id ? frameCandidates(v.youtube_id, pickFrame(v.youtube_id), size) : [];
  const [i, setI] = useState(0);
  const failed = i >= cands.length;
  const pct = v.position_s && v.duration_s ? Math.min(1, v.position_s / v.duration_s) : 0;
  return (
    <div className="video-thumb" data-section={v.section}>
      {failed ? (
        <div className="gen" aria-hidden>
          <span className="micro">{byline(v) || platformLabel(v.platform)}</span>
          <strong>{v.title}</strong>
        </div>
      ) : (
        <img
          src={cands[i]}
          alt=""
          loading="lazy"
          decoding="async"
          referrerPolicy="no-referrer"
          onError={() => setI((n) => n + 1)}
          onLoad={(e) => {
            // YouTube answers some missing frames with a 120x90 grey placeholder instead of a 404
            if (e.currentTarget.naturalWidth <= 120) setI((n) => n + 1);
          }}
        />
      )}
      {badge ? <span className="badge-tl">{badge}</span> : null}
      {v.duration_s ? <span className="dur">{fmtDuration(v.duration_s)}</span> : null}
      {pct > 0 ? (
        <span className="progress" aria-hidden>
          <i style={{ width: `${pct * 100}%` }} />
        </span>
      ) : null}
    </div>
  );
}

/** YouTube-style card: frame thumbnail, then channel mark, two-line title, channel and details. */
export function VideoCard({ v, to, badge }: { v: VideoCardData; to: string; badge?: string }) {
  const by = byline(v);
  const mark = (v.channel || platformLabel(v.platform) || v.title).trim().charAt(0).toUpperCase();
  const details = [v.topic, v.status && v.status !== "queue" ? v.status : null].filter(Boolean).join(" · ");
  return (
    <Link
      to={to}
      className="video-card"
      data-section={v.section}
      style={{ "--accent": `var(--accent-${v.section})` } as CSSProperties}
    >
      <FrameThumb v={v} badge={badge} />
      <div className="video-meta">
        <span className="video-mark" aria-hidden>
          {mark}
        </span>
        <div className="video-text">
          <span className="title">{v.title}</span>
          {by ? <span className="truncate xs muted">{by}</span> : null}
          {details || v.rating ? (
            <span className="row xs muted video-details">
              {details ? <span className="truncate">{details}</span> : null}
              {v.rating ? <Stars value={v.rating} /> : null}
            </span>
          ) : null}
        </div>
      </div>
    </Link>
  );
}
