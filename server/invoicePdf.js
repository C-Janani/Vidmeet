import PDFDocument from "pdfkit";
import { PLANS, PERIODS } from "./plans.js";

const ist = (d) => new Date(d).toLocaleString("en-IN", { timeZone: "Asia/Kolkata", dateStyle: "long", timeStyle: "short" });
const inr = (n) => "Rs. " + Number(n).toFixed(2);

// A4 invoice as a PDF buffer. Used as the e-mail attachment and by the "Download PDF" button.
export function invoicePdf({ payment: p, subscription: s, user, support, appName = "YouTube" }) {
  return new Promise((resolve, reject) => {
    const doc = new PDFDocument({ size: "A4", margin: 50, info: { Title: `Invoice ${s.invoiceNo}`, Author: appName } });
    const chunks = [];
    doc.on("data", (c) => chunks.push(c)).on("end", () => resolve(Buffer.concat(chunks))).on("error", reject);

    const L = 50, R = 545, grey = "#606060", line = "#e0e0e0";
    doc.rect(L, 48, 34, 24).fill("#ff0000");
    doc.polygon([L + 13, 54], [L + 13, 66], [L + 24, 60]).fill("#ffffff");
    doc.fillColor("#0f0f0f").font("Helvetica-Bold").fontSize(22).text(appName, L + 44, 49);
    doc.font("Helvetica-Bold").fontSize(20).fillColor("#0f0f0f").text("INVOICE", L, 48, { width: R - L, align: "right" });
    doc.font("Helvetica").fontSize(10).fillColor(grey).text(s.invoiceNo, L, 74, { width: R - L, align: "right" });

    doc.moveTo(L, 100).lineTo(R, 100).strokeColor(line).stroke();
    doc.font("Helvetica-Bold").fontSize(10).fillColor(grey).text("BILLED TO", L, 116).text("INVOICE DETAILS", 330, 116);
    doc.font("Helvetica").fontSize(11).fillColor("#0f0f0f").text(user.name, L, 132).text(user.email, L, 148);
    doc.text(`Invoice date: ${ist(p.paidAt)}`, 330, 132, { width: R - 330 }).text(`Status: PAID`, 330, 164);

    const row = (y, a, b, bold) => {
      doc.font(bold ? "Helvetica-Bold" : "Helvetica").fontSize(bold ? 12 : 11).fillColor(bold ? "#0f0f0f" : grey).text(a, L + 10, y, { width: 200 });
      doc.fillColor("#0f0f0f").text(b, 260, y, { width: R - 270, align: "right" });
    };
    let y = 210;
    doc.rect(L, y, R - L, 24).fill("#f2f2f2");
    doc.font("Helvetica-Bold").fontSize(10).fillColor("#0f0f0f").text("DESCRIPTION", L + 10, y + 7).text("AMOUNT", 260, y + 7, { width: R - 270, align: "right" });
    y += 36;
    row(y, `${PLANS[p.plan].name} plan, ${PERIODS[p.period].label}`, inr(PLANS[p.plan].price[p.period])); y += 24;
    if (p.credit > 0) { row(y, "Credit for unused days of your old plan", "- " + inr(p.credit)); y += 24; }
    doc.moveTo(L, y).lineTo(R, y).strokeColor(line).stroke(); y += 10;
    row(y, `Total paid (${s.currency})`, inr(s.amount), true); y += 40;

    doc.font("Helvetica-Bold").fontSize(10).fillColor(grey).text("SUBSCRIPTION", L, y); y += 18;
    for (const [a, b] of [["Plan type", p.action[0].toUpperCase() + p.action.slice(1)], ["Valid from", ist(s.startDate)], ["Valid until", ist(s.expiryDate)], ["Renewal", "Manual. Renew before the valid-until date."],
      ["Payment ID", p.paymentId], ["Order ID", p.orderId]]) {
      doc.font("Helvetica").fontSize(10).fillColor(grey).text(a, L, y, { width: 120 });
      doc.fillColor("#0f0f0f").text(b, 180, y, { width: R - 180 }); y += 18;
    }
    doc.font("Helvetica").fontSize(9).fillColor(grey).text(`Support: ${support || "contact the site administrator"}. Razorpay test mode: no real money was charged. This is a computer-generated invoice.`, L, 760, { width: R - L, align: "center" });
    doc.end();
  });
}
