import { useEffect, useState } from "react";
import { Link, Navigate } from "react-router-dom";
import { api } from "../api.js";
import { useApp } from "../context.jsx";
import { Icon } from "../icons.jsx";

const d = (x) => (x ? new Date(x).toLocaleDateString("en-IN", { timeZone: "Asia/Kolkata", dateStyle: "medium" }) : "-");
const dt = (x) => new Date(x).toLocaleString("en-IN", { timeZone: "Asia/Kolkata", dateStyle: "medium", timeStyle: "short" });
const CHIP = { paid: ["ok", "Paid"], created: ["wait", "Not completed"], failed: ["bad", "Failed"], cancelled: ["bad", "Cancelled"] };
const TYPE = { new: "New plan", renew: "Renewal", upgrade: "Upgrade", downgrade: "Plan change" };

export default function Subscription() {
  const { user, ready, refresh, say } = useApp();
  const [me, setMe] = useState(null), [hist, setHist] = useState([]), [plans, setPlans] = useState(null), [dl, setDl] = useState(null);
  const [ask, setAsk] = useState(false), [busy, setBusy] = useState(false);

  const load = () => {
    api("/subscription/me").then(setMe).catch((e) => say(e.message));
    api("/subscription/history").then(setHist).catch(() => {});
    api("/downloads").then((r) => setDl(r.quota)).catch(() => {});
  };
  useEffect(() => {
    if (!user) return;
    api("/subscription/plans").then(setPlans).catch(() => {});
    // Recover a payment that was interrupted by a network problem or a closed tab
    const pending = localStorage.getItem("pendingOrder");
    (pending
      ? api("/subscription/sync", { method: "POST", body: { orderId: pending } }).then((r) => { if (r.status === "paid") { localStorage.removeItem("pendingOrder"); refresh(); say("Your payment was confirmed. Plan activated."); } }).catch(() => {})
      : Promise.resolve()).finally(load);
  }, [user]);
  if (!ready) return null;
  if (!user) return <Navigate to="/login" state={{ from: "/subscription" }} replace />;
  if (!me || !plans) return <p className="m">Loading…</p>;

  const cancel = async () => {
    setBusy(true);
    try { await api("/subscription/cancel", { method: "POST" }); say("Plan cancelled. You keep access until it expires."); setAsk(false); load(); } catch (e) { say(e.message); }
    setBusy(false);
  };
  const pdf = async (h) => {
    try {
      const r = await fetch((import.meta.env.VITE_API_URL || "/api") + `/subscription/invoice/${h._id}/pdf`, { headers: { Authorization: "Bearer " + localStorage.getItem("token") } });
      if (!r.ok) throw new Error("Could not download the invoice");
      const a = document.createElement("a"); a.href = URL.createObjectURL(await r.blob()); a.download = `${h.invoiceNo}.pdf`; a.click(); URL.revokeObjectURL(a.href);
    } catch (e) { say(e.message); }
  };

  const P = plans.plans[me.plan], free = me.status === "free", ending = me.status === "cancelled";
  const pct = me.totalDays ? Math.max(0, Math.min(100, (me.daysLeft / me.totalDays) * 100)) : 0;
  const q = P.quality >= 2160 ? "4K" : P.quality + "p";
  const incl = [
    [P.premium ? "Premium videos" : "Premium videos not included", P.premium],
    [P.watchMinutesPerDay ? `Watch time ${P.watchMinutesPerDay} min per day` : "Unlimited watch time", true],
    ["Ad-free viewing", P.adFree], ["Offline downloads", P.offline], ["Priority content access", P.priority],
    ["Exclusive premium courses", P.courses], ["Faster streaming", P.fast], [`${P.concurrent} download${P.concurrent > 1 ? "s" : ""} at the same time`, true],
  ];

  return (
    <div className="sx">
      <h1>Subscription</h1>
      <p className="lead">Your plan, validity and billing in one place.</p>

      {me.scheduled.length > 0 && <div className="sx-note"><span><b>Plan change scheduled:</b> {me.scheduled.map((s) => `${plans.plans[s.plan].name} starts on ${d(s.startDate)}`).join(", ")}.</span></div>}
      {ending && <div className="sx-note warn"><span>Your plan is cancelled and will not renew. You keep every benefit until <b>{d(me.current.expiryDate)}</b>, then you return to the Free plan. Your videos and history stay safe.</span><Link to="/premium"><button className="red">Renew</button></Link></div>}

      <div className="sx-hero">
        <div className="top">
          <div>
            <div className="nm">{P.name} plan <span className={"sx-chip " + (ending ? "wait" : free ? "" : "ok")}>{free ? "Free" : ending ? "Cancelled" : "Active"}</span></div>
            <p className="m" style={{ marginTop: 6 }}>
              {free ? "Free plan. Upgrade for premium videos, HD and more downloads."
                : `${plans.periods[me.current.period].label.replace(" (3 months)", "")} plan · Started ${d(me.current.startDate)} · Valid until ${d(me.current.expiryDate)}`}
            </p>
          </div>
          <div className="row">
            <Link to="/premium"><button className="red big">{free ? "Choose a plan" : "Change or renew plan"}</button></Link>
            {me.status === "active" && <button className="big" onClick={() => setAsk(true)}>Cancel plan</button>}
          </div>
        </div>
        {!free && <div>
          <div className="bar"><i style={{ width: pct + "%" }} /></div>
          <p className="m" style={{ marginTop: 6 }}>{me.daysLeft} day{me.daysLeft === 1 ? "" : "s"} left{me.daysLeft <= 3 && !ending ? " · Renew soon to avoid a break" : ""}</p>
        </div>}
      </div>

      <div className="sx-tiles">
        <div className="sx-tile"><div className="k">Next renewal</div><div className="v">{free ? "Not subscribed" : ending ? "Will not renew" : d(me.nextRenewal)}</div>{!free && !ending && <div className="m">Renew manually, no automatic charge</div>}</div>
        <div className="sx-tile"><div className="k">Streaming quality</div><div className="v">Up to {q}</div></div>
        <div className="sx-tile"><div className="k">Downloads left today</div><div className="v">{dl ? `${dl.remainingDay} of ${dl.perDay}` : "-"}</div><Link to="/downloads" className="m" style={{ color: "var(--link)" }}>Open Downloads</Link></div>
      </div>

      <div className="sx-sec">
        <h2>{free ? "Unlock Premium" : "Premium for you"}</h2>
        <div className="sx-perks">
          {free ? (
            <Link to="/premium" className="sx-perk"><span className="pi"><Icon n="crown" size={20} /></span><span><b>See all plans</b><em>Premium videos, 4K, more downloads</em></span><span className="go">→</span></Link>
          ) : (
            <>
              {P.premium && <Link to="/premium-videos" className="sx-perk"><span className="pi"><Icon n="crown" size={20} /></span><span><b>Premium videos</b><em>Watch exclusive videos</em></span><span className="go">→</span></Link>}
              {P.courses && <Link to="/courses" className="sx-perk"><span className="pi"><Icon n="learn" size={20} /></span><span><b>Exclusive courses</b><em>Open your courses</em></span><span className="go">→</span></Link>}
              {P.offline && <Link to="/downloads" className="sx-perk"><span className="pi"><Icon n="download" size={20} /></span><span><b>Offline downloads</b><em>{dl ? `${dl.remainingDay} of ${dl.perDay} left today` : "Save videos to watch later"}</em></span><span className="go">→</span></Link>}
            </>
          )}
        </div>
      </div>

      <div className="sx-sec">
        <h2>What your plan includes</h2>
        <div className="sx-feat">{incl.map(([t, on]) => <div key={t} className={on ? "" : "no"}><Icon n={on ? "check" : "close"} size={16} />{t}</div>)}</div>
      </div>

      <div className="sx-sec">
        <h2>Billing history</h2>
        {!hist.length ? <p className="m">No payments yet. Your invoices will appear here after your first purchase.</p> : (
          <div className="sx-bill">
            {hist.map((h) => { const c = CHIP[h.status] || ["", h.status]; return (
              <div className="r" key={h._id}>
                <div><b>{plans.plans[h.plan]?.name} · {h.period}</b><div className="s">{TYPE[h.action] || h.action} · {dt(h.createdAt)}</div>{h.invoiceNo && <div className="s">{h.invoiceNo}{h.paymentId ? " · " + h.paymentId : ""}</div>}</div>
                <div><b>₹{(h.amount / 100).toFixed(2)}</b></div>
                <div><span className={"sx-chip " + c[0]}>{c[1]}</span>{h.failReason && h.status !== "paid" && <div className="s">{h.failReason}</div>}</div>
                <div className="row">{h.status === "paid" && <><Link to={"/invoice/" + h._id}><button>Invoice</button></Link><button className="gh" onClick={() => pdf(h)} aria-label={"Download PDF for " + h.invoiceNo}><Icon n="download" size={18} /></button></>}</div>
              </div>); })}
          </div>
        )}
      </div>

      {ask && (
        <div className="mdl" onClick={() => !busy && setAsk(false)}>
          <div className="pan" onClick={(e) => e.stopPropagation()} role="dialog" aria-modal="true" aria-label="Cancel plan">
            <h2 style={{ margin: "0 0 8px" }}>Cancel your {P.name} plan?</h2>
            <p className="m" style={{ marginBottom: 16 }}>You will keep all benefits until <b>{d(me.current.expiryDate)}</b>. After that you return to the Free plan. There is no refund for the current period. Your videos, watch history and data are not deleted.</p>
            <div className="row"><button className="red big" disabled={busy} onClick={cancel}>{busy ? "Cancelling…" : "Yes, cancel plan"}</button><button className="big" disabled={busy} onClick={() => setAsk(false)}>Keep my plan</button></div>
          </div>
        </div>
      )}
    </div>
  );
}
