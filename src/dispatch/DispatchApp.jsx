import { useState, useEffect, useCallback } from "react";
import { api } from "./api";
import { CSS } from "./theme";
import Admin from "./Admin.jsx";
import AppMenu from "./AppMenu.jsx";
import ShopBoard from "./shop/ShopBoard.jsx";
import { loadTagRules } from "./tagRules";

/* ═══════════════════════════════════════════════════════════════════════════
   MTS Dispatch — a separate tool on the field app's site (/dispatch).
   Sign-in: a one-time link the owner makes on the Admin tab (works for any
   email address), or the field app's Google sign-in on the same browser.
   ═══════════════════════════════════════════════════════════════════════════ */

// Only two tabs (owner, Dec 4): Shop Board here, and the Schedule — its own page (/dispatch/schedule,
// the GTC backlog planner: Find work · Purgatory · Wait List · Stumps · Planning). Admin opens from ☰.
const TABS = [
  { id: "shop", label: "Shop Board", need: "shop" },
  { id: "schedule", label: "Schedule", need: "dispatch", href: "/dispatch/schedule" },
  { id: "admin", label: "Admin", need: "admin", hidden: true },
];

const LINK_ERRORS = {
  link_used_or_unknown: "That sign-in link has already been used (each link works once), or it was mistyped. Ask for a new one.",
  link_expired: "That sign-in link has expired. Ask for a new one.",
  no_access: "That account doesn't have access to Dispatch. Ask the owner to switch it on.",
};

export default function DispatchApp() {
  const [me, setMe] = useState(undefined);       // undefined = loading, null = signed out
  const [linkErr, setLinkErr] = useState("");
  const [tab, setTab] = useState(() => {
    if (/(^#|&)admin\b/.test(location.hash)) { history.replaceState(null, "", location.pathname); return "admin"; }
    try {
      const t = localStorage.getItem("mts-dispatch-tab");
      return "shop";
    } catch { return "shop"; }
  });

  const loadMe = useCallback(async () => {
    try { setMe(await api("me")); } catch { setMe(null); }
  }, []);

  useEffect(() => {
    (async () => {
      const m = location.hash.match(/signin=([a-z0-9]+)/);
      if (m) {
        history.replaceState(null, "", location.pathname);   // the link is single-use; don't leave it in history
        try { await api("redeem", { method: "POST", body: { code: m[1] } }); }
        catch (e) { setLinkErr(LINK_ERRORS[e.code] || "That sign-in link didn't work. Ask for a new one."); }
      }
      loadMe();
    })();
  }, [loadMe]);

  useEffect(() => { if (me) loadTagRules(); }, [me]);           // the owner's Tag → equipment rules, before any crew check

  const pick = (id) => { setTab(id); if (id !== "admin") { try { localStorage.setItem("mts-dispatch-tab", id); } catch {} } };
  const allowed = (t) => me?.perms?.admin || [].concat(t.need).some((n) => me?.perms?.[n]);
  const tabs = me ? TABS.filter(allowed) : [];
  const current = tabs.find((t) => t.id === tab && !t.href) || tabs.find((t) => !t.href && !t.hidden);
  // someone with the Schedule but not the Shop Board goes straight to the Schedule page
  const toSchedule = me && !current && tabs.some((t) => t.id === "schedule");
  useEffect(() => { if (toSchedule) location.replace("/dispatch/schedule"); }, [toSchedule]);

  const signOut = async () => {
    try { await api("logout", { method: "POST" }); } catch {}
    loadMe();
  };

  if (me === undefined) return <div className="dx"><style>{CSS}</style><div className="gate hint">Opening Dispatch…</div></div>;

  if (!me) return (
    <div className="dx"><style>{CSS}</style>
      <div className="gate card">
        <h2>MTS Dispatch</h2>
        {linkErr && <p className="err">{linkErr}</p>}
        <p>Sign in one of two ways:</p>
        <p><b>With a sign-in link</b> — the owner sends you one. Open it on this device and you stay signed in.</p>
        <p><b>With your MTS Field app Google sign-in</b> — open the <a href="/" style={{ color: "#9cc4e4" }}>field app</a> in this
          browser, sign in, then come back to this page.</p>
      </div>
    </div>
  );

  return (
    <div className="dx">
      <style>{CSS}</style>
      <header className="hd compact">
        <div className="hd-in">
          {/* Shop Board | Schedule at the far LEFT, then the page's own tabs — same look on both pages (owner, Dec 6) */}
          <nav className="tabs apptabs" role="tablist" aria-label="Dispatch">
            {tabs.filter((t) => !t.hidden).map((t) => t.href
              ? <a key={t.id} className="tab" role="tab" aria-selected="false" href={t.href}>{t.label}</a>
              : <button key={t.id} className="tab" role="tab" aria-selected={current?.id === t.id} onClick={() => pick(t.id)}>{t.label}</button>)}
          </nav>
          {/* the Shop Board puts its own controls here (Yard / People / Equipment, Live, Reset) */}
          <div id="hd-slot" className="hd-slot" />
          <span className="who">{me.name || me.email}</span>
        </div>
      </header>
      {!current && !toSchedule && (
        <div className="wrap hint" style={{ maxWidth: 640 }}>
          You're signed in as <b>{me.email}</b>, which has no Dispatch tools switched on.
          Ask the owner to switch them on in Admin — or, if this is the wrong account, sign in to the field app with the right one.
        </div>
      )}
      {current?.id === "shop" && <ShopBoard user={me} isAdmin={!!me.perms.admin} />}
      {current?.id === "admin" && <Admin me={me} />}
      <AppMenu me={me} current="dispatch" onAdmin={() => pick("admin")} onSignOut={signOut} />
    </div>
  );
}
