import { createContext, useContext, useEffect, useRef, useState } from "react";
import { api } from "./api.js";

const Ctx = createContext();
export const useApp = () => useContext(Ctx);

// Auto theme: light from 5 AM to 12 PM IST, dark otherwise
const istHour = () => +new Intl.DateTimeFormat("en-GB", { hour: "numeric", hourCycle: "h23", timeZone: "Asia/Kolkata" }).format(new Date());
const resolve = (m) => (m === "auto" ? (istHour() >= 5 && istHour() < 12 ? "light" : "dark") : m);

export function AppProvider({ children }) {
  const [user, setUser] = useState(null);
  const [ready, setReady] = useState(false);
  const [mode, setModeState] = useState(localStorage.getItem("ytTheme2") || "auto");  const [toast, setToast] = useState("");
  const timer = useRef();

 useEffect(() => {
    const apply = () => { document.documentElement.dataset.theme = resolve(mode); };
    apply();
    localStorage.setItem("ytTheme2", mode);
    if (mode !== "auto") return;
    const t = setInterval(apply, 30 * 1000);
    return () => clearInterval(t);
  }, [mode]);

  useEffect(() => {
    if (!localStorage.getItem("token")) return setReady(true);
    api("/auth/me")
      .then((u) => { setUser(u); setModeState(u.theme); })
      .catch(() => localStorage.removeItem("token"))
      .finally(() => setReady(true));
  }, []);

  const say = (t) => { setToast(t); clearTimeout(timer.current); timer.current = setTimeout(() => setToast(""), 2400); };
  const setMode = (m) => { setModeState(m); if (user) api("/auth/theme", { method: "PUT", body: { theme: m } }).catch(() => {}); };
  const login = ({ token, user }) => {
    localStorage.setItem("token", token); setUser(user);
    setModeState(user.theme || resolve("auto"));   // server applied the sign-in rule: 5 AM to 12 PM IST light, otherwise dark
  };
  const refresh = () => api("/auth/me").then((u) => { setUser(u); return u; });
  const logout = () => { api("/auth/logout", { method: "POST" }).catch(() => {}); localStorage.removeItem("token"); setUser(null); };
  useEffect(() => {
    const h = () => { setUser(null); say("Your session has ended. Please sign in again."); };
    window.addEventListener("auth-expired", h);
    return () => window.removeEventListener("auth-expired", h);
  }, []);

  return <Ctx.Provider value={{ user, ready, mode, setMode, login, logout, refresh, say, toast }}>{children}</Ctx.Provider>;
}
