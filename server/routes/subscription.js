import { Router } from "express";
import crypto from "crypto";
import { Subscription, Payment, User } from "../models.js";
import { auth, h } from "../middleware.js";
import { PLANS, PERIODS, compare, POLICIES } from "../plans.js";
import { quote, activate, currentSub, scheduledSubs, syncPlan, httpErr, siteUrl, emailInvoice } from "../billing.js";
import { trySendMail } from "../mailer.js";
import { cancelEmail } from "../emailTemplates.js";
import { invoicePdf } from "../invoicePdf.js";

const r = Router();
const KEY = () => process.env.RAZORPAY_KEY_ID, SECRET = () => process.env.RAZORPAY_KEY_SECRET;

async function razorpay(path, method = "GET", body) {
  if (!KEY() || !SECRET()) throw httpErr(503, "Payments are not set up yet. Add RAZORPAY_KEY_ID and RAZORPAY_KEY_SECRET to server/.env");
  let res;
  try {
    res = await fetch((process.env.RAZORPAY_API_BASE || "https://api.razorpay.com/v1") + path, {
      method, signal: AbortSignal.timeout(10000),
      headers: { Authorization: "Basic " + Buffer.from(`${KEY()}:${SECRET()}`).toString("base64"), "Content-Type": "application/json" },
      body: body ? JSON.stringify(body) : undefined,
    });
  } catch { throw httpErr(502, "Could not reach the payment gateway. Check your connection and try again."); }
  const d = await res.json().catch(() => ({}));
  if (!res.ok) throw httpErr(502, d.error?.description || "Payment gateway error");
  return d;
}

r.get("/plans", (_q, res) => res.json({ plans: PLANS, periods: PERIODS, compare: compare(), policies: POLICIES }));

// Razorpay webhook (optional): confirms a payment even if the browser closed before /verify ran.
// Set RAZORPAY_WEBHOOK_SECRET and add <your-api>/api/subscription/webhook in the Razorpay dashboard (events: payment.captured, order.paid, payment.failed).
r.post("/webhook", h(async (req, res) => {
  const secret = process.env.RAZORPAY_WEBHOOK_SECRET;
  if (!secret) return res.status(503).json({ message: "Webhook is not configured" });
  const sig = String(req.headers["x-razorpay-signature"] || "");
  const expected = crypto.createHmac("sha256", secret).update(req.rawBody || "").digest("hex");
  const a = Buffer.from(expected), b = Buffer.from(sig);
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return res.status(400).json({ message: "Invalid signature" });
  const pay = req.body?.payload?.payment?.entity, ord = req.body?.payload?.order?.entity;
  const orderId = pay?.order_id || ord?.id;
  const rec = orderId && (await Payment.findOne({ orderId }));
  if (rec && ["payment.captured", "order.paid"].includes(req.body.event) && pay?.id) await activate(rec, pay.id);
  else if (rec && req.body.event === "payment.failed") await Payment.updateOne({ _id: rec._id, status: "created" }, { status: "failed", failReason: pay?.error_description || "Payment failed" });
  res.json({ ok: true });
}));

r.use(auth);

// Subscription dashboard data
r.get("/me", h(async (req, res) => {
  const u = await syncPlan(await User.findById(req.uid));
  const cur = await currentSub(u._id), scheduled = await scheduledSubs(u._id);
  res.json({
    plan: u.plan, features: PLANS[u.plan], current: cur, scheduled,
    status: cur ? (cur.status === "cancelled" ? "cancelled" : "active") : "free",
    daysLeft: cur ? Math.ceil((cur.expiryDate - new Date()) / 864e5) : 0,
    totalDays: cur ? Math.round((cur.expiryDate - cur.startDate) / 864e5) : 0,
    nextRenewal: cur && cur.status !== "cancelled" ? cur.expiryDate : null,
  });
}));

r.get("/history", h(async (req, res) => res.json(await Payment.find({ user: req.uid }).sort("-createdAt").limit(100))));

r.post("/quote", h(async (req, res) => res.json(await quote(req.uid, req.body?.plan, req.body?.period))));

// Creates the Razorpay order on the server (the amount cannot be changed from the browser)
r.post("/order", h(async (req, res) => {
  const { plan, period } = req.body || {};
  const recent = await Payment.findOne({ user: req.uid, plan, period, status: "paid", paidAt: { $gt: new Date(Date.now() - 120e3) } });
  if (recent) throw httpErr(409, "You just purchased this plan. Check your Subscription page.");
  const q = await quote(req.uid, plan, period);
  // Duplicate attempts (double click, second tab) reuse the same open order
  const open = await Payment.findOne({ user: req.uid, plan, period, status: "created", amount: q.amount * 100, createdAt: { $gt: new Date(Date.now() - 15 * 60e3) } });
  if (open) return res.json({ orderId: open.orderId, amount: open.amount, currency: open.currency, keyId: KEY(), action: open.action, reused: true });
  const o = await razorpay("/orders", "POST", { amount: q.amount * 100, currency: "INR", receipt: `rcpt_${Date.now()}`, notes: { user: String(req.uid), plan, period, action: q.action } });
  await Payment.create({ user: req.uid, orderId: o.id, plan, period, action: q.action, amount: o.amount, credit: q.credit, currency: o.currency });
  res.json({ orderId: o.id, amount: o.amount, currency: o.currency, keyId: KEY(), action: q.action });
}));

// Payment verification: the plan is activated only after the signature is valid
r.post("/verify", h(async (req, res) => {
  const { razorpay_order_id: oid, razorpay_payment_id: pid, razorpay_signature: sig } = req.body || {};
  const pay = oid && (await Payment.findOne({ orderId: oid, user: req.uid }));
  if (!pay || !pid || !sig) throw httpErr(404, "Payment not found");
  if (pay.status === "paid") return res.json({ ok: true, already: true, invoiceNo: pay.invoiceNo, id: pay._id });
  const expected = crypto.createHmac("sha256", SECRET() || "").update(`${oid}|${pid}`).digest("hex");
  const a = Buffer.from(expected), b = Buffer.from(String(sig));
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
    await Payment.updateOne({ _id: pay._id, status: { $ne: "paid" } }, { status: "failed", failReason: "Payment verification failed" });
    throw httpErr(400, "Payment verification failed. If money was deducted, it will be refunded by Razorpay.");
  }
  const out = await activate(pay, pid);
  res.json({ ok: true, already: out.already, invoiceNo: out.payment.invoiceNo, id: out.payment._id });
}));

// Network interruption after paying: ask Razorpay whether the order was paid and activate
r.post("/sync", h(async (req, res) => {
  const pay = await Payment.findOne({ orderId: req.body?.orderId, user: req.uid });
  if (!pay) throw httpErr(404, "Payment not found");
  if (pay.status === "paid") return res.json({ ok: true, status: "paid", invoiceNo: pay.invoiceNo, id: pay._id });
  const list = await razorpay(`/orders/${pay.orderId}/payments`);
  const done = list.items?.find((x) => x.status === "captured");
  if (!done) return res.json({ ok: true, status: pay.status });
  const out = await activate(pay, done.id);
  res.json({ ok: true, status: "paid", invoiceNo: out.payment.invoiceNo, id: out.payment._id });
}));

// Failed or cancelled checkout (reported by the browser, kept for billing history)
r.post("/payment-failed", h(async (req, res) => {
  const { orderId, reason, cancelled } = req.body || {};
  await Payment.updateOne({ orderId, user: req.uid, status: "created" }, { status: cancelled ? "cancelled" : "failed", failReason: String(reason || "").slice(0, 200) });
  res.json({ ok: true });
}));

// Cancel: plan stays active until expiry, scheduled changes are removed
r.post("/cancel", h(async (req, res) => {
  const cur = await currentSub(req.uid);
  if (!cur) throw httpErr(400, "You are on the Free plan. Nothing to cancel.");
  await Subscription.updateMany({ user: req.uid, status: "active", startDate: { $gt: new Date() } }, { status: "void" });
  cur.status = "cancelled"; await cur.save();
  const user = await User.findById(req.uid);
  const exp = cur.expiryDate.toLocaleString("en-IN", { timeZone: "Asia/Kolkata", dateStyle: "long" });
  trySendMail({ to: user.email, subject: `Your ${PLANS[cur.plan].name} plan was cancelled`, ...cancelEmail({ name: user.name, plan: PLANS[cur.plan].name, expiry: exp, url: siteUrl("/subscription") }) });
  res.json({ ok: true, expiryDate: cur.expiryDate });
}));

r.get("/invoice/:id", h(async (req, res) => {
  const pay = await Payment.findOne({ _id: req.params.id, user: req.uid, status: "paid" });
  if (!pay) throw httpErr(404, "Invoice not found");
  const [sub, user] = [await Subscription.findById(pay.subscription), await User.findById(req.uid)];
  const payment = pay.toObject(); delete payment.emailError;   // the technical reason stays in the server logs and the database
  res.json({ payment, subscription: sub, user: { name: user.name, email: user.email }, support: process.env.SUPPORT_EMAIL || process.env.SMTP_USER || "" });
}));

// "Send the receipt to my e-mail again" (works only for the user's own paid invoices; max one request per 30 seconds)
const lastResend = new Map();
r.post("/invoice/:id/email", h(async (req, res) => {
  const pay = await Payment.findOne({ _id: req.params.id, user: req.uid, status: "paid" });
  if (!pay) throw httpErr(404, "Invoice not found");
  if (Date.now() - (lastResend.get(String(pay._id)) || 0) < 30e3) throw httpErr(429, "Please wait a few seconds before sending it again.");
  lastResend.set(String(pay._id), Date.now());
  const [sub, user] = [await Subscription.findById(pay.subscription), await User.findById(req.uid)];
  const ok = await emailInvoice(user, pay, sub);
  const fresh = await Payment.findById(pay._id);
  if (!ok) throw httpErr(503, "The receipt could not be e-mailed yet. " + (process.env.NODE_ENV === "production" ? "Please try again in a few minutes." : fresh.emailError));
  res.json({ ok: true, email: user.email });
}));

// Invoice as a PDF file (the same PDF that is attached to the receipt e-mail)
r.get("/invoice/:id/pdf", h(async (req, res) => {
  const pay = await Payment.findOne({ _id: req.params.id, user: req.uid, status: "paid" });
  if (!pay) throw httpErr(404, "Invoice not found");
  const [sub, user] = [await Subscription.findById(pay.subscription), await User.findById(req.uid)];
  const buf = await invoicePdf({ payment: pay, subscription: sub, user: { name: user.name, email: user.email }, support: process.env.SUPPORT_EMAIL || process.env.SMTP_USER || "", appName: process.env.APP_NAME || "YouTube" });
  res.set({ "Content-Type": "application/pdf", "Content-Disposition": `attachment; filename="${sub.invoiceNo}.pdf"`, "Content-Length": buf.length }).end(buf);
}));

export default r;
