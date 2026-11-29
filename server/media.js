import { exists, videoMime } from "./storage.js";

// Which files can this video be played from, and which one should a viewer get?
// A video has its original upload plus (when ffmpeg is installed) re-encoded MP4 renditions: 144p ... 1080p.
const FRIENDLY = /^(h264|vp8|vp9|av1)$/;
const original = (v) => exists(v.file) && (!v.vcodec || FRIENDLY.test(v.vcodec)); // HEVC etc. may not play in browsers

export function options(v) {
  const list = [];
  for (const r of v.renditions || []) if (exists(r.file)) list.push({ height: r.height, file: r.file, mime: "video/mp4", size: r.size });
  if (original(v)) list.push({ height: v.height || 0, file: v.file, mime: videoMime(v.file), original: true });
  return list.sort((a, b) => a.height - b.height);
}
export const hasMedia = (v) => exists(v.file) || (v.renditions || []).some((r) => exists(r.file));

// cap = highest height the viewer's plan allows. want = a specific height requested by the player.
export function pick(v, cap, want) {
  const all = options(v);
  if (!all.length) return null;
  if (want) {
    const w = all.find((o) => o.height === want);
    if (!w) return { error: "unavailable" };
    return w.height && w.height > cap ? { locked: w } : w;
  }
  const ok = all.filter((o) => !o.height || o.height <= cap);
  return ok.length ? ok[ok.length - 1] : all[0];   // best allowed (if every file is above the cap, the lowest one)
}

export const label = (h) => (h ? `${h}p` : "Original");
export const qualityList = (v, cap) => options(v).map((o) => ({ height: o.height, label: label(o.height), locked: !!o.height && o.height > cap }));
