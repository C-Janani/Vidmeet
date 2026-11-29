import { useEffect, useRef, useState } from "react";
import { Link, useLocation, useNavigate } from "react-router-dom";
import { api } from "../api.js";
import { useApp } from "../context.jsx";
import { Icon } from "../icons.jsx";

// Client ID comes only from client/.env (VITE_GOOGLE_CLIENT_ID). Restart "npm run dev" after changing it.
const GID = String(window.__CFG?.googleClientId || import.meta.env.VITE_GOOGLE_CLIENT_ID || "").trim().replace(/^["']|["']$/g, "");

// Google's sign-in script is loaded once and shared by the Sign in and Register pages
let gsi;
const loadGsi = () => (gsi ||= new Promise((ok, no) => {
  if (window.google?.accounts?.id) return ok(window.google);
  const s = document.createElement("script");
  s.src = "https://accounts.google.com/gsi/client"; s.async = true; s.defer = true;
  s.onload = () => (window.google?.accounts?.id ? ok(window.google) : (gsi = null, no(new Error("gsi"))));
  s.onerror = () => { gsi = null; s.remove(); no(new Error("load")); };
  document.head.appendChild(s);
}));

export default function Auth({ mode }) {
  const reg = mode === "register";
  const [f, setF] = useState({ name: "", email: "", password: "" });
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);
  const [otp, setOtp] = useState(null);      // set when the server asks for OTP verification
  const [code, setCode] = useState("");
  const [trust, setTrust] = useState(true);
  const [wait, setWait] = useState(0);
  const gref = useRef(), gcb = useRef(), boxes = useRef([]), cref = useRef("");
  const [gerr, setGerr] = useState("");
  const { login, say } = useApp();
  const nav = useNavigate();
  const loc = useLocation();
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value });

  const done = (res) => {
    if (res.otpRequired) { setOtp(res); setWait(30); setErr(""); return; }
    login(res); nav(loc.state?.from || "/");
  };
  const run = async (fn) => { setErr(""); setBusy(true); try { done(await fn()); } catch (x) { setErr(x.message); } setBusy(false); };

  const submit = (e) => { e.preventDefault(); run(() => api(reg ? "/auth/register" : "/auth/login", { method: "POST", body: f })); };
  const verify = (e) => { e.preventDefault(); run(() => api("/auth/verify-otp", { method: "POST", body: { otpToken: otp.otpToken, code, trustDevice: trust } })); };
  const resend = async () => {
    try { await api("/auth/resend-otp", { method: "POST", body: { otpToken: otp.otpToken } }); say("A new code was sent"); setWait(30); setErr(""); }
    catch (x) { setErr(x.message); }
  };
  useEffect(() => { if (wait <= 0) return; const t = setTimeout(() => setWait(wait - 1), 1000); return () => clearTimeout(t); }, [wait]);

  // Google Identity Services button
  gcb.current = (r) => run(() => api("/auth/google", { method: "POST", body: { credential: r.credential } }));
  useEffect(() => {
    if (!GID || otp) return;
    let dead = false;
    setGerr("");
    loadGsi().then((g) => {
      if (dead || !gref.current) return;
      g.accounts.id.initialize({ client_id: GID, callback: (r) => gcb.current(r), ux_mode: "popup", auto_select: false, itp_support: true });
      gref.current.innerHTML = "";
      g.accounts.id.renderButton(gref.current, { theme: "outline", size: "large", width: 340, text: "continue_with" });
    }).catch(() => !dead && setGerr("Could not load Google sign-in. Check your internet connection and reload the page."));
    console.info(`[Google sign-in] This page runs on ${location.origin}. In Google Cloud > Credentials > your Web client, "Authorized JavaScript origins" must contain ${location.origin}` + (location.hostname === "localhost" ? " and http://localhost" : "") + ".");
    return () => { dead = true; };
  }, [otp, mode]);

  // ---- 6-digit code screen ----
  const focusBox = (i) => setTimeout(() => boxes.current[Math.max(0, Math.min(5, i))]?.focus(), 0);
  const put = (v) => { cref.current = v; setCode(v); focusBox(v.length); };   // cref always holds the latest code, so fast typing never drops a digit
  const typeDigits = (i, raw) => { const d = raw.replace(/\D/g, ""); if (d) put((cref.current.slice(0, i) + d).slice(0, 6)); };
  const backspace = (e) => { if (e.key === "Backspace") { e.preventDefault(); put(cref.current.slice(0, -1)); } };
  const paste = (e) => { const d = e.clipboardData.getData("text").replace(/\D/g, "").slice(0, 6); if (d) { e.preventDefault(); put(d); } };

  if (otp) return (
    <form className="auth pan otpc" onSubmit={verify} aria-live="polite">
      <div className="otp-ic" aria-hidden="true"><Icon n="mail" size={28} /></div>
      <h2>{otp.purpose === "register" ? "Verify your email" : "Verify it’s you"}</h2>
      <p className="m otp-sub">We emailed a 6-digit code to <b>{otp.email}</b></p>
      <div className="otp-boxes" onPaste={paste} role="group" aria-label="6-digit verification code">
        {[0, 1, 2, 3, 4, 5].map((i) => (
          <input key={i} ref={(el) => (boxes.current[i] = el)} className={"otp-d" + (code[i] ? " f" : "") + (i === code.length ? " cur" : "")} value={code[i] || ""} inputMode="numeric" maxLength={6} autoComplete={i === 0 ? "one-time-code" : "off"} aria-label={`Digit ${i + 1}`}
            autoFocus={i === 0} onFocus={() => i !== Math.min(cref.current.length, 5) && focusBox(cref.current.length)} onChange={(e) => typeDigits(i, e.target.value)} onKeyDown={backspace} />))}
      </div>
      <p className="m otp-exp">The code expires in 10 minutes. Check your spam folder too.</p>
      <label className="otp-trust"><input type="checkbox" checked={trust} onChange={(e) => setTrust(e.target.checked)} /><span className="sw" aria-hidden="true" /><span>Trust this browser for {otp.trustDays} days</span></label>
      {err && <div className="er" role="alert">{err}</div>}
      <button className="red otp-go" disabled={busy || code.length !== 6}>{busy ? "Verifying…" : otp.purpose === "register" ? "Verify and create account" : "Verify and sign in"}</button>
      <div className="otp-links">
        <button type="button" className="lk" onClick={resend} disabled={wait > 0}>{wait > 0 ? `Resend code in ${wait}s` : "Resend code"}</button>
        <span aria-hidden="true">·</span>
        <button type="button" className="lk" onClick={() => { setOtp(null); cref.current = ""; setCode(""); setErr(""); }}>Back</button>
      </div>
    </form>
  );

  return (
    <form className="auth pan" onSubmit={submit}>
      <h2>{reg ? "Create your account" : "Sign in"}</h2>
      {GID ? <><div className="gb" ref={gref} />{gerr && <div className="er" role="alert">{gerr}</div>}</> : <p className="m" style={{ textAlign: "center" }}>Google sign-in is not configured (set VITE_GOOGLE_CLIENT_ID).</p>}
      <div className="or">or</div>
      {reg && <><label htmlFor="f-name">Name</label><input id="f-name" value={f.name} onChange={set("name")} autoComplete="name" required /></>}
      <label htmlFor="f-email">Email</label><input id="f-email" type="email" value={f.email} onChange={set("email")} autoComplete="email" required />
      <label htmlFor="f-pass">Password</label><input id="f-pass" type="password" value={f.password} onChange={set("password")} autoComplete={reg ? "new-password" : "current-password"} minLength={reg ? 8 : 1} required />{reg && <p className="m" style={{ marginTop: -6, marginBottom: 10 }}>At least 8 characters. We email a verification code to confirm your address.</p>}
      {err && <div className="er">{err}</div>}
      <button className="red" disabled={busy} style={{ width: "100%", height: 40 }}>{busy ? "Please wait…" : reg ? "Create account" : "Sign in"}</button>
      <p className="m" style={{ marginTop: 12 }}>{reg ? "Already have an account?" : "New here?"} <Link to={reg ? "/login" : "/register"} style={{ color: "#065fd4" }}>{reg ? "Sign in" : "Create account"}</Link></p>
    </form>
  );
}
