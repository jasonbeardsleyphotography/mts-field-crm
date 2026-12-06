/* Dispatch look: the Shop Board's yard palette (steel greys, stencil type),
   so the three tools read as one family. */

export const C = {
  bg: "#F3F5F8", panel: "#FFFFFF", tile: "#EEF2F6", tileHi: "#DFE8F5",
  edge: "#C9D2DD", edgeSoft: "#E1E6EC",
  ink: "#0F2340", inkDim: "#3D4B5E", inkFaint: "#66727F",      // Clean office look (owner, Dec 4): white, navy, Inter
  green: "#17A05B", amber: "#E5A100", blue: "#3A8DD8", red: "#D93B2B", grey: "#6E7A83",
};

export const CSS = `
.dx, .dx * { box-sizing: border-box; }
.dx { font-family:'Inter','IBM Plex Sans',ui-sans-serif,system-ui,sans-serif; background:${C.bg}; color:${C.ink};
      min-height:100vh; -webkit-font-smoothing:antialiased; font-size:13.5px; font-weight:450; }
.dx button { font:inherit; color:inherit; background:none; border:none; cursor:pointer; }
.dx input, .dx select, .dx textarea { font:inherit; color:${C.ink}; }
.dx :focus-visible { outline:2px solid ${C.ink}; outline-offset:2px; border-radius:2px; }
.st { font-family:'Barlow Condensed','Arial Narrow',sans-serif; text-transform:uppercase; letter-spacing:.06em; font-weight:600; }
.mono { font-family:'IBM Plex Mono',ui-monospace,monospace; font-variant-numeric:tabular-nums; }

.hd { position:sticky; top:0; z-index:40; background:${C.panel}; border-bottom:1px solid ${C.edge}; }
.chev { height:5px; background:repeating-linear-gradient(115deg,${C.edge} 0 9px,transparent 9px 18px); }
.hd-in { display:flex; align-items:center; gap:12px; flex-wrap:wrap; padding:10px 16px 9px; }
.brand { font-size:19px; line-height:1; font-weight:700; letter-spacing:.09em; }
.hd.compact .hd-in { padding:5px 12px 5px; gap:10px; }
.hd.compact .brand { font-size:15px; }
.hd.compact .tab { padding:5px 11px; }
.hd.slim { position:static; }
.hd.slim .hd-in { padding:3px 14px; gap:10px; }
.hd.slim .tab { padding:4px 11px; font-size:12px; }
.brand small { display:block; font-size:10px; color:${C.inkFaint}; letter-spacing:.14em; margin-top:4px; font-weight:500; }
.tabs { display:flex; gap:2px; background:${C.bg}; border:1px solid ${C.edge}; border-radius:3px; padding:2px; flex-wrap:wrap; }
.tab { padding:6px 12px; font-size:12.5px; border-radius:2px; color:${C.inkDim}; }
.tab[aria-selected="true"] { background:${C.tileHi}; color:${C.ink}; box-shadow:inset 0 1px 0 #3b464e; }
.tab[disabled] { opacity:.45; cursor:default; }
.spacer { flex:1 1 20px; }
/* ONE tab look for every Dispatch bar (owner, Dec 6): a light group, the picked tab filled navy —
   the same as the Shop Board's Yard / People / Equipment tabs. The Schedule page copies these values. */
.hd-slot { display:flex; align-items:center; gap:10px; min-width:0; flex:1 1 auto; }
.hd .tabs { background:#F3F5F8; border:1px solid #C9D2DD; border-radius:3px; padding:2px; gap:2px; flex-wrap:nowrap; flex-shrink:0; }
.hd .tab { font-family:'Inter',sans-serif; text-transform:none; letter-spacing:0; font-weight:600; font-size:12.5px; padding:4px 11px; border-radius:2px; color:#3D4B5E; text-decoration:none; display:inline-block; white-space:nowrap; }
.hd .tab:hover { color:#0F2340; }
.hd .tab[aria-selected="true"] { background:#0F2340; color:#FFFFFF; box-shadow:none; }
.hd.compact .hd-in { flex-wrap:nowrap; padding:6px 12px; }
.hd .who { white-space:nowrap; overflow:hidden; text-overflow:ellipsis; max-width:190px; flex:0 1 auto; }
.who { font-size:11px; color:${C.inkFaint}; }
@media (max-width:640px) {
  .hd-in { padding:6px 10px 6px; gap:6px; }
  .brand { display:none; }
  .who { display:none; }
  .tab { padding:6px 8px; font-size:11.5px; }
  /* phones: each title bar is ONE line that slides sideways, never a tall stack */
  .hd .hd-in { flex-wrap:nowrap; overflow-x:auto; scrollbar-width:none; padding:4px 8px; }
  .hd .hd-in::-webkit-scrollbar { display:none; }
  .hd .tabs { flex-wrap:nowrap !important; flex-shrink:0; }
  .hd .tab { white-space:nowrap; padding:5px 8px; }
  .hd .spacer { display:none; }
  .hd-slot { flex:0 0 auto; }
  .hd .tab { padding:4px 8px; font-size:12px; }
}

.btn { padding:8px 13px; border:1px solid ${C.edge}; border-radius:2px; font-size:11.5px; letter-spacing:.07em; color:${C.ink}; }
.btn:hover { background:${C.tileHi}; }
.btn[data-primary="1"] { border-color:#4f5c65; background:${C.tileHi}; }
.btn[data-danger="1"] { border-color:#5c2e2a; color:#E8867B; }
.btn[disabled] { opacity:.4; cursor:default; }
.chip { font-size:11px; letter-spacing:.06em; padding:5px 9px; border:1px solid ${C.edge}; border-radius:2px; color:${C.inkDim}; white-space:nowrap; }
.chip[data-on="1"] { background:${C.tileHi}; color:${C.ink}; border-color:#58666f; }
.chip b { font-weight:500; color:${C.inkFaint}; margin-left:5px; }
.chip[data-on="1"] b { color:${C.inkDim}; }
.inp { background:${C.bg}; border:1px solid ${C.edge}; border-radius:2px; padding:8px 10px; font-size:13px; width:100%; }
.inp::placeholder { color:${C.inkFaint}; }

.card { background:${C.panel}; border:1px solid ${C.edgeSoft}; border-radius:4px; }
.card-h { display:flex; align-items:center; gap:8px; padding:10px 12px; border-bottom:1px solid ${C.edgeSoft};
          font-size:11px; letter-spacing:.14em; color:${C.inkFaint}; flex-wrap:wrap; }
.card-b { padding:12px; }
.wrap { padding:12px 16px 90px; max-width:1500px; margin:0 auto; }
.lbl { font-size:9.5px; letter-spacing:.16em; color:${C.inkFaint}; }
.hint { font-size:11.5px; color:${C.inkFaint}; line-height:1.5; }
.err { color:#ff9a8f; font-size:12.5px; line-height:1.5; }
.gate { max-width:420px; margin:12vh auto; padding:24px; }
.gate h2 { font-family:'Barlow Condensed',sans-serif; text-transform:uppercase; letter-spacing:.07em; font-size:20px; margin-bottom:10px; }
.gate p { color:${C.inkDim}; line-height:1.55; margin-bottom:12px; font-size:13px; }
`;
