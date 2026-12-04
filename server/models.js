import mongoose from "mongoose";
const { Schema, model } = mongoose;
const ref = (m) => ({ type: Schema.Types.ObjectId, ref: m, required: true });

export const User = model("User", new Schema({
  name: { type: String, required: true, trim: true },
  email: { type: String, required: true, unique: true, lowercase: true, trim: true },
  password: { type: String, required: true },
  googleId: { type: String, index: true, sparse: true },
  username: { type: String, unique: true, sparse: true, lowercase: true },
  picture: String,
  role: { type: String, enum: ["user", "admin"], default: "user" }, // never set from a request body, only by ADMIN_EMAIL / make-admin script
  emailVerified: { type: Boolean, default: false },   // true after an OTP sent to this address was entered (or Google verified it)
  disabled: { type: Boolean, default: false },        // suspended by an admin: cannot sign in
  theme: { type: String, enum: ["auto", "light", "dark"], default: "auto" },
  plan: { type: String, enum: ["free", "bronze", "silver", "gold"], default: "free" },
  planExpiry: Date,
  restrictDownloads: { type: Boolean, default: false }, // downloads only on trusted browsers
  trustDays: { type: Number, default: 30 },          // how long a trusted device skips OTP
  knownIps: { type: [String], default: [] },          // IPs verified before
  knownPlaces: { type: [String], default: [] },       // "city|state" verified before
}, { timestamps: true }));

export const Video = model("Video", new Schema({
  title: { type: String, required: true, trim: true },
  description: { type: String, default: "" },
  file: { type: String, required: true },
  mime: String,
  thumb: String,
  duration: { type: Number, default: 0 },
  owner: ref("User"),
  views: { type: Number, default: 0 },
  premium: { type: Boolean, default: false },
  category: { type: String, default: "Other" },
  // What the uploader chose: "video" or "short". Old videos have no value and are treated as normal videos (nothing is rewritten).
  type: { type: String, enum: ["video", "short"], index: true },
  likes: [{ type: Schema.Types.ObjectId }], dislikes: [{ type: Schema.Types.ObjectId }],
  // ffmpeg results. Older videos have none of these and keep playing from the original file.
  status: { type: String, enum: ["processing", "ready", "failed"], default: "ready" },
  processingError: { type: String, default: "" },
  height: { type: Number, default: 0 }, vcodec: String,
  renditions: [{ _id: false, height: Number, file: String, size: Number }],
}, { timestamps: true }).index({ owner: 1, createdAt: -1 }).index({ createdAt: -1 }));

const progress = new Schema({
  user: ref("User"), video: ref("Video"),
  position: { type: Number, default: 0 },
  completed: { type: Boolean, default: false },
}, { timestamps: true });
progress.index({ user: 1, video: 1 }, { unique: true });
export const Progress = model("Progress", progress);

const clientFields = { ip: String, browser: String, os: String, deviceType: String, deviceModel: String, city: String, region: String, country: String, location: String };

// Every login attempt (success, failure, OTP events) for the security page
export const LoginLog = model("LoginLog", new Schema({
  user: { type: Schema.Types.ObjectId, ref: "User", index: true },
  email: String,
  method: { type: String, enum: ["password", "google", "register"] },
  status: { type: String, enum: ["success", "failed", "otp_sent", "otp_verified", "otp_failed"] },
  reason: String,
  ...clientFields,
}, { timestamps: true }));

export const Device = model("Device", new Schema({
  user: ref("User"), deviceId: { type: String, required: true },
  trustedUntil: Date, lastUsed: Date, ...clientFields,
}, { timestamps: true }).index({ user: 1, deviceId: 1 }, { unique: true }));

export const Session = model("Session", new Schema({
  user: ref("User"), deviceId: String, revoked: { type: Boolean, default: false }, lastSeen: Date, ...clientFields,
}, { timestamps: true }));

// One-time passwords: stored hashed, auto-deleted after expiry
export const Otp = model("Otp", new Schema({
  user: ref("User"), codeHash: String, attempts: { type: Number, default: 0 },
  deviceId: String, method: String, reasons: [String], sentAt: Date,
  expiresAt: { type: Date, index: { expireAfterSeconds: 0 } },
}, { timestamps: true }));

// One row per purchased period. A plan change creates a new row; old rows stay as history.
export const Subscription = model("Subscription", new Schema({
  user: ref("User"),
  plan: String, period: String,
  startDate: Date, expiryDate: Date,
  // active = running or scheduled, cancelled = runs until expiry then ends, superseded = replaced by an upgrade, void = scheduled change cancelled
  status: { type: String, enum: ["active", "cancelled", "superseded", "void"], default: "active" },
  amount: Number, currency: String, orderId: String, paymentId: String, invoiceNo: String,
  reminderSent: { type: Boolean, default: false }, endedNotified: { type: Boolean, default: false }, // automatic e-mails already sent
}, { timestamps: true }).index({ user: 1, expiryDate: -1 }));

// Every payment attempt (paid, failed, cancelled) for billing history
export const Payment = model("Payment", new Schema({
  user: ref("User"),
  orderId: { type: String, unique: true },
  paymentId: String, invoiceNo: String,
  plan: String, period: String, action: String,   // action: new | renew | upgrade | downgrade
  amount: Number, credit: { type: Number, default: 0 }, currency: { type: String, default: "INR" }, // amount in paise
  status: { type: String, enum: ["created", "paid", "failed", "cancelled"], default: "created" },
  failReason: String, paidAt: Date, emailSent: { type: Boolean, default: false }, emailError: { type: String, default: "" }, emailTries: { type: Number, default: 0 },
  subscription: { type: Schema.Types.ObjectId, ref: "Subscription" },
}, { timestamps: true }).index({ user: 1, createdAt: -1 }));

export const Counter = model("Counter", new Schema({ _id: String, seq: { type: Number, default: 0 } }));

// Seconds watched per user per day (Free plan has a daily limit)
export const WatchDay = model("WatchDay", new Schema({
  user: ref("User"), day: String, seconds: { type: Number, default: 0 },
}).index({ user: 1, day: 1 }, { unique: true }));

// Download tickets and the full audit trail (completed, interrupted, failed and blocked attempts)
export const Download = model("Download", new Schema({
  user: ref("User"), video: ref("Video"), plan: String,
  status: { type: String, enum: ["ready", "downloading", "completed", "interrupted", "failed", "blocked", "expired"], default: "ready" },
  reason: String,
  ticket: { type: String, index: { unique: true, sparse: true } },
  size: { type: Number, default: 0 }, bytesSent: { type: Number, default: 0 },
  counted: { type: Boolean, default: false },   // does it use quota?
  duplicate: { type: Boolean, default: false }, // repeat of a recent download, no extra quota
  refunded: Boolean, refundChecked: Boolean,
  day: String, month: String,                   // IST day (YYYY-MM-DD) and month (YYYY-MM)
  remainingDay: Number, remainingMonth: Number, // quota left after this download started
  expiresAt: Date, startedAt: Date, completedAt: Date, lastActive: Date,
  deviceId: String, ip: String, browser: String, os: String, deviceType: String, deviceModel: String,
}, { timestamps: true }).index({ user: 1, day: 1, counted: 1 }).index({ user: 1, createdAt: -1 }));

// ---- Task 6: comments ----
const oid = { type: Schema.Types.ObjectId };
export const Comment = model("Comment", new Schema({
  video: ref("Video"), user: ref("User"), parent: { ...oid, ref: "Comment", default: null, index: true },
  text: { type: String, required: true }, norm: String, script: String, location: String,
  likes: [oid], dislikes: [oid], mentions: [{ ...oid, ref: "User" }],
  edited: { type: Boolean, default: false }, editedAt: Date,
  version: { type: Number, default: 0 },                    // blocks two simultaneous edits from overwriting each other
  history: [{ text: String, at: Date }],                    // every earlier version of the text
  deleted: { type: Boolean, default: false }, deletedAt: Date,
  status: { type: String, enum: ["visible", "flagged", "removed"], default: "visible" }, // flagged = waiting for admin review
  reportCount: { type: Number, default: 0 },
}, { timestamps: true }).index({ video: 1, createdAt: -1 }).index({ norm: 1, createdAt: -1 }));

export const CommentReport = model("CommentReport", new Schema({
  comment: ref("Comment"), reporter: ref("User"),
  reason: { type: String, enum: ["spam", "harassment", "offensive", "other"], required: true }, note: String,
  status: { type: String, enum: ["open", "dismissed", "actioned"], default: "open" },
  resolvedBy: { ...oid, ref: "User" }, resolvedAt: Date, resolution: String,
}, { timestamps: true }).index({ comment: 1, reporter: 1 }, { unique: true })); // one report per user per comment

export const ModerationLog = model("ModerationLog", new Schema({
  actor: { ...oid, ref: "User" }, targetUser: { ...oid, ref: "User" }, comment: { ...oid, ref: "Comment" },
  action: String, // reported, auto_blocked, report_dismissed, comment_removed, comment_restored, comment_deleted_by_author
  reason: String, text: String,
}, { timestamps: true }).index({ createdAt: -1 }).index({ actor: 1, action: 1, createdAt: -1 }));

export const Captcha = model("Captcha", new Schema({ hash: String, expiresAt: { type: Date, index: { expireAfterSeconds: 0 } } }));
export const Translation = model("Translation", new Schema({
  comment: ref("Comment"), version: Number, lang: String, text: String, detected: String,
}).index({ comment: 1, version: 1, lang: 1 }, { unique: true }));

// ---- Task 1: meetings (records only; live state is kept in memory by meeting.js) ----
export const Meeting = model("Meeting", new Schema({
  roomId: { type: String, unique: true, required: true },
  host: ref("User"), passcodeHash: String, endedAt: Date,
  participants: [{ user: { type: Schema.Types.ObjectId, ref: "User" }, name: String, joinedAt: Date }],
}, { timestamps: true }));

// ---- YouTube-style features: channels, watch later, playlists ----
export const ChannelSub = model("ChannelSub", new Schema({ subscriber: ref("User"), channel: ref("User") }, { timestamps: true })
  .index({ subscriber: 1, channel: 1 }, { unique: true }).index({ channel: 1 }));
export const WatchLater = model("WatchLater", new Schema({ user: ref("User"), video: ref("Video") }, { timestamps: true })
  .index({ user: 1, video: 1 }, { unique: true }));
export const Playlist = model("Playlist", new Schema({
  user: ref("User"), name: { type: String, required: true, trim: true, maxlength: 80 },
  videos: [{ video: { type: Schema.Types.ObjectId, ref: "Video" }, addedAt: { type: Date, default: Date.now } }],
}, { timestamps: true }).index({ user: 1, updatedAt: -1 }));

// Captions / subtitles. Stored as WebVTT text in the database (not on the disk), so they survive Render restarts.
export const Caption = model("Caption", new Schema({
  video: { type: Schema.Types.ObjectId, ref: "Video", index: true },
  lang: { type: String, required: true }, label: { type: String, default: "" }, src: { type: String, default: "" },
  vtt: { type: String, required: true },
}, { timestamps: true }).index({ video: 1, lang: 1 }, { unique: true }));
