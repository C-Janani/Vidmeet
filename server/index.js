import "dotenv/config";
import http from "http";
import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";
import express from "express";
import { Server } from "socket.io";
import cors from "cors";
import mongoose from "mongoose";
import authRoutes from "./routes/auth.js";
import videoRoutes from "./routes/videos.js";
import securityRoutes from "./routes/security.js";
import subscriptionRoutes from "./routes/subscription.js";
import downloadRoutes from "./routes/downloads.js";
import commentRoutes from "./routes/comments.js";
import channelRoutes from "./routes/channels.js";
import playlistRoutes from "./routes/playlists.js";
import adminRoutes from "./routes/admin.js";
import { checkMailSetup } from "./mailer.js";
import { startTranscoding } from "./transcode.js";
import { User } from "./models.js";
import meetingRoutes, { meetingStore } from "./routes/meetings.js";
import { attachMeetings } from "./meeting.js";
import { userFromToken } from "./middleware.js";
import { runLifecycle } from "./billing.js";
import { restoreAll } from "./storage.js";

// ---- start-up safety checks ----
const PROD = process.env.NODE_ENV === "production";
const secret = process.env.JWT_SECRET || "";
if (!secret || secret.length < 32 || /change_this/i.test(secret)) {
  const msg = "JWT_SECRET is missing, shorter than 32 characters or still the example value. Set a long random string in server/.env (node -e \"console.log(require('crypto').randomBytes(48).toString('hex'))\").";
  if (PROD) { console.error("FATAL: " + msg); process.exit(1); } else console.warn("WARNING: " + msg);
}
const origins = (process.env.CLIENT_URL || "http://localhost:5173").split(",").map((s) => s.trim()).filter(Boolean);

const app = express();
app.disable("x-powered-by");
app.set("trust proxy", 1); // real client IP behind Render/Vercel proxies
app.use(cors({ origin: origins, allowedHeaders: ["Content-Type", "Authorization", "x-device-id"], exposedHeaders: ["Content-Range", "Accept-Ranges", "Content-Length"] }));
app.use((_q, res, next) => { res.set("X-Content-Type-Options", "nosniff"); next(); });
// The raw body is kept only for the Razorpay webhook, whose signature is computed over the exact bytes
app.use(express.json({ limit: "200kb", verify: (req, _res, buf) => { if (req.originalUrl.startsWith("/api/subscription/webhook")) req.rawBody = buf; } }));

app.get("/api/health", (_q, res) => res.json({ ok: true, translate: { gemini: !!process.env.GEMINI_API_KEY }, turn: !!process.env.ICE_SERVERS, mail: !!process.env.SMTP_PASS }));
app.use("/api/auth", authRoutes);
app.use("/api/videos", videoRoutes);
app.use("/api/security", securityRoutes);
app.use("/api/subscription", subscriptionRoutes);
app.use("/api/downloads", downloadRoutes);
app.use("/api/comments", commentRoutes);
app.use("/api/meetings", meetingRoutes);
app.use("/api/channels", channelRoutes);
app.use("/api/playlists", playlistRoutes);
app.use("/api/admin", adminRoutes);
app.use("/api", (_q, res) => res.status(404).json({ message: "Not found" }));

// ---- one-service hosting: the same server also serves the built website (client/dist copied to ./public) ----
const DIST = process.env.CLIENT_DIST || path.resolve(path.dirname(fileURLToPath(import.meta.url)), "public");
if (fs.existsSync(path.join(DIST, "index.html"))) {
  const cfg = `<script>window.__CFG=${JSON.stringify({ googleClientId: process.env.GOOGLE_CLIENT_ID || "" }).replace(/</g, "\\u003c")}</script>`;   // runtime settings: no rebuild needed to change them
  const html = fs.readFileSync(path.join(DIST, "index.html"), "utf8").replace("</head>", cfg + "</head>");
  app.use(express.static(DIST, { index: false, maxAge: "1h", setHeaders: (res, f) => { if (/[\\/]assets[\\/]/.test(f)) res.set("Cache-Control", "public, max-age=31536000, immutable"); } }));
  app.get(/^\/(?!api\/|socket\.io\/).*/, (_q, res) => res.set("Cache-Control", "no-cache").type("html").send(html));
}

app.use((e, _q, res, _n) => {
  if (e.status) return res.status(e.status).json({ message: e.message, code: e.code });
  if (e.name === "CastError") return res.status(404).json({ message: "Not found" });
  if (e.name === "MulterError") return res.status(400).json({ message: e.code === "LIMIT_FILE_SIZE" ? `File is too large (max ${process.env.MAX_UPLOAD_MB || 100} MB)` : e.message });
  console.error(e);
  res.status(500).json({ message: "Server error. Please try again." });
});

const PORT = process.env.PORT || 5000;
const server = http.createServer(app);
const io = new Server(server, { cors: { origin: origins }, maxHttpBufferSize: 8e6 });
attachMeetings(io, meetingStore, userFromToken);
mongoose.connect(process.env.MONGO_URI || "mongodb://127.0.0.1:27017/youtube_app")
  .then(async () => {
    await restoreAll();   // copy videos/thumbnails from MongoDB back to the (wiped) disk
    // Accounts created before email verification existed keep working (they were already in use)
    const n = (await User.updateMany({ emailVerified: { $exists: false } }, { emailVerified: true })).modifiedCount;
    if (n) console.log(`Marked ${n} existing account(s) as verified (created before email verification was added).`);
    server.listen(PORT, () => { console.log(`API running on http://localhost:${PORT}`); checkMailSetup(); startTranscoding();
      // Subscription housekeeping: expiry reminders, automatic downgrade, receipt retries
      const tick = () => runLifecycle().then((r) => { if (r.reminders || r.ended || r.receipts) console.log("[subscriptions]", r); }).catch((e) => console.error("[subscriptions] housekeeping failed:", e.message));
      setTimeout(tick, 5000); setInterval(tick, 60 * 60 * 1000).unref();
    });
  })
  .catch((e) => { console.error("MongoDB connection failed:", e.message); process.exit(1); });
