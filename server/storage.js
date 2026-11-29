import path from "path";
import fs from "fs";
import { fileURLToPath } from "url";
import mongoose from "mongoose";

// One absolute upload folder, independent of the folder the server is started from.
// (Before, "uploads" was resolved from the current working directory, so starting the server
// from another folder made every saved video point to a file that did not exist there.)
export const UPLOAD_DIR = process.env.UPLOAD_DIR
  ? path.resolve(process.env.UPLOAD_DIR)
  : path.resolve(path.dirname(fileURLToPath(import.meta.url)), "uploads");
fs.mkdirSync(UPLOAD_DIR, { recursive: true });

// Browser-playable containers. The MIME type is taken from the extension, never from the client.
export const VIDEO_TYPES = { ".mp4": "video/mp4", ".m4v": "video/mp4", ".webm": "video/webm", ".ogv": "video/ogg", ".ogg": "video/ogg", ".mov": "video/quicktime" };
export const IMAGE_TYPES = { ".jpg": "image/jpeg", ".jpeg": "image/jpeg", ".png": "image/png", ".webp": "image/webp" };

export const pathOf = (name) => path.join(UPLOAD_DIR, path.basename(String(name || ""))); // basename blocks ../ tricks
export const exists = (name) => !!name && fs.existsSync(pathOf(name));
export const removeFile = (name) => { if (!name) return; unpersist(name); return fs.promises.unlink(pathOf(name)).catch(() => {}); };
export const videoMime = (name) => VIDEO_TYPES[path.extname(String(name || "")).toLowerCase()] || "video/mp4";

// ---------- permanent copy in MongoDB (GridFS) ----------
// Render's free disk is wiped on every restart/redeploy. Every saved file (video, thumbnail, quality) is therefore also kept in
// MongoDB, and everything is copied back to the disk when the server starts. The rest of the app keeps using normal files.
const PERSIST = process.env.PERSIST_MEDIA !== "off";
export const MAX_STORE = (+process.env.MEDIA_STORE_MB || 450) * 1024 * 1024;     // Atlas free tier is 512 MB in total
const bucket = () => new mongoose.mongo.GridFSBucket(mongoose.connection.db, { bucketName: "media" });
const col = () => mongoose.connection.db.collection("media.files");
export const persistOn = () => PERSIST;
export async function storedBytes() {
  if (!PERSIST) return 0;
  try { return (await col().aggregate([{ $group: { _id: null, n: { $sum: "$length" } } }]).toArray())[0]?.n || 0; } catch { return 0; }
}
export async function unpersist(name) {
  if (!PERSIST || !name) return;
  try { for (const f of await col().find({ filename: path.basename(String(name)) }).toArray()) await bucket().delete(f._id); } catch {}
}
export async function persist(name) {
  if (!PERSIST || !name || !exists(name)) return false;
  const n = path.basename(String(name));
  try {
    const size = fs.statSync(pathOf(n)).size;
    if ((await storedBytes()) + size > MAX_STORE) { console.warn(`[storage] ${n} was not saved permanently: the database storage is full`); return false; }
    await unpersist(n);
    await new Promise((ok, no) => fs.createReadStream(pathOf(n)).on("error", no).pipe(bucket().openUploadStream(n)).on("finish", ok).on("error", no));
    return true;
  } catch (e) { console.warn("[storage] could not save", n, "permanently:", e.message); return false; }
}
export async function restoreAll() {
  if (!PERSIST) return;
  let n = 0;
  try {
    for (const f of await col().find({}).toArray()) {
      if (exists(f.filename)) continue;
      await new Promise((ok, no) => bucket().openDownloadStream(f._id).on("error", no).pipe(fs.createWriteStream(pathOf(f.filename))).on("finish", ok).on("error", no));
      n++;
    }
    console.log(`[storage] ${n} file(s) restored from the database`);
  } catch (e) { console.warn("[storage] restore failed:", e.message); }
}
