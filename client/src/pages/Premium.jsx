import { useEffect, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { api } from "../api.js";
import { useApp } from "../context.jsx";
import { Icon } from "../icons.jsx";

const when = (d) => new Date(d).toLocaleDateString("en-IN", { timeZone: "Asia/Kolkata", dateStyle: "medium" });
const ACTION = { new: "Subscribe to", renew: "Renew", upgrade: "Upgrade to", downgrade: "Switch to" };
const NOTE = {
  new: "Your plan starts right after payment.",
  renew: "The new period is added after your current expiry date.",
  upgrade: "Starts immediately. The unused value of your current plan is deducted.",
  downgrade: "Starts after your current plan ends. No refund for the current period.",
};
const TAG = { free: "Basic access with daily limits", bronze: "Great for casual viewers", silver: "Best value for regular learners", gold: "Everything, in the best quality" };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const qual = (p) => (p.quality >= 2160 ? "4K" : p.quality + "p");

// What each plan card lists: [text, included]
const features = (p) => [
  [`Streaming up to ${qual(p)}`, true],
  [p.downloadsPerDay === 1 ? "1 download per day" : `${p.downloadsPerDay} downloads per day`, true],
  [p.watchMinutesPerDay ? `Watch time ${p.watchMinutesPerDay} min per day` : "Unlimited watch time", true],
  ["Premium videos", p.premium],
  ["Ad-free viewing", p.adFree],
  ["Priority content access", p.priority],
  ["Exclusive premium courses", p.courses],
  ["Faster streaming", p.fast],
];

function loadRazorpay() {
  return new Promise((ok, no) => {
    if (window.Razorpay) return ok();
    const s = document.createElement("script");
    s.src = "https://checkout.razorpay.com/v1/checkout.js";
    s.onload = ok; s.onerror = () => no(new Error("Could not load the payment window. Check your internet connection."));
    document.body.appendChild(s);
  });
}

export default function Premium() {
  const { user, refresh, say } = useApp();
  const nav = useNavigate();
  const [data, setData] = useState(null), [me, setMe] = useState(null);
  const [period, setPeriod] = useState("monthly");
  const [qt, setQt] = useState(null);                 // the price quote shown in the checkout window
  const [step, setStep] = useState("review");         // review | paying | confirming | done | pending
  const [res, setRes] = useState(null);
  const [sel, setSel] = useState(null);                // plan card the user clicked (drives the floating bar)

  useEffect(() => { api("/subscription/plans").then(setData).catch((e) => say(e.message)); }, []);
  useEffect(() => { if (user) api("/subscription/me").then(setMe).catch(() => {}); }, [user]);
  if (!data) return <p className="m">Loading plans…</p>;

  const plans = Object.entries(data.plans), cheapest = data.plans.bronze;
  const save = (k) => { const n = { monthly: 1, quarterly: 3, yearly: 12 }[k]; return k === "monthly" ? 0 : Math.round((1 - cheapest.price[k] / (cheapest.price.monthly * n)) * 100); };

  const N = { monthly: 1, quarterly: 3, yearly: 12 };
  const picked = sel || (me && me.plan !== "free" ? me.plan : "silver");
  const worth = (k) => data.plans[k].price.monthly * N[period];                 // what the same months would cost billed monthly
  const saved = (k) => Math.max(0, worth(k) - data.plans[k].price[period]);
  const curP = me ? data.plans[me.plan] : null, curF = curP ? features(curP) : null;
  const rank0 = me ? data.plans[me.plan].rank : 0;
  const labelFor = (k) => { const p = data.plans[k], mine = me?.plan === k; return k === "free" ? (mine ? "Current plan" : "Included") : !user ? "Sign in to choose" : mine && me.status !== "free" ? "Renew plan" : rank0 === 0 ? "Choose " + p.name : p.rank > rank0 ? "Upgrade" : "Switch to " + p.name; };
  const periodName = data.periods[period].label.replace(" (3 months)", "");

  const choose = async (plan) => {
    if (!user) return nav("/login", { state: { from: "/premium" } });
    try { const x = await api("/subscription/quote", { method: "POST", body: { plan, period } }); setQt(x); setStep("review"); setRes(null); } catch (e) { say(e.message); }
  };
  const close = () => { if (step === "paying" || step === "confirming") return; setQt(null); if (step === "done" || step === "pending") nav("/subscription"); };

  // The server checks the payment signature before any plan is activated. If the network drops here, we ask the payment records instead.
  const confirm = async (r, orderId) => {
    setStep("confirming");
    let out = null;
    try { out = await api("/subscription/verify", { method: "POST", body: r }); }
    catch (e) {
      if (e.status === 400) { setRes({ error: e.message }); setStep("pending"); return; }
      for (let i = 0; i < 4 && !out; i++) {
        await sleep(2500);
        try { const s = await api("/subscription/sync", { method: "POST", body: { orderId } }); if (s.status === "paid") out = s; } catch {}
      }
    }
    if (out) { localStorage.removeItem("pendingOrder"); await refresh(); setRes(out); setStep("done"); }
    else setStep("pending");
  };

  const pay = async () => {
    setStep("paying");
    try {
      const o = await api("/subscription/order", { method: "POST", body: { plan: qt.plan, period: qt.period } });
      await loadRazorpay();
      localStorage.setItem("pendingOrder", o.orderId);
      await new Promise((done) => {
        let paid = false;   // set once Razorpay reports success, so a late "window closed" event cannot cancel it
        const rz = new window.Razorpay({
          key: o.keyId, amount: o.amount, currency: o.currency, order_id: o.orderId,
          name: "YouTube", description: `${data.plans[qt.plan].name} plan (${data.periods[qt.period].label})`,
          prefill: { name: user.name, email: user.email }, theme: { color: "#ff0000" },
          handler: async (r) => { paid = true; await confirm(r, o.orderId); done(); },
          modal: { ondismiss: () => { if (paid) return; api("/subscription/payment-failed", { method: "POST", body: { orderId: o.orderId, reason: "Payment window closed", cancelled: true } }).catch(() => {}); localStorage.removeItem("pendingOrder"); setStep((s) => (s === "paying" ? "review" : s)); say("Payment cancelled. You were not charged."); done(); } },
        });
        rz.on("payment.failed", (r) => { api("/subscription/payment-failed", { method: "POST", body: { orderId: o.orderId, reason: r.error?.description || "Payment failed" } }).catch(() => {}); say(r.error?.description || "Payment failed. You can try again."); });
        rz.open();
      });
    } catch (e) { say(e.message); setStep("review"); }
  };

  return (
    <div className="sx">
      <h1>Choose a plan</h1>
      <p className="lead">Pick a plan. Change or cancel any time.</p>

      <div className="sx-seg" role="tablist" aria-label="Billing period">
        {Object.entries(data.periods).map(([k, p]) => <button key={k} role="tab" aria-selected={period === k} className={period === k ? "on" : ""} onClick={() => setPeriod(k)}>{p.label.replace(" (3 months)", "")}{save(k) > 0 && <small>Save {save(k)}%</small>}</button>)}
      </div>

      <div className="sx-grid" role="radiogroup" aria-label="Plans">
        {plans.map(([k, p]) => {
          const mine = me?.plan === k, free = k === "free", label = labelFor(k);
          const pick = () => setSel(k);
          return (
            <div key={k} role="radio" aria-checked={picked === k} tabIndex={0} onClick={pick}
              onKeyDown={(e) => { if ((e.key === "Enter" || e.key === " ") && e.target === e.currentTarget) { e.preventDefault(); pick(); } }}
              className={"sx-card" + (k === "silver" ? " pop" : "") + (mine ? " cur" : "") + (picked === k ? " sel" : "")}>
              {mine ? <span className="sx-badge g">Your plan</span> : k === "silver" && <span className="sx-badge">Most popular</span>}
              <h3>{p.name}</h3>
              <div className="sx-price">{free ? "₹0" : "₹" + p.price[period]}<small>{free ? " forever" : " / " + data.periods[period].label.split(" ")[0].toLowerCase()}</small></div>
              {!free && period !== "monthly" && saved(k) > 0 && <div className="sx-was"><s>₹{worth(k)}</s><b>Save ₹{saved(k)}</b></div>}
              <p className="sx-tag">{TAG[k]}</p>
              {mine && me.status !== "free" && me.totalDays > 0 && (
                <div className="sx-left"><div className="bar"><i style={{ width: Math.max(4, Math.min(100, (me.daysLeft / me.totalDays) * 100)) + "%" }} /></div><span>{me.daysLeft} day{me.daysLeft === 1 ? "" : "s"} left</span></div>
              )}
              {free ? <button className="big" disabled>{label}</button> : <button className={"big" + (picked === k || mine ? " red" : "")} onClick={(e) => { e.stopPropagation(); choose(k); }}>{label}</button>}
              <ul>{features(p).map(([t, on], i) => {
                const tag = curF && !mine && p.rank > curP.rank && on ? (!curF[i][1] ? "New" : curF[i][0] !== t ? "Better" : "") : "";
                return <li key={t} className={on ? "" : "no"}><Icon n={on ? "check" : "close"} size={16} />{t}{tag && <em className="sx-new">{tag}</em>}</li>;
              })}</ul>
            </div>
          );
        })}
      </div>

      <details className="sx-det"><summary>Compare all features</summary>
        <div className="in tw"><table><thead><tr><th>Feature</th>{plans.map(([k, p]) => <th key={k} className={picked === k ? "hl" : ""}>{p.name}</th>)}</tr></thead>
          <tbody>{data.compare.map((r) => <tr key={r.label}><td>{r.label}</td>{plans.map(([k]) => <td key={k} className={picked === k ? "hl" : ""}>{r.values[k]}</td>)}</tr>)}</tbody></table></div>
      </details>
      <details className="sx-det"><summary>Renewal, upgrade and cancellation</summary>
        <div className="in"><ul style={{ margin: "0 0 0 18px" }}>{data.policies.map((t) => <li key={t} className="m" style={{ marginBottom: 6 }}>{t}</li>)}</ul></div>
      </details>
      {user && <p className="m">Already subscribed? <Link to="/subscription" style={{ color: "var(--link)" }}>Open your Subscription page</Link> to see your validity, billing history and invoices.</p>}

      {picked !== "free" && !qt && (
        <div className="sx-fbar" role="region" aria-label="Selected plan">
          <div className="chips2" role="radiogroup" aria-label="Switch plan">
            {plans.filter(([k]) => k !== "free").map(([k, p]) => <button key={k} role="radio" aria-checked={picked === k} className={picked === k ? "on" : ""} onClick={() => setSel(k)}>{p.name}</button>)}
          </div>
          <div className="info"><b>{data.plans[picked].name} · {periodName}</b><span>₹{data.plans[picked].price[period]}{saved(picked) > 0 && <> · <em>You save ₹{saved(picked)}</em></>}</span></div>
          <span className="sec"><Icon n="lock" size={14} /> Secure payment</span>
          <button className="red big" onClick={() => choose(picked)}>{labelFor(picked)}</button>
        </div>
      )}

      {qt && (
        <div className="mdl" onClick={close}>
          <div className="pan" onClick={(e) => e.stopPropagation()} role="dialog" aria-modal="true" aria-label="Checkout">
            {step === "done" ? (
              <div className="sx-ok">
                <span className="big-ic"><Icon n="check" size={30} /></span>
                <h2 style={{ margin: 0 }}>Payment successful</h2>
                <p className="m">Your {data.plans[qt.plan].name} plan is active. Invoice {res?.invoiceNo} and your receipt were sent to {user.email}.</p>
                <div className="row" style={{ justifyContent: "center" }}>
                  {res?.id && <Link to={"/invoice/" + res.id}><button>View invoice</button></Link>}
                  <button className="red" onClick={close}>Go to my subscription</button>
                </div>
              </div>
            ) : step === "pending" ? (
              <div className="sx-ok">
                <span className="big-ic" style={{ background: "#f9ab0033", color: "#a56a00" }}><Icon n="info" size={30} /></span>
                <h2 style={{ margin: 0 }}>{res?.error ? "We could not verify the payment" : "Confirming your payment"}</h2>
                <p className="m">{res?.error || "Payment not confirmed yet. Do not pay again. Your plan starts once it is confirmed."}</p>
                <button className="red" onClick={close}>Open Subscription</button>
              </div>
            ) : (
              <>
                <h2 style={{ margin: "0 0 4px" }}>{ACTION[qt.action]} {data.plans[qt.plan].name}</h2>
                <p className="m">{data.periods[qt.period].label} plan</p>
                <div className="sx-sum">
                  <div><span className="m">Plan price</span><span>₹{qt.price}</span></div>
                  {qt.credit > 0 && <div><span className="m">Credit for unused days</span><span>-₹{qt.credit}</span></div>}
                  <div><span className="m">Starts</span><span>{when(qt.startDate)}</span></div>
                  <div><span className="m">Valid until</span><span>{when(qt.expiryDate)}</span></div>
                  <div className="tot"><span>You pay</span><span>₹{qt.amount}</span></div>
                </div>
                <p className="m" style={{ marginBottom: 14 }}>{NOTE[qt.action]} This is Razorpay test mode: use a Razorpay test card or UPI, no real money is charged.</p>
                <div className="row">
                  <button className="red big" disabled={step !== "review"} onClick={pay}>{step === "paying" ? "Opening payment…" : step === "confirming" ? "Confirming payment…" : "Pay ₹" + qt.amount}</button>
                  <button className="big" disabled={step !== "review"} onClick={close}>Cancel</button>
                </div>
              </>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
