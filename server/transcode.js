import { execFile } from "child_process";
import path from "path";
import { Video } from "./models.js";
import { pathOf, exists, removeFile, persist } from "./storage.js";
import { autoCaptionsAfterUpload } from "./captions.js";

// ---------------------------------------------------------------------------
// ffmpeg pipeline: after an upload the server probes the file, makes a thumbnail if none was sent and
// re-encodes lower qualities (144p-1080p, never upscaled) as web-friendly MP4 (H.264 + AAC, faststart).
// Everything runs one video at a time in the background, so uploads return immediately.
//   FFMPEG_PATH / FFPROBE_PATH : if the programs are not on PATH      TRANSCODE=off : disable
// Without ffmpeg the app still works: the original file is served and quality limits cannot be enforced.
// ---------------------------------------------------------------------------
const FF = process.env.FFMPEG_PATH || "ffmpeg", FP = process.env.FFPROBE_PATH || "ffprobe";
export const LADDER = [144, 240, 360, 480, 720, 1080];
const run = (bin, args, timeout = 30 * 60e3) => new Promise((ok, no) => execFile(bin, args, { timeout, maxBuffer: 16 * 1024 * 1024 }, (e, out, err) => (e ? no(Object.assign(e, { stderr: String(err).slice(-600) })) : ok(String(out)))));

let ready = null;
export async function ffmpegReady() {
  if (ready !== null) return ready;
  if (process.env.TRANSCODE === "off") return (ready = false);
  try { await run(FF, ["-version"], 8000); await run(FP, ["-version"], 8000); ready = true; } catch { ready = false; }
  return ready;
}

export async function probe(file) {
  const j = JSON.parse(await run(FP, ["-v", "error", "-print_format", "json", "-show_format", "-show_streams", pathOf(file)], 60e3));
  const v = j.streams?.find((s) => s.codec_type === "video");
  if (!v) throw new Error("The file has no video track");
  const rot = Math.abs(+(v.side_data_list?.find((x) => x.rotation !== undefined)?.rotation ?? v.tags?.rotate ?? 0)) % 180 === 90;
  const [w, h] = rot ? [v.height, v.width] : [v.width, v.height];
  return { duration: +j.format?.duration || +v.duration || 0, width: w, height: Math.min(w, h), portrait: h > w, vcodec: v.codec_name, hasAudio: !!j.streams.find((s) => s.codec_type === "audio") };
}

const stem = (f) => path.basename(f, path.extname(f));

async function thumbnail(v, info) {
  const out = `${stem(v.file)}-thumb.jpg`, at = info.duration > 4 ? Math.min(info.duration * 0.1, 10) : 0;
  await run(FF, ["-y", "-ss", String(at), "-i", pathOf(v.file), "-frames:v", "1", "-vf", "scale=640:-2", "-q:v", "3", pathOf(out)], 60e3);
  return exists(out) ? out : undefined;
}

async function encode(v, info, h) {
  const out = `${stem(v.file)}-${h}p.mp4`;
  const scale = info.portrait ? `scale=${h}:-2` : `scale=-2:${h}`;
  const args = ["-y", "-i", pathOf(v.file), "-map", "0:v:0", "-map", "0:a:0?", "-vf", scale, "-c:v", "libx264", "-preset", "veryfast", "-crf", h >= 720 ? "22" : "24", "-pix_fmt", "yuv420p", "-c:a", "aac", "-b:a", h >= 720 ? "128k" : "96k", "-movflags", "+faststart", pathOf(out)];
  await run(FF, args);
  return out;
}

// Qualities to create for a source of the given (short side) height
export function plan(info, originalOk) {
  const hs = LADDER.filter((h) => h < info.height);
  if (!originalOk) hs.push(Math.min(info.height, 1080));   // original cannot be played in a browser: make a playable copy at its own size
  return [...new Set(hs)].sort((a, b) => a - b);
}

export async function processVideo(id) {
  let v = await Video.findById(id);
  if (!v) return;
  if (!exists(v.file)) return void (await Video.updateOne({ _id: id }, { status: "failed", processingError: "The video file is missing on the server. Upload it again." }));
  await Video.updateOne({ _id: id }, { status: "processing", processingError: "" });
  if (!(await ffmpegReady())) return void (await Video.updateOne({ _id: id }, { status: "ready" }));
  try {
    const info = await probe(v.file);
    const upd = { height: info.height, vcodec: info.vcodec };
    if (info.duration > 0) upd.duration = Math.round(info.duration);   // trusted: measured by ffprobe, not sent by the browser
    if (!v.thumb || !exists(v.thumb)) { try { const t = await thumbnail(v, info); if (t) { upd.thumb = t; await persist(t); } } catch (e) { console.warn("[ffmpeg] thumbnail failed:", e.stderr || e.message); } }
    await Video.updateOne({ _id: id }, upd);
    v = await Video.findById(id);
    const friendly = /^(h264|vp8|vp9|av1)$/.test(info.vcodec);
    for (const h of plan(info, friendly)) {
      if ((v.renditions || []).some((r) => r.height === h && exists(r.file))) continue;       // already done (restart / re-run)
      if (!(await Video.exists({ _id: id }))) return;                                          // deleted meanwhile
      try {
        const file = await encode(v, info, h);
        if (!(await Video.exists({ _id: id }))) { await removeFile(file); return; }
        const { size } = await import("fs").then((fs) => fs.promises.stat(pathOf(file)));
        await persist(file);
        await Video.updateOne({ _id: id }, { $push: { renditions: { height: h, file, size } } });
      } catch (e) { console.warn(`[ffmpeg] ${h}p failed for ${id}:`, e.stderr || e.message); }
    }
    v = await Video.findById(id);
    const playable = v && ((friendly && exists(v.file)) || (v.renditions || []).length);
    if (playable && info.hasAudio) autoCaptionsAfterUpload(id).catch(() => {});   // subtitles in the background, the video is playable already
    await Video.updateOne({ _id: id }, playable ? { status: "ready" } : { status: "failed", processingError: "This file could not be converted to a format browsers can play. Upload an MP4 (H.264 + AAC)." });
  } catch (e) {
    console.warn("[ffmpeg] processing failed:", e.stderr || e.message);
    await Video.updateOne({ _id: id }, { status: "failed", processingError: /no video track/i.test(e.message) ? "The file has no video track." : "The server could not read this video file. Upload an MP4 (H.264 + AAC)." });
  }
}

let chain = Promise.resolve();
export const enqueue = (id) => { chain = chain.then(() => processVideo(id)).catch((e) => console.warn("[ffmpeg] job error", e.message)); return chain; };
export const idle = () => chain;

// On start-up: say whether ffmpeg is there and continue videos that were still being processed
export async function startTranscoding() {
  if (await ffmpegReady()) console.log("[ffmpeg] ready: uploads get thumbnails and 144p-1080p qualities");
  else console.warn("[ffmpeg] not found. Videos play only in their uploaded quality and plan quality limits cannot be applied. Install ffmpeg (https://ffmpeg.org) or set FFMPEG_PATH / FFPROBE_PATH.");
  for (const v of await Video.find({ status: "processing" }).select("_id")) enqueue(v._id);
}
