import { useEffect, useState } from "react";
import { Link, Navigate, useParams } from "react-router-dom";
import { api } from "../api.js";
import { useApp } from "../context.jsx";
import { Icon } from "../icons.jsx";

const dt = (x) => new Date(x).toLocaleString("en-IN", { timeZone: "Asia/Kolkata", dateStyle: "long", timeStyle: "short" });
const cap = (s) => s[0].toUpperCase() + s.slice(1);

export default function Invoice() {
  const { id } = useParams();
  const { user, ready, say } = useApp();
  const [inv, setInv] = useState(null), [err, setErr] = useState(""), [sending, setSending] = useState(false);
  useEffect(() => { if (user) api("/subscription/invoice/" + id).then(setInv).catch((e) => setErr(e.message)); }, [user, id]);
  if (!ready) return null;
  if (!user) return <Navigate to="/login" replace />;
  if (err) return <div className="sx"><p className="er">{err}</p><Link to="/subscription"><button>Back to Subscription</button></Link></div>;
  if (!inv) return <p className="m">Loading…</p>;
  const { payment: p, subscription: s } = inv;

  const resend = async () => {
    setSending(true);
    try { const r = await api(`/subscription/invoice/${id}/email`, { method: "POST" }); setInv((x) => ({ ...x, payment: { ...x.payment, emailSent: true } })); say("Receipt sent to " + r.email); }
    catch (e) { say(e.message); }
    setSending(false);
  };
  const pdf = async () => {
    try {
      const r = await fetch((import.meta.env.VITE_API_URL || "/api") + `/subscription/invoice/${id}/pdf`, { headers: { Authorization: "Bearer " + localStorage.getItem("token") } });
      if (!r.ok) throw new Error("Could not download the invoice");
      const a = document.createElement("a"); a.href = URL.createObjectURL(await r.blob()); a.download = `${s.invoiceNo}.pdf`; a.click(); URL.revokeObjectURL(a.href);
    } catch (e) { say(e.message); }
  };

  return (
    <div className="sx">
      <div className="row noprint" style={{ justifyContent: "space-between", marginBottom: 14 }}>
        <Link to="/subscription"><button className="gh"><Icon n="close" size={16} /> Back to Subscription</button></Link>
        <div className="row"><button onClick={resend} disabled={sending}>{sending ? "Sending…" : "Email me this receipt"}</button><button onClick={() => window.print()}>Print</button><button className="red" onClick={pdf}><Icon n="download" size={16} /> Download PDF</button></div>
      </div>
      <div className="sx-inv">
        <div className="hd">
          <div><h2 style={{ margin: 0, color: "var(--ra)" }}>INVOICE</h2><div className="m">{s.invoiceNo}</div></div>
          <div style={{ textAlign: "right" }}><b>Paid</b><div className="m">{dt(p.paidAt)}</div></div>
        </div>
        <p style={{ margin: "0 0 16px" }}><span className="m">Billed to</span><br /><b>{inv.user.name}</b><br />{inv.user.email}</p>
        <table><tbody>
          <tr><td className="m">Plan</td><td>{cap(s.plan)} ({s.period})</td></tr>
          <tr><td className="m">Type</td><td>{cap(p.action)}</td></tr>
          <tr><td className="m">Valid from</td><td>{dt(s.startDate)}</td></tr>
          <tr><td className="m">Valid until</td><td>{dt(s.expiryDate)}</td></tr>
          {p.credit > 0 && <tr><td className="m">Credit for unused days</td><td>₹{p.credit}</td></tr>}
          <tr><td className="m">Payment ID</td><td>{p.paymentId}</td></tr>
          <tr><td className="m">Order ID</td><td>{p.orderId}</td></tr>
          <tr><td className="m">Renewal</td><td>Manual. Renew before the valid-until date.</td></tr>
          <tr><td><b>Amount paid</b></td><td><b style={{ fontSize: 18 }}>₹{s.amount.toFixed(2)} {s.currency}</b></td></tr>
        </tbody></table>
        <p className="m noprint" style={{ marginTop: 14 }}>{p.emailSent ? `Receipt e-mailed to ${inv.user.email}.` : `The receipt e-mail to ${inv.user.email} has not been delivered yet. It is retried automatically, or press “Email me this receipt”.`}</p>
        <p className="m" style={{ marginTop: 14 }}>Support: {inv.support || "contact the site administrator"} · Razorpay test mode, no real money was charged.</p>
      </div>
    </div>
  );
}
