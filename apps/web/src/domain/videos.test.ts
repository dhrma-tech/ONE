import { describe, expect, it } from "vitest";
import { normalizeVideoRef, platformLabel, playsInOne, videoHref, videoPlatform } from "./videos";

describe("videos from any platform", () => {
  it("detects the platform", () => {
    expect(videoPlatform("https://x.com/a/status/1")).toBe("x");
    expect(videoPlatform("https://twitter.com/a/status/1")).toBe("x");
    expect(videoPlatform("https://www.instagram.com/reel/abc/")).toBe("instagram");
    expect(videoPlatform("https://vimeo.com/76979871")).toBe("vimeo");
    expect(videoPlatform("https://www.tiktok.com/@a/video/1")).toBe("tiktok");
    expect(videoPlatform("https://youtu.be/dQw4w9WgXcQ")).toBe("youtube");
    expect(videoPlatform("https://example.com/talk")).toBe("other");
    expect(platformLabel("x")).toBe("X");
    expect(platformLabel(null)).toBe("Web");
  });
  it("normalizes whatever link was given", () => {
    expect(normalizeVideoRef({ youtube_id: "dQw4w9WgXcQ" })).toEqual({
      youtube_id: "dQw4w9WgXcQ",
      url: null,
      platform: "youtube",
    });
    expect(normalizeVideoRef({ url: "https://www.youtube.com/watch?v=dQw4w9WgXcQ" })?.youtube_id).toBe("dQw4w9WgXcQ");
    expect(normalizeVideoRef({ youtube_id: "https://x.com/a/status/1" })).toEqual({
      youtube_id: null,
      url: "https://x.com/a/status/1",
      platform: "x",
    });
    expect(normalizeVideoRef({ url: "javascript:alert(1)" })).toBeNull();
    expect(normalizeVideoRef({})).toBeNull();
  });
  it("links to where the video lives", () => {
    expect(videoHref({ youtube_id: "dQw4w9WgXcQ" })).toBe("https://www.youtube.com/watch?v=dQw4w9WgXcQ");
    expect(videoHref({ url: "https://x.com/a/status/1" })).toBe("https://x.com/a/status/1");
    expect(playsInOne({ url: "https://x.com/a/status/1" })).toBe(false);
  });
});
