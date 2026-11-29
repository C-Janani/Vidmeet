import nodemailer from "nodemailer";

// ---------------------------------------------------------------------------
// Email delivery.
//   SMTP (default)  : real emails. Needs SMTP_HOST, SMTP_PORT, SMTP_USER, SMTP_PASS (Gmail: App Password).
//   MAIL_MODE=console : development only. Prints emails (including OTPs) in the server terminal.
//                       Refused when NODE_ENV=production. Must be switched on explicitly.
// If neither is available, sending FAILS with a clear error. It never pretends the email was sent.
// ---------------------------------------------------------------------------
const env = process.env;
const PROD = env.NODE_ENV === "production";
const consoleMode = env.MAIL_MODE === "console" && !PROD;
const pass = (env.SMTP_PASS || "").replace(/\s+/g, ""); // Google shows App Passwords as 4 groups of 4 letters; spaces are not part of it
const missing = [["SMTP_HOST", env.SMTP_HOST], ["SMTP_USER", env.SMTP_USER], ["SMTP_PASS", pass]].filter(([, v]) => !v).map(([k]) => k);
const port = +(env.SMTP_PORT || 465);

const transport = !consoleMode && !missing.length
  ? nodemailer.createTransport({ host: env.SMTP_HOST, port, secure: port === 465, auth: { user: env.SMTP_USER, pass }, connectionTimeout: 10000, greetingTimeout: 10000, socketTimeout: 15000 })
  : null;

export const mailMode = () => (consoleMode ? "console" : transport ? "smtp" : "not-configured");

export class MailError extends Error {
  constructor(message, detail) { super(message); this.status = 503; this.code = "mail_failed"; this.detail = detail; }
}

function explain(e) {
  if (e.code === "EAUTH" || e.responseCode === 535) return "SMTP login was rejected. Check SMTP_USER and SMTP_PASS (for Gmail use a 16-letter App Password, with 2-Step Verification turned on).";
  if (["ECONNECTION", "ETIMEDOUT", "ESOCKET", "ECONNREFUSED", "EDNS", "ENOTFOUND"].includes(e.code)) return `Cannot reach the SMTP server ${env.SMTP_HOST}:${port}. Check SMTP_HOST, SMTP_PORT and your internet connection.`;
  return e.message;
}

// Strict: throws when the email could not be handed to the mail server.
export async function sendMail({ to, subject, html, text, attachments }) {
  if (consoleMode) { console.log(`\n[DEV MAIL - MAIL_MODE=console] To: ${to}\nSubject: ${subject}\n${text || html}\n`); return { mode: "console" }; }
  if (!transport) {
    console.error(`[mail] Email is NOT configured. Missing: ${missing.join(", ")}. Set them in server/.env (see .env.example).`);
    throw new MailError(PROD ? "We could not send the verification email right now. Please try again later." : `Email is not configured on the server. Missing in server/.env: ${missing.join(", ")}.`);
  }
  try {
    const from = env.MAIL_FROM || `"${env.APP_NAME || "YouTube"}" <${env.SMTP_USER}>`;   // shows the app name, not only an address
    const info = await transport.sendMail({ from, replyTo: env.SUPPORT_EMAIL || undefined, to, subject, html, text, attachments, headers: { "Auto-Submitted": "auto-generated", "X-Auto-Response-Suppress": "All" } });
    return { mode: "smtp", messageId: info.messageId };
  } catch (e) {
    const why = explain(e);
    console.error(`[mail] Sending failed: ${why}`);
    throw new MailError(PROD ? "We could not send the verification email right now. Please try again later." : `Email could not be sent: ${why}`, why);
  }
}

// Best effort (receipts etc.): never breaks the caller. Returns true only if the mail was really sent.
export async function trySendMail(msg) {
  try { await sendMail(msg); return true; } catch { return false; }
}

// Called once at start-up so a wrong SMTP setting is visible immediately, not at the first login.
export async function checkMailSetup() {
  if (consoleMode) return console.warn("[mail] MAIL_MODE=console: emails and OTPs are printed in this terminal (development only). Remove MAIL_MODE to send real emails.");
  if (!transport) return console.warn(`[mail] SMTP is not configured (missing: ${missing.join(", ")}). OTP emails cannot be sent until these are set in server/.env.`);
  try { await transport.verify(); console.log(`[mail] SMTP ready: ${env.SMTP_HOST}:${port} as ${env.SMTP_USER}`); }
  catch (e) { console.error(`[mail] SMTP check failed: ${explain(e)}`); }
}
