import { useState, useEffect, useRef, useMemo, useCallback } from "react";
import { createPortal } from "react-dom";
import PhotoMarkup from "./PhotoMarkup";
import CameraView from "./CameraView";
import SitePlanPanel from "./SitePlanPanel";
import VideoRecorder from "./VideoRecorder";
import { loadFieldFromDrive, queueFieldDriveSync, syncProblem } from "./driveSync";
import { loadField, peekField, primeField, mergeField, updateField, saveFieldSync, getFieldSlim, getDirtyFieldIds } from "./fieldStore";
import { loadPipeline } from "./Pipeline";
import { incUpload, decUpload } from "./uploadStatus";
import { markStopForPhotoSync, photoFileName } from "./photoSync";
import { downscaleDataUrl, newPhotoId, photoKey, PHOTO_MAX_DIM, PHOTO_QUALITY, makeThumb, thumbFromDataUrl, tileSrc } from "./imageUtils";
import { startGeoWarm, stopGeoWarm, getCurrentGeo } from "./geoCapture";
import { buildShareUrl, buildStreamUrl } from "./driveUpload";
import DriveVideo from "./DriveVideo";
import VideoSummary from "./VideoSummary";
import { flog } from "./freezeLog";
import { stampLineItems, stampTemplates, mergeProposal, proposalSig } from "./cardMerge";

function _driveFileId(url) {
  const m = (url || "").match(/[?&]id=([a-zA-Z0-9_-]+)/) ||
             (url || "").match(/\/file\/d\/([a-zA-Z0-9_-]+)/);
  return m?.[1] || null;
}
async function _fetchPhotoBlob(p, token) {
  if (p.dataUrl) { const r = await fetch(p.dataUrl); return r.blob(); }
  const fileId = _driveFileId(p.url);
  if (fileId && token) {
    const r = await fetch(`https://www.googleapis.com/drive/v3/files/${fileId}?alt=media`, { headers: { Authorization: `Bearer ${token}` } });
    if (!r.ok) throw new Error("HTTP " + r.status);
    return r.blob();
  }
  const r = await fetch(p.url); if (!r.ok) throw new Error(); return r.blob();
}
async function _saveBlobAsFile(blob, filename) {
  const blobUrl = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = blobUrl; a.download = filename;
  document.body.appendChild(a); a.click(); document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(blobUrl), 10_000);
}
import Linkify from "./Linkify";
import {
  enqueueVideo,
  listForStop as listVideoQueueForStop,
  onQueueChange as onVideoQueueChange,
  cancelItem as cancelVideoQueueItem,
  retryItem as retryVideoQueueItem,
  isPaused as isVideoQueuePaused,
  setPaused as setVideoQueuePaused,
  deleteItem as deleteVideoQueueItem,
  markSavedToDevice,
} from "./videoQueue";
import { saveVideoToDevice } from "./videoSave";
import { dataUrlToFile, sharePhotoFile, prefersShareSheet, copyPhotoToClipboard } from "./sharePhoto";
import { isSendReady } from "./realwork";
import { isIphoneVideoReady, runIphoneVideo, fmtCaptured } from "./iphoneVideo";
import IphoneVideoSetup from "./IphoneVideoSetup";
import ProposalBlocks, { pkey, proposalKeys, proposalLetter, photoLine, lineLabel, tplLabel } from "./ProposalBlocks.jsx";
import { SINGLEOPS_ITEMS, itemsForCat, SINGLEOPS_JOB_TAGS, SINGLEOPS_JOB_TAG_GROUPS, SINGLEOPS_JOB_TAG_COLORS, jobTagColor, SINGLEOPS_TEMPLATES, singleOpsJobUrl } from "./singleOpsCatalog";
import { IconArrowLeft, IconRefresh, IconCamera, IconImage, IconDownload, IconPen, IconEraser, IconSparkles, IconVideo, IconMail, IconX, IconZap, IconClipboard, IconPhone, IconMessageSquare, IconNavigation, IconCheckCircle, IconSend, IconNoSymbol, IconMapPin } from "./icons";
import { openDirections } from "./openMaps";

// AI requests go through /api/ai, so the Gemini key never reaches this page.

// Photos are appended by several independent async paths (camera capture,
// library import, parcel-map snapshot) that can each take a different amount
// of time to downscale/save — two photos taken back-to-back can finish
// processing in the OPPOSITE order they were taken, landing out of sequence
// in the array. Since nothing sorts at render time, that scramble was
// directly visible. Sorting by `ts` (set synchronously at capture, not at
// resolution) after every append guarantees chronological order regardless
// of which async op finishes first. Used both in-component and by the
// module-level _processPhoto below, so it's a plain top-level function.
function sortPhotosByTs(arr) {
  return [...arr].sort((a, b) => (a.ts || a.timestamp || 0) - (b.ts || b.timestamp || 0));
}
// Lowercased lookup so the AI's item pick (which can drift in case/whitespace)
// still resolves to the exact catalog string SingleOps expects.
const SINGLEOPS_ITEMS_LOWER = new Map(SINGLEOPS_ITEMS.map(i => [i.toLowerCase(), i]));
function resolveCatalogItem(name) {
  if (!name) return "";
  const exact = SINGLEOPS_ITEMS_LOWER.get(String(name).trim().toLowerCase());
  return exact || "";
}

/* ═══════════════════════════════════════════════════════════════════════════
   MTS — Onsite Window
   Full-screen data capture for a client stop. Opens via swipe-right.
   Saves continuously to IndexedDB (via fieldStore). "← Route" returns
   without marking done. "Done →" moves card to pipeline.
   ═══════════════════════════════════════════════════════════════════════════ */

const ZONES = ["Front", "Back", "Tree", "Other"];
const ZONE_COLORS = { Front:"#3B82F6", Back:"#8B5CF6", Tree:"#10B981", Other:"#F6BF26" };

/* LINE NUMBER PER PHOTO (owner, Dec 3): the photo's bottom-left button picks a number (1, 2, 3…) that says, later,
   which line item the photo belongs to. Saved on the photo as `lineNo`. A big, simple pop-up of number buttons.
   Rendered through a portal: the card's scroll body is transformed (swipe), which would trap a fixed pop-up. */
const LINE_NOS = Array.from({ length: 20 }, (_, i) => i + 1);
function LineNoPicker({ photo, counts, proposals = [], onPick, onClose }) {
  useEffect(() => { const k = (e) => { if (e.key === "Escape") onClose(); }; window.addEventListener("keydown", k); return () => window.removeEventListener("keydown", k); }, [onClose]);
  const now = photoLine(photo, proposals);                                  // { tpl, n } the photo has now
  const [tpl, setTpl] = useState(() => (now && now.tpl) || (proposals[0] && proposals[0].key) || "");
  const cur = now && now.tpl === tpl ? now.n : null;                       // the number is only "current" on its own proposal
  const cnt = counts[tpl] || {};
  return createPortal(
    <div onClick={onClose} style={{position:"fixed",inset:0,zIndex:400,background:"rgba(0,0,0,.6)",display:"flex",alignItems:"flex-end",justifyContent:"center"}}>
      <div onClick={e => e.stopPropagation()} data-lineno-picker
        style={{width:"100%",maxWidth:520,background:"#0f1320",borderTop:"1px solid #2a3550",borderRadius:"18px 18px 0 0",padding:"14px 16px",paddingBottom:"max(18px, env(safe-area-inset-bottom))",boxShadow:"0 -10px 40px rgba(0,0,0,.6)"}}>
        <div style={{display:"flex",alignItems:"center",gap:12,marginBottom:14}}>
          <img src={tileSrc(photo)} alt="" style={{width:56,height:56,borderRadius:10,objectFit:"cover",border:"1px solid #2a3550"}} />
          <div style={{flex:1,minWidth:0}}>
            <div style={{fontSize:16,fontWeight:700,color:"#fff",fontFamily:"'Oswald',sans-serif",letterSpacing:1,textTransform:"uppercase"}}>Line item number</div>
            <div style={{fontSize:12.5,color:"#8fa3bb",fontFamily:"'DM Sans',system-ui,sans-serif"}}>Which line item is this photo for?</div>
          </div>
          <button onClick={onClose} aria-label="Close" style={{width:42,height:42,borderRadius:12,background:"transparent",border:"1px solid #2a3550",display:"flex",alignItems:"center",justifyContent:"center",cursor:"pointer"}}><IconX size={16} color="#c8d4e4"/></button>
        </div>
        {proposals.length > 1 && (
          <div data-lineno-proposals style={{display:"flex",flexWrap:"wrap",gap:6,marginBottom:12}}>
            {proposals.map(x => (
              <button key={x.key} data-lineno-proposal={x.key} onClick={() => setTpl(x.key)}
                style={{minHeight:40,padding:"6px 12px",borderRadius:999,cursor:"pointer",fontSize:13,fontWeight:700,fontFamily:"'DM Sans',system-ui,sans-serif",
                        background: tpl === x.key ? "rgba(56,189,248,.22)" : "#121829", border:`1.5px solid ${tpl === x.key ? "#38bdf8" : "#2a3550"}`, color: tpl === x.key ? "#f0f8ff" : "#c8d4e4"}}>
                <b style={{color:"#F6BF26",marginRight:6}}>{x.letter}</b>{x.label}
              </button>
            ))}
          </div>
        )}
        <div style={{display:"grid",gridTemplateColumns:"repeat(5, 1fr)",gap:8}}>
          {LINE_NOS.map(n => (
            <button key={n} data-lineno={n} onClick={() => onPick(n, tpl)}
              style={{position:"relative",height:56,borderRadius:12,cursor:"pointer",fontSize:22,fontWeight:800,fontFamily:"'Oswald',sans-serif",
                      background: cur === n ? "#F6BF26" : "#161c2c", color: cur === n ? "#1a1400" : "#e6edf6",
                      border:`1.5px solid ${cur === n ? "#F6BF26" : cnt[n] ? "rgba(246,191,38,.45)" : "#2a3550"}`}}>
              {n}
              {cnt[n] > 0 && cur !== n && <span style={{position:"absolute",top:4,right:6,fontSize:10,fontWeight:700,color:"#d9b54a"}}>{cnt[n]}</span>}
            </button>
          ))}
        </div>
        <div style={{display:"flex",alignItems:"center",gap:8,marginTop:12}}>
          <span style={{flex:1,fontSize:11.5,color:"#7d8ca3",fontFamily:"'DM Sans',system-ui,sans-serif"}}>A small number in a corner = photos already on that line.</span>
          {cur && <button onClick={() => onPick(null)} style={{padding:"11px 16px",borderRadius:10,background:"transparent",border:"1px solid rgba(200,80,80,.5)",color:"#ff8a8a",fontSize:13,fontWeight:700,cursor:"pointer"}}>Clear</button>}
        </div>
      </div>
    </div>, document.body);
}

function PhotoZoneTag({ zone, onChange }) {
  const [open, setOpen] = useState(false);
  const col = zone ? (ZONE_COLORS[zone] || "#7a8aaa") : "#6f819b";
  return (
    <div style={{position:"relative",width:140}}>
      <button onClick={()=>setOpen(o=>!o)} style={{width:"100%",padding:"3px 6px",borderRadius:5,background:zone?"rgba(255,255,255,.05)":"transparent",border:`1px solid ${zone?col+"40":"#1a2540"}`,cursor:"pointer",display:"flex",alignItems:"center",gap:4}}>
        {zone && <div style={{width:5,height:5,borderRadius:99,background:col,flexShrink:0}}/>}
        <span style={{fontSize:9,fontWeight:700,color:zone?col:"#8595ab",fontFamily:"'Oswald',sans-serif",letterSpacing:0.5,flex:1,textAlign:"left"}}>{zone || "Tag zone"}</span>
        <svg width={7} height={7} viewBox="0 0 24 24" fill="none" stroke={zone?col:"#6f819b"} strokeWidth={3}><polyline points="6 9 12 15 18 9"/></svg>
      </button>
      {open && (
        <div style={{position:"absolute",top:"calc(100% + 2px)",left:0,zIndex:10,background:"#0d1020",border:"1px solid #1a2540",borderRadius:8,padding:4,display:"flex",flexDirection:"column",gap:2,minWidth:100,boxShadow:"0 4px 16px rgba(0,0,0,.5)"}}>
          {zone && <button onClick={()=>{onChange(null);setOpen(false);}} style={{padding:"4px 8px",borderRadius:5,background:"transparent",border:"none",cursor:"pointer",textAlign:"left",fontSize:10,color:"#7081a2",fontWeight:700}}>— Clear</button>}
          {ZONES.map(z => (
            <button key={z} onClick={()=>{onChange(z);setOpen(false);}} style={{padding:"4px 8px",borderRadius:5,background:z===zone?"rgba(255,255,255,.06)":"transparent",border:"none",cursor:"pointer",textAlign:"left",fontSize:10,color:ZONE_COLORS[z],fontWeight:700,display:"flex",alignItems:"center",gap:5}}>
              <div style={{width:5,height:5,borderRadius:99,background:ZONE_COLORS[z]}}/>
              {z}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

// Lightweight typeahead over the ~450-item SingleOps catalog — used both to
// fix an AI mismatch and to add a line item manually with zero AI cost.
// Native <select>/<datalist> were considered but a custom filtered list is
// far more reliable cross-browser (iOS Safari's datalist support is poor).

// This is now the SINGLE shared editing screen for a stop/card — both the
// Route "swipe a card off the route" flow AND the Pipeline card detail view
// render this same component, so the two can never drift out of sync again
// the way they had been. `backLabel` and `topBar` are the two extension
// points Pipeline uses to layer its own chrome (stage-move bar, repeat-client
// banner, etc. — concepts that don't exist in Route) around the identical
// shared editor beneath.
// Copy a client's name during a tap (iOS allows clipboard writes only then).
function copyClientName(cn) {
  const name = String(cn || "").trim();
  if (!name) return;
  try { navigator.clipboard?.writeText(name).catch(() => {}); } catch {}
}

export default function OnsiteWindow({ stop, onBack, onDone, sendToRealWorkOnDone = false, onDecline, onMarkReject, onEditDetails, token, backLabel = "Route", topBar = null, belowScopePhotosSlot = null, bottomExtra = null }) {
  const s = stop;
  // Synchronous peek for initial state — returns {} or the localStorage
  // mirror if one exists. The real async load runs below and hydrates.
  const fd = peekField(s.id);
  // Backward compat: migrate old myNotes/photos to scope
  const [scopeNotes, setScopeNotes] = useState(fd.scopeNotes || fd.myNotes || "");
  const [addonNotes, setAddonNotes] = useState(fd.addonNotes || "");
  // Structured line items extracted (on-demand, AI-assisted) from the free-text
  // notes above. Free text stays the source of truth — these are a machine-
  // readable summary of it, meant to feed future automation (proposal
  // building, etc.) without requiring separate data entry.
  const [lineItems, setLineItemsRaw] = useState(fd.lineItems || []);
  const [suggestedItems, setSuggestedItems] = useState([]); // pending AI suggestions awaiting tap-to-confirm
  const [extractLoading, setExtractLoading] = useState(false);   // the template block reading notes (key), or false
  const [extractKey, setExtractKey] = useState(null);            // which block the last error belongs to
  const [extractError, setExtractError] = useState(null);
  // Per-JOB tags (equipment/crew/access/scheduling) — matches SingleOps's own
  // tag list, applied once to the whole visit, not per line item.
  const [jobTags, setJobTags] = useState(fd.jobTags || []);
  // Proposal templates picked for this visit: { GTC: [..], PHC: [..], LC: [..] }
  // — one or more per category ("" = a dropdown with nothing chosen yet).
  const [templates, setTemplatesRaw] = useState(fd.templates || {});
  /* SYNC BY ITEM (owner, Dec 7 — "the template section does not seem to be syncing"): every line-item / template change made
     HERE is stamped (cardMerge.js): changed items get `at`, removed items a tombstone in lineItemsDel, picked / removed
     templates a stamp in templatesAt. Copies coming in (this phone's storage, Drive on open, the background sync while the
     card is open) are MERGED item by item via takeProposal — never taken or ignored as a whole list. */
  const lineDelRef = useRef(fd.lineItemsDel || {});
  const tplAtRef = useRef(fd.templatesAt || {});
  const savedAtRef = useRef(fd.savedAt || 0);
  const setLineItems = useCallback((u) => setLineItemsRaw((prev) => {
    const next = typeof u === "function" ? u(prev) : u;
    if (next === prev) return prev;
    const r = stampLineItems(prev, next, lineDelRef.current); lineDelRef.current = r.del; return r.items;
  }), []);
  const setTemplates = useCallback((u) => setTemplatesRaw((prev) => {
    const next = typeof u === "function" ? u(prev) : u;
    if (next === prev) return prev;
    tplAtRef.current = stampTemplates(prev, next, tplAtRef.current); return next;
  }), []);
  const takeProposal = useCallback((other) => {
    if (!other || !(other.lineItems || other.templates || other.lineItemsDel || other.templatesAt)) return;
    const mine = () => ({ lineItemsDel: lineDelRef.current, templatesAt: tplAtRef.current, savedAt: savedAtRef.current });
    setLineItemsRaw((prev) => {
      const m = mergeProposal({ ...mine(), lineItems: prev, templates: {} }, { ...other, templates: {}, templatesAt: {} });
      lineDelRef.current = m.lineItemsDel;
      return proposalSig({ lineItems: m.lineItems }) === proposalSig({ lineItems: prev }) ? prev : m.lineItems;
    });
    setTemplatesRaw((prev) => {
      const m = mergeProposal({ ...mine(), templates: prev, lineItems: [] }, { ...other, lineItems: [], lineItemsDel: {} });
      tplAtRef.current = m.templatesAt;
      return proposalSig({ templates: m.templates }) === proposalSig({ templates: prev }) ? prev : m.templates;
    });
    savedAtRef.current = Math.max(savedAtRef.current || 0, other.savedAt || 0);
  }, []);
  // Times the iPhone Video button opened the Camera app for this visit. The
  // recording itself lives in Photos; this is the record that it happened.
  // Written through updateField (atomic per card, and synced to Drive), so it
  // isn't part of the autosave field list and can't be clobbered by it.
  const [iphoneVideoLog, setIphoneVideoLog] = useState(fd.iphoneVideoLog || []);
  // AI summaries of this card's videos, by Drive file id (see VideoSummary).
  const [videoSummaries, setVideoSummaries] = useState(fd.videoSummaries || {});
  const [showIphoneSetup, setShowIphoneSetup] = useState(false);
  // Tree/location pins plotted on the parcel map. Sources: a photo capture
  // (stamped with the phone's position), a tap on the map, or the GPS button.
  const [mapPins, setMapPins] = useState(fd.mapPins || []);
  // Set when a photo cannot be written to this device's storage — almost
  // always because storage is full (a wedged video upload holding a large blob
  // is the usual reason). This used to be a console.warn: the photo vanished
  // on the next reload and nothing ever said why.
  const [storageError, setStorageError] = useState(null);
  const [suggestedTags, setSuggestedTags] = useState([]);
  const [tagSuggestLoading, setTagSuggestLoading] = useState(false);
  // sortPhotosByTs on initial load too, so any photo array already saved
  // out of order (from before this ordering fix existed) self-corrects the
  // moment the card is opened, not just for newly-added photos.
  const [scopePhotos, setScopePhotos] = useState(() => sortPhotosByTs(fd.scopePhotos || fd.photos || []));
  const [addonPhotos, setAddonPhotos] = useState(() => sortPhotosByTs(fd.addonPhotos || []));
  // Support multiple video uploads — stored as array
  const [videoUrls, setVideoUrls] = useState(fd.videoUrls || (fd.videoUrl ? [fd.videoUrl] : []));
  const [audioClips, setAudioClips] = useState(fd.audioClips || []);
  // Scope box: about half its old height when short, and grows to fit what's written (owner, Dec 1).
  // the photo whose line-item number is being picked (key), and how many photos each number already has
  const [lineNoFor, setLineNoFor] = useState(null);
  // the card's proposals, in order, with their line counts (a photo's # is a line number WITHIN one proposal)
  const proposalList = useMemo(() => proposalKeys(templates).map((k, i, all) => ({ key: k, letter: all.length > 1 ? proposalLetter(i) : "", label: tplLabel(k), count: lineItems.filter(x => x.tpl === k).length })), [templates, lineItems]);
  const lineNoCounts = useMemo(() => { const c = {}; scopePhotos.forEach(p => { const l = photoLine(p, proposalList); if (l) { c[l.tpl] = c[l.tpl] || {}; c[l.tpl][l.n] = (c[l.tpl][l.n] || 0) + 1; } }); return c; }, [scopePhotos, proposalList]);
  const setPhotoLineNo = (key, n, tpl) => {
    const apply = (list) => list.map(ph => photoKey(ph) === key ? (n ? { ...ph, lineNo: n, ...(tpl ? { lineTpl: tpl } : {}) } : (({ lineNo, lineTpl, ...rest }) => rest)(ph)) : ph);   // eslint-disable-line no-unused-vars
    updateField(s.id, ex => ({ scopePhotos: apply(ex.scopePhotos || ex.photos || []) })).catch(() => {});
    setScopePhotos(prev => apply(prev));
    markStopForPhotoSync(s.id);
    setLineNoFor(null);
  };
  // The card's photos for attaching to proposal line items (ProposalBlocks): key + tile picture + zone.
  const proposalPhotos = useMemo(() => [...scopePhotos, ...addonPhotos].map((p) => ({ key: pkey(p), src: tileSrc(p), zone: p.zone || "", lineNo: p.lineNo || null, lineTpl: p.lineTpl || null })).filter((p) => p.key && p.src), [scopePhotos, addonPhotos]);
  // Measured only when the text changes or the box (re)appears — a stable callback ref, not every render.
  const sizeScopeBox = (el) => {
    if (!el) return;
    el.style.height = "auto";
    el.style.height = Math.max(62, Math.min(el.scrollHeight + 2, 520)) + "px";
    el.style.overflowY = el.scrollHeight + 2 > 520 ? "auto" : "hidden";
  };
  const scopeElRef = useRef(null);
  const scopeBoxRef = useCallback((el) => { scopeElRef.current = el; sizeScopeBox(el); }, []);
  useEffect(() => { sizeScopeBox(scopeElRef.current); }, [scopeNotes]);
  const [cloudLoading, setCloudLoading] = useState(false);
  const [markupIdx, setMarkupIdx] = useState(null);
  const [dlSet, setDlSet] = useState(() => new Set());
  // markupSrc is what we actually pass to PhotoMarkup. Normally it's the
  // photo's dataUrl (base64 from IDB). But if the photo has been "promoted"
  // (uploaded to Drive and dataUrl evicted to save space), we fetch it back
  // from Drive into a blob URL on demand. The blob URL is revoked when
  // markup closes.
  // { key, src } — NOT a bare string. The key is `${section}:${index}`, so the
  // render below can tell whether the source on hand belongs to the photo
  // currently open. Without that, stepping to the next photo remounted the
  // editor (a flash) and then re-rendered THE SAME PICTURE, because the new
  // one hadn't been fetched yet — and tapping again cancelled the in-flight
  // fetch, so only the last tap's photo ever arrived. That is the "it scrolls
  // but doesn't change, then jumps several away" bug.
  const [markupSrc, setMarkupSrc] = useState(null);
  const [markupLoading, setMarkupLoading] = useState(false);
  // Resolved blob URLs, keyed the same way, so stepping back and forth doesn't
  // re-download a photo. Revoked together when markup closes.
  const markupCache = useRef(new Map());
  const [markupSection, setMarkupSection] = useState("scope"); // which photo array to edit
  const [showCamera, setShowCamera] = useState(false);
  const [cameraSection, setCameraSection] = useState("scope");
  const [showVideoRecorder, setShowVideoRecorder] = useState(false);
  const [videoSavedToast, setVideoSavedToast] = useState(false);
  const [copyToast, setCopyToast] = useState(null); // "Name copied" etc.
  const copyToastTimer = useRef(null);
  // Editing the stop's own contact/address details, in place in the header.
  const [editingDetails, setEditingDetails] = useState(false);
  const [editCn, setEditCn] = useState(s.cn || "");
  const [editAddr, setEditAddr] = useState(s.addr || "");
  const [editPhone, setEditPhone] = useState(s.phone || "");
  const [editEmail, setEditEmail] = useState(s.email || "");
  const [editJn, setEditJn] = useState(s.jn || "");
  const openEditDetails = () => {
    setEditCn(s.cn || ""); setEditAddr(s.addr || ""); setEditPhone(s.phone || "");
    setEditEmail(s.email || ""); setEditJn(s.jn || "");
    setEditingDetails(true);
  };
  const saveEditDetails = () => {
    onEditDetails && onEditDetails({
      cn: editCn.trim(), addr: editAddr.trim(),
      phone: editPhone.trim(), email: editEmail.trim(), jn: editJn.trim(),
    });
    setEditingDetails(false);
  };
  // (formerly: ytUploadCount — now tracked entirely via videoQueueItems)
  const mountedRef = useRef(true);
  const stopIdRef = useRef(s.id);

  const [aiScopeResult, setAiScopeResult] = useState(fd.aiScopeSummary || "");
  const [aiAddonResult, setAiAddonResult] = useState(fd.aiAddonEmail || "");
  const [aiScopeLoading, setAiScopeLoading] = useState(false);
  const [aiAddonLoading, setAiAddonLoading] = useState(false);
  const [declineConfirm, setDeclineConfirm] = useState(false);
  const [rejectConfirm, setRejectConfirm] = useState(false);
  const [jobNotesOpen, setJobNotesOpen] = useState(false);


  // EVERY time a card opens, look at THIS visit's copy on Drive and merge its line items / templates in (owner, Dec 8: a template
  // entered on the phone did not show on the desktop card). Before, only the background sync did that, on its own timer, and a
  // card that already had local data never asked Drive. A merged result that differs from Drive's copy is sent back up.
  useEffect(() => {
    if (!token || !s.id) return;
    let dead = false;
    (async () => {
      try {
        const cloud = await loadFieldFromDrive(token, s.id);
        if (dead || !cloud || !(cloud.lineItems || cloud.templates || cloud.lineItemsDel || cloud.templatesAt)) return;
        takeProposal(cloud);                                              // what's on screen
        let changedHere = false, differsFromCloud = false, localIsNewest = true;
        await updateField(s.id, (ex) => {                                // what's saved on this device (line items / templates only)
          const mp = mergeProposal(ex || {}, cloud);
          changedHere = proposalSig(mp) !== proposalSig(ex || {});
          differsFromCloud = proposalSig(mp) !== proposalSig(cloud);
          localIsNewest = ((ex && ex.savedAt) || 0) >= (cloud.savedAt || 0);
          return changedHere ? { ...mp, savedAt: Math.max((ex && ex.savedAt) || 0, cloud.savedAt || 0) || Date.now() } : (ex || {});
        });
        if (dead) return;
        if (getDirtyFieldIds().includes(s.id)) queueFieldDriveSync(token, s.id);       // an earlier save never finished: retry it (as the 60 s retry does)
        else if (differsFromCloud) {
          // This device has line items / templates Drive lacks. Sending this device's WHOLE record is only safe when it is the newest
          // copy; if Drive's copy is newer (e.g. notes typed elsewhere) a whole-record push would overwrite them — so ask the app's
          // normal full sync, which merges notes / photos / everything, to take this card.
          if (localIsNewest) queueFieldDriveSync(token, s.id);
          else window.dispatchEvent(new CustomEvent("mts-repull-card", { detail: { id: s.id } }));
        }
      } catch { /* offline: the background sync will try again */ }
    })();
    return () => { dead = true; };
  }, [s.id, token, takeProposal]);

  // The background Drive sync names the visits it just brought down; if this card is one of them, merge the other
  // device's line items / templates into what's on screen (before: an open card never saw them, and its next save
  // wrote the old list back over them).
  useEffect(() => {
    const on = (e) => {
      const ids = e?.detail?.ids;
      if (!Array.isArray(ids) || !ids.includes(s.id)) return;
      loadField(s.id).then((d) => { if (d) takeProposal(d); }).catch(() => {});
    };
    window.addEventListener("mts-field-synced", on);
    return () => window.removeEventListener("mts-field-synced", on);
  }, [s.id, takeProposal]);

  // ── CONFIDENCE INDICATOR ────────────────────────────────────────────────
  const [cloudSynced, setCloudSynced] = useState(() => !getDirtyFieldIds().includes(s.id));
  const [syncInfoOpen, setSyncInfoOpen] = useState(false);          // the "why isn't this saved to the cloud" pop-up
  useEffect(() => {
    const check = () => setCloudSynced(!getDirtyFieldIds().includes(s.id));
    window.addEventListener("mts-field-synced", check);
    return () => window.removeEventListener("mts-field-synced", check);
  }, [s.id]);
  const [swipeX, setSwipeX] = useState(0);
  const [swiping, setSwiping] = useState(false);
  const swipeStartX = useRef(0);
  const swipeStartY = useRef(0);
  const swipeDir = useRef(null);
  const scopeLibRef = useRef(null);
  const addonLibRef = useRef(null);
  const notesRef = useRef(null);
  // CRITICAL: 'hydrated' is STATE, not a ref, because the auto-save effect
  // must re-run when it flips true. With a ref, React doesn't know to
  // re-evaluate dependent effects, so saves stay gated forever after the
  // initial pass.
  const [hydrated, setHydrated] = useState(false);
  // Pending local-save timer — debounces writes to absorb dictation bursts
  // (which fire setState per character). Without this, a single dictated
  // sentence triggers ~30 multi-MB IDB writes, raising iOS memory pressure
  // enough to kill the JS context.
  const localSaveTimerRef = useRef(null);
  const pendingDataRef = useRef(null);

  // ── Download a photo on a phone ─────────────────────────────────────────────
  // On a phone the download button opens the share sheet, where "Save Image"
  // puts the photo in Photos — an ordinary download would land in the Files app
  // instead. (A laptop still gets a normal file download.) Photos already on the device share instantly; a Drive-only
  // photo has to download first, which can outlive the tap, so the downloaded
  // file is kept and the second tap shares it with no wait.
  const shareFileCache = useRef(new Map());
  const [shareNote, setShareNote] = useState(null);
  const shareNoteTimer = useRef(null);
  const flashShareNote = (msg, ms = 2600) => {
    setShareNote(msg);
    if (shareNoteTimer.current) clearTimeout(shareNoteTimer.current);
    shareNoteTimer.current = setTimeout(() => setShareNote(null), ms);
  };
  // Same name on every device and every download path (see photoFileName).
  const shareFileName = (n, p) => photoFileName(s.cn, p, n);
  const sharePhoto = async (p, n, key) => {
    const k = photoKey(p);
    let file = shareFileCache.current.get(k);
    if (!file && p.dataUrl) {
      try { file = dataUrlToFile(p.dataUrl, shareFileName(n, p)); } catch {}
    }
    if (!file) {
      setDlSet(set => new Set([...set, key]));
      try {
        const blob = await _fetchPhotoBlob(p, token);
        file = new File([blob], shareFileName(n, p), { type: blob.type || "image/jpeg" });
        shareFileCache.current.set(k, file);
      } catch (e) {
        console.warn("Photo share: could not load photo", e);
        flashShareNote("Couldn't load that photo");
        return;
      } finally {
        setDlSet(set => { const nx = new Set(set); nx.delete(key); return nx; });
      }
    }
    const r = await sharePhotoFile(file, s.cn || "Photo");
    if (r === "needs-tap") flashShareNote("Photo ready — tap download again");
    else if (r === "downloaded") flashShareNote("Saved to your downloads");
  };

  // ── iPhone Video ────────────────────────────────────────────────────────────
  // Copy the client's address (to paste later, e.g. as the video's title), note
  // the time on the card, and open the Camera app in Video mode via a Shortcut.
  // The copy has to happen first, inside the tap — iOS refuses it later.
  const iphoneVideo = () => {
    if (!isIphoneVideoReady()) { setShowIphoneSetup(true); return; }
    try { if (s.addr) navigator.clipboard?.writeText(s.addr).catch(() => {}); } catch {}
    const entry = { ts: Date.now() };
    setIphoneVideoLog(prev => [...prev, entry]);
    updateField(s.id, (existing) => ({
      iphoneVideoLog: [...((existing && existing.iphoneVideoLog) || []), entry],
    }))
      // Push only once the entry is saved, or the sync can upload the record
      // without it and clear the dirty flag. Navigation stays immediate: iOS
      // only opens shortcuts:// straight from the tap.
      .then(() => { if (token) queueFieldDriveSync(token, s.id); })
      .catch(() => {});
    runIphoneVideo();
  };
  const removeIphoneVideoEntry = (ts) => {
    setIphoneVideoLog(prev => prev.filter(e => e.ts !== ts));
    updateField(s.id, (existing) => ({
      iphoneVideoLog: ((existing && existing.iphoneVideoLog) || []).filter(e => e.ts !== ts),
    })).catch(() => {});
    if (token) queueFieldDriveSync(token, s.id);
  };

  const downloadPhoto = async (p, filename, key) => {
    setDlSet(s => new Set([...s, key]));
    try { await _saveBlobAsFile(await _fetchPhotoBlob(p, token), filename); }
    catch (e) { console.warn("Photo download failed:", e); }
    finally { setDlSet(s => { const n = new Set(s); n.delete(key); return n; }); }
  };

  // Reset scroll on unmount so route screen isn't left zoomed
  useEffect(() => { return () => { setTimeout(() => { try { window.scrollTo(0,0); } catch(e){} }, 80); }; }, []);

  // Auto-save on every change — IndexedDB (local) + Drive.
  //
  // CRITICAL ARCHITECTURE: This effect ONLY writes text + AI fields via
  // mergeField. It NEVER touches photos. Photo modifications (add/remove/
  // markup-edit) go through dedicated updateField calls. This eliminates
  // the wipe surface entirely — text changes cannot corrupt photo data
  // because they never write to that field.
  //
  // Gated on `hydrated` so we don't write before knowing what IDB holds.
  //
  // Rate-limited to at most one write per 500ms (leading-trailing pattern:
  // first change in a window schedules a save 500ms out; subsequent changes
  // update pendingDataRef without resetting the timer). Absorbs dictation
  // bursts while guaranteeing no change waits more than 500ms to hit IDB.
  const lastSavedSigRef = useRef(null);
  const lastTextSigRef = useRef(null);
  // Camera shots are stored one at a time, in order (see onPhoto below).
  const photoChainRef = useRef(Promise.resolve());
  const shotsThisCameraRef = useRef(0);
  useEffect(() => {
    if (!hydrated) return;
    // Text/AI fields only — these go to IDB via mergeField (which preserves
    // photos via shallow merge with existing IDB record).
    const textPartial = {
      scopeNotes,
      addonNotes,
      videoUrls,
      audioClips,
      lineItems,
      lineItemsDel: lineDelRef.current,
      jobTags,
      templates,
      templatesAt: tplAtRef.current,
      mapPins,
      aiScopeSummary: aiScopeResult,
      aiAddonEmail: aiAddonResult,
      // Persist client name + job # so the background photo uploader (which
      // only has the stop id) can name files after the client, like videos do.
      cn: s.cn,
      jn: s.jn,
    };
    // Full snapshot (text + photos) for the in-memory mirror, the
    // pagehide flush, and the Drive sync. State is authoritative for
    // what the user is currently looking at.
    // Only save when something actually changed. Opening a card used to save
    // it straight away — stamping it "just edited" and pushing it to Drive —
    // so a phone holding older notes overwrote newer ones typed elsewhere.
    const sig = JSON.stringify([textPartial,
      (scopePhotos || []).map(p => p?.ts ?? p?.url), (addonPhotos || []).map(p => p?.ts ?? p?.url)]);
    if (lastSavedSigRef.current === null || lastSavedSigRef.current === sig) {
      lastSavedSigRef.current = sig;
      if (lastTextSigRef.current === null) lastTextSigRef.current = JSON.stringify(textPartial);
      return;
    }
    lastSavedSigRef.current = sig;
    const fullSnapshot = { ...textPartial, scopePhotos, addonPhotos };
    primeField(s.id, fullSnapshot);
    pendingDataRef.current = fullSnapshot;
    // A photo is written to storage by its own handler before it reaches
    // state, so when only photos changed there's no text to save — skip a
    // second read-and-rewrite of the whole record (all photos included).
    const textSig = JSON.stringify(textPartial);
    const textChanged = textSig !== lastTextSigRef.current;
    lastTextSigRef.current = textSig;
    // Leading-trailing rate limit — if a save is already scheduled, just
    // update pendingDataRef and let the existing timer fire.
    if (textChanged && !localSaveTimerRef.current) {
      localSaveTimerRef.current = setTimeout(() => {
        localSaveTimerRef.current = null;
        // Re-read pendingDataRef at fire time to get the freshest text.
        const latest = pendingDataRef.current;
        if (!latest) return;
        const latestTextOnly = {
          scopeNotes: latest.scopeNotes,
          addonNotes: latest.addonNotes,
          videoUrls: latest.videoUrls,
          audioClips: latest.audioClips,
          lineItems: latest.lineItems,
          lineItemsDel: latest.lineItemsDel,
          jobTags: latest.jobTags,
          templates: latest.templates,
          templatesAt: latest.templatesAt,
          mapPins: latest.mapPins,
          aiScopeSummary: latest.aiScopeSummary,
          aiAddonEmail: latest.aiAddonEmail,
          cn: s.cn,
          jn: s.jn,
        };
        // mergeField is queued — photos in IDB are preserved by the
        // shallow-merge in fieldStore (existing photos stay because
        // textPartial doesn't include those keys).
        savedAtRef.current = Date.now();
        mergeField(s.id, latestTextOnly).then(() => {
          try { window.dispatchEvent(new CustomEvent("mts-field-synced")); } catch {}
        }).catch((e) => { try { flog("card: text save failed", e?.message || String(e)); } catch {} });
      }, 1200);   // was 0.5 s: each save re-reads and re-writes the whole card, photos included (pagehide / close still save at once)
    }
    // While the camera is open the push waits — the camera's close handler
    // sends one push for the whole session.
    if (token && !showCamera) {
      // Per-stop timer key — opening OnsiteWindow for a different stop must
      // not cancel the pending Drive save for this stop. A shared
      // window._fieldSyncTimer would be cleared by the next stop's effect.
      const timerKey = `_mtsFieldSync_${s.id}`;
      if (window[timerKey]) clearTimeout(window[timerKey]);
      window[timerKey] = setTimeout(() => {
        window[timerKey] = null;
        // Serialized + coalesced; reads fresh IDB at execution time so Drive
        // never gets a stale photo/text snapshot.
        queueFieldDriveSync(token, s.id);
      }, 3000);
    }
    // s.cn / s.jn ARE in the deps: they're written into the field record above,
    // and the edit-details feature can change them without any other field
    // changing — without them here the effect kept a stale closure and saved the
    // OLD name/job#, so the photo/video uploader named Drive files with the
    // pre-edit client name.
  }, [hydrated, scopeNotes, addonNotes, scopePhotos, addonPhotos, videoUrls, audioClips, lineItems, jobTags, templates, mapPins, aiScopeResult, aiAddonResult, s.id, s.cn, s.jn, token, showCamera]);

  // Keep a warm GPS fix while this card is open. A cold lock takes seconds —
  // far too slow to sit between the shutter and the saved photo — so we hold a
  // recent fix and stamp captures from it instantly.
  useEffect(() => { startGeoWarm(); return () => stopGeoWarm(); }, []);

  // Pins + the photo list handed to the parcel map. Memoized so the map isn't
  // rebuilding every marker on unrelated re-renders.
  const allPhotosForMap = useMemo(
    () => [...scopePhotos, ...addonPhotos],
    [scopePhotos, addonPhotos]
  );
  // Put a generated image (the site plan) on the card as a photo. Same
  // downscale-then-store flow as a camera capture, so it inherits every
  // existing guarantee: no clobbering on concurrent writes, no Drive sync
  // loss. This is what the retired parcel screen's "Add to Card" did.
  const addImageToCard = useCallback(async (rawDataUrl) => {
    const dataUrl = await downscaleDataUrl(rawDataUrl);
    // a site map added to the card starts OFF the site plan (owner, Dec 3) — it IS the plan, not a photo to pin on it
    const photo = { dataUrl, ts: Date.now(), id: newPhotoId(), planOff: true };
    try {
      await updateField(s.id, (existing) => ({
        scopePhotos: sortPhotosByTs([...(existing.scopePhotos || existing.photos || []), photo]),
      }), { throwOnFail: true });
    } catch (e) {
      console.warn("Site plan IDB save failed:", e);
      setStorageError("That image could not be saved to this device (storage may be full). Clear space in Settings → Storage usage, then try again.");
      return;
    }
    setScopePhotos(prev => sortPhotosByTs([...prev, photo]));
    markStopForPhotoSync(s.id);
    if (token) queueFieldDriveSync(token, s.id);
  }, [s.id, token]);

  const handlePinsChange = useCallback((next) => {
    setMapPins(next);
    // Queued per-stop write, so this composes safely with photo/text saves.
    updateField(s.id, () => ({ mapPins: next })).catch(() => {});
    markStopForPhotoSync(s.id);
  }, [s.id]);

  // ── PANIC FLUSH ──────────────────────────────────────────────────────────
  // iOS aggressively suspends WKWebView pages on backgrounding / app switch
  // / memory pressure. When that happens mid-rate-limit-window, the latest
  // few hundred ms of typing would be lost. These handlers flush the slim
  // localStorage mirror synchronously (guaranteed to land before suspend)
  // and fire an async IDB write that may or may not commit before suspend.
  // On next open, peekField → getFieldSlim returns the latest text.
  useEffect(() => {
    const flush = () => {
      if (!pendingDataRef.current) return;
      // Only when something is still UNSAVED (the 0.5 s save timer or the 3 s Drive push timer is waiting). pendingDataRef keeps
      // the last text this card typed for the whole visit; re-sending it after it was already saved overwrote NEWER notes that had
      // arrived from another device in the meantime (found Dec 8 with the two-device test).
      if (!localSaveTimerRef.current && !window[`_mtsFieldSync_${s.id}`]) return;
      // 1. Synchronous slim mirror update — text is safe even if iOS
      //    interrupts before IDB commits.
      saveFieldSync(s.id, pendingDataRef.current);
      // 2. Cancel the pending timer and fire mergeField now so the IDB
      //    write at least starts.
      if (localSaveTimerRef.current) {
        clearTimeout(localSaveTimerRef.current);
        localSaveTimerRef.current = null;
      }
      const d = pendingDataRef.current;
      mergeField(s.id, {
        scopeNotes: d.scopeNotes,
        addonNotes: d.addonNotes,
        videoUrls: d.videoUrls,
        audioClips: d.audioClips,
        lineItems: d.lineItems,
        lineItemsDel: d.lineItemsDel,
        jobTags: d.jobTags,
        templates: d.templates,
        templatesAt: d.templatesAt,
        aiScopeSummary: d.aiScopeSummary,
        aiAddonEmail: d.aiAddonEmail,
      }).catch(() => {});
      // 3. Also try to push the full record (photos included) to Drive now.
      //    iOS may suspend before this completes, but if it lands the data
      //    is durable cross-device. Fire from a fresh IDB read so we don't
      //    push stale state.
      const timerKey = `_mtsFieldSync_${s.id}`;
      if (window[timerKey]) { clearTimeout(window[timerKey]); window[timerKey] = null; }
      if (token) queueFieldDriveSync(token, s.id);
    };
    const onVisibility = () => {
      if (document.visibilityState === "hidden") flush();
    };
    document.addEventListener("visibilitychange", onVisibility);
    window.addEventListener("pagehide", flush);
    return () => {
      document.removeEventListener("visibilitychange", onVisibility);
      window.removeEventListener("pagehide", flush);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [s.id, token]);

  // Flush any pending rate-limited save on component unmount.
  useEffect(() => {
    const stopId = s.id;
    const capturedToken = token;
    return () => {
      // Only re-save on close when something is still UNSAVED (same rule as the pagehide flush): pendingDataRef holds the last
      // text of this whole visit, and re-saving it after it was saved overwrote NEWER notes pulled from another device (v168).
      const unsaved = !!localSaveTimerRef.current || !!window[`_mtsFieldSync_${stopId}`];
      if (localSaveTimerRef.current) {
        clearTimeout(localSaveTimerRef.current);
        localSaveTimerRef.current = null;
      }
      if (pendingDataRef.current && !unsaved) pendingDataRef.current = null;
      if (pendingDataRef.current) {
        const d = pendingDataRef.current;
        // Slim mirror synchronously, IDB asynchronously (fire-and-forget).
        saveFieldSync(stopId, d);
        mergeField(stopId, {
          scopeNotes: d.scopeNotes,
          addonNotes: d.addonNotes,
          videoUrls: d.videoUrls,
          audioClips: d.audioClips,
          lineItems: d.lineItems,
          lineItemsDel: d.lineItemsDel,
          jobTags: d.jobTags,
          templates: d.templates,
          templatesAt: d.templatesAt,
          aiScopeSummary: d.aiScopeSummary,
          aiAddonEmail: d.aiAddonEmail,
        }).catch(() => {});
        pendingDataRef.current = null;
      }
      // Promote the pending 3-sec Drive timer to fire immediately so photos
      // captured right before Done don't sit local-only for 3 seconds.
      // (Critical for cross-device: Chromebook only sees what's on Drive.)
      const timerKey = `_mtsFieldSync_${stopId}`;
      if (window[timerKey]) { clearTimeout(window[timerKey]); window[timerKey] = null; }
      if (capturedToken) queueFieldDriveSync(capturedToken, stopId);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [s.id, token]);

  // On mount (or when stop changes), hydrate from IndexedDB.
  // If peekField returned empty we'll get the data here; if it had a
  // localStorage-mirror value we'll still get the fresher IDB read.
  //
  // CRITICAL: For arrays (photos, audio, videos) we MERGE by timestamp
  // rather than choosing IDB-or-state. This handles the case where the
  // user captures a photo within the 50-200ms hydration window — state
  // would have only the new photo (because _processPhoto's read-modify-
  // write reads from IDB, not state), and a naive "keep state if non-
  // empty" rule would drop the older IDB photos.
  //
  // RECOVERY CHECK: After loading, compare IDB photo counts against the
  // slim localStorage mirror's claimed counts. The slim mirror records
  // _scopePhotoCount / _addonPhotoCount on every save. If IDB has FEWER
  // photos than the slim claims, something wiped them (the bug we just
  // fixed, or a future regression). Attempt restore from Drive.
  useEffect(() => {
    setHydrated(false);
    let dead = false;
    // A failed IndexedDB read now throws (fieldStore.loadField) instead of handing back the notes-only copy: try a few times;
    // if it still fails, open the save gate anyway — every write re-reads the card and is refused while reads fail, so
    // nothing partial can be saved.
    const loadRetry = async () => {
      for (let i = 0; ; i++) {
        try { return await loadField(s.id); }
        catch (e) {
          if (i >= 3 || dead) { try { flog("card: storage read failed", e?.message || String(e)); } catch {} return {}; }
          await new Promise(r => setTimeout(r, 1500));
        }
      }
    };
    loadRetry().then(async data => {
      if (dead) return;
      if (data && Object.keys(data).length > 0) {
        primeField(s.id, data);
        const idbScopeNotes = data.scopeNotes || data.myNotes || "";
        const idbScopePhotos = data.scopePhotos || data.photos || [];
        const idbAddonPhotos = data.addonPhotos || [];
        const idbVideoUrls = data.videoUrls || (data.videoUrl ? [data.videoUrl] : []);
        const idbAudioClips = data.audioClips || [];
        const idbLineItems = data.lineItems || [];
        const idbJobTags = data.jobTags || [];

        // Scalars: only adopt IDB value if state is still the initial default.
        if (idbScopeNotes)        setScopeNotes(prev => prev || idbScopeNotes);
        if (data.addonNotes)      setAddonNotes(prev => prev || data.addonNotes);
        if (data.aiScopeSummary)  setAiScopeResult(prev => prev || data.aiScopeSummary);
        if ((data.mapPins || []).length) setMapPins(prev => prev.length ? prev : data.mapPins);
        takeProposal(data);   // line items + templates, merged item by item
        if ((data.iphoneVideoLog || []).length) setIphoneVideoLog(prev => prev.length ? prev : data.iphoneVideoLog);
        if (data.videoSummaries && Object.keys(data.videoSummaries).length) setVideoSummaries(prev => ({ ...data.videoSummaries, ...prev }));
        if (data.aiAddonEmail)    setAiAddonResult(prev => prev || data.aiAddonEmail);

        // Arrays: merge by ts/timestamp/url so anything captured during the
        // hydration window survives alongside whatever was already in IDB.
        // State takes precedence on collision (preserves PhotoMarkup edits).
        const mergeByKey = (idb, prev, getKey) => {
          if (prev.length === 0) return idb;
          const map = new Map();
          idb.forEach(item => map.set(getKey(item), item));
          prev.forEach(item => map.set(getKey(item), item)); // prev wins on key collision
          return [...map.values()].sort((a, b) => (a.ts || a.timestamp || 0) - (b.ts || b.timestamp || 0));
        };
        if (idbScopePhotos.length) setScopePhotos(prev => mergeByKey(idbScopePhotos, prev, photoKey));
        if (idbAddonPhotos.length) setAddonPhotos(prev => mergeByKey(idbAddonPhotos, prev, photoKey));
        if (idbAudioClips.length)  setAudioClips(prev => mergeByKey(idbAudioClips, prev, a => a.ts || a.timestamp || a.url));
        if (idbVideoUrls.length)   setVideoUrls(prev => prev.length === 0 ? idbVideoUrls : Array.from(new Set([...idbVideoUrls, ...prev])));
        if (idbJobTags.length)     setJobTags(prev => Array.from(new Set([...idbJobTags, ...prev])));

        // ── RECOVERY CHECK ──────────────────────────────────────────────
        // Compare what IDB actually has against what the slim mirror
        // claimed it had at the last save. If we're missing photos,
        // attempt restore from Drive.
        const slim = getFieldSlim(s.id);
        if (slim) {
          const expectedScope = slim._scopePhotoCount || 0;
          const expectedAddon = slim._addonPhotoCount || 0;
          const actualScope = idbScopePhotos.length;
          const actualAddon = idbAddonPhotos.length;
          if (expectedScope > actualScope || expectedAddon > actualAddon) {
            console.warn(`[Onsite] Photo count mismatch for ${s.id}: scope expected ${expectedScope} got ${actualScope}, addon expected ${expectedAddon} got ${actualAddon}. Attempting Drive restore.`);
            if (token) {
              try {
                const cloud = await loadFieldFromDrive(token, s.id);
                if (!dead && cloud && (Array.isArray(cloud.scopePhotos) || Array.isArray(cloud.addonPhotos))) {
                  const cloudScope = cloud.scopePhotos || cloud.photos || [];
                  const cloudAddon = cloud.addonPhotos || [];
                  // Restore photos by merging Drive + whatever local has.
                  if (cloudScope.length > actualScope) {
                    setScopePhotos(prev => mergeByKey(cloudScope, prev, photoKey));
                  }
                  if (cloudAddon.length > actualAddon) {
                    setAddonPhotos(prev => mergeByKey(cloudAddon, prev, photoKey));
                  }
                  // Persist the recovered photos to IDB immediately so
                  // they're durable even if user closes Onsite right away.
                  await updateField(s.id, (existing) => {
                    const merged = {};
                    if (cloudScope.length > actualScope) {
                      merged.scopePhotos = mergeByKey(cloudScope, existing.scopePhotos || [], photoKey);
                    }
                    if (cloudAddon.length > actualAddon) {
                      merged.addonPhotos = mergeByKey(cloudAddon, existing.addonPhotos || [], photoKey);
                    }
                    return merged;
                  });
                  console.log(`[Onsite] Recovered ${Math.max(0, cloudScope.length - actualScope) + Math.max(0, cloudAddon.length - actualAddon)} photo(s) from Drive for ${s.id}`);
                }
              } catch (e) {
                console.warn("[Onsite] Drive recovery failed:", e);
              }
            }
          }
        }
      }
      // Open the save gate AFTER setState calls are queued. React batches
      // them, so the auto-save effect re-runs once with merged state.
      if (!dead) setHydrated(true);
    });
    return () => { dead = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [s.id]);
  
  // If no local data, pull from Drive to populate on first open.
  // _scopePhotoCount/_addonPhotoCount are stored in the slim localStorage mirror
  // even though the actual base64 data isn't — use them to detect existing photos
  // so we don't fire a Drive pull that could overwrite locally-captured photos.
  useEffect(() => {
    const hasLocal = !!(fd.scopeNotes || fd.myNotes || fd.addonNotes ||
      (fd.scopePhotos || fd.photos || []).length || fd._scopePhotoCount || fd._addonPhotoCount || (fd.lineItems || []).length || (fd.jobTags || []).length);
    if (!hasLocal && token) {
      let dead = false;
      setCloudLoading(true);
      loadFieldFromDrive(token, s.id).then(async cloud => {
        if (dead) return;
        if (!cloud || Object.keys(cloud).length === 0) { setCloudLoading(false); return; }
        // Always merge with current IDB state — never overwrite locally-captured photos
        // with older or empty Drive data. This prevents a race where photos taken in
        // this session get erased when a slow Drive response arrives.
        const local = await loadField(s.id).catch(() => ({}));
        if (dead) return;
        // Merge by ts/url so duplicates from cloud vs local collapse and any
        // photos captured DURING the Drive fetch (already in state, may not
        // yet be in IDB) survive.
        const mergeByKey = (a, b, getKey) => {
          const map = new Map();
          (a || []).forEach(item => map.set(getKey(item), item));
          (b || []).forEach(item => map.set(getKey(item), item));
          return [...map.values()].sort((x, y) => (x.ts || x.timestamp || 0) - (y.ts || y.timestamp || 0));
        };
        const merged = {
          ...local,
          ...cloud,
          scopePhotos: mergeByKey(cloud.scopePhotos || cloud.photos, local.scopePhotos || local.photos, photoKey),
          addonPhotos: mergeByKey(cloud.addonPhotos, local.addonPhotos, photoKey),
          audioClips:  mergeByKey(cloud.audioClips,  local.audioClips, a => a.ts || a.timestamp || a.url),
          videoUrls:   Array.from(new Set([...(cloud.videoUrls || []), ...(local.videoUrls || [])])),
          ...mergeProposal(local, cloud),   // lineItems, lineItemsDel, templates, templatesAt — item by item
          jobTags:     Array.from(new Set([...(cloud.jobTags || []), ...(local.jobTags || [])])),
          mapPins:     mergeByKey(cloud.mapPins, local.mapPins, p => p.id),
        };
        // Functional setState everywhere — preserves anything the user
        // captured/typed during the Drive fetch window (state takes
        // precedence on key collision via the merge above).
        if (cloud.scopeNotes || cloud.myNotes) setScopeNotes(prev => prev || cloud.scopeNotes || cloud.myNotes || "");
        if (cloud.addonNotes) setAddonNotes(prev => prev || cloud.addonNotes);
        if ((merged.scopePhotos || []).length) setScopePhotos(prev => mergeByKey(merged.scopePhotos, prev, photoKey));
        if ((merged.addonPhotos || []).length) setAddonPhotos(prev => mergeByKey(merged.addonPhotos, prev, photoKey));
        if ((merged.mapPins || []).length) setMapPins(prev => mergeByKey(merged.mapPins, prev, p => p.id));
        if (merged.videoUrls?.length) setVideoUrls(prev => Array.from(new Set([...merged.videoUrls, ...prev])));
        else if (cloud.videoUrl) setVideoUrls(prev => prev.length === 0 ? [cloud.videoUrl] : prev);
        if (merged.audioClips?.length) setAudioClips(prev => mergeByKey(merged.audioClips, prev, a => a.ts || a.timestamp || a.url));
        if (merged.jobTags?.length) setJobTags(prev => Array.from(new Set([...merged.jobTags, ...prev])));
        takeProposal({ ...merged, savedAt: cloud.savedAt });
        if (cloud.aiScopeSummary) setAiScopeResult(prev => prev || cloud.aiScopeSummary);
        if (cloud.aiAddonEmail) setAiAddonResult(prev => prev || cloud.aiAddonEmail);
        // Route through the per-stop write queue so this can't clobber
        // concurrent photoSync writes that may have completed during the
        // Drive fetch above.
        updateField(s.id, (existing) => {
          const ex = existing || {};
          const exScope = ex.scopePhotos || ex.photos || [];
          const exAddon = ex.addonPhotos || [];
          const exAudio = ex.audioClips || [];
          const exVids  = ex.videoUrls || (ex.videoUrl ? [ex.videoUrl] : []);
          const exJobTags = ex.jobTags || [];
          return {
            ...merged,
            scopePhotos: mergeByKey(merged.scopePhotos || [], exScope, photoKey),
            addonPhotos: mergeByKey(merged.addonPhotos || [], exAddon, photoKey),
            audioClips:  mergeByKey(merged.audioClips  || [], exAudio, a => a.ts || a.timestamp || a.url),
            videoUrls:   Array.from(new Set([...(merged.videoUrls || []), ...exVids])),
            ...mergeProposal(ex, merged),
            jobTags:     Array.from(new Set([...(merged.jobTags || []), ...exJobTags])),
          };
        }).catch(() => {});
        primeField(s.id, merged);
        setCloudLoading(false);
      }).catch(() => { if (!dead) setCloudLoading(false); });
      return () => { dead = true; };
    }
  }, [s.id, token]);

  // ── PHOTO HANDLING ──────────────────────────────────────────────────
  // processPhoto delegates to the module-level _processPhoto so that photo
  // processing (FileReader + canvas resize) continues even if the user taps
  // Done before the async work completes. The photo is saved to IndexedDB
  // regardless; UI state is only updated if the component is still mounted.
  // ── PHOTO HANDLERS ────────────────────────────────────────────────────
  // EVERY mutation here writes to IDB through updateField IMMEDIATELY, so
  // photos are durable independent of the auto-save effect. The auto-save
  // never touches photos (text-only payload), which means there is no
  // code path that can wipe photos via a text change. All writes go
  // through fieldStore's shared per-stop queue, so they can never race
  // with each other or with photoSync.
  const processPhoto = (file, section = "scope") => {
    if (!file) return;
    _processPhoto(file, section, s.id).then(photo => {
      if (photo?._saveFailed) {
        if (mountedRef.current) setStorageError("That photo could not be saved to this device (storage may be full). Clear space in Settings → Storage usage, then add it again.");
        return;
      }
      if (!photo || !mountedRef.current) return;
      if (section === "addon") setAddonPhotos(prev => sortPhotosByTs([...prev, photo]));
      else setScopePhotos(prev => sortPhotosByTs([...prev, photo]));
      // Immediate, serialized Drive sync — see camera onPhoto for the rationale.
      if (token) queueFieldDriveSync(token, s.id);
    });
  };
  const handleScopePhotos = (e) => { Array.from(e.target.files || []).forEach(f => processPhoto(f, "scope")); e.target.value = ""; };

  // Single Library picker accepts BOTH photos and videos — routes each file
  // by its actual MIME type instead of making the user pick a separate
  // "photo library" vs "video library" button for what's the same OS picker.
  const handleScopeLibraryFiles = async (e) => {
    const files = Array.from(e.target.files || []);
    e.target.value = "";
    if (!files.length) return;
    let videoSeq = videoUrls.length + videoQueueItems.length;
    for (const file of files) {
      if (file.type.startsWith("video/")) {
        videoSeq++;
        const lastName = (s.cn || "").split(" ").pop();
        const jobPart = s.jn ? ` #${s.jn}` : "";
        const datePart = new Date().toLocaleDateString("en-US", {month:"2-digit",day:"2-digit",year:"numeric"});
        const title = `${lastName}${jobPart} ${datePart} - ${String(videoSeq).padStart(2,"0")}`;
        try {
          // Library imports are already safe — the original still lives in the
          // phone's Photos library — so mark them backed-up and skip the prompt.
          await enqueueVideo({ stopId: s.id, file, title, alreadyInLibrary: true });
        } catch (err) {
          console.warn("Failed to enqueue video:", err);
          alert("Failed to queue video: " + (err.message || err));
        }
      } else {
        processPhoto(file, "scope");
      }
    }
  };
  const handleAddonPhotos = (e) => { Array.from(e.target.files || []).forEach(f => processPhoto(f, "addon")); e.target.value = ""; };
  // Choose whether a photo appears on the exported Site Plan. Stored as an
  // opt-OUT (`planOff`) so photos already on a card stay included by default —
  // an opt-in default would silently produce an empty plan.
  const togglePhotoOnPlan = (section, i) => {
    const arr = section === "addon" ? addonPhotos : scopePhotos;
    const target = arr[i];
    if (!target) return;
    const key = photoKey(target);
    const next = !target.planOff;
    const apply = (list) => list.map(ph => photoKey(ph) === key ? { ...ph, planOff: next } : ph);
    if (section === "addon") setAddonPhotos(apply); else setScopePhotos(apply);
    const field = section === "addon" ? "addonPhotos" : "scopePhotos";
    updateField(s.id, (existing) => ({
      [field]: apply(existing[field] || existing.photos || []),
    })).catch(() => {});
  };

  const removeScopePhoto = (i) => {
    // Identify the photo by stable key (id/ts/url) so we never delete the
    // wrong one if state and IDB orderings drift.
    const target = scopePhotos[i];
    const key = target ? photoKey(target) : null;
    setScopePhotos(prev => prev.filter((_, j) => j !== i));
    if (key !== null) {
      // Drop any map pin that pointed at this photo, so the parcel map doesn't
      // keep a marker for an image that no longer exists.
      const pid = target?.id || target?.ts;
      setMapPins(prev => prev.filter(p => p.photoId !== pid));
      updateField(s.id, (existing) => ({
        scopePhotos: (existing.scopePhotos || existing.photos || []).filter(p => photoKey(p) !== key),
        mapPins: (existing.mapPins || []).filter(p => p.photoId !== pid),
      })).catch(() => {});
    }
  };
  const removeAddonPhoto = (i) => {
    const target = addonPhotos[i];
    const key = target ? photoKey(target) : null;
    setAddonPhotos(prev => prev.filter((_, j) => j !== i));
    if (key !== null) {
      updateField(s.id, (existing) => ({
        addonPhotos: (existing.addonPhotos || []).filter(p => photoKey(p) !== key),
      })).catch(() => {});
    }
  };
  const removePhoto = (i, section) => {
    if (section === "addon") removeAddonPhoto(i);
    else removeScopePhoto(i);
  };
  const handleMarkupSave = (dataUrl) => {
    // Clear the Drive URL so the freshly-edited version shows immediately,
    // then re-queue this stop so the edited photo gets re-uploaded to Drive.
    const photos = markupSection === "addon" ? addonPhotos : scopePhotos;
    const target = photos[markupIdx];
    const key = target ? photoKey(target) : null;
    // Stash the pre-edit image the FIRST time a photo is marked up, so the
    // editor can offer "Revert to original" later (e.g. to undo accidental
    // pocket marks). Only set once — never overwrite with an annotated frame.
    const update = (p, i) => i === markupIdx
      ? { ...p, originalDataUrl: p.originalDataUrl || p.dataUrl, dataUrl, url: undefined, thumb: undefined }
      : p;
    if (markupSection === "addon") setAddonPhotos(prev => prev.map(update));
    else setScopePhotos(prev => prev.map(update));
    // Write through to IDB by stable key match (not index — IDB ordering
    // may differ from state ordering).
    if (key !== null) {
      const arrKey = markupSection === "addon" ? "addonPhotos" : "scopePhotos";
      updateField(s.id, (existing) => ({
        [arrKey]: (existing[arrKey] || existing.photos || []).map(p =>
          photoKey(p) === key ? { ...p, originalDataUrl: p.originalDataUrl || p.dataUrl, dataUrl, url: undefined, thumb: undefined } : p
        ),
      })).catch(() => {});
    }
    markStopForPhotoSync(s.id);
    refreshThumb(key, markupSection, dataUrl);
    setMarkupIdx(null);
  };

  // A marked-up photo needs a new tile picture: the card shows the small
  // thumbnail, and the old one still showed the photo without its marks.
  // The save above clears it (the tile falls back to the full photo); this
  // makes a fresh small one from the marked-up version.
  const refreshThumb = (key, section, dataUrl) => {
    if (key == null) return;
    thumbFromDataUrl(dataUrl).then((thumb) => {
      if (!thumb) return;
      const setThumb = (p) => (photoKey(p) === key && p.dataUrl === dataUrl ? { ...p, thumb, thumbMarked: true } : p);
      if (mountedRef.current) {
        if (section === "addon") setAddonPhotos(prev => prev.map(setThumb));
        else setScopePhotos(prev => prev.map(setThumb));
      }
      const arrKey = section === "addon" ? "addonPhotos" : "scopePhotos";
      updateField(s.id, (existing) => ({
        [arrKey]: (existing[arrKey] || existing.photos || []).map(setThumb),
      })).catch(() => {});
    });
  };

  // URL type helpers — kept for backward compat with legacy YouTube links on older cards
  const getYtId = (url) => url?.match(/(?:youtu\.be\/|youtube\.com\/(?:watch\?v=|embed\/|shorts\/))([a-zA-Z0-9_-]{11})/)?.[1];
  const getDriveFileId = (url) => url?.match(/\/(?:file\/d|watch)\/([a-zA-Z0-9_-]+)/)?.[1];

  // ── VIDEO DELETE ────────────────────────────────────────────────────
  // Handles both Drive (new) and YouTube (legacy) URLs.
  const deleteVideo = async (url, idx) => {
    const driveId = getDriveFileId(url);
    const ytId    = getYtId(url);

    const tokenData = JSON.parse(localStorage.getItem("mts-token") || "null");
    const tok = tokenData?.token || token;

    if (driveId) {
      if (!window.confirm("Delete this video from Google Drive AND remove it from the app?")) return;
      if (tok) {
        try {
          await fetch(`https://www.googleapis.com/drive/v3/files/${driveId}`, {
            method: "DELETE", headers: { Authorization: `Bearer ${tok}` },
          });
        } catch(e) { console.warn("Drive delete error:", e); }
      }
      setVideoUrls(prev => prev.filter((_, i) => i !== idx));
    } else if (ytId) {
      if (!window.confirm("Delete this video from YouTube AND remove it from the app?")) return;
      if (tok) {
        try {
          await fetch(`https://www.googleapis.com/youtube/v3/videos?id=${ytId}`, {
            method: "DELETE", headers: { Authorization: `Bearer ${tok}` },
          });
        } catch(e) { console.warn("YouTube delete error:", e); }
      }
      setVideoUrls(prev => prev.filter((_, i) => i !== idx));
    } else {
      // Unknown URL — just remove from app
      setVideoUrls(prev => prev.filter((_, i) => i !== idx));
    }
  };

  // ── YOUTUBE: track mount status for safe state updates after async ops ──
  // IMPORTANT: this hook MUST stay above the early returns (showCamera / markupIdx)
  // so React sees the same hook order on every render.
  useEffect(() => {
    mountedRef.current = true; stopIdRef.current = s.id;
    return () => { mountedRef.current = false; };
  }, [s.id]);

  // ── MARKUP SOURCE LOADER ────────────────────────────────────────────
  // When the user enters markup mode, pick the right image source. If the
  // photo has been promoted (no local dataUrl), fetch it from its Drive URL
  // into a blob URL we can pass to PhotoMarkup.
  //
  // THE SOURCE IS RESOLVED ONCE PER OPEN, and nothing re-resolves it while the
  // editor is up. Keying this on the photo record — even on just its source
  // URL — meant any background write that replaced the photos array could
  // re-run it: for a Drive-hosted photo that revokes the blob URL under the
  // open editor, refetches, and hands PhotoMarkup a new src, which reloads the
  // image and repaints the canvas. That is the whole-screen flash on a slow
  // connection: the branch below drops to the black "Loading photo from
  // Drive…" view for the length of the refetch, every time a sync landed.
  //
  // While you are marking up ONE photo, that photo's bytes cannot meaningfully
  // change. So the arrays are read through a ref and are NOT dependencies.
  const photosRef = useRef({ scope: scopePhotos, addon: addonPhotos });
  photosRef.current = { scope: scopePhotos, addon: addonPhotos };

  useEffect(() => {
    if (markupIdx === null) {
      // Markup closed — drop every blob URL we created this session.
      for (const url of markupCache.current.values()) {
        if (typeof url === "string" && url.startsWith("blob:")) {
          try { URL.revokeObjectURL(url); } catch {}
        }
      }
      markupCache.current.clear();
      setMarkupSrc(null);
      setMarkupLoading(false);
      return;
    }
    const key = `${markupSection}:${markupIdx}`;
    const photos = markupSection === "addon"
      ? photosRef.current.addon : photosRef.current.scope;
    const photo = photos[markupIdx];
    if (!photo) return;

    // A local copy always wins. It is either the original capture or — after
    // you've marked this photo up — the edited version, and a cached download
    // from earlier in the session would be the pre-edit picture.
    if (photo.dataUrl) {
      setMarkupSrc({ key, src: photo.dataUrl });
      setMarkupLoading(false);
      return;
    }
    // Downloaded once already this session — show it without re-fetching.
    const cached = markupCache.current.get(key);
    if (cached !== undefined) {
      setMarkupSrc({ key, src: cached });
      setMarkupLoading(false);
      return;
    }
    // No local copy — fetch from Drive
    if (!photo.url) {
      // "" = settled with no usable source (vs. no entry = still pending)
      setMarkupSrc({ key, src: "" });
      setMarkupLoading(false);
      return;
    }
    let cancelled = false;
    let createdBlobUrl = null;
    setMarkupLoading(true);
    (async () => {
      try {
        // Extract Drive file ID so we can download via the Drive API with
        // Authorization header. The drive.google.com/thumbnail URL is public
        // but doesn't send CORS headers, so a programmatic fetch() is blocked
        // by the browser even though the <img> tag displays it fine.
        const fileIdMatch = photo.url.match(/[?&]id=([a-zA-Z0-9_-]+)/) ||
                            photo.url.match(/\/file\/d\/([a-zA-Z0-9_-]+)/);
        const fileId = fileIdMatch?.[1];
        let res;
        if (fileId && token) {
          res = await fetch(`https://www.googleapis.com/drive/v3/files/${fileId}?alt=media`, {
            headers: { Authorization: `Bearer ${token}` },
          });
        } else {
          res = await fetch(photo.url);
        }
        if (!res.ok) throw new Error("HTTP " + res.status);
        const blob = await res.blob();
        if (cancelled) return;
        createdBlobUrl = URL.createObjectURL(blob);
        markupCache.current.set(key, createdBlobUrl);
        setMarkupSrc({ key, src: createdBlobUrl });
        setMarkupLoading(false);
      } catch (e) {
        console.warn("[Markup] failed to load photo from URL:", e);
        if (!cancelled) {
          setMarkupSrc({ key, src: "" });
          setMarkupLoading(false);
        }
      }
    })();
    return () => {
      cancelled = true;
      // Do NOT revoke here any more: the url is in the cache and is what the
      // editor is displaying. Revoking it on the next navigation is what used
      // to leave a dead blob behind when you stepped back. They are all
      // revoked together when markup closes.
    };
    // Intentionally only the identity of WHICH photo is open. See above.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [markupIdx, markupSection]);

  // ── VIDEO QUEUE STATE — must stay above early returns (Rules of Hooks) ──
  // These power the queue panel UI shown in the VIDEO section. The actual
  // upload work (streaming PUT to Drive) runs entirely inside
  // videoQueue.js, persisted to IDB, so it survives this component
  // unmounting. These hooks just keep the on-screen queue panel in sync.
  const [videoQueueItems, setVideoQueueItems] = useState([]);
  const [queuePaused, setQueuePausedState] = useState(isVideoQueuePaused());

  useEffect(() => {
    let alive = true;
    listVideoQueueForStop(s.id).then(items => { if (alive) setVideoQueueItems(items); });
    const off = onVideoQueueChange((all) => {
      if (alive) setVideoQueueItems(all.filter(i => i.stopId === s.id));
    });
    return () => { alive = false; off(); };
  }, [s.id]);

  // Local preview for still-pending/failed videos: the raw file blob is
  // already in hand (from the live queue subscription above), so build an
  // object URL per item instead of waiting on the Drive upload to finish.
  // Cached by item id; revoked as soon as an id drops out of the queue
  // (uploaded, canceled, or removed) so blob URLs don't leak.
  const videoObjectUrlsRef = useRef(new Map());
  const [videoObjectUrls, setVideoObjectUrls] = useState(new Map());
  useEffect(() => {
    const cache = videoObjectUrlsRef.current;
    const liveIds = new Set(videoQueueItems.map(it => it.id));
    let changed = false;
    for (const it of videoQueueItems) {
      if (!cache.has(it.id) && it.file) {
        try { cache.set(it.id, URL.createObjectURL(it.file)); changed = true; } catch {}
      }
    }
    for (const id of [...cache.keys()]) {
      if (!liveIds.has(id)) {
        try { URL.revokeObjectURL(cache.get(id)); } catch {}
        cache.delete(id);
        changed = true;
      }
    }
    if (changed) setVideoObjectUrls(new Map(cache));
  }, [videoQueueItems]);
  // Revoke everything left when the stop screen unmounts.
  useEffect(() => () => {
    videoObjectUrlsRef.current.forEach(url => { try { URL.revokeObjectURL(url); } catch {} });
    videoObjectUrlsRef.current.clear();
  }, []);

  // When the queue produces a YouTube URL, fieldStore is updated and a
  // "mts-field-synced" event is dispatched. Re-pull videoUrls from IDB.
  //
  // CRITICAL: Only update state if the value ACTUALLY changed. Otherwise
  // we trigger a feedback loop with the auto-save useEffect below (which
  // also dispatches "mts-field-synced" on every save). A naïve setVideoUrls
  // call here would cause: save → dispatch → handler → setVideoUrls (new
  // array ref) → save → dispatch → ... infinite render loop, screen flashes,
  // component eventually unmounts and bails to the routing screen, taking
  // any unsaved photo state with it. (This is the bug that was eating
  // photos taken with the camera, since camera photos only live in React
  // state until the auto-save effect runs.)
  useEffect(() => {
    const handler = async () => {
      try {
        const fd = await loadField(s.id);
        if (!fd || !mountedRef.current) return;
        const inLog = Array.isArray(fd.iphoneVideoLog) ? fd.iphoneVideoLog : [];
        if (fd.videoSummaries) setVideoSummaries(prev => {
          const ks = Object.keys(fd.videoSummaries);
          return ks.some(k => (fd.videoSummaries[k]?.at || 0) > (prev[k]?.at || 0)) ? { ...prev, ...fd.videoSummaries } : prev;
        });
        setIphoneVideoLog(prev =>
          prev.length === inLog.length && prev.every((e, i) => e.ts === inLog[i]?.ts) ? prev : inLog);
        const incoming = fd.videoUrls || (fd.videoUrl ? [fd.videoUrl] : []);
        setVideoUrls(prev => {
          if (prev.length === incoming.length && prev.every((v, i) => v === incoming[i])) {
            return prev;
          }
          return incoming;
        });
      } catch {}
    };
    window.addEventListener("mts-field-synced", handler);
    // Also listen for the dedicated video-uploaded event from videoQueue
    window.addEventListener("mts-video-uploaded", handler);
    return () => {
      window.removeEventListener("mts-field-synced", handler);
      window.removeEventListener("mts-video-uploaded", handler);
    };
  }, [s.id]);

  // ── MARKUP OVERLAY ──────────────────────────────────────────────────
  // Font shorthands — declared before any early return so they're in scope
  // for the camera/markup loading spinners that use fontFamily:F.
  const F = "'Oswald',sans-serif";
  const B = "'DM Sans',system-ui,sans-serif";

  // Camera view — rapid capture mode
  if (showCamera) {
    return <CameraView
      onPhoto={(rawDataUrl, meta) => {
        // Stored strictly one at a time: overlapping shots each held their own
        // full-size image in memory at once, which is how a quick series of
        // photos froze the camera.
        shotsThisCameraRef.current++;
        flog("card: photo queued to save", `#${shotsThisCameraRef.current}`);
        photoChainRef.current = photoChainRef.current.then(() => storeCameraPhoto(rawDataUrl, meta)).catch((e) => flog("card: photo save error", e?.message));
      }}
      onClose={() => {
        flog("card: camera closing", `${shotsThisCameraRef.current} shots this time`);
        setShowCamera(false);
        // One Drive push for the whole session, once the last shot is stored
        // (instead of a push after every photo while still shooting).
        if (shotsThisCameraRef.current) {
          shotsThisCameraRef.current = 0;
          photoChainRef.current.then(() => { if (token) queueFieldDriveSync(token, s.id); });
        }
      }}
    />;
  }

  async function storeCameraPhoto(rawDataUrl, meta, section = cameraSection) {
        // The camera now hands over a photo already at the size budget; only
        // anything else is downscaled here.
        flog("card: saving photo …");
        const dataUrl = meta?.sized ? rawDataUrl : await downscaleDataUrl(rawDataUrl);
        // Stamp the shot with where the phone was standing. This comes from the
        // warm fix held while the card is open, so it costs no shutter delay.
        // NOTE: this is the PHOTOGRAPHER's position, not the tree's — shooting a
        // tree from across the yard puts the point where you stood. That's why
        // every pin is draggable on the parcel map, and why the pin records its
        // accuracy so a loose fix is visible rather than silently trusted.
        // Capped short: with no warm fix (indoors, first shot) a full GPS lock
        // could hold the photo unsaved for 8s — long enough to lose it by
        // locking the phone. A photo without a location still saves.
        const tg = Date.now();
        const geo = await getCurrentGeo({ timeout: 1200 });
        flog("card: location", geo ? `±${Math.round(geo.acc || 0)}m in ${Date.now() - tg}ms` : `none (${Date.now() - tg}ms)`);
        const photo = { dataUrl, ts: Date.now(), id: newPhotoId(), ...(meta?.thumb ? { thumb: meta.thumb } : {}), ...(geo ? { geo } : {}) };
        const pin = geo ? {
          id: `pin_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
          lat: geo.lat, lng: geo.lng, acc: geo.acc,
          source: "photo", photoId: photo.id, ts: Date.now(),
        } : null;
        const key = section === "addon" ? "addonPhotos" : "scopePhotos";
        // CRITICAL: Persist to IDB BEFORE updating React state, through
        // fieldStore's shared per-stop queue. The queue serializes this
        // write with the auto-save's mergeField and any other photo ops,
        // so concurrent writes can't read the same "before" state and
        // clobber each other.
        const ts0 = Date.now();
        try {
          await updateField(s.id, (existing) => {
            const existingPhotos = existing[key] || existing.photos || [];
            const patch = { [key]: sortPhotosByTs([...existingPhotos, photo]) };
            // Persist the pin in the SAME queued write as the photo so the two
            // can never disagree if the app is closed mid-capture.
            if (pin) patch.mapPins = [...(existing.mapPins || []), pin];
            return patch;
          }, { throwOnFail: true });
          flog("card: photo stored", `${Date.now() - ts0}ms`);
        } catch (e) {
          console.warn("Camera photo IDB save failed:", e);
          flog("card: photo store FAILED", `${Date.now() - ts0}ms ${e?.message}`);
          setStorageError(
            /quota|storage|full/i.test(e?.name + " " + e?.message)
              ? "This device is out of storage — that photo could not be saved. Clear space in Settings → Storage usage, then take it again."
              : "That photo could not be saved to this device. Take it again."
          );
          return;   // not stored — don't show or queue a photo that would vanish
        }
        // Now reflect in component state so the UI updates
        if (section === "addon") setAddonPhotos(prev => sortPhotosByTs([...prev, photo]));
        else setScopePhotos(prev => sortPhotosByTs([...prev, photo]));
        if (pin) setMapPins(prev => [...prev, pin]);
        markStopForPhotoSync(s.id); // queued for Drive upload (runs once the camera closes)
  }

  if (markupIdx !== null) {
    const photos = markupSection === "addon" ? addonPhotos : scopePhotos;
    if (photos[markupIdx]) {
      // The source must belong to the photo that is open. A mismatch means
      // this one hasn't resolved yet, and showing the editor anyway would
      // display the PREVIOUS photo — which is exactly what made stepping
      // through them look like it did nothing.
      //
      // Note this is keyed on the photo, not on markupLoading: a re-resolve of
      // the SAME photo keeps the editor up, which is what stops the
      // whole-screen flash a background sync used to cause.
      const wantKey = `${markupSection}:${markupIdx}`;
      let ready = markupSrc && markupSrc.key === wantKey ? markupSrc.src : null;
      if (ready === null) {
        // Resolve during render where we can, rather than waiting a frame for
        // the effect. Otherwise every step between two LOCAL photos would
        // blink through the black loading screen on its way, which is its own
        // kind of "it flashed and didn't change".
        if (photos[markupIdx]?.dataUrl) ready = photos[markupIdx].dataUrl;
        else {
          const cached = markupCache.current.get(wantKey);
          if (cached !== undefined) ready = cached;
        }
      }
      if (ready === null) {
        return (
          <div style={{ position:"fixed", inset:0, background:"#000", zIndex:1000, display:"flex", alignItems:"center", justifyContent:"center", color:"#abbac8", fontFamily:F, letterSpacing:1, textTransform:"uppercase", fontSize:11 }}>
            {markupLoading ? "Loading photo from Drive…" : "Preparing…"}
          </div>
        );
      }
      if (ready === "") {
        return (
          <div style={{ position:"fixed", inset:0, background:"#000", zIndex:1000, display:"flex", flexDirection:"column", alignItems:"center", justifyContent:"center", color:"#FF8888", fontFamily:F, padding:20 }}>
            <div style={{ fontSize:14, fontWeight:700, marginBottom:8, letterSpacing:1, textTransform:"uppercase" }}>Could not load photo</div>
            <div style={{ fontSize:11, color:"#8f94a1", marginBottom:20, textAlign:"center" }}>The local copy was cleaned up and the cloud copy could not be reached. Check your connection and try again.</div>
            <button onClick={() => setMarkupIdx(null)} style={{ padding:"10px 20px", background:"transparent", border:"1px solid #2a3560", borderRadius:8, color:"#aac0d5", fontSize:12, fontWeight:700, cursor:"pointer" }}>BACK</button>
          </div>
        );
      }
      // Save edits to the current photo without closing markup, then switch index.
      const saveMarkupOnly = (dataUrl) => {
        const target = photos[markupIdx];
        const key = target ? photoKey(target) : null;
        const update = (p, i) => i === markupIdx
          ? { ...p, originalDataUrl: p.originalDataUrl || p.dataUrl, dataUrl, url: undefined, thumb: undefined }
          : p;
        if (markupSection === "addon") setAddonPhotos(prev => prev.map(update));
        else setScopePhotos(prev => prev.map(update));
        if (key !== null) {
          const arrKey = markupSection === "addon" ? "addonPhotos" : "scopePhotos";
          updateField(s.id, (existing) => ({
            [arrKey]: (existing[arrKey] || existing.photos || []).map(p =>
              photoKey(p) === key ? { ...p, originalDataUrl: p.originalDataUrl || p.dataUrl, dataUrl, url: undefined, thumb: undefined } : p
            ),
          })).catch(() => {});
        }
        // The cached download for this photo is now the pre-edit picture.
        markupCache.current.delete(wantKey);
        markStopForPhotoSync(s.id);
        refreshThumb(key, markupSection, dataUrl);
      };
      return (
        <PhotoMarkup
          key={wantKey}
          photoDataUrl={ready}
          originalDataUrl={photos[markupIdx]?.originalDataUrl || null}
          onSave={handleMarkupSave}
          onCancel={() => setMarkupIdx(null)}
          hasPrev={markupIdx > 0}
          hasNext={markupIdx < photos.length - 1}
          onPrev={(dataUrl, hasEdits) => { if (hasEdits) saveMarkupOnly(dataUrl); setMarkupIdx(i => i - 1); }}
          onNext={(dataUrl, hasEdits) => { if (hasEdits) saveMarkupOnly(dataUrl); setMarkupIdx(i => i + 1); }}
          // Same opt-out flag the card's pin button writes, so flipping it here
          // and flipping it there are the one setting.
          shareName={shareFileName(markupIdx + 1, photos[markupIdx])}
          onPlan={!photos[markupIdx]?.planOff}
          onTogglePlan={() => togglePhotoOnPlan(markupSection, markupIdx)}
          // Every photo in this section, so you can jump to the fourth one
          // instead of stepping through three. Prefer the Drive rendition:
          // decoding a dozen full-size local captures for 52px thumbnails is
          // real memory on a phone.
          strip={photos.map(ph => ({ key: photoKey(ph), src: tileSrc(ph) }))}
          index={markupIdx}
          onJump={(dataUrl, hasEdits, i) => { if (hasEdits) saveMarkupOnly(dataUrl); setMarkupIdx(i); }}
        />
      );
    }
  }

  // ── GEMINI AI ───────────────────────────────────────────────────────

  const callGemini = async (prompt) => {
    // The server holds the key and checks you're signed in. Send the freshest
    // token we have, plus the session cookie, so either can vouch for you.
    let bearer = token;
    try {
      const saved = JSON.parse(localStorage.getItem("mts-token") || "null");
      if (saved?.token && saved.expiry > Date.now()) bearer = saved.token;
    } catch {}
    const res = await fetch("/api/ai", {
      method: "POST",
      credentials: "same-origin",
      headers: { "Content-Type": "application/json", ...(bearer ? { Authorization: `Bearer ${bearer}` } : {}) },
      body: JSON.stringify({ prompt }),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(res.status === 401 ? "Sign in again to use AI suggestions." : "AI is unavailable right now — try again.");
    return data.text || "No response.";
  };

  // ── LINE ITEM EXTRACTION ────────────────────────────────────────────
  // Turns the free-text Scope/Add-on notes into structured, machine-readable
  // line items (action + target + qty + notes) — same manual-tap, same cheap
  // gemini-2.5-flash model as the AI Scope Summary / Add-on Email above. Never
  // runs automatically (not on typing, not on a timer, not per-photo) — only
  // when the user taps the button, exactly like the two calls above it. The
  // free-text notes remain the source of truth; this is a derived, editable
  // summary of them meant to feed future automation (e.g. proposal building)
  // without requiring separate manual data entry in the field.
  const extractLineItems = async (tpl) => {
    const combined = `${scopeNotes || ""}\n${addonNotes || ""}`.trim();
    setExtractKey(tpl || null);
    if (!combined) { setExtractError("Write the scope notes first."); return; }
    const tplName = tpl ? String(tpl).split("|").slice(1).join("|").replace(/ #\d+$/, "") : "";
    const catalogFor = (k) => (k ? itemsForCat(String(k).split("|")[0]) : SINGLEOPS_ITEMS);   // a template only picks from its own operation's item groups
    setExtractLoading(tpl || true);
    setExtractError(null);
    try {
      // The full real SingleOps catalog is handed to the model so it matches
      // against Jason's ACTUAL billable items — not a made-up category. ~450
      // items is only a few thousand tokens, trivial cost on gemini-2.5-flash.
      const raw = await callGemini(`You are an ISA-certified arborist's field assistant. Read these field notes and extract each distinct piece of work as a structured line item, matched against the company's real SingleOps catalog. Respond with ONLY a JSON array — no markdown fences, no prose, no explanation.

Each item must have exactly these fields:
- "item": the SINGLE closest matching name from the CATALOG list below, copied EXACTLY as it appears there (character-for-character). If nothing in the catalog is a reasonable match, use "" (empty string) — do NOT invent a name or force a bad match.
- "target": short label for the tree/plant/area this work applies to (e.g. "Sugar Maple", "Arborvitae hedge") — this is the SPECIES/TARGET, separate from the catalog item name.
- "location": short location on the property, or "" if not mentioned (e.g. "Front yard", "Left of driveway")
- "qty": a number (default 1 if not stated)
- "notes": a short phrase capturing any extra detail (specific limbs, condition, "quote only", etc.)

Only include items that describe actual billable tree/plant work — skip general commentary. If nothing qualifies, return [].${tplName ? `

These line items are for ONE SingleOps proposal, made from the template "${tplName}". Only include work that belongs on that proposal.` : ""}

CATALOG (pick "item" only from this exact list, or ""):
${catalogFor(tpl).join(" | ")}

Field notes:
${combined}`);
      let items;
      try {
        const cleaned = raw.trim().replace(/^```(?:json)?/i, "").replace(/```$/, "").trim();
        items = JSON.parse(cleaned);
        if (!Array.isArray(items)) throw new Error("not an array");
      } catch {
        setExtractError("Couldn't read the AI's response — try again.");
        setExtractLoading(false);
        return;
      }
      const existingKeys = new Set(lineItems.map(li => `${li.item}|${li.target}|${li.location}|${li.notes}`.toLowerCase()));
      const fresh = items
        .filter(it => it && it.target)
        .map((it, i) => ({
          id: `li_${Date.now()}_${i}`,
          // Re-resolve against the catalog ourselves rather than trusting the
          // model's casing/whitespace verbatim — guarantees an exact match to
          // what's actually in SingleOps, or "" (shown as unmatched) if it drifted.
          item: (() => { const r = resolveCatalogItem(it.item); return r && catalogFor(tpl).includes(r) ? r : ""; })(),
          target: String(it.target).slice(0, 60),
          location: String(it.location || "").slice(0, 60),
          qty: Number(it.qty) > 0 ? Number(it.qty) : 1,
          notes: String(it.notes || "").slice(0, 200),
          ...(tpl ? { tpl } : {}),
        }))
        // Skip items that look identical to ones already confirmed, so re-running
        // extraction after adding a sentence doesn't re-suggest everything.
        .filter(it => !existingKeys.has(`${it.item}|${it.target}|${it.location}|${it.notes}`.toLowerCase()));
      setSuggestedItems(prev => [...prev.filter(it => (it.tpl || "") !== (tpl || "")), ...fresh]);
      if (fresh.length === 0 && items.length > 0) setExtractError("No new items — everything found is already in your list.");
    } catch(e) {
      setExtractError("Extraction failed: " + e.message);
    }
    setExtractLoading(false);
  };

  // ── JOB TAGS: AI-assisted suggestion from the same real SingleOps tag
  // list, tap-to-confirm, same manual-only cost pattern as everything above.
  const suggestJobTags = async () => {
    const combined = `${scopeNotes || ""}\n${addonNotes || ""}`.trim();
    if (!combined) { setExtractError("Add some scope or add-on notes first."); return; }
    setTagSuggestLoading(true);
    try {
      const tagList = SINGLEOPS_JOB_TAGS.map(t => t.tag).join(" | ");
      const raw = await callGemini(`You are a tree service dispatcher. Read these field notes and pick any tags from the CATALOG below that clearly apply to this job (equipment needed, access/site conditions, scheduling flags). Respond with ONLY a JSON array of exact tag strings from the list — no markdown, no prose. Only include tags with clear textual support in the notes (e.g. mentions of a crane, poison ivy, a septic system, a specific crew size). Do NOT guess crew size or equipment unless stated or clearly implied. If nothing applies, return [].

CATALOG:
${tagList}

Field notes:
${combined}`);
      let tags;
      try {
        const cleaned = raw.trim().replace(/^```(?:json)?/i, "").replace(/```$/, "").trim();
        tags = JSON.parse(cleaned);
        if (!Array.isArray(tags)) throw new Error("not an array");
      } catch { setTagSuggestLoading(false); return; }
      const validTags = new Set(SINGLEOPS_JOB_TAGS.map(t => t.tag));
      const fresh = tags.filter(t => validTags.has(t) && !jobTags.includes(t));
      setSuggestedTags(fresh);
    } catch {}
    setTagSuggestLoading(false);
  };
  const toggleJobTag = (tag) => setJobTags(prev => prev.includes(tag) ? prev.filter(t => t !== tag) : [...prev, tag]);
  const acceptSuggestedTag = (tag) => { setJobTags(prev => [...prev, tag]); setSuggestedTags(prev => prev.filter(t => t !== tag)); };
  const acceptAllSuggestedTags = () => { setJobTags(prev => Array.from(new Set([...prev, ...suggestedTags]))); setSuggestedTags([]); };

  const acceptSuggestedItem = (id) => {
    const item = suggestedItems.find(it => it.id === id);
    if (!item) return;
    setLineItems(prev => [...prev, item]);
    setSuggestedItems(prev => prev.filter(it => it.id !== id));
  };
  const acceptAllSuggested = (tpl) => {
    const mine = (it) => (it.tpl || "") === (tpl || "");
    setLineItems(prev => [...prev, ...suggestedItems.filter(mine)]);
    setSuggestedItems(prev => prev.filter(it => !mine(it)));
  };
  const dismissSuggestedItem = (id) => setSuggestedItems(prev => prev.filter(it => it.id !== id));
  const removeLineItem = (id) => setLineItems(prev => prev.filter(it => it.id !== id));
  const updateLineItem = (id, patch) => setLineItems(prev => prev.map(it => it.id === id ? { ...it, ...patch } : it));
  const updateSuggestedItem = (id, patch) => setSuggestedItems(prev => prev.map(it => it.id === id ? { ...it, ...patch } : it));
  const addManualLineItem = () => setLineItems(prev => [...prev, { id: `li_${Date.now()}_m`, item: "", target: "", location: "", qty: 1, notes: "" }]);
  // Composed, copy-ready Target string matching how SingleOps actually
  // displays it (qty + location + species), e.g. "1 Front Middle Pin Oak".
  const targetString = (it) => [it.qty > 1 ? it.qty : null, it.location, it.target].filter(Boolean).join(" ");

  // ── VIDEO: enqueue for background upload to Google Drive via videoQueue ──
  // The actual upload (chunked PUT to Drive) runs entirely inside videoQueue.js,
  // persisted to its own IndexedDB store. By the time enqueueVideo() resolves
  // the file is safely written to IDB and will upload on the next opportunity,
  // even if the app is closed and reopened. Drive URLs are saved to the card
  // as google.com/file/d/{id}/preview links, which work in any browser.
  // (State hooks for videoQueueItems / uploadMode live above the early
  //  returns, in the hook section, per Rules of Hooks.)

  // Shared by both video sources (in-app recorder + library picker) so queued
  // items are named consistently regardless of how they were captured.
  const buildVideoTitle = () => {
    const lastName = (s.cn || "").split(" ").pop();
    const jobPart = s.jn ? ` #${s.jn}` : "";
    const datePart = new Date().toLocaleDateString("en-US", {month:"2-digit",day:"2-digit",year:"numeric"});
    // Sequence number = existing uploaded videos + already-queued videos + this one
    const totalCount = videoUrls.length + videoQueueItems.length + 1;
    const seqNum = String(totalCount).padStart(2, "0");
    return `${lastName}${jobPart} ${datePart} - ${seqNum}`;
  };

  const handleRecordedVideo = async (file) => {
    setShowVideoRecorder(false);
    try {
      // Straight into the app's upload queue — no "save to your phone?" step.
      // The recording is stored durably by enqueueVideo and uploads in the
      // background; saving a second copy to Photos is still available as the
      // small Save button in the video queue, but it is no longer asked for.
      const id = await enqueueVideo({ stopId: s.id, file, title: buildVideoTitle() });
      if (id) {
        try { navigator.vibrate?.([15, 40, 15]); } catch {}
        playSavedChime();
        setVideoSavedToast(true);
        setTimeout(() => setVideoSavedToast(false), 2200);
      }
    } catch (err) {
      console.warn("Failed to enqueue recorded video:", err);
      alert("Failed to queue video: " + (err.message || err));
    }
  };

  // Short WebAudio "success" chime — two quick ascending tones. No external
  // asset/network dependency, so it's instant and works offline.
  const playSavedChime = () => {
    try {
      const Ctx = window.AudioContext || window.webkitAudioContext;
      if (!Ctx) return;
      const ctx = new Ctx();
      [660, 990].forEach((freq, i) => {
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = "sine";
        osc.frequency.value = freq;
        const t0 = ctx.currentTime + i * 0.09;
        gain.gain.setValueAtTime(0.0001, t0);
        gain.gain.exponentialRampToValueAtTime(0.18, t0 + 0.015);
        gain.gain.exponentialRampToValueAtTime(0.0001, t0 + 0.16);
        osc.connect(gain).connect(ctx.destination);
        osc.start(t0);
        osc.stop(t0 + 0.18);
      });
      setTimeout(() => { try { ctx.close(); } catch {} }, 500);
    } catch {}
  };

  // Short, cute "pop" for a tap-to-copy — a quick high blip. WebAudio so it's
  // instant and needs no asset.
  const playCopySound = () => {
    try {
      const Ctx = window.AudioContext || window.webkitAudioContext;
      if (!Ctx) return;
      const ctx = new Ctx();
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = "triangle";
      const t0 = ctx.currentTime;
      osc.frequency.setValueAtTime(880, t0);
      osc.frequency.exponentialRampToValueAtTime(1560, t0 + 0.05);
      gain.gain.setValueAtTime(0.0001, t0);
      gain.gain.exponentialRampToValueAtTime(0.16, t0 + 0.012);
      gain.gain.exponentialRampToValueAtTime(0.0001, t0 + 0.13);
      osc.connect(gain).connect(ctx.destination);
      osc.start(t0);
      osc.stop(t0 + 0.15);
      setTimeout(() => { try { ctx.close(); } catch {} }, 400);
    } catch {}
  };

  // Tap-to-copy: copies text to the clipboard, plays the pop, buzzes, and shows
  // a brief toast. Used on the client name / address / email in the header so a
  // tap grabs the value to paste elsewhere.
  const copyText = (text, label) => {
    const val = (text || "").trim();
    if (!val) return;
    try { navigator.clipboard?.writeText(val); } catch {}
    try { navigator.vibrate?.(8); } catch {}
    playCopySound();
    setCopyToast(label || "Copied");
    if (copyToastTimer.current) clearTimeout(copyToastTimer.current);
    copyToastTimer.current = setTimeout(() => setCopyToast(null), 1200);
  };

  if (showVideoRecorder) {
    return <VideoRecorder
      onRecorded={handleRecordedVideo}
      // VIDEO SNAPSHOT (owner, Dec 1): a still from the live video view → Scope photos, saved exactly like a
      // camera photo (GPS stamp + site-map pin, one at a time through the same chain).
      onSnapshot={(dataUrl, meta) => {
        shotsThisCameraRef.current++;
        flog("card: video snapshot queued to save", `#${shotsThisCameraRef.current}`);
        photoChainRef.current = photoChainRef.current.then(() => storeCameraPhoto(dataUrl, meta, "scope")).catch((e) => flog("card: snapshot save error", e?.message));
      }}
      onClose={() => {
        setShowVideoRecorder(false);
        if (shotsThisCameraRef.current) {
          shotsThisCameraRef.current = 0;
          photoChainRef.current.then(() => { if (token) queueFieldDriveSync(token, s.id); });
        }
      }}
    />;
  }

  // Explicit final save then call onDone — guarantees current React state
  // (all visible photos/notes) is persisted to IDB before the component unmounts
  // and markDone reads from IDB to upload to Drive.
  // Goes through the per-stop write queue so concurrent photoSync URL writes
  // aren't clobbered — we merge state's photos with IDB's photos by ts/url,
  // preferring state's dataUrl (newer markup) and IDB's url (newer sync).
  const handleDone = async ({ skipRW = false } = {}) => {
    const toRW = sendToRealWorkOnDone && !skipRW;     // Skip RW: no clipboard copy, no RealWork hand-off
    // RealWork, "Send to RealWork" switched on: copy the visit's first photo
    // NOW, while this tap is still live — iOS only allows a copy during the tap,
    // and the save below takes long enough to outlast it. The PNG is still being
    // made when this line finishes; the clipboard is promised it. (Which photo
    // doesn't matter — the first is used.)
    let sendClip = null;
    const firstPhoto = scopePhotos[0] || addonPhotos[0];
    // Only where Done leads to the RealWork hand-off (the route screen) —
    // elsewhere, e.g. Pipeline, this would just overwrite the clipboard.
    if (toRW && firstPhoto && isSendReady()) sendClip = copyPhotoToClipboard(firstPhoto, token);
    // Otherwise put the client's name on the clipboard, ready to paste into
    // RealWork. Saving a photo through the share sheet doesn't touch the
    // clipboard, so the name is still there when RealWork opens.
    else if (toRW) copyClientName(s.cn);

    await updateField(s.id, (existing) => {
      const ex = existing || {};
      const mergePhotos = (state = [], idb = []) => {
        const map = new Map();
        for (const p of idb) { const k = photoKey(p); if (k != null) map.set(k, p); }
        for (const p of state) {
          const k = photoKey(p);
          if (k == null) continue;
          const ex2 = map.get(k);
          map.set(k, ex2 ? { ...ex2, ...p, url: p.url || ex2.url, syncedAt: p.syncedAt || ex2.syncedAt } : p);
        }
        return [...map.values()].sort((a, b) => (a.ts || 0) - (b.ts || 0));
      };
      return {
        scopeNotes, addonNotes, videoUrls, audioClips, lineItems, jobTags, templates, mapPins,
        aiScopeSummary: aiScopeResult, aiAddonEmail: aiAddonResult,
        scopePhotos: mergePhotos(scopePhotos, ex.scopePhotos || ex.photos || []),
        addonPhotos: mergePhotos(addonPhotos, ex.addonPhotos || []),
      };
    }).catch(() => {});
    onDone(skipRW ? { skipRW: true } : sendClip ? { sendClip } : undefined);
  };

  // Swipe left on body → pipeline
  const onTouchStart = (e) => { swipeStartX.current = e.touches[0].clientX; swipeStartY.current = e.touches[0].clientY; swipeDir.current = null; setSwiping(true); };
  const onTouchMove = (e) => {
    if (!swiping) return;
    const dx = e.touches[0].clientX - swipeStartX.current;
    const dy = e.touches[0].clientY - swipeStartY.current;
    if (swipeDir.current === null && (Math.abs(dx) > 10 || Math.abs(dy) > 10)) swipeDir.current = Math.abs(dx) > Math.abs(dy) ? "h" : "v";
    if (swipeDir.current === "h" && dx < 0) setSwipeX(dx);
  };
  const onTouchEnd = () => {
    if (swipeX < -120) handleDone();
    setSwipeX(0); setSwiping(false); swipeDir.current = null;
  };

  // ── RENDER ────────────────────────────────────────────────────────────
  // Two nested layers: an outer viewport-covering backdrop, and an inner
  // "shell" that holds the actual header/body/bottom-bar content. On phones
  // (the common case) the shell fills the backdrop edge-to-edge exactly like
  // before — zero visual change. Past a desktop-width breakpoint (see the
  // media query in the <style> block below), the backdrop dims to a
  // translucent overlay and the shell shrinks to a centered, rounded,
  // shadowed card — so on a wide monitor this reads as a popup floating
  // over the page behind it, not a screen stretched wall-to-wall. The
  // save-safety prompt / toast stay direct children of the OUTER backdrop
  // (not the shell) so they stay correctly full-viewport-centered
  // regardless of how narrow the shell gets.
  return (
    <div className="mts-onsite-backdrop" style={{position:"fixed",inset:0,zIndex:100,background:"#0a0b10",display:"flex",flexDirection:"column",overflow:"hidden"}}>

      {/* iPhone Video setup — shown the first time the button is tapped,
          until the Shortcut it relies on has been made and tested. */}
      {showIphoneSetup && (
        <div onClick={() => setShowIphoneSetup(false)} style={{position:"fixed",inset:0,zIndex:430,background:"rgba(0,0,0,.6)",display:"flex",flexDirection:"column",justifyContent:"flex-end"}}>
          <div onClick={e => e.stopPropagation()} style={{background:"#0d0f18",borderTop:"1px solid #1a2030",borderTopLeftRadius:18,borderTopRightRadius:18,padding:"16px 18px",paddingBottom:"max(18px,env(safe-area-inset-bottom))",maxHeight:"85vh",overflowY:"auto"}}>
            <div style={{display:"flex",alignItems:"center",marginBottom:12}}>
              <div style={{flex:1,fontSize:14,fontWeight:800,color:"#fff",fontFamily:F,letterSpacing:1,textTransform:"uppercase"}}>Set up iPhone Video</div>
              <button onClick={() => setShowIphoneSetup(false)} aria-label="Close" style={{width:34,height:34,borderRadius:17,background:"transparent",border:"1px solid #253049",cursor:"pointer",display:"flex",alignItems:"center",justifyContent:"center"}}><IconX size={15} color="#9aadc8"/></button>
            </div>
            <IphoneVideoSetup onReady={() => setShowIphoneSetup(false)} />
          </div>
        </div>
      )}

      {/* Storage failure. Sticky, not a toast: a photo that could not be saved
          is worth interrupting for, and it needs a tap to dismiss so it can't
          be missed while the camera is still up. */}
      {storageError && (
        <div style={{position:"fixed",top:"max(70px, calc(var(--safe-top) + 60px))",left:12,right:12,zIndex:420,display:"flex",alignItems:"flex-start",gap:10,padding:"12px 14px",borderRadius:12,background:"#7f1d1d",border:"1px solid #ef4444",color:"#ffe4e4",fontSize:12.5,lineHeight:1.45,boxShadow:"0 8px 24px rgba(0,0,0,.5)"}}>
          <span style={{flex:1}}>{storageError}</span>
          <button onClick={()=>setStorageError(null)} aria-label="Dismiss" style={{flexShrink:0,width:26,height:26,borderRadius:13,background:"rgba(0,0,0,.25)",border:"1px solid rgba(255,255,255,.3)",color:"#ffe4e4",cursor:"pointer",fontSize:13,lineHeight:1,padding:0}}>✕</button>
        </div>
      )}

      {/* Brief "video saved" confirmation — fires as soon as a finished
          recording has been queued in the app, then auto-dismisses. Pairs with
          the chime + haptic in handleRecordedVideo. */}
      {videoSavedToast && (
        <div style={{position:"fixed",top:"max(70px, calc(var(--safe-top) + 60px))",left:"50%",transform:"translateX(-50%)",zIndex:410,display:"flex",alignItems:"center",gap:8,padding:"12px 20px",borderRadius:999,background:"#10B981",color:"#04140d",fontSize:13,fontWeight:900,fontFamily:F,letterSpacing:0.5,textTransform:"uppercase",boxShadow:"0 8px 24px rgba(16,185,129,.4)",pointerEvents:"none",animation:"vs-toast .25s ease-out"}}>
          <span style={{fontSize:16}}>👍</span> Video Saved!
        </div>
      )}
      {/* Brief tap-to-copy confirmation — pairs with the pop + haptic. */}
      {shareNote && (
        <div style={{position:"fixed",top:"max(70px, calc(var(--safe-top) + 60px))",left:"50%",transform:"translateX(-50%)",zIndex:410,display:"flex",alignItems:"center",gap:8,padding:"10px 18px",borderRadius:999,background:"#3B82F6",color:"#fff",fontSize:12.5,fontWeight:900,fontFamily:F,letterSpacing:0.5,textTransform:"uppercase",boxShadow:"0 8px 24px rgba(59,130,246,.4)",pointerEvents:"none",animation:"vs-toast .2s ease-out"}}>
          <span style={{fontSize:15}}>📤</span> {shareNote}
        </div>
      )}

      {copyToast && (
        <div style={{position:"fixed",top:"max(70px, calc(var(--safe-top) + 60px))",left:"50%",transform:"translateX(-50%)",zIndex:410,display:"flex",alignItems:"center",gap:8,padding:"10px 18px",borderRadius:999,background:"#3B82F6",color:"#fff",fontSize:12.5,fontWeight:900,fontFamily:F,letterSpacing:0.5,textTransform:"uppercase",boxShadow:"0 8px 24px rgba(59,130,246,.4)",pointerEvents:"none",animation:"vs-toast .2s ease-out"}}>
          <span style={{fontSize:15}}>📋</span> {copyToast}
        </div>
      )}
      <style>{`
@keyframes vs-toast{from{opacity:0;transform:translate(-50%,-8px)}to{opacity:1;transform:translate(-50%,0)}}
@media (min-width: 860px) {
  .mts-onsite-backdrop { background: rgba(0,0,0,.6) !important; padding: 3vh 24px; align-items: center; justify-content: center; }
  .mts-onsite-shell { max-width: 760px !important; max-height: 94vh !important; border-radius: 16px !important; border: 1px solid #1a2030; box-shadow: 0 24px 70px rgba(0,0,0,.65); }
}
`}</style>

      <div className="mts-onsite-shell" style={{display:"flex",flexDirection:"column",flex:1,width:"100%",height:"100%",background:"#0a0b10",fontFamily:B,color:"#f0f4fa",overflow:"hidden"}}>

      {/* ── HEADER ────────────────────────────────────────────────────── */}
      <div style={{display:"flex",alignItems:"center",gap:8,padding:"10px 14px",paddingTop:"max(10px,var(--safe-top))",background:"#0d0f18",borderBottom:"1px solid #1a1f2e",flexShrink:0}}>
        <button onClick={onBack} style={{display:"flex",alignItems:"center",gap:4,padding:"6px 12px",borderRadius:8,background:"transparent",border:"1px solid #252d47",color:"#9eb3c8",fontSize:11,fontWeight:700,cursor:"pointer",fontFamily:F,letterSpacing:0.5,flexShrink:0}}><IconArrowLeft size={13} color="#9eb3c8"/>{backLabel}</button>
        {/* Cloud-save status. Green cloud = this stop is safely synced to the
            cloud; amber cloud + "SAVING" = saved on this device, still pushing up. */}
        <div title={cloudSynced ? "Saved to cloud" : "Saved on this device — still syncing to cloud. Tap for details."}
          onClick={cloudSynced ? undefined : () => setSyncInfoOpen(true)} data-cloud-indicator role={cloudSynced ? undefined : "button"}
          style={{display:"flex",alignItems:"center",gap:4,flexShrink:0,cursor:cloudSynced?"default":"pointer",padding:cloudSynced?0:"6px 4px"}}>
          <svg width={15} height={15} viewBox="0 0 24 24" fill="none" stroke={cloudSynced?"#10B981":"#F6BF26"} strokeWidth={2} strokeLinecap="round" strokeLinejoin="round">
            <path d="M17.5 19a4.5 4.5 0 0 0 .5-9 6 6 0 0 0-11.5-1.5A4 4 0 0 0 6 19h11.5z"/>
          </svg>
          {!cloudSynced && <span style={{fontSize:9,fontWeight:800,color:"#F6BF26",fontFamily:F,letterSpacing:0.5}}>SAVING</span>}
        </div>
        <div style={{flex:1,minWidth:0}}/>
        {/* Decline — moved from bottom bar so it can't be hit when reaching for DONE */}
        {onDecline && (!declineConfirm ? (
          <button onClick={()=>setDeclineConfirm(true)} title="Decline lead" style={{display:"flex",alignItems:"center",justifyContent:"center",padding:"6px 8px",borderRadius:8,background:"transparent",border:"1px solid #252d47",cursor:"pointer",flexShrink:0}}><IconX size={15} color="#af7979"/></button>
        ) : (
          <button onClick={()=>{setDeclineConfirm(false);onDecline();}} style={{display:"flex",alignItems:"center",gap:4,padding:"6px 10px",borderRadius:8,background:"rgba(200,60,60,.2)",border:"1px solid rgba(200,60,60,.4)",color:"#FF5555",fontSize:10,fontWeight:800,cursor:"pointer",animation:"pulse 1s infinite",flexShrink:0,fontFamily:F,letterSpacing:0.5,textTransform:"uppercase"}}>Confirm?</button>
        ))}
        {/* Mark to Reject in SingleOps — sends to pipeline with orange warning flag */}
        {onMarkReject && (!rejectConfirm ? (
          <button onClick={()=>setRejectConfirm(true)} title="Flag: reject in SingleOps" style={{display:"flex",alignItems:"center",justifyContent:"center",padding:"6px 8px",borderRadius:8,background:"transparent",border:"1px solid #3a2810",cursor:"pointer",flexShrink:0}}>
            <IconNoSymbol size={15} color="#a07030"/>
          </button>
        ) : (
          <button onClick={()=>{setRejectConfirm(false);onMarkReject();}} style={{display:"flex",alignItems:"center",gap:4,padding:"6px 10px",borderRadius:8,background:"rgba(255,140,0,.25)",border:"1px solid rgba(255,140,0,.5)",color:"#FF8C00",fontSize:9,fontWeight:800,cursor:"pointer",animation:"pulse 1s infinite",flexShrink:0,fontFamily:F,letterSpacing:0.5,textTransform:"uppercase",whiteSpace:"nowrap"}}><IconNoSymbol size={13} color="#FF8C00"/>REJECT?</button>
        ))}
        <button onClick={handleDone} style={{display:"flex",alignItems:"center",gap:5,padding:"6px 12px",borderRadius:8,background:"#10B981",border:"none",color:"#fff",fontSize:11,fontWeight:700,cursor:"pointer",fontFamily:F,letterSpacing:0.5,flexShrink:0}}><IconCheckCircle size={13} color="#fff"/>DONE</button>
      </div>

      {/* Extension slot for chrome that only makes sense in ONE calling
          context (e.g. Pipeline's stage-move bar) — absent (null) for Route,
          so Route's appearance is completely unchanged. */}
      {topBar}

      {/* ── SCROLLABLE BODY ────────────────────────────────────────────── */}
      <div onTouchStart={onTouchStart} onTouchMove={onTouchMove} onTouchEnd={onTouchEnd}
        style={{flex:1,overflowY:"auto",paddingBottom:"max(80px,calc(70px + env(safe-area-inset-bottom)))",transform:`translateX(${swipeX}px)`,transition:swiping?"none":"transform .25s"}}>

        {cloudLoading && <div style={{padding:"12px 16px",background:"rgba(59,130,246,.06)",borderBottom:"1px solid rgba(59,130,246,.1)",fontSize:12,color:"#5a8ab0",display:"flex",gap:8,alignItems:"center"}}>
          <span style={{animation:"spin 1s linear infinite",display:"flex"}}><IconRefresh size={13} color="#5a8ab0"/></span> Loading from cloud...
          <style>{`@keyframes spin{to{transform:rotate(360deg)}}`}</style>
        </div>}

        {swipeX < -30 && <div style={{position:"fixed",top:"50%",right:12,transform:"translateY(-50%)",padding:"10px 14px",borderRadius:10,background:"rgba(16,185,129,.15)",border:"1px solid rgba(16,185,129,.3)",color:"#10B981",fontSize:12,fontWeight:800,fontFamily:"'Oswald',sans-serif",letterSpacing:1,textTransform:"uppercase",opacity:Math.min(Math.abs(swipeX)/120,1),zIndex:102}}>→ PIPELINE</div>}

        {/* Address + contact, all in one compact header block:
            Row 1: name/address/constraint (left) — phone/email (right)
            Row 2: job # (left) — Parcel Map (right), directly across from
                   each other so both fit on one line instead of Parcel Map
                   eating a whole extra bordered row of its own. */}
        <div style={{padding:"10px 16px",background:"#0d0f18",borderBottom:"1px solid #1a2030"}}>
          {editingDetails ? (
            <div style={{display:"flex",flexDirection:"column",gap:8}}>
              <input value={editCn} onChange={e=>setEditCn(e.target.value)} placeholder="Client name" style={{width:"100%",boxSizing:"border-box",padding:"8px 10px",borderRadius:8,background:"#0a0c14",border:"1px solid #253049",color:"#fff",fontSize:13,fontFamily:B,outline:"none"}} />
              <input value={editAddr} onChange={e=>setEditAddr(e.target.value)} placeholder="Address" style={{width:"100%",boxSizing:"border-box",padding:"8px 10px",borderRadius:8,background:"#0a0c14",border:"1px solid #253049",color:"#e0e8f0",fontSize:13,fontFamily:B,outline:"none"}} />
              <div style={{display:"flex",gap:8}}>
                <input value={editPhone} onChange={e=>setEditPhone(e.target.value)} placeholder="Phone" style={{flex:1,minWidth:0,boxSizing:"border-box",padding:"8px 10px",borderRadius:8,background:"#0a0c14",border:"1px solid #253049",color:"#e0e8f0",fontSize:13,fontFamily:B,outline:"none"}} />
                <input value={editEmail} onChange={e=>setEditEmail(e.target.value)} placeholder="Email" style={{flex:1,minWidth:0,boxSizing:"border-box",padding:"8px 10px",borderRadius:8,background:"#0a0c14",border:"1px solid #253049",color:"#e0e8f0",fontSize:13,fontFamily:B,outline:"none"}} />
              </div>
              <input value={editJn} onChange={e=>setEditJn(e.target.value)} placeholder="Job #" style={{width:"100%",boxSizing:"border-box",padding:"8px 10px",borderRadius:8,background:"#0a0c14",border:"1px solid #253049",color:"#7ec4ff",fontSize:13,fontFamily:B,outline:"none"}} />
              <div style={{display:"flex",gap:8,marginTop:2}}>
                <button onClick={()=>setEditingDetails(false)} style={{flex:1,padding:"8px 0",borderRadius:8,background:"transparent",border:"1px solid #252d47",color:"#9eb3c8",fontSize:11,fontWeight:700,cursor:"pointer",fontFamily:F,letterSpacing:0.5,textTransform:"uppercase"}}>Cancel</button>
                <button onClick={saveEditDetails} style={{flex:1,padding:"8px 0",borderRadius:8,background:"#10B981",border:"none",color:"#04140d",fontSize:11,fontWeight:800,cursor:"pointer",fontFamily:F,letterSpacing:0.5,textTransform:"uppercase"}}>Save</button>
              </div>
            </div>
          ) : (
          <>
          {/* Header (owner, Dec 1): LEFT = name with ✎ edit right beside it, the job # under it; RIGHT = address,
              phone, email. Tap the name / address / email to copy it. */}
          <div style={{display:"flex",alignItems:"flex-start",justifyContent:"space-between",gap:12}}>
            <div style={{minWidth:0,flex:1}}>
              <div style={{display:"flex",alignItems:"center",gap:8,marginBottom:6}}>
                <div onClick={(e)=>{e.stopPropagation();copyText(s.cn,"Name copied");}} title="Tap to copy name" style={{fontSize:16,fontWeight:700,color:"#fff",fontFamily:F,textTransform:"uppercase",letterSpacing:1.2,cursor:"pointer",minWidth:0}}>{s.cn}</div>
                {onEditDetails && (
                  <button onClick={openEditDetails} title="Edit client / address details" aria-label="Edit client details" style={{display:"flex",alignItems:"center",justifyContent:"center",width:30,height:30,borderRadius:8,background:"transparent",border:"1px solid #252d47",cursor:"pointer",flexShrink:0}}>
                    <IconPen size={12} color="#9eb3c8"/>
                  </button>
                )}
              </div>
              {s.jn && (
                <div style={{display:"flex"}}>
                <button onClick={() => { if (s.cn) navigator.clipboard?.writeText(s.cn).catch(() => {}); window.open(singleOpsJobUrl(s.jn), "_blank", "noopener"); }} title="Open this job in SingleOps (copies the client's name)" style={{display:"flex",alignItems:"center",gap:5,padding:"6px 14px",borderRadius:8,background:"rgba(96,181,255,.12)",border:"1px solid rgba(96,181,255,.4)",color:"#7ec4ff",fontSize:11,fontWeight:700,fontFamily:F,letterSpacing:0.5,textTransform:"uppercase",cursor:"pointer",flexShrink:0,boxShadow:"0 0 12px rgba(96,181,255,.35)"}}>
                <IconClipboard size={13} color="#7ec4ff"/>#{s.jn}
              </button>
                </div>
              )}
              {s.constraint && (
                <div style={{fontSize:11,color:"#FF80AB",marginTop:4}}>{s.constraint}</div>
              )}
            </div>
            <div style={{display:"flex",flexDirection:"column",alignItems:"flex-end",gap:4,flexShrink:1,minWidth:0,textAlign:"right",maxWidth:"55%"}}>
              {s.addr && <div onClick={(e)=>{e.stopPropagation();copyText(s.addr,"Address copied");}} title="Tap to copy address" style={{fontSize:12,color:"#c4cede",fontFamily:F,textTransform:"uppercase",letterSpacing:0.8,cursor:"pointer",lineHeight:1.35}}>{s.addr}</div>}
              {s.phone && <a href={`tel:${s.phone.replace(/\D/g,"")}`} style={{fontSize:12,color:"#aac0d5",textDecoration:"none",display:"flex",alignItems:"center",gap:4,whiteSpace:"nowrap"}}>{s.phone}<IconPhone size={12} color="#aac0d5"/></a>}
              {s.email && <div onClick={(e)=>{e.stopPropagation();copyText(s.email,"Email copied");}} title="Tap to copy email" style={{fontSize:12,color:"#aac0d5",display:"flex",alignItems:"center",gap:4,maxWidth:"100%",minWidth:0,cursor:"pointer"}}><span style={{overflow:"hidden",textOverflow:"ellipsis",whiteSpace:"nowrap"}}>{s.email}</span><IconMail size={12} color="#aac0d5"/></div>}
            </div>
          </div>
          </>
          )}
        </div>

        {/* ── JOB NOTES (collapsible, always shows preview) ─────────── */}
        {s.notes && (
          <div style={{borderBottom:"1px solid #1a2030"}}>
            <button onClick={()=>setJobNotesOpen(!jobNotesOpen)} style={{width:"100%",padding:"10px 16px",background:"transparent",border:"none",cursor:"pointer",display:"flex",alignItems:"center",gap:6,textAlign:"left"}}>
              <span style={{transform:jobNotesOpen?"rotate(90deg)":"",transition:"transform .15s",display:"inline-block",fontSize:7,color:"#95a5bb"}}>▶</span>
              <span style={{fontSize:10,fontWeight:700,color:"#95a5bb",letterSpacing:1,textTransform:"uppercase",fontFamily:F}}>JOB NOTES</span>
              <svg width={11} height={11} viewBox="0 0 24 24" fill="none" stroke="#3a4a60" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round"><rect x="3" y="11" width="18" height="11" rx="2"/><path d="M7 11V7a5 5 0 0 1 10 0v4"/></svg>
              {!jobNotesOpen && <span style={{flex:1,fontSize:12,color:"#99a7b5",overflow:"hidden",textOverflow:"ellipsis",whiteSpace:"nowrap",marginLeft:4}}>{s.notes.length > 80 ? s.notes.slice(0,80) + "…" : s.notes}</span>}
            </button>
            {jobNotesOpen && <div style={{padding:"0 16px 12px",fontSize:13,color:"#99a7b5",lineHeight:1.6}}><Linkify text={s.notes} linkColor="#7BB3FF"/></div>}
          </div>
        )}

        {/* ── SCOPE ────────────────────────────────────────────────────── */}
        <div style={{padding:"12px 16px",borderBottom:"1px solid #1a1f2e"}}>
          {/* Half its old height when short (owner, Dec 1); grows with the text (scopeBoxRef effect). */}
          <textarea ref={scopeBoxRef} value={scopeNotes} onChange={e => setScopeNotes(e.target.value)} placeholder="Scope of work..." rows={2}
            style={{width:"100%",boxSizing:"border-box",padding:"8px 12px",borderRadius:10,background:"#0e1120",border:"1px solid #1a2540",color:"#e0e8f0",fontSize:14,fontFamily:B,lineHeight:1.6,resize:"vertical",outline:"none",transition:"border-color .15s",minHeight:62,overflow:"hidden"}} onBlur={()=>{try{window.scrollTo(0,0);}catch(e){}}} />

          {/* Single Library input handles BOTH photos and videos — routed by
              MIME type in handleScopeLibraryFiles, so there's one picker
              instead of separate photo/video library buttons. */}
          <input ref={scopeLibRef} type="file" accept="image/*,video/*" multiple onChange={handleScopeLibraryFiles} style={{display:"none"}} />
          {/* Capture: a 2×2 grid. The short top row (Library, YouTube) is the
              height the full-width Library bar used to be; Camera and Video
              below are unchanged. */}
          {/* Library / Camera take ~70% of the width, iPhone Video / Video ~30% — Camera is the big easy tap (owner, Dec 2) */}
          <div style={{display:"grid",gridTemplateColumns:"7fr 3fr",gap:6,marginTop:10}}>
            <button onClick={()=>scopeLibRef.current?.click()} title="Add a photo or video from your library" style={{padding:"8px 0",borderRadius:8,background:"#121829",border:"1px dashed #34466a",cursor:"pointer",display:"flex",alignItems:"center",justifyContent:"center",gap:6}}>
              <IconImage size={15} color="#b8cbe2"/><span style={{fontSize:12,color:"#d4e1f0",fontWeight:700}}>Library</span>
            </button>
            <button onClick={iphoneVideo} title="Copy the address and open the iPhone camera in Video mode" style={{padding:"8px 0",borderRadius:8,background:"rgba(255,59,48,.06)",border:"1px dashed rgba(255,107,94,.45)",cursor:"pointer",display:"flex",alignItems:"center",justifyContent:"center",gap:6}}>
              <IconVideo size={13} color="#FF8A80"/><span style={{fontSize:11,color:"#FFA49C",fontWeight:700,whiteSpace:"nowrap"}}>iPhone Video</span>
            </button>
            <button onClick={()=>{flog("card: Camera button tapped", `${scopePhotos.length} photos on card`);setCameraSection("scope");setShowCamera(true);}} style={{padding:"10px 0",borderRadius:8,background:"#121829",border:"1px dashed #34466a",cursor:"pointer",display:"flex",flexDirection:"column",alignItems:"center",justifyContent:"center",gap:5}}>
              <IconCamera size={17} color="#b8cbe2"/><span style={{fontSize:12,color:"#d4e1f0",fontWeight:700}}>Camera</span>
            </button>
            <button onClick={() => setShowVideoRecorder(true)} style={{padding:"10px 0",borderRadius:8,background:"rgba(255,59,48,.06)",border:"1px dashed rgba(255,59,48,.3)",cursor:"pointer",display:"flex",flexDirection:"column",alignItems:"center",justifyContent:"center",gap:5}}>
              <IconVideo size={17} color="#FF8A80"/><span style={{fontSize:12,color:"#FFA49C",fontWeight:700}}>Video</span>
            </button>
          </div>

          {/* Scope photos — shown below the capture/import controls. */}
          {scopePhotos.length > 0 && <div style={{display:"flex",gap:6,flexWrap:"wrap",marginTop:12}}>
            {scopePhotos.map((p, i) => (
              <div key={photoKey(p)||i} style={{display:"flex",flexDirection:"column",gap:3}}>
                <div style={{position:"relative",width:140,height:140,borderRadius:10,overflow:"hidden",border:"1px solid #1a2540"}}>
                  <img src={tileSrc(p)} alt="" onClick={() => {setMarkupIdx(i);setMarkupSection("scope");}} style={{width:"100%",height:"100%",objectFit:"cover",cursor:"pointer"}} />
                  <button onClick={e=>{e.stopPropagation();removeScopePhoto(i);}} style={{position:"absolute",top:4,right:4,width:24,height:24,borderRadius:12,background:"rgba(0,0,0,.7)",border:"none",cursor:"pointer",display:"flex",alignItems:"center",justifyContent:"center"}}><IconX size={12} color="#ff6666"/></button>
                  <div style={{position:"absolute",bottom:4,left:4,display:"flex",gap:4}}>
                    {/* line-item number (owner, Dec 3) — replaced the ✎ button (tap the photo itself to mark it up) */}
                    <button onClick={e=>{e.stopPropagation();setLineNoFor(photoKey(p));}} data-lineno-btn title={p.lineNo ? `Line item ${lineLabel(p, proposalList)} — tap to change` : "Which line item is this photo for?"}
                      style={{minWidth:p.lineNo?30:undefined,padding:p.lineNo?"3px 9px":"5px 10px",borderRadius:6,border:"none",cursor:"pointer",display:"flex",alignItems:"center",justifyContent:"center",
                              background:p.lineNo?"#F6BF26":"rgba(0,0,0,.7)",color:p.lineNo?"#1a1400":"#ccc",fontSize:14,fontWeight:800,fontFamily:"'Oswald',sans-serif"}}>
                      {p.lineNo ? lineLabel(p, proposalList) : <svg width={13} height={13} viewBox="0 0 24 24" fill="none" stroke="#ccc" strokeWidth={2.2} strokeLinecap="round"><path d="M4 9h16M4 15h16M10 3 8 21M16 3l-2 18"/></svg>}
                    </button>
                    <button onClick={e=>{e.stopPropagation(); if (prefersShareSheet()) sharePhoto(p,i+1,`scope_${i}`); else downloadPhoto(p,shareFileName(i+1, p),`scope_${i}`);}} disabled={dlSet.has(`scope_${i}`)} title="Download photo" style={{padding:"5px 10px",borderRadius:6,background:"rgba(0,0,0,.7)",border:"none",cursor:"pointer",opacity:dlSet.has(`scope_${i}`)?0.5:1}}><IconDownload size={13} color="#ccc"/></button>
                    {/* On/off for the exported Site Plan */}
                    <button onClick={e=>{e.stopPropagation();togglePhotoOnPlan("scope", i);}}
                      title={p.planOff ? "Not on the site plan — tap to include" : "On the site plan — tap to leave it off"}
                      style={{padding:"5px 10px",borderRadius:6,background:p.planOff?"rgba(0,0,0,.7)":"rgba(246,191,38,.9)",border:"none",cursor:"pointer",display:"flex",alignItems:"center"}}>
                      <IconMapPin size={13} color={p.planOff?"#8b93a4":"#1a1400"}/>
                    </button>
                  </div>
                </div>
                {/* (Tag zone drop-down removed, owner Dec 2 — any zone already saved on a photo is kept) */}
              </div>
            ))}
          </div>}

          {/* Extension slot — Pipeline uses this for its Download All Photos
              button (individual JPGs, no zip), which has no Route equivalent.
              Rendered after the photo grid per request. Null on Route. */}
          {belowScopePhotosSlot}
        </div>

        {/* ── VIDEO ─────────────────────────────────────────────────── */}
        {/* Only when this card has a video (or one uploading / an iPhone Video entry) — owner, Dec 1.
            The Video / iPhone Video capture buttons stay in the scope section above. */}
        {(videoUrls.length > 0 || videoQueueItems.length > 0 || iphoneVideoLog.length > 0) && (
        <div style={{padding:"12px 16px",borderBottom:"1px solid #1a2030"}}>
          <div style={{display:"flex",alignItems:"center",gap:6,marginBottom:5}}>
            <div style={{fontSize:10,fontWeight:700,color:"#95a5bb",letterSpacing:1,textTransform:"uppercase",fontFamily:F,flex:1}}>VIDEO</div>
            {/* Global upload pause/resume — applies to every stop's queue, not
                just this one — kept reachable but compact, no longer nested
                behind a SHOW/HIDE toggle. */}
            {videoQueueItems.length > 0 && (
              <button onClick={() => { setVideoQueuePaused(!queuePaused); setQueuePausedState(!queuePaused); }} title={queuePaused ? "Resume uploads" : "Pause uploads"} style={{padding:"3px 9px",borderRadius:999,background:queuePaused?"rgba(246,191,38,.15)":"rgba(16,185,129,.1)",border:`1px solid ${queuePaused?"rgba(246,191,38,.4)":"rgba(16,185,129,.3)"}`,color:queuePaused?"#F6BF26":"#10B981",fontSize:9,fontWeight:800,cursor:"pointer",fontFamily:F,letterSpacing:0.4,textTransform:"uppercase",whiteSpace:"nowrap"}}>
                {queuePaused ? "▶ Resume" : "⏸ Pause"}
              </button>
            )}
          </div>

          {/* iPhone Video log: when the Camera app was opened for this visit. */}
          {iphoneVideoLog.length > 0 && (
            <div style={{display:"flex",flexDirection:"column",gap:4,marginBottom:8}}>
              {iphoneVideoLog.map(e => (
                <div key={e.ts} style={{display:"flex",alignItems:"center",gap:8,padding:"6px 10px",borderRadius:7,background:"rgba(255,107,94,.06)",border:"1px solid rgba(255,107,94,.22)"}}>
                  <IconVideo size={12} color="#FF8A80"/>
                  <span style={{flex:1,fontSize:12,color:"#e6ecf5"}}>iPhone video captured: {fmtCaptured(e.ts)}</span>
                  <button onClick={() => removeIphoneVideoEntry(e.ts)} aria-label="Remove this entry" style={{padding:"2px 6px",borderRadius:5,background:"transparent",border:"none",cursor:"pointer"}}>
                    <IconX size={11} color="#a99b9b"/>
                  </button>
                </div>
              ))}
            </div>
          )}

          {/* One merged, always-visible list: still-local (pending/uploading/
              error) videos first — since those need attention — then videos
              already safely uploaded to Drive. No collapsed/hidden section:
              a failed upload is never something you have to go dig for. */}
          {(videoQueueItems.length > 0 || videoUrls.length > 0) && (
            <div style={{display:"flex",flexDirection:"column",gap:6,marginBottom:8}}>
              {videoQueueItems.map(it => {
                const sizeMB = (it.fileSize / (1024*1024)).toFixed(1);
                const statusColor =
                  it.status === "error" ? "#FF5555" :
                  it.status === "uploading" ? "#10B981" :
                  it.status === "local" ? "#8898a8" : "#7a7050";
                const statusLabel =
                  it.status === "queued" ? "Waiting…" :
                  it.status === "uploading" ? `Uploading ${it.progress||0}%` :
                  it.status === "error" ? "Failed" :
                  it.status === "local" ? "On this phone only" : it.status;
                const previewUrl = videoObjectUrls.get(it.id);
                return (
                  <div key={it.id} style={{borderRadius:8,background:"#0e1120",border:"1px solid rgba(246,191,38,.25)",overflow:"hidden"}}>
                    {previewUrl && <video controls preload="metadata" src={previewUrl} style={{width:"100%",height:160,display:"block",background:"#000"}} />}
                    <div style={{padding:"8px 10px"}}>
                      <div style={{display:"flex",alignItems:"center",gap:6,marginBottom:4}}>
                        <div style={{flex:1,minWidth:0,fontSize:11,color:"#c5ccd4",fontWeight:600,overflow:"hidden",textOverflow:"ellipsis",whiteSpace:"nowrap"}}>{it.title}</div>
                        <span style={{fontSize:9,color:statusColor,fontWeight:800,fontFamily:F,letterSpacing:0.4,textTransform:"uppercase",flexShrink:0}}>{statusLabel}</span>
                      </div>
                      <div style={{height:3,background:"rgba(255,255,255,.05)",borderRadius:2,overflow:"hidden",marginBottom:4}}>
                        <div style={{height:"100%",width:`${it.progress||0}%`,background:statusColor,transition:"width .3s"}}/>
                      </div>
                      <div style={{display:"flex",alignItems:"center",gap:6}}>
                        <div style={{flex:1,fontSize:9,color:"#9aa8bb",fontFamily:F,letterSpacing:0.3,display:"flex",alignItems:"center",gap:4}}>
                          <span>{sizeMB}MB</span>
                          {it.savedToDevice && <span style={{color:"#10B981",fontWeight:800}} title="A copy is saved on your phone">✓ on phone</span>}
                        </div>
                        {/* Save the raw video to the phone (Photos/Files) — always
                            available so a failed upload can never strand the video. */}
                        <button onClick={async () => { const ok = await saveVideoToDevice(it); if (ok) { try { await markSavedToDevice(it.id); } catch {} } }} title="Save this video to your phone" style={{padding:"3px 8px",borderRadius:5,background:"rgba(16,185,129,.1)",border:"1px solid rgba(16,185,129,.3)",color:"#10B981",fontSize:9,fontWeight:800,cursor:"pointer",fontFamily:F,letterSpacing:0.5,textTransform:"uppercase",display:"flex",alignItems:"center",gap:3}}>
                          <IconDownload size={11} color="#10B981"/>Save
                        </button>
                        <button onClick={() => retryVideoQueueItem(it.id)} style={{padding:"3px 8px",borderRadius:5,background:"rgba(246,191,38,.1)",border:"1px solid rgba(246,191,38,.25)",color:"#F6BF26",fontSize:9,fontWeight:800,cursor:"pointer",fontFamily:F,letterSpacing:0.5,textTransform:"uppercase"}}>
                          {it.status === "uploading" ? "Restart" : it.status === "local" ? "Upload" : "Retry"}
                        </button>
                        {it.status === "local" ? (
                          <button onClick={() => { if(window.confirm("Permanently delete this video from the phone? This can't be undone — save it to Photos/Files first if you still need it.")) deleteVideoQueueItem(it.id); }} style={{padding:"3px 6px",borderRadius:5,background:"transparent",border:"1px solid #252d47",color:"#af7979",fontSize:9,fontWeight:700,cursor:"pointer",fontFamily:F,letterSpacing:0.5,display:"flex",alignItems:"center"}}>
                            <IconX size={10} color="#af7979"/>
                          </button>
                        ) : (
                          <button onClick={() => { if(window.confirm("Stop uploading this video? It stays on this card so you can save it to your phone or upload it later.")) cancelVideoQueueItem(it.id); }} style={{padding:"3px 6px",borderRadius:5,background:"transparent",border:"1px solid #252d47",color:"#af7979",fontSize:9,fontWeight:700,cursor:"pointer",fontFamily:F,letterSpacing:0.5,display:"flex",alignItems:"center"}}>
                            <IconX size={10} color="#af7979"/>
                          </button>
                        )}
                      </div>
                      {(it.status === "error" || it.status === "local") && <div style={{fontSize:9,color:"#abbac8",marginTop:3,fontFamily:F,lineHeight:1.5}}>{it.status === "error" ? "Upload failed, but the video is still saved on this phone." : "This video is kept on this phone."} Tap <b style={{color:"#10B981"}}>Save</b> to keep a copy in Photos/Files.</div>}
                      {it.error && <div style={{fontSize:9,color:"#FF8888",marginTop:3,fontFamily:F}}>{it.error}</div>}
                    </div>
                  </div>
                );
              })}
              {videoUrls.map((url, idx) => {
                const ytId    = getYtId(url);
                const driveId = getDriveFileId(url);
                // Rebuild the watch link fresh from driveId — fixes older cards that
                // saved a Drive /preview link (the "No preview available" iframe).
                const shareLink = driveId ? buildShareUrl(driveId) : url;
                return (
                  // Key by the stable URL, not the array index — deleting a
                  // middle video with index keys made React swap the trailing
                  // <video> elements' src and reload them (losing playback).
                  <div key={url || idx} style={{borderRadius:8,background:"#0e1120",border:"1px solid #1a2540",overflow:"hidden"}}>
                    {ytId && <img src={`https://img.youtube.com/vi/${ytId}/mqdefault.jpg`} alt="" style={{width:"100%",height:90,objectFit:"cover"}} />}
                    {driveId && <DriveVideo fileId={driveId} frameHeight={160} style={{width:"100%",height:160}} />}
                    {driveId && <VideoSummary fileId={driveId} client={s.cn} token={token}
                      saved={videoSummaries[driveId] || null}
                      onSave={(r) => {
                        setVideoSummaries(prev => ({ ...prev, [driveId]: r }));
                        updateField(s.id, (ex) => ({ videoSummaries: { ...((ex && ex.videoSummaries) || {}), [driveId]: r } }))
                          .then(() => { if (token) queueFieldDriveSync(token, s.id); }).catch(() => {});
                      }}
                      onAddToNotes={(text) => setScopeNotes(prev => (prev && prev.trim() ? prev.trim() + "\n\n" : "") + "From video:\n" + text)} />}
                    <div style={{padding:"6px 8px",display:"flex",alignItems:"center",gap:6}}>
                      <div style={{fontSize:9,color:"#717fa6",overflow:"hidden",textOverflow:"ellipsis",whiteSpace:"nowrap",flex:1}}>{shareLink}</div>
                      {typeof navigator !== "undefined" && navigator.share && (
                        <button onClick={async () => {
                          const name = (s.cn || "").split(" ")[0];
                          try {
                            await navigator.share({
                              title: "Property Video Review",
                              text: name ? `${name}, here's your property video review from Monster Tree Service:` : "Your property video review from Monster Tree Service:",
                              url: shareLink,
                            });
                          } catch { /* user dismissed the share sheet */ }
                        }} style={{padding:"4px 8px",borderRadius:5,background:"rgba(16,185,129,.1)",border:"1px solid rgba(16,185,129,.3)",color:"#10B981",fontSize:10,fontWeight:700,cursor:"pointer",whiteSpace:"nowrap",flexShrink:0}}>Share</button>
                      )}
                      <button onClick={() => {
                        const html = `<a href="${shareLink}">Link to Video Review</a>`;
                        if (navigator.clipboard?.write) {
                          navigator.clipboard.write([new ClipboardItem({
                            "text/html": new Blob([html], {type:"text/html"}),
                            "text/plain": new Blob([shareLink], {type:"text/plain"}),
                          })]).catch(()=>navigator.clipboard?.writeText(shareLink));
                        } else { navigator.clipboard?.writeText(shareLink); }
                      }} style={{padding:"4px 8px",borderRadius:5,background:"rgba(59,130,246,.08)",border:"1px solid rgba(59,130,246,.2)",color:"#5a90b0",fontSize:10,fontWeight:600,cursor:"pointer",whiteSpace:"nowrap",flexShrink:0}}>Copy link</button>
                      <button onClick={() => deleteVideo(url, idx)} style={{padding:"4px 6px",borderRadius:5,background:"rgba(200,60,60,.08)",border:"1px solid rgba(200,60,60,.15)",color:"#e06060",cursor:"pointer",display:"flex",alignItems:"center",flexShrink:0}}>
                        <IconX size={10} color="#e06060" />
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
        )}

        {/* ── PROPOSALS: template(s) + their line items (owner, Dec 1) ─────────
            Each template picked is a block with the line items for THAT proposal
            (ProposalBlocks.jsx), so the proposal skill can read what to build.
            Replaces the old hidden whole-card Line Items panel; items it saved
            show under "Not on a template yet". Above the tags and the site map. */}
        <ProposalBlocks templates={templates} setTemplates={setTemplates} lineItems={lineItems} setLineItems={setLineItems} jobTags={jobTags} token={token} photos={proposalPhotos}
          suggestions={suggestedItems} onAccept={acceptSuggestedItem} onAcceptAll={acceptAllSuggested} onDismiss={dismissSuggestedItem}
          onFromNotes={extractLineItems} fromNotesBusy={extractLoading} fromNotesError={extractError ? { key: extractKey, text: extractError } : null} />

        {/* ── JOB TAGS ──────────────────────────────────────────────────
            Per-JOB (not per-line-item) tags matching SingleOps's own tag
            list exactly — equipment, crew size, access/site conditions,
            scheduling flags. Tap to toggle; "Suggest" is the same cheap,
            manual-only AI pattern as Line Items. */}
        <div style={{padding:"12px 16px",borderBottom:"1px solid #1a1f2e"}}>
          <div style={{display:"flex",alignItems:"center",gap:8,marginBottom:8}}>
            <div style={{fontSize:11,fontWeight:700,color:"#8B5CF6",letterSpacing:1.5,textTransform:"uppercase",fontFamily:F,flex:1}}>Job Tags</div>
            <button onClick={suggestJobTags} disabled={tagSuggestLoading} style={{padding:"6px 12px",borderRadius:8,background:"rgba(139,92,246,.1)",border:"1px solid rgba(139,92,246,.3)",color:"#8B5CF6",fontSize:10,fontWeight:800,cursor:tagSuggestLoading?"default":"pointer",opacity:tagSuggestLoading?0.6:1,fontFamily:F,letterSpacing:0.5,textTransform:"uppercase",display:"flex",alignItems:"center",gap:5}}>
              <IconSparkles size={12} color="#8B5CF6"/>{tagSuggestLoading ? "Reading notes…" : "Suggest"}
            </button>
          </div>

          {suggestedTags.length > 0 && (
            <div style={{marginBottom:10,padding:"8px 10px",borderRadius:10,background:"rgba(139,92,246,.05)",border:"1px dashed rgba(139,92,246,.25)"}}>
              <div style={{display:"flex",alignItems:"center",gap:8,marginBottom:6}}>
                <div style={{flex:1,fontSize:10,color:"#a78bda",fontWeight:700,fontFamily:F,letterSpacing:0.5,textTransform:"uppercase"}}>Suggested</div>
                <button onClick={acceptAllSuggestedTags} style={{padding:"3px 9px",borderRadius:6,background:"rgba(16,185,129,.15)",border:"1px solid rgba(16,185,129,.35)",color:"#10B981",fontSize:9,fontWeight:800,cursor:"pointer",fontFamily:F,letterSpacing:0.3,textTransform:"uppercase",whiteSpace:"nowrap"}}>Add all</button>
              </div>
              <div style={{display:"flex",flexWrap:"wrap",gap:6}}>
                {suggestedTags.map(tag => (
                  <button key={tag} onClick={() => acceptSuggestedTag(tag)} style={{padding:"5px 10px",borderRadius:999,background:"rgba(16,185,129,.12)",border:"1px solid rgba(16,185,129,.35)",color:"#10B981",fontSize:10,fontWeight:700,cursor:"pointer",whiteSpace:"nowrap"}}>+ {tag}</button>
                ))}
              </div>
            </div>
          )}

          {/* Chosen tags — each in its SingleOps colour; tap to remove. */}
          {jobTags.length > 0 && (
            <div style={{display:"flex",flexWrap:"wrap",gap:6,marginBottom:10}}>
              {jobTags.map(tag => {
                const c = jobTagColor(tag);
                return (
                  <button key={tag} onClick={() => toggleJobTag(tag)} style={{minHeight:32,padding:"5px 10px",borderRadius:999,background:`${c}2e`,border:`1.5px solid ${c}`,color:"#f0f4fa",fontSize:11.5,fontWeight:700,cursor:"pointer",whiteSpace:"nowrap",display:"flex",alignItems:"center",gap:6}}>
                    <span style={{width:10,height:10,borderRadius:5,background:c,flexShrink:0,boxShadow:"0 0 0 1px rgba(255,255,255,.25)"}}/>
                    {tag}<IconX size={11} color="#d4e1f0"/>
                  </button>
                );
              })}
            </div>
          )}

          {/* Full picker, in SingleOps' colour groups and order. Finger-sized:
              the old 9px chips were hard to hit in the field. */}
          <div style={{display:"flex",flexDirection:"column",gap:7,maxHeight:380,overflowY:"auto",padding:"8px 9px",borderRadius:10,background:"#0a0c14",border:"1px solid #1a2540"}}>
            {Object.entries(SINGLEOPS_JOB_TAG_GROUPS).map(([groupKey, groupLabel]) => {
              const inGroup = SINGLEOPS_JOB_TAGS.filter(t => t.group === groupKey && !jobTags.includes(t.tag));
              if (!inGroup.length) return null;
              const c = SINGLEOPS_JOB_TAG_COLORS[groupKey] || "#8e9bb7";
              return (
                <div key={groupKey}>
                  <div style={{fontSize:9.5,color:"#95a5bb",fontWeight:800,letterSpacing:0.8,textTransform:"uppercase",marginBottom:3,fontFamily:F}}>{groupLabel}</div>
                  <div style={{display:"flex",flexWrap:"wrap",gap:5}}>
                    {inGroup.map(t => (
                      <button key={t.tag} onClick={() => toggleJobTag(t.tag)} style={{minHeight:32,padding:"5px 10px",borderRadius:999,background:"#121829",border:`1px solid ${c}66`,color:"#d4e1f0",fontSize:11.5,fontWeight:700,cursor:"pointer",whiteSpace:"nowrap",display:"flex",alignItems:"center",gap:6}}>
                        <span style={{width:10,height:10,borderRadius:5,background:c,flexShrink:0,boxShadow:"0 0 0 1px rgba(255,255,255,.25)"}}/>
                        {t.tag}
                      </button>
                    ))}
                  </div>
                </div>
              );
            })}
          </div>
        </div>


        {/* ── SITE PLAN ──────────────────────────────────────────────────
            Live plan on the card itself, below the photos and video: no
            navigation needed, and its actions (add to card, crew link) are here
            rather than behind the map. */}
        <SitePlanPanel stop={s} pins={mapPins} photos={allPhotosForMap} token={token}
                       onPinsChange={handlePinsChange} onAddToCard={addImageToCard} />

        {/* ADD-ON section removed per request. addonNotes/addonPhotos data
            (and its sync/hydration machinery) is left intact so nothing on
            OLD cards that already has add-on content is lost or orphaned —
            there is just no longer any UI here to add to or edit it. */}

      </div>

      {/* Extension slot rendered just above the sticky bar — Pipeline uses
          this for its "Move back to Route" action, which has no Route
          equivalent (a Route stop is already in Route). Null there. */}
      {syncInfoOpen && !cloudSynced && createPortal(
        <div onClick={() => setSyncInfoOpen(false)} style={{position:"fixed",inset:0,zIndex:420,background:"rgba(0,0,0,.6)",display:"flex",alignItems:"flex-end",justifyContent:"center"}}>
          <div onClick={e => e.stopPropagation()} data-sync-info style={{width:"100%",maxWidth:520,background:"#0f1320",borderTop:"1px solid #2a3550",borderRadius:"18px 18px 0 0",padding:"16px 18px",paddingBottom:"max(20px, env(safe-area-inset-bottom))"}}>
            {(() => {
              const pr = syncProblem([s.id]), e = pr;
              const why = pr.text;
              return (<>
                <div style={{fontSize:16,fontWeight:700,color:"#fff",fontFamily:F,letterSpacing:1,textTransform:"uppercase",marginBottom:6}}>Not on Google Drive yet</div>
                <div style={{fontSize:13.5,color:"#c8d4e4",lineHeight:1.5,fontFamily:"'DM Sans',system-ui,sans-serif"}}>This card is saved on <b>this phone</b>, but its latest changes haven't reached Google Drive, so your other devices can't see them yet.</div>
                <div style={{fontSize:13.5,color:"#F6BF26",lineHeight:1.5,marginTop:10,fontFamily:"'DM Sans',system-ui,sans-serif"}}>{why}</div>
                {pr.detail && <div style={{fontSize:11.5,color:"#7d8ca3",marginTop:8,wordBreak:"break-word"}}>Details: {String(pr.detail).slice(0,200)}</div>}
              </>);
            })()}
            <div style={{display:"flex",gap:8,marginTop:16}}>
              <button onClick={() => setSyncInfoOpen(false)} style={{flex:1,height:50,borderRadius:12,background:"transparent",border:"1px solid #2a3550",color:"#c8d4e4",fontSize:14,fontWeight:700,cursor:"pointer"}}>Close</button>
              <button data-sync-retry onClick={() => { if (token) queueFieldDriveSync(token, s.id); setSyncInfoOpen(false); }} style={{flex:2,height:50,borderRadius:12,background:"#10B981",border:"none",color:"#04140d",fontSize:15,fontWeight:800,cursor:"pointer",fontFamily:F,letterSpacing:1}}>TRY AGAIN NOW</button>
            </div>
          </div>
        </div>, document.body)}
      {lineNoFor && scopePhotos.some(ph => photoKey(ph) === lineNoFor) && (
        <LineNoPicker photo={scopePhotos.find(ph => photoKey(ph) === lineNoFor)} counts={lineNoCounts} proposals={proposalList}
          onPick={(n, tpl) => setPhotoLineNo(lineNoFor, n, tpl)} onClose={() => setLineNoFor(null)} />
      )}
      {bottomExtra && (
        <div style={{flexShrink:0,padding:"8px 16px 0",background:"#0d0f18"}}>
          {bottomExtra}
        </div>
      )}

      {/* ── STICKY BOTTOM BAR (owner, Dec 1): DONE on the left (70%) + SKIP RW on the right (30%).
          Skip RW = Done without the RealWork hand-off: saves and files the visit, then straight to the next-stop
          screen. Only where Done leads to RealWork (route visit on a phone); elsewhere DONE fills the bar.
          (Call / Text / Directions were removed here — the phone number in the header is tap-to-call.) ── */}
      <div style={{flexShrink:0,padding:"10px 16px",paddingBottom:"max(10px,env(safe-area-inset-bottom))",background:"#0d0f18",borderTop:"1px solid #1a1f2e",display:"flex",gap:8,zIndex:101}}>
        <button onClick={() => handleDone()} style={{flex:sendToRealWorkOnDone ? 7 : 1,minWidth:0,padding:"12px 0",borderRadius:10,background:"rgba(16,185,129,.15)",border:"1px solid rgba(16,185,129,.25)",cursor:"pointer",display:"flex",alignItems:"center",justifyContent:"center",gap:6}}><IconCheckCircle size={18} color="#10B981"/><span style={{fontSize:13,color:"#10B981",fontWeight:800,fontFamily:F,letterSpacing:0.5}}>DONE</span></button>
        {sendToRealWorkOnDone && (
          <button onClick={() => handleDone({ skipRW: true })} title="Done, without opening RealWork — straight to the next stop" aria-label="Skip RealWork"
            style={{flex:3,minWidth:0,padding:"12px 0",borderRadius:10,background:"#1a2035",border:"1px solid #252d47",cursor:"pointer",color:"#c4d0e0",fontSize:13,fontWeight:800,fontFamily:F,letterSpacing:1,whiteSpace:"nowrap"}}>SKIP RW</button>
        )}
      </div>
      </div>{/* end .mts-onsite-shell */}
    </div>
  );
}

/* ═══════════════════════════════════════════════════════════════════════════
   Module-level photo processor — lives OUTSIDE React so FileReader + canvas
   work completes even if OnsiteWindow unmounts (user taps Done mid-pick).
   The photo is written to IndexedDB immediately via fieldStore's shared
   per-stop write queue (updateField), so it cannot race with the auto-save
   effect, the remove handlers, or photoSync's upload-completion writes.
   ═══════════════════════════════════════════════════════════════════════════ */

function _processPhoto(file, section, stopId) {
  return new Promise((resolve) => {
    if (!file) { resolve(null); return; }
    const reader = new FileReader();
    reader.onload = (ev) => {
      const img = new Image();
      img.onload = async () => {
        // Use the shared capture budget (PHOTO_MAX_DIM / PHOTO_QUALITY) so the
        // library-import path matches the camera path — raising one raises both.
        const MAX = PHOTO_MAX_DIM;
        let w = img.width, h = img.height;
        if (w > MAX) { h = h * MAX / w; w = MAX; }
        if (h > MAX) { w = w * MAX / h; h = MAX; }
        const c = document.createElement("canvas");
        c.width = w; c.height = h;
        c.getContext("2d").drawImage(img, 0, 0, w, h);
        const thumb = makeThumb(c);
        const photo = { dataUrl: c.toDataURL("image/jpeg", PHOTO_QUALITY), ts: Date.now(), id: newPhotoId(), ...(thumb ? { thumb } : {}) };
        // updateField is queued per-stop in fieldStore, so this composes
        // safely with concurrent text saves and other photo ops.
        try {
          await updateField(stopId, (existing) => {
            const key = section === "addon" ? "addonPhotos" : "scopePhotos";
            const existingPhotos = existing[key] || existing.photos || [];
            return { [key]: sortPhotosByTs([...existingPhotos, photo]) };
          }, { throwOnFail: true });
          markStopForPhotoSync(stopId);
        } catch (e) {
          // Don't show a photo that isn't stored — it would vanish on restart.
          console.warn("Photo background save failed:", e);
          resolve({ _saveFailed: true });
          return;
        }
        resolve(photo);
      };
      img.onerror = () => resolve(null);
      img.src = ev.target.result;
    };
    reader.onerror = () => resolve(null);
    reader.readAsDataURL(file);
  });
}
