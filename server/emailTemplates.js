// HTML + plain-text e-mails. Table layout and inline CSS, because mail apps ignore <style> blocks and most CSS.
const APP = () => process.env.APP_NAME || "YouTube";
const SUPPORT = () => process.env.SUPPORT_EMAIL || process.env.SMTP_USER || "";
const esc = (s) => String(s ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
const FONT = "Roboto,Arial,Helvetica,sans-serif";

export function layout({ preheader = "", title, body, footer = "" }) {
  return `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="color-scheme" content="light"><title>${esc(title)}</title></head>
<body style="margin:0;padding:0;background:#f1f1f1;font-family:${FONT};color:#0f0f0f">
<div style="display:none;max-height:0;overflow:hidden;opacity:0;color:transparent">${esc(preheader)}</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#f1f1f1;padding:24px 12px"><tr><td align="center">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:560px;background:#ffffff;border-radius:12px;overflow:hidden;border:1px solid #e5e5e5">
<tr><td style="padding:20px 28px;border-bottom:1px solid #eeeeee">
  <table role="presentation" cellpadding="0" cellspacing="0"><tr>
  <td style="background:#ff0000;border-radius:6px;width:30px;height:21px;text-align:center;color:#ffffff;font-size:11px;line-height:21px">&#9654;</td>
  <td style="padding-left:8px;font-size:22px;font-weight:700;letter-spacing:-1px;color:#0f0f0f;font-family:${FONT}">${esc(APP())}</td></tr></table>
</td></tr>
<tr><td style="padding:28px;font-size:15px;line-height:24px;font-family:${FONT}">${body}</td></tr>
<tr><td style="padding:16px 28px;background:#fafafa;border-top:1px solid #eeeeee;font-size:12px;line-height:18px;color:#606060;font-family:${FONT}">
  ${footer}${SUPPORT() ? `Need help? Write to <a href="mailto:${esc(SUPPORT())}" style="color:#065fd4">${esc(SUPPORT())}</a>.<br>` : ""}
  This is an automated message from ${esc(APP())}. Please do not share it with anyone.
</td></tr></table></td></tr></table></body></html>`;
}

export function otpEmail({ name, code, minutes, purpose, reasons = [], info }) {
  const lead = purpose === "register" ? "Welcome! Use this code to verify your email address and finish creating your account." : "Use this code to finish signing in to your account.";
  const body = `<p style="margin:0 0 8px">Hi ${esc(name || "there")},</p>
<p style="margin:0 0 20px">${lead}</p>
<table role="presentation" align="center" cellpadding="0" cellspacing="0" style="margin:0 auto 20px"><tr><td style="background:#f2f2f2;border:1px solid #e0e0e0;border-radius:10px;padding:14px 28px;font-size:34px;line-height:40px;font-weight:700;letter-spacing:10px;font-family:'Courier New',monospace;color:#0f0f0f">${esc(code)}</td></tr></table>
<p style="margin:0 0 16px;text-align:center;color:#606060">This code expires in <b>${minutes} minutes</b> and can be used once.</p>
${reasons.length ? `<p style="margin:0 0 6px;color:#606060;font-size:13px">Why you received this: ${esc(reasons.join(", "))}.</p>` : ""}
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin:16px 0;background:#fafafa;border-radius:8px"><tr><td style="padding:12px 14px;font-size:13px;color:#606060;line-height:20px">
<b style="color:#0f0f0f">Sign-in attempt</b><br>${esc(info.browser)} on ${esc(info.os)}${info.device ? " (" + esc(info.device) + ")" : ""}<br>${esc([info.city, info.region, info.country].filter(Boolean).join(", ") || "Location unknown")}</td></tr></table>
<p style="margin:0;font-size:13px;color:#606060"><b>Did not request this?</b> Ignore this email and change your password. Nobody can sign in without this code. ${esc(APP())} will never ask you for it by phone or chat.</p>`;
  const text = `Hi ${name || "there"},\n\n${lead}\n\nYour verification code: ${code}\n\nIt expires in ${minutes} minutes and can be used once.\n\nSign-in attempt: ${info.browser} on ${info.os}, ${[info.city, info.region, info.country].filter(Boolean).join(", ") || "location unknown"}.\n\nDid not request this? Ignore this email and change your password. ${APP()} will never ask you for this code.\n${SUPPORT() ? "\nSupport: " + SUPPORT() + "\n" : ""}`;
  return { subject: `${APP()} verification code`, html: layout({ preheader: `Your ${APP()} verification code expires in ${minutes} minutes.`, title: "Verification code", body }), text };
}

export function receiptEmail({ name, plan, period, rows, support }) {
  const tr = ([a, b], i) => `<tr style="background:${i % 2 ? "#fafafa" : "#ffffff"}"><td style="padding:9px 14px;color:#606060;font-size:13px;width:42%">${esc(a)}</td><td style="padding:9px 14px;font-size:14px;font-weight:500">${esc(b)}</td></tr>`;
  const body = `<p style="margin:0 0 8px">Hi ${esc(name)},</p>
<p style="margin:0 0 6px;font-size:18px;font-weight:500">Payment received. Your ${esc(plan)} plan is active.</p>
<p style="margin:0 0 20px;color:#606060">${esc(period)} plan. This email is your invoice and payment receipt.</p>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="border:1px solid #e5e5e5;border-radius:8px;border-collapse:separate;overflow:hidden">${rows.map(tr).join("")}</table>
<p style="margin:20px 0 0;font-size:13px;color:#606060">You can view or print this invoice any time in <b>Account &rarr; Subscription</b>.</p>
<p style="margin:10px 0 0;font-size:12px;color:#909090">Razorpay test mode: no real money was charged.</p>`;
  const text = `Hi ${name},\n\nPayment received. Your ${plan} plan is active (${period}).\n\n${rows.map(([a, b]) => `${a}: ${b}`).join("\n")}\n\nView or print this invoice in Account > Subscription.\nSupport: ${support}\nRazorpay test mode: no real money was charged.`;
  return { html: layout({ preheader: `Receipt for your ${plan} plan`, title: "Payment receipt", body }), text };
}

// Reminder before a plan ends, and notice after it has ended
export function expiryEmail({ name, plan, expiry, days, ended, url }) {
  const title = ended ? `Your ${plan} plan has ended` : `Your ${plan} plan ends in ${days} day${days === 1 ? "" : "s"}`;
  const lead = ended
    ? "You are back on the Free plan. Your videos, watch history and account data are all safe."
    : `Your plan is valid until <b>${esc(expiry)}</b>. Renew before then to keep premium videos, higher quality and more downloads without a break.`;
  const body = `<p style="margin:0 0 8px">Hi ${esc(name)},</p><p style="margin:0 0 6px;font-size:18px;font-weight:500">${esc(title)}</p>
<p style="margin:0 0 20px;color:#606060">${lead}</p>
<table role="presentation" cellpadding="0" cellspacing="0"><tr><td style="background:#ff0000;border-radius:18px"><a href="${esc(url)}" style="display:inline-block;padding:10px 22px;color:#ffffff;text-decoration:none;font-weight:500;font-size:14px">${ended ? "Choose a plan" : "Renew now"}</a></td></tr></table>`;
  const text = `Hi ${name},\n\n${title}.\n${ended ? "You are back on the Free plan. Your videos, history and data are safe." : "Valid until " + expiry + ". Renew before then to avoid a break."}\n\n${url}\n${SUPPORT() ? "Support: " + SUPPORT() : ""}`;
  return { html: layout({ preheader: title, title, body }), text };
}

export function cancelEmail({ name, plan, expiry, url }) {
  const body = `<p style="margin:0 0 8px">Hi ${esc(name)},</p><p style="margin:0 0 6px;font-size:18px;font-weight:500">Your ${esc(plan)} plan was cancelled</p>
<p style="margin:0 0 20px;color:#606060">You will keep all ${esc(plan)} benefits until <b>${esc(expiry)}</b>. After that you return to the Free plan. Nothing is deleted, and you can renew any time.</p>
<table role="presentation" cellpadding="0" cellspacing="0"><tr><td style="background:#f2f2f2;border-radius:18px"><a href="${esc(url)}" style="display:inline-block;padding:10px 22px;color:#0f0f0f;text-decoration:none;font-weight:500;font-size:14px">Manage subscription</a></td></tr></table>`;
  const text = `Hi ${name},\n\nYour ${plan} plan was cancelled. You keep the benefits until ${expiry}, then return to Free. Your data is kept.\n\n${url}\n${SUPPORT() ? "Support: " + SUPPORT() : ""}`;
  return { html: layout({ preheader: `${plan} plan cancelled`, title: "Plan cancelled", body }), text };
}
