// End-to-end test for Task 2 (download management) and Task 3 (subscriptions + Razorpay).
// Real MongoDB, real HTTP, real SMTP (a local mail server captures the e-mails), and a local mock of the Razorpay API
// that checks the credentials and returns orders. Needs a running MongoDB (MONGO_URI_BASE, default 127.0.0.1:27017).
// Run:  node test/billing.test.js
import { spawn } from "child_process";
import net from "net";
import fs from "fs";
import os from "os";
import http from "http";
import path from "path";
import crypto from "crypto";
import { fileURLToPath } from "url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const MONGO = process.env.MONGO_URI_BASE || "mongodb://127.0.0.1:27017";
const DB = "yt_bill_" + Date.now();
const SECRET = "test_secret_" + crypto.randomBytes(24).toString("hex");
const RZP_KEY = "rzp_test_abc123", RZP_SECRET = "rzp_secret_xyz789", WH_SECRET = "whsec_test_1";
const UPLOADS = fs.mkdtempSync(path.join(os.tmpdir(), "yt-bill-"));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const freePort = () => new Promise((res) => { const s = net.createServer().listen(0, () => { const p = s.address().port; s.close(() => res(p)); }); });
let pass = 0, fail = 0;
const ok = (c, name, extra) => { c ? pass++ : fail++; console.log(c ? "PASS" : "FAIL", name, !c && extra !== undefined ? "-> " + JSON.stringify(extra).slice(0, 400) : ""); };

// ---------- local SMTP server ----------
const { SMTPServer } = await import("smtp-server"), { simpleParser } = await import("mailparser");
const mails = [];
const smtpPort = await freePort();
await new Promise((res) => new SMTPServer({
  authOptional: true, allowInsecureAuth: true, disabledCommands: ["STARTTLS"],
  onAuth: (a, _s, cb) => (a.username === "mailer@test.local" && a.password === "apppasswordok" ? cb(null, { user: a.username }) : cb(new Error("Invalid login"))),
  onData: (stream, _s, cb) => simpleParser(stream).then((m) => { mails.push({ to: m.to.text, subject: m.subject, text: m.text, html: m.html || "", attachments: (m.attachments || []).map((a) => ({ filename: a.filename, type: a.contentType, content: a.content })) }); cb(); }),
}).listen(smtpPort, "127.0.0.1", res));
const mailsTo = (to, from = 0) => mails.slice(from).filter((m) => m.to.includes(to));
const waitMail = async (to, n = 1, from = 0) => { for (let i = 0; i < 60; i++) { if (mailsTo(to, from).length >= n) break; await sleep(100); } return mailsTo(to, from); };

// waits for an e-mail to this address whose subject matches (receipts of earlier purchases may still be arriving)
const subj = (to, re, from = 0) => mailsTo(to, from).filter((m) => re.test(m.subject));
const waitSubj = async (to, re, from = 0) => { for (let i = 0; i < 60 && !subj(to, re, from).length; i++) await sleep(100); return subj(to, re, from); };

// ---------- mock Razorpay API ----------
const rz = { orders: [], captured: {}, badAuth: 0 };
const rzPort = await freePort();
http.createServer((req, res) => {
  let body = ""; req.on("data", (c) => (body += c));
  req.on("end", () => {
    const send = (code, d) => { res.writeHead(code, { "Content-Type": "application/json" }); res.end(JSON.stringify(d)); };
    if (req.headers.authorization !== "Basic " + Buffer.from(`${RZP_KEY}:${RZP_SECRET}`).toString("base64")) { rz.badAuth++; return send(401, { error: { description: "Authentication failed" } }); }
    if (req.method === "POST" && req.url === "/orders") { const b = JSON.parse(body), o = { id: "order_" + crypto.randomBytes(6).toString("hex"), amount: b.amount, currency: b.currency, status: "created", notes: b.notes }; rz.orders.push(o); return send(200, o); }
    const m = /^\/orders\/([^/]+)\/payments$/.exec(req.url);
    if (req.method === "GET" && m) return send(200, { items: rz.captured[m[1]] ? [{ id: rz.captured[m[1]], status: "captured" }] : [{ id: "pay_failed1", status: "failed" }] });
    send(404, {});
  });
}).listen(rzPort, "127.0.0.1");

// The test process uses the same models/mailer as the server, so it needs the same environment
Object.assign(process.env, { JWT_SECRET: SECRET, UPLOAD_DIR: UPLOADS, SMTP_HOST: "127.0.0.1", SMTP_PORT: String(smtpPort), SMTP_USER: "mailer@test.local", SMTP_PASS: "apppasswordok", MAIL_FROM: "", MAIL_MODE: "", NODE_ENV: "", SUPPORT_EMAIL: "support@test.local", APP_NAME: "YouTube", CLIENT_URL: "http://localhost:5173" });

const envFor = (extra = {}) => ({
  PATH: process.env.PATH, MONGO_URI: `${MONGO}/${DB}`, JWT_SECRET: SECRET, CLIENT_URL: "http://localhost:5173", ADMIN_EMAIL: "admin@example.com", GEO_LOOKUP: "off", UPLOAD_DIR: UPLOADS,
  SMTP_HOST: "127.0.0.1", SMTP_PORT: String(smtpPort), SMTP_USER: "mailer@test.local", SMTP_PASS: "apppasswordok", SUPPORT_EMAIL: "support@test.local", APP_NAME: "YouTube",
  RAZORPAY_KEY_ID: RZP_KEY, RAZORPAY_KEY_SECRET: RZP_SECRET, RAZORPAY_API_BASE: `http://127.0.0.1:${rzPort}`, RAZORPAY_WEBHOOK_SECRET: WH_SECRET, TRANSCODE: "off", ...extra,
});
async function start(extra = {}) {
  const port = await freePort(), p = spawn("node", ["index.js"], { cwd: ROOT, env: { ...envFor(extra), PORT: String(port) } }); let log = "";
  p.stdout.on("data", (d) => (log += d)); p.stderr.on("data", (d) => (log += d));
  for (let i = 0; i < 100 && !log.includes("API running") && p.exitCode === null; i++) await sleep(100);
  return { port, base: `http://127.0.0.1:${port}/api`, logs: () => log, stop: () => new Promise((r) => { if (p.exitCode !== null) return r(); p.once("exit", r); p.kill(); }) };
}
const S = await start();
const DEVICE = { "x-device-id": "test-device-1" };
const call = async (method, p, { token, body, headers, srv = S, raw } = {}) => {
  const r = await fetch(srv.base + p, { method, headers: { ...DEVICE, ...(body ? { "Content-Type": "application/json" } : {}), ...(token ? { Authorization: "Bearer " + token } : {}), ...headers }, body: body ? JSON.stringify(body) : undefined });
  if (raw) return r;
  const text = await r.text(); let j = {}; try { j = JSON.parse(text); } catch {}
  return { status: r.status, j, text, headers: r.headers };
};

const mongoose = (await import("mongoose")).default;
await mongoose.connect(`${MONGO}/${DB}`);
const M = await import("../models.js"), { sign } = await import("../middleware.js"), B = await import("../billing.js");

let n = 0;
const mkUser = async (name, email, extra = {}) => {
  const u = await M.User.create({ name, email, password: "x", username: "u" + ++n + crypto.randomBytes(2).toString("hex"), emailVerified: true, ...extra });
  const s = await M.Session.create({ user: u._id, deviceId: "test-device-1" });
  return { id: String(u._id), token: sign(u, s._id), email };
};
const mkVideo = async (owner, title, { premium = false, size = 400_000, status = "ready", fill } = {}) => {
  const file = crypto.randomBytes(6).toString("hex") + ".mp4";
  fs.writeFileSync(path.join(UPLOADS, file), fill === "zero" ? Buffer.alloc(size) : crypto.randomBytes(size));
  return await M.Video.create({ title, file, mime: "video/mp4", owner, premium, status, duration: 10 });
};
const sigFor = (order, pay, secret = RZP_SECRET) => crypto.createHmac("sha256", secret).update(`${order}|${pay}`).digest("hex");
const dayMs = 864e5;

const creator = await mkUser("Creator", "creator@example.com");
const admin = await mkUser("Admin", "admin@example.com", { role: "admin" });
const getFile = async (pathStr, headers) => { const r = await fetch(S.base + pathStr, { headers }); return { r, buf: Buffer.from(await r.arrayBuffer()) }; };
const quota = async (t) => (await call("GET", "/downloads", { token: t })).j;
const dlReq = (t, v) => call("POST", "/downloads/request", { token: t, body: { videoId: String(v._id ?? v) } });

// =============================== TASK 2: DOWNLOADS ===============================
console.log("\n== Task 2: plan limits, quota, duplicates ==");
const free = await mkUser("Free Fiona", "fiona@example.com");
const [v1, v2, v3] = [await mkVideo(creator.id, "Video One"), await mkVideo(creator.id, "Video Two"), await mkVideo(creator.id, "Video Three")];
let r = await call("POST", "/downloads/request", { body: { videoId: String(v1._id) } });
ok(r.status === 401, "download request without signing in -> 401", r.status);
r = await fetch(S.base + "/downloads/file/notarealticket"); ok(r.status === 410, "unknown or expired download link -> 410", r.status);
let q = (await quota(free.token)).quota;
ok(q.plan === "free" && q.perDay === 1 && q.remainingDay === 1, "Free plan: exactly 1 download per day", q);
r = await dlReq(free.token, v1);
ok(r.status === 200 && r.j.path && r.j.remainingDay === 0, "Free user: first download is allowed", r.j);
const first = await getFile(r.j.path);
ok(first.r.status === 200 && first.buf.length === 400_000 && first.r.headers.get("content-disposition")?.includes("Video One"), "file is streamed completely with the video title as file name", [first.r.status, first.buf.length]);
await sleep(300);
let d1 = await M.Download.findOne({ user: free.id, video: v1._id, counted: true });
ok(d1?.status === "completed" && d1.completedAt && d1.size === 400_000, "download is marked completed with its size", d1?.status);
ok(d1.plan === "free" && d1.browser && d1.os && d1.deviceType && d1.deviceId === "test-device-1" && typeof d1.ip === "string" && d1.createdAt && d1.remainingDay === 0 && d1.remainingMonth === 9 && String(d1.user) === free.id && String(d1.video) === String(v1._id), "audit record keeps user, video, time, IP, device, browser, plan and remaining quota", { plan: d1.plan, b: d1.browser, os: d1.os, ip: d1.ip });
r = await dlReq(free.token, v2);
ok(r.status === 429 && r.j.code === "quota" && /reset/i.test(r.j.message), "Free user: second video on the same day is blocked with a clear message", r.j);
ok(!!(await M.Download.findOne({ user: free.id, video: v2._id, status: "blocked" })), "the blocked attempt is kept in the audit trail");
await dlReq(free.token, v2); await dlReq(free.token, v2); await dlReq(free.token, v2);
ok((await M.Download.countDocuments({ user: free.id, video: v2._id, status: "blocked" })) === 1, "refreshing a blocked request many times does not flood the audit log");
r = await dlReq(free.token, v1);
ok(r.status === 200 && r.j.duplicate === true, "same video again within 24 hours is a duplicate (allowed, no extra quota)", r.j);
await getFile(r.j.path); await sleep(200);
q = (await quota(free.token)).quota;
ok(q.usedDay === 1 && q.remainingDay === 0, "duplicate download does not use quota again", q);
let allowed = 0; for (let i = 0; i < 4; i++) { const x = await dlReq(free.token, v1); if (x.status === 200) { allowed++; await getFile(x.j.path); await sleep(150); } else r = x; }
ok(allowed <= 1 && r.status === 429 && r.j.code === "repeat", "duplicates are capped (no unlimited downloads of one video)", { allowed, status: r.status, code: r.j.code });
// a different video is still blocked even though duplicates were used
r = await dlReq(free.token, v3); ok(r.status === 429 && r.j.code === "quota", "Free user still cannot download a second video today");

console.log("\n== quota reset ==");
await M.Download.updateMany({ user: free.id }, { day: "2000-01-01", month: "2000-01" });
q = (await quota(free.token)).quota;
ok(q.remainingDay === 1 && q.remainingMonth === 10, "quota is back to full when a new day starts", q);
r = await dlReq(free.token, v2); ok(r.status === 200, "download is allowed again on the new day", r.j);
await getFile(r.j.path);

console.log("\n== refresh, double click, two devices at once ==");
const ann = await mkUser("Ann Bronze", "ann@example.com");
await M.Subscription.create({ user: ann.id, plan: "bronze", period: "monthly", startDate: new Date(Date.now() - 1000), expiryDate: new Date(Date.now() + 30 * dayMs), status: "active", amount: 99, currency: "INR", orderId: "o_ann", paymentId: "p_ann", invoiceNo: "INV-ANN" });
const [a, b] = await Promise.all([dlReq(ann.token, v1), dlReq(ann.token, v1)]);
ok(a.status === 200 && b.status === 200, "two requests for the same video at the same moment both get an answer", [a.status, b.status]);
const files = await Promise.all([getFile(a.j.path), getFile(b.j.path)]);
await sleep(300);
q = (await quota(ann.token)).quota;
ok(q.plan === "bronze" && q.perDay === 5 && q.usedDay === 1, "Bronze plan: higher limit (5/day) and two simultaneous requests use the quota only once", q);
ok(files.some((f) => f.r.status === 200 && f.buf.length === 400_000), "the download still completes");
const [h1, h2] = [await mkVideo(creator.id, "Big A", { size: 30_000_000, fill: "zero" }), await mkVideo(creator.id, "Big B", { size: 30_000_000, fill: "zero" })];
const h3 = await mkVideo(creator.id, "Big C", { size: 30_000_000, fill: "zero" });
const open = [];
for (const v of [h1, h2]) { const x = await dlReq(ann.token, v); const ctl = new AbortController(); const f = await fetch(S.base + x.j.path, { signal: ctl.signal }); open.push({ ctl, f, id: x.j.path }); }
r = await dlReq(ann.token, h3);
let third = r; if (r.status === 200) third = await fetch(S.base + r.j.path).then(async (x) => ({ status: x.status, j: await x.json().catch(() => ({})) }));
ok(open.every((o) => o.f.status === 200) && third.status === 429, "Bronze allows 2 downloads at the same time; a third one is refused", [open.map((o) => o.f.status), third.status, third.j]);
open.forEach((o) => o.ctl.abort()); await sleep(400);

console.log("\n== interrupted and failed downloads ==");
const ivy = await mkUser("Ivy Bronze", "ivy@example.com");
await M.Subscription.create({ user: ivy.id, plan: "bronze", period: "monthly", startDate: new Date(Date.now() - 1000), expiryDate: new Date(Date.now() + 30 * dayMs), status: "active", amount: 99, currency: "INR", orderId: "o_ivy", paymentId: "p_ivy", invoiceNo: "INV-IVY" });
const big = await mkVideo(creator.id, "Interrupted Movie", { size: 80_000_000, fill: "zero" });
r = await dlReq(ivy.token, big); const ticketPath = r.j.path;
let ctl = new AbortController(); let resp = await fetch(S.base + ticketPath, { signal: ctl.signal }); const rd = resp.body.getReader(); const firstChunk = await rd.read(); ctl.abort(); await sleep(500);
await M.Download.updateOne({ ticket: ticketPath.split("/").pop() }, { lastActive: new Date(Date.now() - 300e3) });
let list = (await call("GET", "/downloads", { token: ivy.token })).j;
ok(list.items.find((x) => x.video?._id === String(big._id))?.status === "interrupted", "a download that stops mid-way is shown as Interrupted", list.items.map((x) => x.status));
const got = firstChunk.value.length;
const resumed = await getFile(ticketPath, { Range: `bytes=${got}-` });
await sleep(400);
list = (await call("GET", "/downloads", { token: ivy.token })).j;
ok(resumed.r.status === 206 && got + resumed.buf.length === 80_000_000, "the same link resumes from where it stopped (Range request)", [resumed.r.status, got + resumed.buf.length]);
ok(list.items.find((x) => x.video?._id === String(big._id))?.status === "completed", "after resuming, the download becomes Completed", list.items.map((x) => x.status));
// failed to start: quota is given back
const doomed = await mkVideo(creator.id, "Never Started", { size: 80_000_000, fill: "zero" });
const before = (await quota(ivy.token)).quota.usedDay;
r = await dlReq(ivy.token, doomed); const tk = r.j.path.split("/").pop();
ctl = new AbortController(); resp = await fetch(S.base + r.j.path, { signal: ctl.signal }); const rd2 = resp.body.getReader(); await rd2.read(); ctl.abort(); await sleep(500);
const usedWhile = (await quota(ivy.token)).quota.usedDay;
await M.Download.updateOne({ ticket: tk }, { lastActive: new Date(Date.now() - 300e3), expiresAt: new Date(Date.now() - 1000), bytesSent: 1000 });
await call("GET", "/downloads", { token: ivy.token });
const after = (await quota(ivy.token)).quota.usedDay;
const failedRow = await M.Download.findOne({ ticket: tk });
ok(usedWhile === before + 1 && after === before && failedRow.refunded === true, "a download that never really started gives its quota back", { before, usedWhile, after });
// file missing on the server
const ghost = await mkVideo(creator.id, "Ghost"); fs.unlinkSync(path.join(UPLOADS, ghost.file));
r = await dlReq(ivy.token, ghost); ok(r.status === 404 && r.j.code === "missing", "video file missing on the server -> clear 404, no quota used", r.j);
const proc = await mkVideo(creator.id, "Still Processing", { status: "processing" });
r = await dlReq(ivy.token, proc); ok(r.status === 409 && r.j.code === "processing", "a video that is still processing cannot be downloaded", r.j);

console.log("\n== premium access, expiry, registered devices ==");
const prem = await mkVideo(creator.id, "Premium Course", { premium: true });
r = await dlReq(free.token, prem); ok(r.status === 403 && r.j.code === "premium", "Free user cannot download a premium video", r.j);
const sam = await mkUser("Sam Silver", "sam@example.com");
const samSub = await M.Subscription.create({ user: sam.id, plan: "silver", period: "monthly", startDate: new Date(Date.now() - 1000), expiryDate: new Date(Date.now() + 30 * dayMs), status: "active", amount: 199, currency: "INR", orderId: "o_sam", paymentId: "p_sam", invoiceNo: "INV-SAM" });
r = await dlReq(sam.token, prem); ok(r.status === 200, "Silver user can download a premium video", r.j);
const sq = (await quota(sam.token)).quota; ok(sq.perDay === 15 && sq.perMonth === 200, "Silver plan limits are 15/day and 200/month", sq);
const premTicket = r.j.path;
await M.Subscription.updateOne({ _id: samSub._id }, { expiryDate: new Date(Date.now() - 1000) });
const gone = await getFile(premTicket);
ok(gone.r.status === 403, "an open download link stops working when the subscription expires (authorization is checked again)", gone.r.status);
r = await dlReq(sam.token, prem); ok(r.status === 403 && r.j.code === "premium", "after expiry the user is on Free: premium downloads are refused", r.j);
q = (await call("GET", "/downloads", { token: sam.token })).j; ok(q.quota.plan === "free" && q.quota.perDay === 1 && q.planExpired === true, "after expiry the Downloads page shows Free limits and an expiry notice", q.quota);
const dev = await mkUser("Dev User", "dev@example.com");
await call("PUT", "/downloads/settings", { token: dev.token, body: { restrict: true } });
r = await dlReq(dev.token, v1); ok(r.status === 403 && r.j.code === "device", "restricted account: an unregistered device is refused", r.j);
await M.Device.create({ user: dev.id, deviceId: "test-device-1", trustedUntil: new Date(Date.now() + 5 * dayMs) });
r = await dlReq(dev.token, v1); ok(r.status === 200, "restricted account: a registered device is allowed", r.j);

console.log("\n== admin audit ==");
r = await call("GET", "/downloads/audit", { token: free.token }); ok(r.status === 403, "normal users cannot open the audit", r.status);
r = await call("GET", "/downloads/audit?status=blocked", { token: admin.token });
ok(r.status === 200 && r.j.length > 0 && r.j.every((x) => x.status === "blocked") && r.j[0].user?.email && r.j[0].ip !== undefined, "admin can filter the audit by status and sees user, IP and device", r.j[0]);
r = await call("GET", "/downloads/audit?email=fiona", { token: admin.token }); ok(r.j.length > 0 && r.j.every((x) => x.user.email === "fiona@example.com"), "audit can be filtered by user e-mail");
r = await call("GET", "/downloads/audit?format=csv", { token: admin.token });
ok(r.status === 200 && /text\/csv/.test(r.headers.get("content-type")) && r.text.split("\n")[0].includes("User ID") && r.text.includes("fiona@example.com") && r.text.includes("Video One"), "audit exports as CSV");

// =============================== TASK 3: SUBSCRIPTIONS ===============================
console.log("\n== Task 3: plans, order, verification ==");
r = await call("GET", "/subscription/plans");
ok(r.status === 200 && Object.keys(r.j.plans).join() === "free,bronze,silver,gold" && r.j.compare.length >= 8 && r.j.policies.length >= 5, "four plans, feature comparison and renewal policy are public", Object.keys(r.j));
ok(["monthly", "quarterly", "yearly"].every((k) => r.j.periods[k]) && r.j.plans.gold.price.yearly > r.j.plans.gold.price.monthly, "every plan has monthly, quarterly and yearly pricing");
ok(r.j.plans.free.downloadsPerDay < r.j.plans.bronze.downloadsPerDay && r.j.plans.bronze.downloadsPerDay < r.j.plans.silver.downloadsPerDay && r.j.plans.silver.downloadsPerDay < r.j.plans.gold.downloadsPerDay, "plans get progressively better limits");
r = await call("POST", "/subscription/order", { body: { plan: "bronze", period: "monthly" } }); ok(r.status === 401, "ordering without signing in -> 401");
const kim = await mkUser("Kim Buyer", "kim@example.com");
r = await call("POST", "/subscription/order", { token: kim.token, body: { plan: "free", period: "monthly" } }); ok(r.status === 400, "Free cannot be bought");
r = await call("POST", "/subscription/order", { token: kim.token, body: { plan: "diamond", period: "monthly" } }); ok(r.status === 400, "unknown plan is refused");
r = await call("POST", "/subscription/order", { token: kim.token, body: { plan: "bronze", period: "weekly" } }); ok(r.status === 400, "unknown period is refused");
r = await call("POST", "/subscription/quote", { token: kim.token, body: { plan: "bronze", period: "monthly" } });
ok(r.j.action === "new" && r.j.amount === 99 && r.j.credit === 0, "price quote for a new Bronze monthly plan is Rs 99", r.j);
r = await call("POST", "/subscription/order", { token: kim.token, body: { plan: "bronze", period: "monthly", amount: 1 } });
const o1 = r.j;
ok(r.status === 200 && o1.amount === 9900 && o1.currency === "INR" && o1.keyId === RZP_KEY && !JSON.stringify(o1).includes(RZP_SECRET), "order is created on the server at the real price (amount sent by the browser is ignored); secret key never leaves the server", o1);
ok(rz.orders.at(-1).amount === 9900 && rz.badAuth === 0, "Razorpay was called with the correct credentials and amount");
r = await call("POST", "/subscription/order", { token: kim.token, body: { plan: "bronze", period: "monthly" } });
ok(r.j.orderId === o1.orderId && r.j.reused === true && rz.orders.length === 1, "double click / second tab reuses the open order (no duplicate payment attempt)", r.j);
let me = (await call("GET", "/subscription/me", { token: kim.token })).j;
ok(me.plan === "free" && me.status === "free", "plan stays Free until the payment is verified");
let m0 = mails.length;
r = await call("POST", "/subscription/verify", { token: kim.token, body: { razorpay_order_id: o1.orderId, razorpay_payment_id: "pay_fake1", razorpay_signature: "deadbeef" } });
ok(r.status === 400 && /verification failed/i.test(r.j.message), "wrong payment signature is rejected", r.j);
me = (await call("GET", "/subscription/me", { token: kim.token })).j;
ok(me.plan === "free" && (await M.Subscription.countDocuments({ user: kim.id })) === 0 && (await M.Payment.findOne({ orderId: o1.orderId })).status === "failed", "forged payment activates nothing and is recorded as failed");
const other = await mkUser("Other User", "other@example.com");
r = await call("POST", "/subscription/verify", { token: other.token, body: { razorpay_order_id: o1.orderId, razorpay_payment_id: "pay_ok1", razorpay_signature: sigFor(o1.orderId, "pay_ok1") } });
ok(r.status === 404, "another user cannot verify or use someone else's order", r.status);
r = await call("POST", "/subscription/verify", { token: kim.token, body: { razorpay_order_id: o1.orderId, razorpay_payment_id: "pay_ok1", razorpay_signature: sigFor(o1.orderId, "pay_ok1") } });
ok(r.status === 200 && r.j.ok && /^INV-\d{6}-\d{5}$/.test(r.j.invoiceNo) && r.j.id, "correct signature: payment verified, invoice number issued", r.j);
const [rA, rB] = await Promise.all([1, 2].map(() => call("POST", "/subscription/verify", { token: kim.token, body: { razorpay_order_id: o1.orderId, razorpay_payment_id: "pay_ok1", razorpay_signature: sigFor(o1.orderId, "pay_ok1") } })));
await sleep(500);
const subs = await M.Subscription.find({ user: kim.id });
ok(rA.status === 200 && rB.status === 200 && subs.length === 1, "verifying twice (double click, retry, refresh) creates only one subscription", subs.length);
const s1 = subs[0];
ok(s1.plan === "bronze" && s1.period === "monthly" && s1.amount === 99 && s1.currency === "INR" && s1.orderId === o1.orderId && s1.paymentId === "pay_ok1" && /^INV-/.test(s1.invoiceNo) && s1.status === "active" && Math.round((s1.expiryDate - s1.startDate) / dayMs) === 30, "subscription stores payment ID, order ID, invoice number, amount, currency, start and expiry", s1);
me = (await call("GET", "/subscription/me", { token: kim.token })).j;
ok(me.plan === "bronze" && me.status === "active" && me.daysLeft >= 29 && me.nextRenewal && me.features.downloadsPerDay === 5, "dashboard shows active plan, days left, next renewal date and features", me);
const rec = await M.Payment.findOne({ orderId: o1.orderId });
ok(rec.status === "paid" && rec.paymentId === "pay_ok1" && rec.invoiceNo === s1.invoiceNo && rec.paidAt, "payment record is stored as paid with its IDs");

console.log("\n== receipt e-mail ==");
const kimMail = await waitMail("kim@example.com", 1, m0);
ok(kimMail.length === 1, "exactly one receipt e-mail is sent (not on double verify)", kimMail.length);
const km = kimMail[0] || {};
ok(km.subject?.includes(s1.invoiceNo) && km.html.includes("pay_ok1") && km.html.includes(o1.orderId) && km.html.includes("support@test.local") && /Valid until/.test(km.html) && km.html.includes("99.00") && /Bronze/.test(km.html), "e-mail has invoice number, payment ID, order ID, amount, validity and support contact");
ok(/Payment received/.test(km.text) && km.text.includes("support@test.local"), "e-mail also has a plain-text version");
const pdfA = km.attachments?.find((x) => x.type === "application/pdf");
ok(pdfA && pdfA.filename === `${s1.invoiceNo}.pdf` && pdfA.content.slice(0, 5).toString() === "%PDF-" && pdfA.content.length > 1500, "the invoice is attached to the e-mail as a real PDF", pdfA && pdfA.content.length);
ok((await M.Payment.findOne({ orderId: o1.orderId })).emailSent === true, "payment is marked as e-mailed");

console.log("\n== invoices ==");
r = await call("GET", `/subscription/invoice/${rec._id}`, { token: kim.token });
ok(r.status === 200 && r.j.subscription.invoiceNo === s1.invoiceNo && r.j.support === "support@test.local" && r.j.user.email === "kim@example.com", "invoice page data", r.j);
r = await call("GET", `/subscription/invoice/${rec._id}`, { token: other.token }); ok(r.status === 404, "other users cannot open this invoice");
r = await call("GET", `/subscription/invoice/${rec._id}/pdf`, { token: kim.token, raw: true });
const pdfBuf = Buffer.from(await r.arrayBuffer());
ok(r.status === 200 && r.headers.get("content-type") === "application/pdf" && pdfBuf.slice(0, 5).toString() === "%PDF-", "invoice downloads as a PDF file");
r = await call("GET", `/subscription/invoice/${rec._id}/pdf`, { token: other.token }); ok(r.status === 404, "other users cannot download this PDF");

console.log("\n== failed, cancelled and interrupted payments ==");
const lee = await mkUser("Lee Test", "lee@example.com");
let o = (await call("POST", "/subscription/order", { token: lee.token, body: { plan: "silver", period: "monthly" } })).j;
await call("POST", "/subscription/payment-failed", { token: lee.token, body: { orderId: o.orderId, reason: "Card declined" } });
let hist = (await call("GET", "/subscription/history", { token: lee.token })).j;
ok(hist[0].status === "failed" && hist[0].failReason === "Card declined" && (await call("GET", "/subscription/me", { token: lee.token })).j.plan === "free", "failed payment is kept in billing history and activates nothing", hist[0]);
o = (await call("POST", "/subscription/order", { token: lee.token, body: { plan: "silver", period: "monthly" } })).j;
await call("POST", "/subscription/payment-failed", { token: lee.token, body: { orderId: o.orderId, reason: "Payment window closed", cancelled: true } });
hist = (await call("GET", "/subscription/history", { token: lee.token })).j;
ok(hist[0].status === "cancelled", "cancelled payment is recorded as cancelled");
o = (await call("POST", "/subscription/order", { token: lee.token, body: { plan: "silver", period: "monthly" } })).j;
r = await call("POST", "/subscription/sync", { token: lee.token, body: { orderId: o.orderId } });
ok(r.j.status === "created" && (await call("GET", "/subscription/me", { token: lee.token })).j.plan === "free", "network drop before payment: sync finds no payment and activates nothing", r.j);
rz.captured[o.orderId] = "pay_late1";
m0 = mails.length;
r = await call("POST", "/subscription/sync", { token: lee.token, body: { orderId: o.orderId } });
ok(r.j.status === "paid" && (await call("GET", "/subscription/me", { token: lee.token })).j.plan === "silver", "network drop after paying: sync asks Razorpay and activates the plan", r.j);
ok((await waitMail("lee@example.com", 1, m0)).length === 1, "recovered payment also gets its receipt e-mail");
r = await call("POST", "/subscription/sync", { token: lee.token, body: { orderId: o.orderId } }); await sleep(300);
ok((await M.Subscription.countDocuments({ user: lee.id })) === 1, "syncing again does not create a second subscription");
r = await call("POST", "/subscription/order", { token: lee.token, body: { plan: "silver", period: "monthly" } });
ok(r.status === 409, "buying the same plan again right after paying is refused (accidental duplicate payment)", r.j);

console.log("\n== Razorpay webhook ==");
const wh = await mkUser("Web Hook", "webhook@example.com");
o = (await call("POST", "/subscription/order", { token: wh.token, body: { plan: "gold", period: "yearly" } })).j;
ok(o.amount === 279900, "Gold yearly costs Rs 2799", o.amount);
const evt = JSON.stringify({ event: "payment.captured", payload: { payment: { entity: { id: "pay_wh1", order_id: o.orderId, status: "captured" } } } });
const hook = (body, sig) => fetch(S.base + "/subscription/webhook", { method: "POST", headers: { "Content-Type": "application/json", "x-razorpay-signature": sig }, body });
let w = await hook(evt, "bad"); ok(w.status === 400, "webhook with a wrong signature is rejected");
ok((await call("GET", "/subscription/me", { token: wh.token })).j.plan === "free", "...and activates nothing");
w = await hook(evt, crypto.createHmac("sha256", WH_SECRET).update(evt).digest("hex"));
ok(w.status === 200 && (await call("GET", "/subscription/me", { token: wh.token })).j.plan === "gold", "webhook with the right signature activates the plan even though the browser never came back");
await hook(evt, crypto.createHmac("sha256", WH_SECRET).update(evt).digest("hex")); await sleep(200);
ok((await M.Subscription.countDocuments({ user: wh.id })) === 1, "webhook sent twice by Razorpay creates one subscription");

console.log("\n== upgrade, renew, downgrade, cancel ==");
const pat = await mkUser("Pat Plans", "pat@example.com");
const buy = async (u, plan, period = "monthly") => {
  const ord = (await call("POST", "/subscription/order", { token: u.token, body: { plan, period } })).j;
  if (!ord.orderId) return ord;
  const pid = "pay_" + crypto.randomBytes(5).toString("hex");
  const v = await call("POST", "/subscription/verify", { token: u.token, body: { razorpay_order_id: ord.orderId, razorpay_payment_id: pid, razorpay_signature: sigFor(ord.orderId, pid) } });
  return { ...ord, verify: v };
};
await buy(pat, "bronze");
await M.Payment.updateMany({ user: pat.id }, { paidAt: new Date(Date.now() - 600e3) });   // allow immediate follow-up purchases
await M.Subscription.updateOne({ user: pat.id }, { startDate: new Date(Date.now() - 10 * dayMs), expiryDate: new Date(Date.now() + 20 * dayMs) });
r = await call("POST", "/subscription/quote", { token: pat.token, body: { plan: "silver", period: "monthly" } });
ok(r.j.action === "upgrade" && r.j.credit >= 60 && r.j.credit <= 70 && r.j.amount === 199 - r.j.credit, "upgrade price deducts the unused value of the current plan (about 20/30 of Rs 99)", r.j);
const up = await buy(pat, "silver");
me = (await call("GET", "/subscription/me", { token: pat.token })).j;
ok(up.verify.status === 200 && me.plan === "silver" && me.current.plan === "silver" && (await M.Subscription.find({ user: pat.id, status: "superseded" })).length === 1, "upgrade starts at once and the old plan is marked superseded", me.plan);
await M.Payment.updateMany({ user: pat.id }, { paidAt: new Date(Date.now() - 600e3) });
const exp1 = (await B.currentSub(pat.id)).expiryDate;
r = await call("POST", "/subscription/quote", { token: pat.token, body: { plan: "silver", period: "monthly" } });
ok(r.j.action === "renew" && Math.abs(new Date(r.j.startDate) - exp1) < 2000, "renewing the same plan starts after the current expiry date", r.j);
await buy(pat, "silver");
const renewed = await M.Subscription.find({ user: pat.id, plan: "silver" }).sort("startDate");
ok(renewed.length === 2 && Math.abs(renewed[1].startDate - exp1) < 2000 && Math.round((renewed[1].expiryDate - exp1) / dayMs) === 30, "renewal adds a new 30-day period after the old one (no days lost)");
me = (await call("GET", "/subscription/me", { token: pat.token })).j;
ok(me.plan === "silver" && me.scheduled.length === 1, "the renewal shows as scheduled while the current period runs");
// downgrade
const dan = await mkUser("Dan Down", "dan@example.com");
await buy(dan, "gold"); await M.Payment.updateMany({ user: dan.id }, { paidAt: new Date(Date.now() - 600e3) });
r = await call("POST", "/subscription/quote", { token: dan.token, body: { plan: "bronze", period: "monthly" } });
ok(r.j.action === "downgrade" && r.j.credit === 0, "downgrade has no credit and starts later", r.j);
await buy(dan, "bronze");
me = (await call("GET", "/subscription/me", { token: dan.token })).j;
ok(me.plan === "gold" && me.scheduled.length === 1 && me.scheduled[0].plan === "bronze", "after a downgrade the higher plan keeps running until it ends");
r = await call("POST", "/subscription/quote", { token: dan.token, body: { plan: "bronze", period: "quarterly" } });
ok(r.status === 409, "a second plan change is refused while one is already scheduled", r.j);
m0 = mails.length;
r = await call("POST", "/subscription/cancel", { token: dan.token });
me = (await call("GET", "/subscription/me", { token: dan.token })).j;
ok(r.status === 200 && me.plan === "gold" && me.status === "cancelled" && me.nextRenewal === null && me.scheduled.length === 0, "cancel keeps the plan until expiry, stops renewal and removes the scheduled change", me);
const cm = await waitSubj("dan@example.com", /cancelled/i, m0);
ok(cm.length === 1 && /keep all Gold benefits/.test(cm[0].html), "a cancellation e-mail is sent and says until when the plan stays active", cm.map((x) => x.subject));
r = await call("POST", "/subscription/cancel", { token: free.token }); ok(r.status === 400, "Free users have nothing to cancel");
await M.Payment.updateMany({ user: dan.id }, { paidAt: new Date(Date.now() - 600e3) });
await buy(dan, "gold");
me = (await call("GET", "/subscription/me", { token: dan.token })).j;
ok(me.status === "active", "renewing after a cancel makes the plan active again", me.status);

console.log("\n== premium access and automatic downgrade ==");
const zed = await mkUser("Zed Expiry", "zed@example.com");
await buy(zed, "silver");
const premVideo = await mkVideo(creator.id, "Zed Premium", { premium: true });
await M.Progress.create({ user: zed.id, video: premVideo._id, position: 5 });
await M.Comment.create({ video: premVideo._id, user: zed.id, text: "kept after expiry" });
let st = await fetch(`${S.base}/videos/${premVideo._id}/stream?t=${zed.token}`); await st.arrayBuffer();
ok(st.status === 200, "paid user can watch premium content");
st = await fetch(`${S.base}/videos/${premVideo._id}/stream?t=${free.token}`); const sj = await st.json();
ok(st.status === 403 && sj.code === "premium", "Free user cannot watch premium content (blocked on the server, not just hidden)", sj);
st = await fetch(`${S.base}/videos/${premVideo._id}/stream`); await st.arrayBuffer(); ok(st.status === 403, "guest cannot watch premium content");
await M.Subscription.updateOne({ user: zed.id }, { expiryDate: new Date(Date.now() - 1000) });
me = (await call("GET", "/subscription/me", { token: zed.token })).j;
const zedUser = await M.User.findById(zed.id);
ok(me.plan === "free" && me.status === "free" && zedUser.plan === "free", "expired subscription is downgraded to Free automatically", me.plan);
st = await fetch(`${S.base}/videos/${premVideo._id}/stream?t=${zed.token}`); await st.arrayBuffer(); ok(st.status === 403, "after expiry premium content is locked again");
ok((await M.Progress.countDocuments({ user: zed.id })) === 1 && (await M.Comment.countDocuments({ user: zed.id })) === 1 && !!(await M.Payment.findOne({ user: zed.id, status: "paid" })) && !!zedUser.email, "watch history, comments, account and billing history are all kept after expiry");

console.log("\n== automatic e-mails (reminder, ended notice, receipt retry) ==");
const rem = await mkUser("Rem Inder", "remind@example.com");
await buy(rem, "bronze");
await M.Subscription.updateOne({ user: rem.id }, { startDate: new Date(Date.now() - 28 * dayMs), expiryDate: new Date(Date.now() + 2 * dayMs) });
m0 = mails.length;
let lc = await B.runLifecycle();
let rm = await waitSubj("remind@example.com", /ends in 2 days/, m0);
ok(lc.reminders >= 1 && rm.length === 1 && rm[0].html.includes("/premium"), "reminder e-mail goes out 3 days before expiry, with a renew link", mailsTo("remind@example.com", m0).map((x) => x.subject));
lc = await B.runLifecycle(); await sleep(400);
ok(subj("remind@example.com", /ends in/, m0).length === 1, "the reminder is sent only once");
await M.Subscription.updateOne({ user: rem.id }, { expiryDate: new Date(Date.now() - 1000) });
m0 = mails.length;
lc = await B.runLifecycle();
rm = await waitSubj("remind@example.com", /has ended/, m0);
ok(lc.ended >= 1 && rm.length === 1 && /Free plan/.test(rm[0].text) && (await M.User.findById(rem.id)).plan === "free", "when the plan ends: user is moved to Free and gets an 'ended' e-mail that says data is safe", rm.map((x) => x.subject));
await B.runLifecycle(); await sleep(300);
ok(subj("remind@example.com", /has ended/, m0).length === 1, "the ended notice is sent only once");
await M.Payment.updateOne({ orderId: o1.orderId }, { emailSent: false });
m0 = mails.length;
lc = await B.runLifecycle();
ok(lc.receipts >= 1 && (await waitSubj("kim@example.com", /Payment receipt/, m0)).length === 1 && (await M.Payment.findOne({ orderId: o1.orderId })).emailSent === true, "a receipt that could not be e-mailed is sent again automatically");

console.log("\n== payment gateway down ==");
const S2 = await start({ RAZORPAY_API_BASE: "http://127.0.0.1:1" });
r = await call("POST", "/subscription/order", { srv: S2, token: kim.token, body: { plan: "gold", period: "monthly" } });
ok(r.status === 502 && /payment gateway/i.test(r.j.message) && !r.text.includes(RZP_SECRET), "gateway unreachable: clear error, nothing charged, no secret leaked", r.j);
const S3 = await start({ RAZORPAY_KEY_ID: "", RAZORPAY_KEY_SECRET: "", RAZORPAY_WEBHOOK_SECRET: "" });
r = await call("POST", "/subscription/order", { srv: S3, token: kim.token, body: { plan: "gold", period: "monthly" } });
ok(r.status === 503 && /RAZORPAY_KEY_ID/.test(r.j.message), "missing Razorpay keys: the error tells exactly what to set in .env", r.j);
r = await fetch(S3.base + "/subscription/webhook", { method: "POST", headers: { "Content-Type": "application/json" }, body: "{}" }); ok(r.status === 503, "webhook is off when no webhook secret is configured");
await S2.stop(); await S3.stop();
ok(!S.logs().includes(RZP_SECRET), "the Razorpay secret never appears in the server log");

console.log(`\n${pass} passed, ${fail} failed`);
await S.stop(); await mongoose.connection.dropDatabase(); await mongoose.disconnect();
fs.rmSync(UPLOADS, { recursive: true, force: true });
process.exit(fail ? 1 : 0);
