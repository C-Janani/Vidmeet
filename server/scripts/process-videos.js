// Usage: npm run process-videos
// Creates thumbnails and 144p-1080p qualities (ffmpeg) for every video that has none yet, for example
// videos uploaded before ffmpeg was installed. Safe to run again: finished qualities are skipped.
import "dotenv/config";
import mongoose from "mongoose";
import { Video } from "../models.js";
import { ffmpegReady, processVideo } from "../transcode.js";
import { hasMedia } from "../media.js";

if (!(await ffmpegReady())) { console.error("ffmpeg/ffprobe not found. Install ffmpeg or set FFMPEG_PATH and FFPROBE_PATH in server/.env."); process.exit(1); }
await mongoose.connect(process.env.MONGO_URI || "mongodb://127.0.0.1:27017/youtube_app");
const list = await Video.find();
let n = 0;
for (const v of list) {
  if (!hasMedia(v)) { console.log(`skip (file missing): ${v.title}`); continue; }
  process.stdout.write(`processing ${v.title} ... `);
  await processVideo(v._id);
  const x = await Video.findById(v._id);
  console.log(`${x.status}${x.renditions?.length ? " (" + x.renditions.map((r) => r.height + "p").join(", ") + ")" : ""}`);
  n++;
}
console.log(`Done. ${n} video(s) processed.`);
await mongoose.disconnect();
