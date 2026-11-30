import { useState, useEffect } from "react";

/* ═══════════════════════════════════════════════════════════════════════════
   Field · Dispatch · Soil switcher, at the top of the ☰ menu.
   Asks the server which tools this account may use (the server sign-in cookie
   the field app already has), and shows only those. The field app itself is
   never affected by anything that happens here.
   Dispatch and Soil have their own copy of this row (src/dispatch/AppMenu.jsx);
   they are separate builds and must not share code with the field app.

   Why it is built like this (Nov 30: the row vanished one morning):
   • The field app keeps working on its Google token when the SERVER sign-in has
     lapsed (Google's Testing mode ends refresh tokens after ~7 days), but this
     row needs the server sign-in. A failed check used to be remembered until the
     app was fully reloaded — and a Home Screen app can stay loaded for days.
     Now every menu open asks again; only good answers are kept.
   • The last good answer is kept on the phone (`mts-app-perms`, NOT under the
     `mts-field-` prefix), so a brief hiccup doesn't hide the row.
   • If the server says "signed out", the row says so and offers "Sign in again"
     (the same server sign-in the Reconnect bar uses) instead of disappearing.
   ═══════════════════════════════════════════════════════════════════════════ */

let cached = null;           // last good answer this page load: { perms, ... }
const LS_KEY = "mts-app-perms";

const APPS = [
  { id: "field", label: "Field", href: "/" },
  { id: "dispatch", label: "Dispatch", href: "/dispatch/" },
  { id: "soil", label: "Soil", href: "/soil/" },
];

const remembered = () => {
  try { const d = JSON.parse(localStorage.getItem(LS_KEY) || "null"); return d && d.perms ? d : null; } catch { return null; }
};
const remember = (d) => { try { localStorage.setItem(LS_KEY, JSON.stringify({ perms: d.perms })); } catch {} };

export default function AppSwitcher({ pendingUploads = 0 }) {
  // live = the server's answer now; status = "ok" | "signedout" | "error" | "checking"
  const [live, setLive] = useState(cached);
  const [status, setStatus] = useState(cached ? "ok" : "checking");

  useEffect(() => {          // runs each time the menu opens (the sheet mounts this row)
    let dead = false;
    fetch("/api/dispatch/me", { credentials: "same-origin", cache: "no-store" })
      .then(async (r) => {
        if (r.ok) {
          const d = await r.json().catch(() => null);
          if (d && d.perms) return { st: "ok", d };
          return { st: "error" };
        }
        return { st: r.status === 401 ? "signedout" : "error" };
      })
      .catch(() => ({ st: "error" }))
      .then(({ st, d }) => {
        if (dead) return;
        if (st === "ok") { cached = d; remember(d); setLive(d); }
        else setLive(null);
        setStatus(st);
      });
    return () => { dead = true; };
  }, []);

  const go = (href) => {
    if (pendingUploads > 0 && !window.confirm(`${pendingUploads} stop${pendingUploads === 1 ? " has" : "s have"} photos still uploading. They'll carry on when you come back to the Field app. Switch anyway?`)) return;
    window.location.href = href;
  };

  // what we know about this account: the live answer, else the last good one from this phone
  const known = live || (status === "checking" || status === "error" ? remembered() : null);

  if (status === "signedout") {
    // The server sign-in lapsed. Say so (the row must not just vanish) — unless this phone already
    // knows the account has no Dispatch / Soil access, in which case there is nothing to hide.
    const mem = remembered();
    if (mem && !(mem.perms.dispatch || mem.perms.shop || mem.perms.soil || mem.perms.admin)) return null;
    return (
      <div style={{ margin: "0 6px 12px" }}>
        <button onClick={() => go("/api/oauth/start")}
          style={{ width: "100%", minHeight: 40, borderRadius: 10, border: "1px solid #3a3320", background: "rgba(246,191,38,.10)",
                   color: "#F6BF26", fontSize: 12.5, fontWeight: 700, cursor: "pointer", lineHeight: 1.3, padding: "6px 10px" }}>
          Dispatch &amp; Soil are hidden — your sign-in has lapsed.<br />Tap to sign in again.
        </button>
      </div>
    );
  }
  if (!known) return null;

  const p = known.perms;
  const can = { field: true, dispatch: p.dispatch || p.shop || p.admin, soil: p.soil || p.admin };
  const apps = APPS.filter((a) => can[a.id]);
  if (apps.length < 2 && !p.admin) return null;

  return (
    <div style={{ margin: "0 6px 12px" }}>
      <div style={{ display: "flex", gap: 4, background: "#080a10", border: "1px solid #1a2030", borderRadius: 10, padding: 3 }}>
        {apps.map((a) => {
          const on = a.id === "field";
          return (
            <button key={a.id} onClick={() => !on && go(a.href)} aria-current={on ? "page" : undefined}
              style={{ flex: 1, minHeight: 40, borderRadius: 8, border: "none", cursor: on ? "default" : "pointer",
                       background: on ? "#1f2a40" : "transparent", color: on ? "#fff" : "#8a9ab0",
                       fontFamily: "'Oswald',sans-serif", fontSize: 13, fontWeight: 700, letterSpacing: 1, textTransform: "uppercase" }}>
              {a.label}
            </button>
          );
        })}
      </div>
      {p.admin && (
        <button onClick={() => go("/dispatch/#admin")}
          style={{ marginTop: 6, width: "100%", minHeight: 36, borderRadius: 8, border: "1px solid #1a2030", background: "transparent",
                   color: "#8a9ab0", fontSize: 12.5, fontWeight: 700, cursor: "pointer" }}>
          Admin — users &amp; access
        </button>
      )}
    </div>
  );
}
