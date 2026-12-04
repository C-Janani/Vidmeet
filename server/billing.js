import jwt from "jsonwebtoken";
import { User, Session, Subscription, Payment, Counter, WatchDay } from "./models.js";
import { PLANS, PERIODS } from "./plans.js";
import { trySendMail, sendMailReason } from "./mailer.js";
import { receiptEmail, expiryEmail } from "./emailTemplates.js";
import { invoicePdf } from "./invoicePdf.js";

const DAY = 864e5;
const live = { status: { $in: ["active", "cancelled"] } };
export const httpErr = (status, message) => Object.assign(new Error(message), { status });
export const rank = (p) => PLANS[p]?.rank ?? 0;
export const dayKey = () => new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kolkata" }).format(new Date());

export const currentSub = (uid) => {
  const now = new Date();
  return Subscription.findOne({ user: uid, ...live, startDate: { $lte: now }, expiryDate: { $gt: now } }).sort("-startDate");
};
export const scheduledSubs = (uid) => Subscription.find({ user: uid, ...live, startDate: { $gt: new Date() } }).sort("startDate");
const lastExpiry = async (uid) => (await Subscription.findOne({ user: uid, ...live, expiryDate: { $gt: new Date() } }).sort("-expiryDate"))?.expiryDate || null;

// Expired plans fall back to Free automatically. Videos, history and data are kept.
export async function syncPlan(user) {
  const s = await currentSub(user._id);
  const plan = s ? s.plan : "free", exp = s ? s.expiryDate : null;
  if (user.plan !== plan || String(user.planExpiry || "") !== String(exp || "")) {
    user.plan = plan; user.planExpiry = exp;
    await User.updateOne({ _id: user._id }, { plan, planExpiry: exp });
  }
  return user;
}

// Price, credit and dates for a plan change (also decides: new / renew / upgrade / downgrade)
export async function quote(uid, plan, period) {
  if (!PLANS[plan] || plan === "free") throw httpErr(400, "Choose Bronze, Silver or Gold. To return to Free, cancel your subscription.");
  if (!PERIODS[period]) throw httpErr(400, "Choose monthly, quarterly or yearly");
  const now = new Date(), price = PLANS[plan].price[period];
  const cur = await currentSub(uid);
  let action = "new", credit = 0;
  if (cur) {
    if (rank(plan) > rank(cur.plan)) {
      action = "upgrade";
      const total = (cur.expiryDate - cur.startDate) / DAY, left = Math.max(0, (cur.expiryDate - now) / DAY);
      credit = Math.floor((cur.amount * left) / total);
    } else {
      if ((await scheduledSubs(uid)).length) throw httpErr(409, "You already have a scheduled plan change. Cancel your subscription first, or wait until it starts.");
      action = plan === cur.plan ? "renew" : "downgrade";
    }
  }
  const amount = action === "upgrade" ? Math.max(price - credit, 1) : price; // Razorpay minimum is ₹1
  const startDate = action === "renew" || action === "downgrade" ? await lastExpiry(uid) : now;
  const expiryDate = new Date(startDate.getTime() + PERIODS[period].days * DAY);
  return { action, plan, period, price, credit, amount, startDate, expiryDate };
}

const nextInvoice = async () => {
  const c = await Counter.findOneAndUpdate({ _id: "invoice" }, { $inc: { seq: 1 } }, { upsert: true, new: true });
  const d = new Date();
  return `INV-${d.getFullYear()}${String(d.getMonth() + 1).padStart(2, "0")}-${String(c.seq).padStart(5, "0")}`;
};

// Called only after the payment signature (or Razorpay API) confirmed the payment.
// The atomic status change makes it safe if verify is called twice (double click, retry, refresh).
export async function activate(pay, paymentId) {
  const p = await Payment.findOneAndUpdate({ _id: pay._id, status: { $ne: "paid" } }, { status: "paid", paymentId, paidAt: new Date(), failReason: "" }, { new: true });
  if (!p) return { already: true, payment: await Payment.findById(pay._id) };
  const now = new Date();
  const startDate = p.action === "renew" || p.action === "downgrade" ? (await lastExpiry(p.user)) || now : now;
  if (p.action === "upgrade") await Subscription.updateMany({ user: p.user, ...live, expiryDate: { $gt: now } }, { status: "superseded" });
  if (p.action === "renew") await Subscription.updateMany({ user: p.user, status: "cancelled" }, { status: "active" });
  const expiryDate = new Date(startDate.getTime() + PERIODS[p.period].days * DAY);
  const invoiceNo = await nextInvoice();
  const sub = await Subscription.create({ user: p.user, plan: p.plan, period: p.period, startDate, expiryDate, amount: p.amount / 100, currency: p.currency, orderId: p.orderId, paymentId, invoiceNo });
  p.invoiceNo = invoiceNo; p.subscription = sub._id; await p.save();
  const user = await User.findById(p.user);
  await syncPlan(user);
  emailInvoice(user, p, sub).catch((e) => console.error("Invoice email failed:", e.message));
  return { already: false, payment: p, subscription: sub };
}

const ist = (d) => new Date(d).toLocaleString("en-IN", { timeZone: "Asia/Kolkata", dateStyle: "long", timeStyle: "short" });
const inr = (n) => "₹" + Number(n).toFixed(2);
const SUPPORT = () => process.env.SUPPORT_EMAIL || process.env.SMTP_USER || "support@example.com";

export async function emailInvoice(user, p, sub) {
  const rows = [["Invoice number", sub.invoiceNo], ["Invoice date", ist(p.paidAt)], ["Plan", `${PLANS[p.plan].name} (${PERIODS[p.period].label})`], ["Amount paid", `${inr(sub.amount)} ${sub.currency}`], ["Payment status", "Paid"],
    ["Payment ID", p.paymentId], ["Order ID", p.orderId], ["Subscription start", ist(sub.startDate)], ["Valid until", ist(sub.expiryDate)], ["Renewal", "Manual. Renew before the expiry date to continue without a break."]];
  const mail = receiptEmail({ name: user.name, plan: PLANS[p.plan].name, period: PERIODS[p.period].label, rows, support: SUPPORT() });
  let attachments;
  try { attachments = [{ filename: `${sub.invoiceNo}.pdf`, content: await invoicePdf({ payment: p, subscription: sub, user, support: SUPPORT(), appName: process.env.APP_NAME || "YouTube" }), contentType: "application/pdf" }]; }
  catch (e) { console.error("Invoice PDF failed (e-mail is sent without the attachment):", e.message); }
  const r = await sendMailReason({ to: user.email, subject: `Payment receipt ${sub.invoiceNo} - ${PLANS[p.plan].name} plan`, ...mail, attachments });
  if (!r.ok) {   // not sent: the real reason is saved, and it is retried after 1 min, 5 min and 20 min, then hourly
    console.error(`[receipt] e-mail to ${user.email} for ${sub.invoiceNo} failed: ${r.reason}`);
    const n = (await Payment.findOneAndUpdate({ _id: p._id }, { emailError: r.reason, $inc: { emailTries: 1 } }, { new: true }))?.emailTries || 1;
    const wait = [60e3, 5 * 60e3, 20 * 60e3][n - 1];
    if (wait && process.env.NODE_ENV !== "test") setTimeout(() => emailInvoice(user, p, sub).catch(() => {}), wait).unref?.();
    return false;
  }
  await Payment.updateOne({ _id: p._id }, { emailSent: true, emailError: "" });
  return true;
}

export const siteUrl = (path = "") => (process.env.CLIENT_URL || "http://localhost:5173").split(",")[0].trim().replace(/\/$/, "") + path;

// Runs at start-up and every hour: expiry reminders, "plan ended" notices, automatic downgrade to Free, and retries of receipts that could not be e-mailed.
export async function runLifecycle() {
  const now = new Date(), out = { reminders: 0, ended: 0, receipts: 0 };
  // 1. Reminder 3 days before a plan ends (not for cancelled plans, and not when the next plan is already scheduled)
  const soon = await Subscription.find({ status: "active", startDate: { $lte: now }, expiryDate: { $gt: now, $lt: new Date(now.getTime() + 3 * DAY) }, reminderSent: { $ne: true } });
  for (const sub of soon) {
    const user = await User.findById(sub.user);
    const next = (await scheduledSubs(sub.user)).length;
    if (user && !next) {
      const days = Math.max(1, Math.ceil((sub.expiryDate - now) / DAY));
      const m = expiryEmail({ name: user.name, plan: PLANS[sub.plan].name, expiry: ist(sub.expiryDate), days, url: siteUrl("/premium") });
      if (!(await trySendMail({ to: user.email, subject: `Your ${PLANS[sub.plan].name} plan ends in ${days} day${days === 1 ? "" : "s"}`, ...m }))) continue;
      out.reminders++;
    }
    await Subscription.updateOne({ _id: sub._id }, { reminderSent: true });
  }
  // 2. Plans that ended: downgrade to Free (data is kept) and tell the user
  const ended = await Subscription.find({ ...live, expiryDate: { $lte: now }, endedNotified: { $ne: true } });
  for (const sub of ended) {
    const user = await User.findById(sub.user);
    if (!user) { await Subscription.updateOne({ _id: sub._id }, { endedNotified: true }); continue; }
    await syncPlan(user);
    if (user.plan === "free") {
      const m = expiryEmail({ name: user.name, plan: PLANS[sub.plan].name, ended: true, url: siteUrl("/premium") });
      if (!(await trySendMail({ to: user.email, subject: `Your ${PLANS[sub.plan].name} plan has ended`, ...m }))) continue;
      out.ended++;
    }
    await Subscription.updateOne({ _id: sub._id }, { endedNotified: true });
  }
  // 3. Receipts that failed to send (mail server was down): retry for 3 days
  const unsent = await Payment.find({ status: "paid", emailSent: { $ne: true }, paidAt: { $gt: new Date(now.getTime() - 3 * DAY) }, subscription: { $ne: null } }).limit(20);
  for (const p of unsent) {
    const [user, sub] = [await User.findById(p.user), await Subscription.findById(p.subscription)];
    if (user && sub && (await emailInvoice(user, p, sub))) out.receipts++;
  }
  return out;
}

// Who is watching (token from header or ?t= for the <video> tag). Guests count as Free.
export async function viewer(req) {
  try {
    const tok = (req.headers.authorization || "").replace("Bearer ", "") || req.query.t;
    const { id, sid } = jwt.verify(tok, process.env.JWT_SECRET);
    if (!sid || !(await Session.findOne({ _id: sid, user: id, revoked: false }))) return null;
    const u = await User.findById(id);
    return u ? await syncPlan(u) : null;
  } catch { return null; }
}

// Premium videos need a paid plan. Free users have a daily watch-time limit.
export async function watchAccess(v, u) {
  const plan = u?.plan || "free", P = PLANS[plan];
  const own = u && String(v.owner?._id ?? v.owner) === String(u._id);
  if (v.premium && !P.premium && !own) return { allowed: false, reason: "premium", plan };
  let used = 0;
  if (u && P.watchMinutesPerDay != null) {
    used = (await WatchDay.findOne({ user: u._id, day: dayKey() }))?.seconds || 0;
    if (used >= P.watchMinutesPerDay * 60) return { allowed: false, reason: "limit", plan, limit: P.watchMinutesPerDay };
  }
  return { allowed: true, plan, maxQuality: P.quality, limit: P.watchMinutesPerDay, watchedSeconds: used };
}
