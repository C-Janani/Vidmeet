import { Router } from "express";
import multer from "multer";
import fs from "fs";
import path from "path";
import { Video, Caption, Progress, User, WatchDay, WatchLater, ChannelSub, Playlist, Comment } from "../models.js";
import { viewer, watchAccess, syncPlan, dayKey, httpErr } from "../billing.js";
import { PLANS } from "../plans.js";
import { limit } from "../ratelimit.js";
import { TR_LANGS, captionState, captionError, generateAuto, translatedVtt, captionsReady } from "../captions.js";
import { auth, h } from "../middleware.js";
import { hasMedia, pick, qualityList } from "../media.js";
import { enqueue, ffmpegReady } from "../transcode.js";
import { UPLOAD_DIR, VIDEO_TYPES, IMAGE_TYPES, pathOf, exists, removeFile, videoMime, persist, persistOn, storedBytes, MAX_STORE } from "../storage.js";

export const CATEGORIES = ["Music", "Movies & TV", "Gaming", "Coding", "Learning", "Tamil Cinema", "Podcasts", "Live", "Other"];
const TYPES = ["video", "short"];
// The uploader's choice is the only thing that decides where a video is shown (never its length).
// Videos saved before this field existed have no type and count as normal videos.
const ONLY_SHORTS = { type: "short" }, NO_SHORTS = { type: { $ne: "short" } };
const listed = (v) => hasMedia(v) && v.status !== "failed";   // broken uploads are not shown publicly

const upload = multer({
  storage: multer.diskStorage({
    destination: UPLOAD_DIR,
    filename: (_q, f, cb) => cb(null, `${Date.now()}-${Math.round(Math.random() * 1e6)}${path.extname(f.originalname).toLowerCase()}`),
  }),
  limits: { fileSize: (+process.env.MAX_UPLOAD_MB || 100) * 1024 * 1024 },
  fileFilter: (_q, f, cb) => {
    const ext = path.extname(f.originalname).toLowerCase();
    if (f.fieldname === "video") return VIDEO_TYPES[ext] ? cb(null, true) : cb(httpErr(400, "Unsupported video format. Upload an MP4, WebM, OGG, MOV or M4V file."));
    return IMAGE_TYPES[ext] ? cb(null, true) : cb(httpErr(400, "The thumbnail must be a JPG, PNG or WebP image."));
  },
});

const r = Router();
const esc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const OWNER = "name username picture";
const idStr = (x) => String(x?._id ?? x);
const capList = (id) => Caption.find({ video: id, lang: { $not: /^tr-/ } }).select("lang label src").sort({ lang: 1 }).lean();   // "tr-..." entries are saved translations, not tracks

// What the browser receives for a video. Internal file names are never exposed.
function pub(v, me, extra = {}) {
  const mine = me ? String(me._id) : null;
  const o = v.owner && v.owner._id ? { _id: v.owner._id, name: v.owner.name, username: v.owner.username, picture: v.owner.picture } : v.owner;
  return {
    _id: v._id, title: v.title, description: v.description, duration: v.duration, views: v.views, premium: v.premium, category: v.category || "Other",
    type: v.type === "short" ? "short" : "video", createdAt: v.createdAt, thumb: !!v.thumb && exists(v.thumb), available: hasMedia(v), status: v.status || "ready", height: v.height || 0, owner: o,
    ...(mine && String(o?._id) === mine && v.processingError ? { processingError: v.processingError } : {}),
    likes: v.likes?.length || 0, dislikes: v.dislikes?.length || 0,
    myReaction: mine ? (v.likes?.some((x) => String(x) === mine) ? "like" : v.dislikes?.some((x) => String(x) === mine) ? "dislike" : null) : null,
    ...extra,
  };
}

// ---- views: one count per viewer per video per 30 minutes (refreshing the page does not inflate views) ----
const seen = new Map();
setInterval(() => { const now = Date.now(); for (const [k, t] of seen) if (now - t > 30 * 60e3) seen.delete(k); }, 5 * 60e3).unref();

// Search text: every word must match the title, description, category or channel name
async function searchFilter(q) {
  const words = q.split(/\s+/).filter(Boolean).slice(0, 6);
  if (!words.length) return {};
  const and = [];
  for (const w of words) {
    const rx = new RegExp(esc(w), "i");
    const owners = await User.find({ $or: [{ name: rx }, { username: rx }] }).select("_id").limit(50);
    and.push({ $or: [{ title: rx }, { description: rx }, { category: rx }, { owner: { $in: owners.map((o) => o._id) } }] });
  }
  return { $and: and };
}

const page = (req) => ({ limit: Math.min(60, Math.max(1, +req.query.limit || 40)), skip: Math.max(0, +req.query.skip || 0) });

// List / search videos. Only videos whose file really exists are listed.
r.get("/", h(async (req, res) => {
  const me = await viewer(req), { limit, skip } = page(req);
  const q = String(req.query.q || "").trim().slice(0, 100);
  let filter = await searchFilter(q);
  if (CATEGORIES.includes(req.query.category)) filter = { ...filter, category: req.query.category };
  filter = { $and: [filter, req.query.kind === "shorts" ? ONLY_SHORTS : NO_SHORTS] };   // Videos and Shorts never mix
  if (/^[a-f\d]{24}$/i.test(req.query.owner || "")) filter = { ...filter, owner: req.query.owner };
  if (req.query.premium === "1") filter = { ...filter, premium: true };   // used by the "Premium videos" page
  const list = await Video.find(filter).sort("-createdAt").skip(skip).limit(limit * 2).populate("owner", OWNER);
  res.json(list.filter(listed).slice(0, limit).map((v) => pub(v, me)));
}));

// The signed-in user's own videos, including ones whose file is missing (so they can be deleted or re-uploaded)
r.get("/mine", auth, h(async (req, res) => {
  const me = await User.findById(req.uid);
  const list = await Video.find({ owner: req.uid }).sort("-createdAt").populate("owner", OWNER);
  res.json(list.map((v) => pub(v, me)));
}));

r.get("/liked", auth, h(async (req, res) => {
  const me = await User.findById(req.uid);
  const list = await Video.find({ likes: req.uid }).sort("-updatedAt").limit(100).populate("owner", OWNER);
  res.json(list.filter(listed).map((v) => pub(v, me)));
}));

r.get("/watch-later", auth, h(async (req, res) => {
  const me = await User.findById(req.uid);
  const rows = await WatchLater.find({ user: req.uid }).sort("-createdAt").limit(200).populate({ path: "video", populate: { path: "owner", select: OWNER } });
  res.json(rows.filter((x) => x.video && listed(x.video)).map((x) => pub(x.video, me, { savedAt: x.createdAt })));
}));

r.get("/history", auth, h(async (req, res) => {
  const me = await User.findById(req.uid);
  const rows = await Progress.find({ user: req.uid }).sort("-updatedAt").limit(100).populate({ path: "video", populate: { path: "owner", select: OWNER } });
  res.json(rows.filter((x) => x.video && listed(x.video)).map((x) => pub(x.video, me, { watchedAt: x.updatedAt, position: x.position, completed: x.completed })));
}));
r.delete("/history", auth, h(async (req, res) => { await Progress.deleteMany({ user: req.uid }); res.json({ ok: true }); }));
r.delete("/history/:id", auth, h(async (req, res) => { await Progress.deleteOne({ user: req.uid, video: req.params.id }); res.json({ ok: true }); }));

// Latest videos from the channels the user subscribed to
r.get("/subscriptions", auth, h(async (req, res) => {
  const me = await User.findById(req.uid);
  const chans = (await ChannelSub.find({ subscriber: req.uid }).select("channel")).map((x) => x.channel);
  const list = chans.length ? await Video.find({ owner: { $in: chans }, ...NO_SHORTS }).sort("-createdAt").limit(100).populate("owner", OWNER) : [];
  res.json(list.filter(listed).map((v) => pub(v, me)));
}));

// Upload a video (+ optional thumbnail)
r.post("/", auth, upload.fields([{ name: "video", maxCount: 1 }, { name: "thumbnail", maxCount: 1 }]), h(async (req, res) => {
  const f = req.files?.video?.[0], t = req.files?.thumbnail?.[0];
  const drop = () => { removeFile(f?.filename); removeFile(t?.filename); };
  if (!f) { drop(); return res.status(400).json({ message: "Choose a video file to upload" }); }
  const title = String(req.body.title || "").trim().slice(0, 100);
  if (!title) { drop(); return res.status(400).json({ message: "Title is required" }); }
  if (!f.size) { drop(); return res.status(400).json({ message: "The uploaded video file is empty" }); }
  const type = req.body.type === undefined || req.body.type === "" ? "video" : String(req.body.type);
  if (!TYPES.includes(type)) { drop(); return res.status(400).json({ message: "Upload type must be video or short" }); }
  const w = +req.body.width || 0, ht = +req.body.height || 0;   // measured by the browser; used only to check Shorts are vertical
  if (type === "short" && w && ht && ht <= w) { drop(); return res.status(400).json({ message: "Please upload a vertical video for a Short" }); }
  if (persistOn() && (await storedBytes()) + f.size + (t?.size || 0) > MAX_STORE) { drop(); return res.status(507).json({ message: "Storage is full. Delete a video or upload a smaller one." }); }
  try {
    const v = await Video.create({
      title, description: String(req.body.description || "").slice(0, 5000), file: f.filename, mime: videoMime(f.filename),
      thumb: t?.filename, status: (await ffmpegReady()) ? "processing" : "ready", duration: Math.round(+req.body.duration || 0), owner: req.uid, premium: req.body.premium === "true",
      category: CATEGORIES.includes(req.body.category) ? req.body.category : "Other", type,
    });
    await persist(f.filename); if (t) await persist(t.filename);   // permanent copy in MongoDB
    enqueue(v._id);   // thumbnail + 144p-1080p qualities are made in the background (needs ffmpeg)
    res.status(201).json(pub(await v.populate("owner", OWNER), null));
  } catch (e) { drop(); throw e; }
}));

r.get("/:id", h(async (req, res) => {
  const me = await viewer(req);
  const v = await Video.findById(req.params.id).populate("owner", OWNER);
  if (!v) return res.status(404).json({ message: "Video not found" });
  const [subscribers, subscribed, saved] = await Promise.all([
    ChannelSub.countDocuments({ channel: v.owner._id }),
    me ? ChannelSub.exists({ subscriber: me._id, channel: v.owner._id }) : false,
    me ? WatchLater.exists({ user: me._id, video: v._id }) : false,
  ]);
  const cap = PLANS[me?.plan || "free"].quality;
  res.json(pub(v, me, { subscribers, subscribed: !!subscribed, saved: !!saved, qualities: qualityList(v, cap), maxQuality: cap, captions: await capList(v._id), canManage: !!me && (idStr(v.owner) === idStr(me) || me.role === "admin") }));
}));

// Can this viewer watch this video? (file present, premium plan check, Free daily watch limit)
r.get("/:id/access", h(async (req, res) => {
  const v = await Video.findById(req.params.id);
  if (!v) return res.status(404).json({ message: "Video not found" });
  if (!hasMedia(v)) return res.json({ allowed: false, reason: "missing", premium: v.premium });
  res.json({ ...(await watchAccess(v, await viewer(req))), premium: v.premium });
}));

r.post("/:id/view", h(async (req, res) => {
  const me = await viewer(req);
  const who = me ? String(me._id) : `${req.ip}|${req.headers["x-device-id"] || ""}`, key = `${req.params.id}:${who}`;
  if (seen.has(key)) return res.json({ ok: true, counted: false });
  seen.set(key, Date.now());
  const v = await Video.findByIdAndUpdate(req.params.id, { $inc: { views: 1 } }, { new: true });
  res.json({ ok: true, counted: true, views: v?.views });
}));

// Like / dislike (type: like | dislike | none). The browser sends "none" when the same button is pressed again.
r.post("/:id/react", auth, h(async (req, res) => {
  const type = req.body?.type, uid = req.uid;
  if (!["like", "dislike", "none"].includes(type)) throw httpErr(400, "Invalid reaction");
  const ops = { like: { $addToSet: { likes: uid }, $pull: { dislikes: uid } }, dislike: { $addToSet: { dislikes: uid }, $pull: { likes: uid } }, none: { $pull: { likes: uid, dislikes: uid } } };
  const v = await Video.findByIdAndUpdate(req.params.id, ops[type], { new: true });
  if (!v) throw httpErr(404, "Video not found");
  res.json({ likes: v.likes.length, dislikes: v.dislikes.length, myReaction: type === "none" ? null : type });
}));

r.post("/:id/watch-later", auth, h(async (req, res) => {
  if (!(await Video.exists({ _id: req.params.id }))) throw httpErr(404, "Video not found");
  const had = await WatchLater.findOneAndDelete({ user: req.uid, video: req.params.id });
  if (!had) await WatchLater.create({ user: req.uid, video: req.params.id }).catch(() => {});
  res.json({ saved: !had });
}));

// Edit (owner or admin)
r.put("/:id", auth, h(async (req, res) => {
  const [v, me] = [await Video.findById(req.params.id), await User.findById(req.uid)];
  if (!v) throw httpErr(404, "Video not found");
  if (idStr(v.owner) !== idStr(me) && me.role !== "admin") throw httpErr(403, "You can only edit your own videos");
  const b = req.body || {};
  if (b.title !== undefined) { const t = String(b.title).trim().slice(0, 100); if (!t) throw httpErr(400, "Title is required"); v.title = t; }
  if (b.description !== undefined) v.description = String(b.description).slice(0, 5000);
  if (b.category !== undefined && CATEGORIES.includes(b.category)) v.category = b.category;
  if (b.premium !== undefined) v.premium = b.premium === true || b.premium === "true";
  if (b.type !== undefined) { if (!TYPES.includes(b.type)) throw httpErr(400, "Type must be video or short"); v.type = b.type; }
  await v.save();
  res.json(pub(await v.populate("owner", OWNER), me));
}));


// ---------- captions ----------
// SRT or VTT in, clean WebVTT out. Cue text is plain text only (tags are removed), so a caption file can never inject markup.
const CAP_LANGS = { en: "English", ta: "Tamil", hi: "Hindi", te: "Telugu", ml: "Malayalam", kn: "Kannada", bn: "Bengali", mr: "Marathi", fr: "French", es: "Spanish", de: "German", ar: "Arabic", ja: "Japanese", "zh-CN": "Chinese" };
function toVtt(raw) {
  let t = String(raw || "").replace(/^\uFEFF/, "").replace(/\r\n?/g, "\n").trim();
  if (!/-->/.test(t)) throw httpErr(400, "This does not look like a caption file. Upload an .srt or .vtt file.");
  t = t.replace(/^WEBVTT[^\n]*\n+/, "").replace(/(\d{1,2}:\d{2}:\d{2}),(\d{3})/g, "$1.$2").replace(/<[^>]*>/g, "");
  const cues = t.split(/\n{2,}/).filter((b) => /-->/.test(b));
  if (!cues.length) throw httpErr(400, "No caption lines were found in the file.");
  return "WEBVTT\n\n" + cues.join("\n\n") + "\n";
}
const capUpload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 600 * 1024 } });
r.get("/:id/captions/:file", h(async (req, res) => {
  const lang = req.params.file.replace(/\.vtt$/i, ""), to = String(req.query.to || "");
  const head = { "Content-Type": "text/vtt; charset=utf-8", "Cross-Origin-Resource-Policy": "cross-origin" };
  const c = /^tr-/.test(lang) ? null : await Caption.findOne({ video: req.params.id, lang }).lean();
  if (!c) return res.status(404).json({ message: "Captions not found" });
  if (!to || to === lang || to === c.src) return res.set({ ...head, "Cache-Control": "public, max-age=300" }).send(c.vtt);
  // Translation: signed-in users only (it uses the translation service), and each translation is made once per video
  if (!TR_LANGS[to]) throw httpErr(400, "Choose a language from the list");
  if (!(await viewer(req))) throw httpErr(401, "Sign in to translate subtitles");
  try { res.set({ ...head, "Cache-Control": "private, max-age=300" }).send(await translatedVtt(req.params.id, lang, to)); }
  catch (e) { throw httpErr(e.status || 502, e.status ? e.message : "Translation is not available right now. Please try again in a moment."); }
}));
// Automatic subtitles for videos that have none (any signed-in viewer can start it; it is made once and kept)
r.post("/:id/captions-auto", auth, limit({ name: "cap-auto", windowMs: 10 * 60e3, max: 12, by: (q) => q.uid }), h(async (req, res) => {
  const [v, me] = [await Video.findById(req.params.id), await User.findById(req.uid)];
  if (!v) throw httpErr(404, "Video not found");
  const acc = await watchAccess(v, await syncPlan(me));
  if (!acc.allowed && acc.reason !== "limit") throw httpErr(403, "You cannot watch this video");
  if (await Caption.exists({ video: v._id, lang: "auto" })) return res.json({ status: "ready", captions: await capList(v._id) });
  if (!(await captionsReady())) throw httpErr(503, "Automatic subtitles are not set up on this server yet.");
  generateAuto(v._id);   // runs in the background: the browser asks /captions-status until it is ready
  res.status(202).json({ status: "working" });
}));
r.get("/:id/captions-status", h(async (req, res) => {
  const captions = await capList(req.params.id), st = captionState(req.params.id);
  res.json({ status: captions.some((c) => c.lang === "auto") ? "ready" : st, error: st === "failed" ? captionError(req.params.id) : "", captions });
}));
r.post("/:id/captions", auth, capUpload.single("file"), h(async (req, res) => {
  const [v, me] = [await Video.findById(req.params.id), await User.findById(req.uid)];
  if (!v) throw httpErr(404, "Video not found");
  if (idStr(v.owner) !== idStr(me) && me.role !== "admin") throw httpErr(403, "You can only add captions to your own videos");
  const lang = String(req.body.lang || "en");
  if (!CAP_LANGS[lang]) throw httpErr(400, "Choose a caption language from the list");
  if (!req.file) throw httpErr(400, "Choose an .srt or .vtt file (max 600 KB)");
  if (!(await Caption.exists({ video: v._id, lang })) && (await Caption.countDocuments({ video: v._id, lang: { $not: /^tr-/ } })) >= 6) throw httpErr(400, "A video can have at most 6 caption languages");
  const vtt = toVtt(req.file.buffer.toString("utf8"));
  await Caption.updateOne({ video: v._id, lang }, { video: v._id, lang, label: CAP_LANGS[lang], vtt }, { upsert: true });
  await Caption.deleteMany({ video: v._id, lang: new RegExp("^tr-" + lang.replace(/[^\w-]/g, "") + "-") });
  res.json({ captions: await capList(v._id) });
}));
r.delete("/:id/captions/:file", auth, h(async (req, res) => {
  const [v, me] = [await Video.findById(req.params.id), await User.findById(req.uid)];
  if (!v) throw httpErr(404, "Video not found");
  if (idStr(v.owner) !== idStr(me) && me.role !== "admin") throw httpErr(403, "You can only change captions of your own videos");
  const lg = req.params.file.replace(/\.vtt$/i, "");
  await Caption.deleteOne({ video: v._id, lang: lg });
  await Caption.deleteMany({ video: v._id, lang: new RegExp("^tr-" + lg.replace(/[^\w-]/g, "") + "-") });
  res.json({ captions: await capList(v._id) });
}));

// Delete (owner or admin): the file, thumbnail and everything that points to the video
r.delete("/:id", auth, h(async (req, res) => {
  const [v, me] = [await Video.findById(req.params.id), await User.findById(req.uid)];
  if (!v) throw httpErr(404, "Video not found");
  if (idStr(v.owner) !== idStr(me) && me.role !== "admin") throw httpErr(403, "You can only delete your own videos");
  await Promise.all([
    Video.deleteOne({ _id: v._id }), Progress.deleteMany({ video: v._id }), WatchLater.deleteMany({ video: v._id }),
    Comment.deleteMany({ video: v._id }), Caption.deleteMany({ video: v._id }), Playlist.updateMany({}, { $pull: { videos: { video: v._id } } }),
  ]);
  await Promise.all([removeFile(v.file), removeFile(v.thumb), ...(v.renditions || []).map((x) => removeFile(x.file))]);
  res.json({ ok: true });
}));

// Re-create thumbnail and qualities (for videos uploaded before ffmpeg was installed, or after a failure)
r.post("/:id/reprocess", auth, h(async (req, res) => {
  const [v, me] = [await Video.findById(req.params.id), await User.findById(req.uid)];
  if (!v) throw httpErr(404, "Video not found");
  if (idStr(v.owner) !== idStr(me) && me.role !== "admin") throw httpErr(403, "You can only process your own videos");
  if (!(await ffmpegReady())) throw httpErr(503, "ffmpeg is not installed on the server, so qualities cannot be created.");
  if (!hasMedia(v)) throw httpErr(404, "The video file is missing on the server. Upload it again.");
  await Video.updateOne({ _id: v._id }, { status: "processing", processingError: "" });
  enqueue(v._id);
  res.json({ ok: true, status: "processing" });
}));

r.get("/:id/thumb", h(async (req, res) => {
  const v = await Video.findById(req.params.id);
  if (!v?.thumb || !exists(v.thumb)) return res.sendStatus(404);
  res.set("Cross-Origin-Resource-Policy", "cross-origin");
  res.sendFile(pathOf(v.thumb), { maxAge: "1d" }, (e) => { if (e && !res.headersSent) res.sendStatus(404); });
}));

// Streams the video with HTTP Range support (needed for seeking and buffering).
// Every failure answers with a JSON message and a code, so the player can say WHY a video cannot be played.
r.get("/:id/stream", h(async (req, res) => {
  const v = await Video.findById(req.params.id);
  if (!v) return res.status(404).json({ message: "This video does not exist any more.", code: "not_found" });
  const access = await watchAccess(v, await viewer(req));
  if (!access.allowed) return res.status(403).json({ code: access.reason, message: access.reason === "premium" ? "This is a premium video. Upgrade your plan to watch." : "Daily watch limit reached. Upgrade for unlimited watching." });
  const want = /^\d{3,4}$/.test(String(req.query.q || "")) ? +req.query.q : 0;   // ?q=720 (or absent / "auto" = best the plan allows)
  const chosen = pick(v, access.maxQuality ?? 480, want);
  if (!chosen) {
    if (hasMedia(v) === false) return res.status(404).json({ code: "file_missing", message: "The video file is missing on the server. The owner needs to upload it again." });
    return v.status === "processing"
      ? res.status(409).json({ code: "processing", message: "This video is still being processed. Try again in a minute." })
      : res.status(404).json({ code: "failed", message: v.processingError || "This video could not be processed. The owner should upload an MP4 (H.264 + AAC)." });
  }
  if (chosen.error) return res.status(404).json({ code: "quality_unavailable", message: "This quality is not available for this video." });
  if (chosen.locked) return res.status(403).json({ code: "quality_locked", message: `${chosen.locked.height}p needs a higher plan. Upgrade to watch in this quality.` });
  const file = pathOf(chosen.file);
  let size;
  try { size = (await fs.promises.stat(file)).size; }
  catch { return res.status(404).json({ code: "file_missing", message: "The video file is missing on the server. The owner needs to upload it again." }); }
  if (!size) return res.status(404).json({ code: "file_empty", message: "The video file on the server is empty. The owner needs to upload it again." });

  const type = chosen.mime;
  const base = { "Accept-Ranges": "bytes", "Content-Type": type, "Cache-Control": "private, max-age=0, must-revalidate", "Cross-Origin-Resource-Policy": "cross-origin", "X-Content-Type-Options": "nosniff", "X-Video-Quality": String(chosen.height || 0) };
  let start = 0, end = size - 1, status = 200;
  const range = req.headers.range;
  if (range) {
    const m = /^bytes=(\d*)-(\d*)$/.exec(range.trim());   // supports "0-", "100-200" and the suffix form "-500"
    if (!m || (m[1] === "" && m[2] === "")) return res.status(416).set({ "Content-Range": `bytes */${size}` }).end();
    if (m[1] === "") { start = Math.max(0, size - parseInt(m[2], 10)); }
    else { start = parseInt(m[1], 10); if (m[2] !== "") end = Math.min(parseInt(m[2], 10), size - 1); }
    if (start >= size || start > end) return res.status(416).set({ "Content-Range": `bytes */${size}` }).end();
    status = 206;
  }
  res.writeHead(status, { ...base, "Content-Length": end - start + 1, ...(status === 206 ? { "Content-Range": `bytes ${start}-${end}/${size}` } : {}) });
  if (req.method === "HEAD") return res.end();
  const stream = fs.createReadStream(file, { start, end });
  // Without this handler a read error (file deleted while playing) would crash the whole server
  stream.on("error", () => res.destroy());
  res.on("close", () => stream.destroy());
  stream.pipe(res);
}));

// Watch progress (resume position + completed flag)
r.get("/:id/progress", auth, h(async (req, res) => {
  const p = await Progress.findOne({ user: req.uid, video: req.params.id });
  res.json({ position: p?.position || 0, completed: !!p?.completed });
}));

r.put("/:id/progress", auth, h(async (req, res) => {
  const old = await Progress.findOne({ user: req.uid, video: req.params.id });
  await Progress.findOneAndUpdate(
    { user: req.uid, video: req.params.id },
    { position: Math.max(0, Math.floor(+req.body.position || 0)), completed: !!(req.body.completed || old?.completed) },
    { upsert: true, setDefaultsOnInsert: true }
  );
  // Count watched seconds for the Free plan daily limit
  const w = Math.min(15, Math.max(0, +req.body.watched || 0));
  let limitReached = false;
  if (w) {
    const u = await syncPlan(await User.findById(req.uid));
    const day = await WatchDay.findOneAndUpdate({ user: req.uid, day: dayKey() }, { $inc: { seconds: w } }, { upsert: true, new: true });
    const lim = PLANS[u.plan].watchMinutesPerDay;
    limitReached = lim != null && day.seconds >= lim * 60;
  }
  res.json({ ok: true, limitReached });
}));

export default r;
