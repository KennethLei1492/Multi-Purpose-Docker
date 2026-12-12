/* Advanced AI Technique Models: front end in Obsidian's style (no external libraries). */
"use strict";

// ============================================================================ helpers
const $ = (s, el = document) => el.querySelector(s);
const $$ = (s, el = document) => [...el.querySelectorAll(s)];
function h(tag, attrs = {}, ...kids) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs || {})) {
    if (v == null || v === false) continue;
    if (k === "class") el.className = v;
    else if (k === "text") el.textContent = v;
    else if (k === "html") el.innerHTML = v; // only server-rendered markdown (raw HTML is disabled there)
    else if (k.startsWith("on")) el.addEventListener(k.slice(2), v);
    else if (k === "data") Object.assign(el.dataset, v);
    else el.setAttribute(k, v === true ? "" : v);
  }
  append(el, kids);
  return el;
}
function append(el, kids) {
  for (const kid of [kids].flat(Infinity)) if (kid != null && kid !== false) el.append(kid.nodeType ? kid : document.createTextNode(String(kid)));
  return el;
}
// replaceChildren with optional pieces: arrays are flattened and null/false dropped
function fill(el, ...kids) { el.replaceChildren(); return append(el, kids); }
async function api(path, opts = {}) {
  const init = { ...opts, headers: { ...(opts.body && !(opts.body instanceof FormData) ? { "Content-Type": "application/json" } : {}), ...(opts.headers || {}) } };
  if (init.body && typeof init.body !== "string" && !(init.body instanceof FormData)) init.body = JSON.stringify(init.body);
  const r = await fetch(path, init);
  if (!r.ok) {
    let msg = r.statusText;
    try { const j = await r.json(); msg = j.detail || msg; } catch (_) { /* not JSON */ }
    throw new Error(msg);
  }
  return r.headers.get("content-type")?.includes("json") ? r.json() : r.text();
}
const LS = (k, d) => { try { const v = JSON.parse(localStorage.getItem(k)); return v ?? d; } catch (_) { return d; } };
const fmtInt = n => (n || 0).toLocaleString();
const fmtTok = n => n >= 1e6 ? (n / 1e6).toFixed(1) + "M" : n >= 1e3 ? (n / 1e3).toFixed(1) + "k" : String(n || 0);
const fmtBytes = b => b == null ? "?" : b >= 2 ** 30 ? (b / 2 ** 30).toFixed(1) + " GB" : (b / 2 ** 20).toFixed(0) + " MB";
const fmtTime = t => t ? new Date(t * 1000).toLocaleString([], { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" }) : "";
function fmtDur(s) { s = Math.max(0, Math.round(s)); const m = Math.floor(s / 60), r = s % 60; return m >= 60 ? `${Math.floor(m / 60)}h ${m % 60}m` : `${m}:${String(r).padStart(2, "0")}`; }
const firstLine = (s, n = 60) => { const t = String(s || "").replace(/\s+/g, " ").trim(); return t.length > n ? t.slice(0, n - 1) + "…" : t; };
const inTok = u => (u?.input || 0) + (u?.cache_read || 0) + (u?.cache_write || 0);
function toast(msg) { const t = $("#toast"); t.textContent = msg; t.classList.remove("hidden"); clearTimeout(toast._t); toast._t = setTimeout(() => t.classList.add("hidden"), 3500); }
function prettyStage(name, component) {
  if (!name) return "Step";
  const parts = String(name).split(".");
  const last = parts[parts.length - 1].replace(/_/g, " ");
  const comp = (component || (parts.length > 1 ? parts[0] : "")).replace(/_/g, " ");
  const label = last.charAt(0).toUpperCase() + last.slice(1);
  return comp && comp.toLowerCase() !== last.toLowerCase() ? `${label} · ${comp}` : label;
}
function download(name, text, type = "text/markdown") {
  const url = URL.createObjectURL(new Blob([text], { type }));
  const a = h("a", { href: url, download: name }); document.body.append(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}
function highlight(text, q) {
  if (!q) return [text];
  const out = [], lower = text.toLowerCase(), ql = q.toLowerCase();
  let i = 0, j;
  while ((j = lower.indexOf(ql, i)) >= 0) { out.push(text.slice(i, j), h("mark", { text: text.slice(j, j + q.length) })); i = j + q.length; }
  out.push(text.slice(i));
  return out;
}

// ============================================================================ icons (drawn in the style of Obsidian's Lucide set)
const FOLDER = '<path d="M20 20a2 2 0 0 0 2-2V8a2 2 0 0 0-2-2h-7.9a2 2 0 0 1-1.69-.9L9.6 3.9A2 2 0 0 0 7.93 3H4a2 2 0 0 0-2 2v13a2 2 0 0 0 2 2Z"/>';
const MSG = '<path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"/>';
const FILE = '<path d="M15 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V7Z"/><path d="M14 2v4a2 2 0 0 0 2 2h4"/>';
const ICONS = {
  "message": MSG, "message-plus": MSG + '<path d="M12 7v6M9 10h6"/>',
  "folder": FOLDER, "folder-plus": FOLDER + '<path d="M12 10v6M9 13h6"/>',
  "file": FILE, "file-text": FILE + '<path d="M16 13H8M16 17H8M10 9H8"/>',
  "files": '<path d="M15.5 2H9a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h9a2 2 0 0 0 2-2V6.5z"/><path d="M3 8v12a2 2 0 0 0 2 2h10"/><path d="M15 2v5h5"/>',
  "search": '<circle cx="11" cy="11" r="8"/><path d="m21 21-4.3-4.3"/>',
  "search-file": '<path d="M14 2v4a2 2 0 0 0 2 2h4"/><path d="M4.27 21A2 2 0 0 0 6 22h12a2 2 0 0 0 2-2V7l-5-5H6a2 2 0 0 0-2 2v3"/><circle cx="5" cy="14" r="3"/><path d="m9 18-1.5-1.5"/>',
  "graph": '<circle cx="12" cy="18" r="3"/><circle cx="6" cy="6" r="3"/><circle cx="18" cy="6" r="3"/><path d="M18 9v2c0 .6-.4 1-1 1H7c-.6 0-1-.4-1-1V9"/><path d="M12 12v3"/>',
  "log": '<path d="M8 6h13M8 12h13M8 18h13M3 6h.01M3 12h.01M3 18h.01"/>',
  "usage": '<path d="M3 3v18h18"/><path d="M18 17V9M13 17V5M8 17v-3"/>',
  "tools": '<path d="M14.7 6.3a1 1 0 0 0 0 1.4l1.6 1.6a1 1 0 0 0 1.4 0l3.77-3.77a6 6 0 0 1-7.94 7.94l-6.91 6.91a2.12 2.12 0 0 1-3-3l6.91-6.91a6 6 0 0 1 7.94-7.94l-3.76 3.76z"/>',
  "terminal": '<path d="m4 17 6-6-6-6M12 19h8"/>',
  "moon": '<path d="M12 3a6 6 0 0 0 9 9 9 9 0 1 1-9-9Z"/>',
  "sun": '<circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.93 4.93l1.41 1.41M17.66 17.66l1.41 1.41M2 12h2M20 12h2M6.34 17.66l-1.41 1.41M19.07 4.93l-1.41 1.41"/>',
  "settings": '<path d="M12.22 2h-.44a2 2 0 0 0-2 2v.18a2 2 0 0 1-1 1.73l-.43.25a2 2 0 0 1-2 0l-.15-.08a2 2 0 0 0-2.73.73l-.22.38a2 2 0 0 0 .73 2.73l.15.1a2 2 0 0 1 1 1.72v.51a2 2 0 0 1-1 1.74l-.15.09a2 2 0 0 0-.73 2.73l.22.38a2 2 0 0 0 2.73.73l.15-.08a2 2 0 0 1 2 0l.43.25a2 2 0 0 1 1 1.73V20a2 2 0 0 0 2 2h.44a2 2 0 0 0 2-2v-.18a2 2 0 0 1 1-1.73l.43-.25a2 2 0 0 1 2 0l.15.08a2 2 0 0 0 2.73-.73l.22-.39a2 2 0 0 0-.73-2.73l-.15-.08a2 2 0 0 1-1-1.74v-.5a2 2 0 0 1 1-1.74l.15-.09a2 2 0 0 0 .73-2.73l-.22-.38a2 2 0 0 0-2.73-.73l-.15.08a2 2 0 0 1-2 0l-.43-.25a2 2 0 0 1-1-1.73V4a2 2 0 0 0-2-2z"/><circle cx="12" cy="12" r="3"/>',
  "help": '<circle cx="12" cy="12" r="10"/><path d="M9.09 9a3 3 0 0 1 5.83 1c0 2-3 3-3 3M12 17h.01"/>',
  "chevron-down": '<path d="m6 9 6 6 6-6"/>',
  "chevron-right": '<path d="m9 18 6-6-6-6"/>',
  "chevrons-up-down": '<path d="m7 15 5 5 5-5M7 9l5-5 5 5"/>',
  "panel-left": '<rect width="18" height="18" x="3" y="3" rx="2"/><path d="M9 3v18"/>',
  "panel-right": '<rect width="18" height="18" x="3" y="3" rx="2"/><path d="M15 3v18"/>',
  "arrow-left": '<path d="m12 19-7-7 7-7M19 12H5"/>',
  "arrow-right": '<path d="M5 12h14M12 5l7 7-7 7"/>',
  "arrow-down": '<path d="M12 5v14M19 12l-7 7-7-7"/>',
  "more": '<circle cx="12" cy="12" r="1"/><circle cx="19" cy="12" r="1"/><circle cx="5" cy="12" r="1"/>',
  "plus": '<path d="M5 12h14M12 5v14"/>',
  "x": '<path d="M18 6 6 18M6 6l12 12"/>',
  "list-checks": '<path d="m3 17 2 2 4-4M3 7l2 2 4-4M13 6h8M13 12h8M13 18h8"/>',
  "outline": '<path d="M21 12h-8M21 6H8M21 18h-8M3 6v4c0 1.1.9 2 2 2h3M3 10v6c0 1.1.9 2 2 2h3"/>',
  "info": '<circle cx="12" cy="12" r="10"/><path d="M12 16v-4M12 8h.01"/>',
  "sort": '<path d="m3 8 4-4 4 4M7 4v16M11 12h4M11 16h7M11 20h10"/>',
  "collapse": '<path d="m7 20 5-5 5 5M7 4l5 5 5-5"/>',
  "paperclip": '<path d="m21.44 11.05-9.19 9.19a6 6 0 0 1-8.49-8.49l8.57-8.57A4 4 0 1 1 18 8.84l-8.59 8.57a2 2 0 0 1-2.83-2.83l8.49-8.48"/>',
  "copy": '<rect width="14" height="14" x="8" y="8" rx="2"/><path d="M4 16c-1.1 0-2-.9-2-2V4c0-1.1.9-2 2-2h10c1.1 0 2 .9 2 2"/>',
  "calendar": '<rect width="18" height="18" x="3" y="4" rx="2"/><path d="M16 2v4M8 2v4M3 10h18"/>',
  "hash": '<path d="M4 9h16M4 15h16M10 3 8 21M16 3l-2 18"/>',
  "link": '<path d="M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71"/><path d="M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71"/>',
  "text": '<path d="M21 6H3M15 12H3M17 18H3"/>',
  "cpu": '<rect width="16" height="16" x="4" y="4" rx="2"/><rect width="6" height="6" x="9" y="9" rx="1"/><path d="M15 2v2M15 20v2M2 15h2M2 9h2M20 15h2M20 9h2M9 2v2M9 20v2"/>',
  "sparkles": '<path d="M9.94 15.5A2 2 0 0 0 8.5 14.06l-6.13-1.58a.5.5 0 0 1 0-.96L8.5 9.94A2 2 0 0 0 9.94 8.5l1.58-6.13a.5.5 0 0 1 .96 0L14.06 8.5A2 2 0 0 0 15.5 9.94l6.13 1.58a.5.5 0 0 1 0 .96L15.5 14.06a2 2 0 0 0-1.44 1.44l-1.58 6.13a.5.5 0 0 1-.96 0z"/>',
  "stop": '<rect width="14" height="14" x="5" y="5" rx="2"/>',
  "play": '<path d="m6 3 14 9-14 9V3z"/>',
  "trash": '<path d="M3 6h18M19 6v14c0 1-1 2-2 2H7c-1 0-2-1-2-2V6M8 6V4c0-1 1-2 2-2h4c1 0 2 1 2 2v2"/>',
  "pencil": '<path d="M17 3a2.85 2.83 0 1 1 4 4L7.5 20.5 2 22l1.5-5.5Z"/>',
  "download": '<path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4M7 10l5 5 5-5M12 15V3"/>',
  "home": '<path d="m3 9 9-7 9 7v11a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/><path d="M9 22V12h6v10"/>',
  "clock": '<circle cx="12" cy="12" r="10"/><path d="M12 6v6l4 2"/>',
  "check": '<path d="M20 6 9 17l-5-5"/>',
  "box": '<path d="M21 8a2 2 0 0 0-1-1.73l-7-4a2 2 0 0 0-2 0l-7 4A2 2 0 0 0 3 8v8a2 2 0 0 0 1 1.73l7 4a2 2 0 0 0 2 0l7-4A2 2 0 0 0 21 16Z"/><path d="m3.3 7 8.7 5 8.7-5M12 22V12"/>',
  "activity": '<path d="M22 12h-4l-3 9L9 3l-3 9H2"/>',
  "zap": '<path d="M4 14a1 1 0 0 1-.78-1.63l9.9-10.2a.5.5 0 0 1 .86.46l-1.92 6.02A1 1 0 0 0 13 10h7a1 1 0 0 1 .78 1.63l-9.9 10.2a.5.5 0 0 1-.86-.46l1.92-6.02A1 1 0 0 0 11 14z"/>',
  "rotate": '<path d="M3 12a9 9 0 1 0 9-9 9.75 9.75 0 0 0-6.74 2.74L3 8"/><path d="M3 3v5h5"/>',
  "user": '<circle cx="12" cy="8" r="4"/><path d="M6 21v-2a4 4 0 0 1 4-4h4a4 4 0 0 1 4 4v2"/>',
  "dot": '<circle cx="12" cy="12" r="1.5"/>',
};
function icon(name, cls = "") {
  const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
  svg.setAttribute("viewBox", "0 0 24 24");
  svg.setAttribute("class", ("svg-icon " + cls).trim());
  svg.setAttribute("aria-hidden", "true");
  svg.innerHTML = ICONS[name] || ICONS.dot;
  return svg;
}
function setIcon(el, name) { el.querySelector("svg")?.remove(); el.prepend(icon(name)); }
function hydrateIcons(root = document) { for (const el of $$("[data-icon]", root)) if (!el.querySelector("svg")) el.prepend(icon(el.dataset.icon)); }
const iconBtn = (name, title, onclick, cls = "") => h("button", { class: "clickable-icon " + cls, title, "aria-label": title, onclick }, icon(name));

// ============================================================================ state
const S = {
  meta: null, state: null, settings: {}, projects: [], jobList: [], jobListAt: 0,
  tabs: LS("ai.tabs", []).filter(t => t && t.key && t.type), active: localStorage.getItem("ai.active") || null,
  threads: new Map(),        // tid -> {thread, messages, jobs}
  jobs: new Map(),           // jid -> live tracker
  inspJob: null, inspTab: localStorage.getItem("ai.insp") || "steps",
  sideTab: "files", search: "",
  collapsed: new Set(LS("ai.collapsed", [])),   // collapsed sections of the file tree
  expanded: new Set(LS("ai.expanded", [])),     // expanded project folders
  sort: localStorage.getItem("ai.sort") || "modified",
  settingsTab: localStorage.getItem("ai.settingsTab") || "performance",
  pending: new Map(), drafts: new Map(),
  hist: [], histPos: -1, sigs: {}, renderToken: 0,
};
const MODE_HELP = {
  chat: "A normal conversation with Claude.",
  solver: "Draft, check with deterministic tools, revise. For numbers that must be right.",
  documents: "Answers only from attached files, with citations.",
  auto: "Routes through all six models: retrieval, decomposition, verification, caching.",
  plan: "Breaks a multi-part request into a checked plan and solves it.",
  check: "Deterministic checks of a worked answer. No model call.",
  local: "Samples the small local transformer (temperature, top-k, top-p). Offline.",
};
const FINISHED = ["done", "failed", "cancelled", "interrupted"];
function saveTabs() { localStorage.setItem("ai.tabs", JSON.stringify(S.tabs)); localStorage.setItem("ai.active", S.active || ""); }
function saveTree() { localStorage.setItem("ai.collapsed", JSON.stringify([...S.collapsed])); localStorage.setItem("ai.expanded", JSON.stringify([...S.expanded])); }

// ============================================================================ live job tracking
function tracker(jid) {
  let t = S.jobs.get(jid);
  if (!t) {
    t = { id: jid, lastSeq: 0, steps: [], byId: new Map(), todos: [], tokens: { input: 0, output: 0, cache_read: 0, cache_write: 0 },
          models: new Set(), status: "queued", session: null, lastText: "", es: null, ended: false };
    S.jobs.set(jid, t);
  }
  return t;
}
function applyEvent(t, ev) {
  if (ev.seq <= t.lastSeq) return;
  t.lastSeq = ev.seq;
  if (ev.ts) t.lastAt = ev.ts;
  const d = ev.data || {};
  const add = step => { t.steps.push(step); if (step.key) t.byId.set(step.key, step); };
  switch (ev.type) {
    case "status": t.status = d.status; break;
    case "stage_start": add({ key: "s" + d.id, label: prettyStage(d.name, d.component), state: "run", depth: d.depth || 0 }); break;
    case "stage_end": { const s = t.byId.get("s" + d.id); if (s) { s.state = d.ok ? "ok" : "err"; s.meta = d.secs != null ? `${d.secs}s` : ""; } break; }
    case "call_start": add({ key: "c" + d.id, label: "Model call · " + prettyStage(d.stage), state: "run", depth: 1, meta: `${d.model}${d.light ? " (light)" : ""} · ${d.effort}` }); break;
    case "call_end": {
      const s = t.byId.get("c" + d.id);
      if (d.ok && d.tokens) { for (const k of Object.keys(t.tokens)) t.tokens[k] += d.tokens[k] || 0; (d.reported || []).forEach(m => t.models.add(m)); }
      if (s) { s.state = d.ok ? "ok" : "err"; s.meta = d.ok ? `${(d.reported || []).join(", ")} · ${fmtTok(d.tokens?.output)} out · ${d.secs}s` : d.error; }
      break;
    }
    case "tool_start": add({ key: "t" + d.id, label: d.name + (d.subagent ? " (agent)" : ""), detail: d.detail, state: "run", depth: d.subagent ? 1 : 0 }); break;
    case "tool_end": { const s = t.byId.get("t" + d.id); if (s) s.state = d.ok ? "ok" : "err"; break; }
    case "turn": for (const k of Object.keys(t.tokens)) t.tokens[k] += d.tokens?.[k] || 0; if (d.model) t.models.add(d.model); break;
    case "todos": t.todos = d.todos || []; break;
    case "text": t.lastText = d.text; add({ label: d.text.length > 280 ? d.text.slice(0, 280) + "…" : d.text, state: "text", depth: d.subagent ? 1 : 0 }); break;
    case "note": add({ label: d.text, state: "info", depth: 0 }); break;
    case "session": t.session = d.session_id; break;
    case "end": t.ended = true; break;
  }
}
function track(jid) {
  const t = tracker(jid);
  if (t.es || t.ended) return t;
  const es = new EventSource(`/api/jobs/${jid}/stream?after=${t.lastSeq}`);
  t.es = es;
  es.addEventListener("step", msg => {
    const ev = JSON.parse(msg.data);
    applyEvent(t, ev);
    if (ev.type === "end") { es.close(); t.es = null; onJobEnded(jid); }
    scheduleLive();
  });
  es.onerror = () => { /* the browser reconnects by itself and resends Last-Event-ID */ };
  return t;
}
// Live updates are coalesced: the note's progress block at most every 120 ms, the right sidebar every 300 ms.
// Timers rather than animation frames, so a page in a background or hidden window still keeps up.
let liveQueued = false, inspTimer = null, inspLast = 0;
function scheduleLive() {
  if (!liveQueued) { liveQueued = true; setTimeout(() => { liveQueued = false; renderLiveBlocks(); }, 120); }
  if (!inspTimer) {
    inspTimer = setTimeout(() => {
      inspTimer = null; inspLast = Date.now(); renderStatus();
      if (S.inspTab !== "steps") return;
      // while the reader is scrolled up in the step list, keep it still; it catches up when they return to the bottom
      const body = $("#insp-body");
      if (body.scrollHeight - body.scrollTop - body.clientHeight > 30 && String(body._key).startsWith("steps:")) body._stale = true;
      else renderInspector();
    }, Math.max(0, 300 - (Date.now() - inspLast)));
  }
}
async function onJobEnded(jid) {
  const tr = S.jobs.get(jid); if (tr) tr.loaded = false;
  await refreshState();
  await loadJobList(true);
  for (const [tid, data] of S.threads) if (data.jobs.some(j => j.id === jid) || data.messages.some(m => m.job_id === jid)) await loadThread(tid, true);
  if (currentTab()?.type === "thread") renderView({ keepScroll: true });
}

// ============================================================================ data
async function refreshState() {
  try {
    const before = (S.state?.active || []).map(a => a.id + a.status).join();
    S.state = await api("/api/state");
    S.settings = S.state.settings;
    applyTheme();
    for (const j of S.state.active) track(j.id);
    if (before !== S.state.active.map(a => a.id + a.status).join()) loadJobList(true);
    renderSidebar(); renderStatus(); renderTabs();
    if (S.state.active.length) scheduleLive();
  } catch (e) { fill($("#sb-plan"), h("span", { class: "sb-dot warn" }), "Server unreachable, retrying…"); }
}
async function loadProjects() { try { S.projects = await api("/api/projects"); } catch (_) { S.projects = []; } renderSidebar(); }
async function loadJobList(force = false) {
  if (!force && Date.now() - S.jobListAt < 15000) return S.jobList;
  try { S.jobList = await api("/api/jobs?limit=1000"); S.jobListAt = Date.now(); } catch (_) { /* keep the old list */ }
  renderSidebar();
  if (S.sideTab === "search") renderSearch();
  return S.jobList;
}
async function loadThread(tid, force = false) {
  if (!force && S.threads.has(tid)) return S.threads.get(tid);
  const data = await api(`/api/threads/${tid}`);
  S.threads.set(tid, data);
  return data;
}
const threadById = tid => S.state?.threads.find(t => t.id === tid);

// ============================================================================ tabs and navigation
const tabKey = (type, ref) => type === "thread" ? `thread:${ref}` : type;
function currentTab() { return S.tabs.find(t => t.key === S.active); }
function openTab(type, ref = null, opts = {}) {
  const key = tabKey(type, ref);
  if (!S.tabs.some(t => t.key === key)) {
    const cur = currentTab();
    // like Obsidian, opening something from an empty "New tab" replaces it instead of adding another tab
    if (cur && cur.type === "welcome" && type !== "welcome" && !opts.newTab) Object.assign(cur, { key, type, ref });
    else S.tabs.push({ key, type, ref });
  }
  activate(key, opts);
}
function activate(key, opts = {}) {
  S.active = key;
  if (!opts.fromHistory) {
    S.hist = S.hist.slice(0, S.histPos + 1);
    if (S.hist[S.hist.length - 1] !== key) S.hist.push(key);
    S.histPos = S.hist.length - 1;
  }
  saveTabs(); renderTabs(); renderSidebar(); renderView(opts);
}
function canGo(d) { return S.histPos + d >= 0 && S.histPos + d < S.hist.length; }
function goHistory(d) {
  if (!canGo(d)) return;
  S.histPos += d;
  const key = S.hist[S.histPos];
  const [type, ref] = key.startsWith("thread:") ? ["thread", key.slice(7)] : [key, null];
  if (type === "thread" && !threadById(ref)) return goHistory(d);
  openTab(type, ref, { fromHistory: true });
}
function closeTab(key) {
  const i = S.tabs.findIndex(t => t.key === key);
  if (i < 0) return;
  S.tabs.splice(i, 1);
  if (S.active === key) S.active = S.tabs[Math.min(i, S.tabs.length - 1)]?.key || null;
  saveTabs(); renderTabs(); renderSidebar(); renderView();
}
const TAB_ICON = { log: "log", usage: "usage", settings: "settings", tools: "tools", graph: "graph", welcome: "file", provenance: "file-text" };
function tabTitle(t) {
  if (t.type === "thread") return threadById(t.ref)?.title || "Conversation";
  return { log: "Prompt log", usage: "Usage", settings: "Settings", tools: "Tools", graph: "Graph view", welcome: "New tab" }[t.type] || t.type;
}
function renderTabs() {
  const running = new Set((S.state?.active || []).map(a => a.thread_id));
  const sig = JSON.stringify([S.tabs.map(t => [t.key, tabTitle(t), running.has(t.ref)]), S.active]);
  if (sig === S.sigs.tabs) return;
  S.sigs.tabs = sig;
  fill($("#tabs"), S.tabs.map(t => {
    const th = t.type === "thread" ? threadById(t.ref) : null;
    const el = h("div", { class: "tab" + (t.key === S.active ? " is-active" : ""), role: "tab", title: tabTitle(t), "aria-selected": String(t.key === S.active),
                          onclick: () => activate(t.key), onauxclick: e => { if (e.button === 1) closeTab(t.key); },
                          oncontextmenu: e => { e.preventDefault(); showMenu(e.clientX, e.clientY, [
                            { label: "Close", icon: "x", run: () => closeTab(t.key) },
                            { label: "Close others", icon: "x", run: () => { S.tabs = S.tabs.filter(x => x.key === t.key); activate(t.key); } },
                            { label: "Close all", icon: "x", run: () => { S.tabs = []; S.active = null; saveTabs(); renderTabs(); renderView(); } }]); } },
      h("span", { class: "tab-icon" }, icon(th ? (th.kind === "project" ? "folder" : "message") : TAB_ICON[t.type] || "file", "sm")),
      h("span", { class: "tab-title", text: tabTitle(t) }),
      running.has(t.ref) ? h("span", { class: "run-dot", title: "running" }) : null,
      iconBtn("x", "Close", e => { e.stopPropagation(); closeTab(t.key); }, "tab-close"));
    el.lastChild.querySelector("svg").classList.add("sm");
    return el;
  }));
}

// ============================================================================ left sidebar: file tree
function setSideTab(tab, focus = false) {
  S.sideTab = tab;
  $$(".side-tab").forEach(b => b.classList.toggle("is-active", b.dataset.side === tab));
  $("#side-files").classList.toggle("hidden", tab !== "files");
  $("#side-search").classList.toggle("hidden", tab !== "search");
  if ($("#app").classList.contains("no-side")) $("#app").classList.remove("no-side");
  if (tab === "search") { renderSearch(); if (focus) setTimeout(() => $("#search").focus(), 0); }
}
function treeRow({ title, depth = 0, folder = false, collapsed = false, active = false, running = false, flair = null, tooltip = null, onclick, oncontextmenu, onchevron }) {
  const row = h("div", { class: "tree-item-self" + (folder ? " is-folder" : "") + (collapsed ? " is-collapsed" : "") + (active ? " is-active" : ""),
                         style: `--depth:${depth}`, title: tooltip || title, role: "treeitem", onclick,
                         oncontextmenu: oncontextmenu ? e => { e.preventDefault(); oncontextmenu(e); } : null },
    folder ? h("span", { class: "collapse-icon", onclick: onchevron ? e => { e.stopPropagation(); onchevron(); } : null }, icon("chevron-down", "xs")) : null,
    h("span", { class: "tree-title", text: title }),
    flair ? h("span", { class: "tree-flair", text: flair }) : null,
    running ? h("span", { class: "run-dot", title: "running" }) : null);
  return row;
}
function sortThreads(list) {
  return [...list].sort(S.sort === "name" ? (a, b) => a.title.localeCompare(b.title) : (a, b) => (b.updated || 0) - (a.updated || 0));
}
function renderSidebar() {
  if (!S.state) return;
  const st = S.state, cur = currentTab();
  const sig = JSON.stringify([st.threads.map(t => [t.id, t.title, t.kind, t.project, t.active, t.updated]), st.active.map(a => [a.id, a.status]),
    S.projects.map(p => p.name), S.jobList.slice(0, 400).map(j => [j.id, j.thread_id, j.status]), [...S.collapsed], [...S.expanded], S.sort, S.active]);
  if (sig === S.sigs.side) return;
  S.sigs.side = sig;
  const tree = $("#tree");
  const keep = tree.scrollTop;
  const section = (key, title, count, build) => {
    const collapsed = S.collapsed.has(key);
    const toggle = () => { collapsed ? S.collapsed.delete(key) : S.collapsed.add(key); saveTree(); renderSidebar(); };
    return [treeRow({ title, folder: true, collapsed, flair: count ? String(count) : null, onclick: toggle, onchevron: toggle }),
            h("div", { class: "tree-children" + (collapsed ? " is-collapsed" : ""), style: "--depth:0" }, collapsed ? null : build())];
  };
  const jobsOf = tid => S.jobList.filter(j => j.thread_id === tid).sort((a, b) => b.created - a.created);
  const parts = [];
  if (st.active.length) {
    parts.push(section("sec:running", "Running", st.active.length, () => st.active.map(a => treeRow({
      title: firstLine(a.title, 80), active: cur?.ref === a.thread_id && S.inspJob === a.id, running: true, flair: a.status === "queued" ? "queued" : null,
      onclick: () => openJob(a), oncontextmenu: e => jobMenu(e, a) }))));
  }
  const chats = sortThreads(st.threads.filter(t => t.kind === "chat"));
  parts.push(section("sec:chats", "Conversations", chats.length, () => chats.length ? chats.map(t => treeRow({
    title: t.title, active: cur?.ref === t.id, running: !!t.active,
    onclick: () => openTab("thread", t.id), oncontextmenu: e => chatMenu(e, t) })) : h("div", { class: "tree-empty", text: "No conversations yet" })));
  const projThreads = st.threads.filter(t => t.kind === "project");
  const names = new Set(S.projects.map(p => p.name)); projThreads.forEach(t => names.add(t.project));
  const projects = [...names].map(n => ({ name: n, th: projThreads.find(t => t.project === n) }))
    .sort(S.sort === "name" ? (a, b) => a.name.localeCompare(b.name) : (a, b) => (b.th?.updated || 0) - (a.th?.updated || 0));
  parts.push(section("sec:projects", "Projects", projects.length, () => projects.length ? projects.map(({ name, th }) => {
    const open = S.expanded.has(name);
    const jobs = th ? jobsOf(th.id) : [];
    const toggle = () => { open ? S.expanded.delete(name) : S.expanded.add(name); saveTree(); renderSidebar(); };
    return [treeRow({ title: name, folder: true, collapsed: !open, active: th && cur?.ref === th.id && !open, running: !!th?.active,
                      flair: jobs.length ? String(jobs.length) : null, tooltip: `workspace/${name}`,
                      onclick: () => { if (!open) toggle(); openProject(name); }, onchevron: toggle, oncontextmenu: e => projectMenu(e, name, th) }),
            open ? h("div", { class: "tree-children", style: "--depth:0" }, jobs.length ? jobs.map(j => treeRow({
              title: firstLine(j.prompt, 70), tooltip: j.prompt.slice(0, 400), active: cur?.ref === th.id && S.inspJob === j.id,
              running: ["queued", "running"].includes(j.status), flair: ["failed", "cancelled", "interrupted"].includes(j.status) ? j.status : null,
              onclick: () => openJobInThread(j), oncontextmenu: e => jobMenu(e, j) })) : h("div", { class: "tree-empty", text: "No builds yet" })) : null];
  }) : h("div", { class: "tree-empty", text: "No projects yet" })));
  fill(tree, parts);
  tree.scrollTop = keep;
}
async function openJob(a) {
  if (a.thread_id) openTab("thread", a.thread_id, { job: a.id, scrollToJob: a.id });
}
function openJobInThread(j) { if (j.thread_id) openTab("thread", j.thread_id, { job: j.id, scrollToJob: j.id }); }
async function openProject(name) {
  const th = await api("/api/threads", { method: "POST", body: { kind: "project", project: name } });
  await refreshState();
  openTab("thread", th.id);
}

// ---------------------------------------------------------------------------- context menus
function chatMenu(e, t) {
  showMenu(e.clientX, e.clientY, [
    { label: "Open", icon: "file", run: () => openTab("thread", t.id) },
    { label: "Rename…", icon: "pencil", run: () => renameThread(t.id) },
    { label: "Export as Markdown", icon: "download", run: () => exportThread(t.id) }, "sep",
    { label: "Delete", icon: "trash", warn: true, run: () => deleteThread(t.id) }]);
}
function projectMenu(e, name, th) {
  showMenu(e.clientX, e.clientY, [
    { label: "Open", icon: "folder", run: () => openProject(name) },
    { label: "Open AI_PROVENANCE.md", icon: "file-text", run: () => showProvenance(name) },
    th ? { label: "Export prompts as Markdown", icon: "download", run: () => exportThread(th.id) } : null,
    { label: "Copy folder path", icon: "copy", run: () => { navigator.clipboard.writeText(`workspace/${name}`); toast("Copied"); } }]);
}
function jobMenu(e, j) {
  const live = ["queued", "running"].includes(j.status);
  showMenu(e.clientX, e.clientY, [
    { label: "Open", icon: "file", run: () => openJobInThread(j) },
    { label: "Show steps", icon: "list-checks", run: () => { openJobInThread(j); setInspTab("steps"); } },
    live ? { label: "Stop", icon: "stop", warn: true, run: () => cancelJob(j.id) } : null,
    !live && j.kind === "build" && j.status !== "done" && j.session_id ? { label: "Resume build", icon: "play", run: () => resumeJob(j.id) } : null]);
}
function showMenu(x, y, items) {
  const m = $("#menu");
  fill(m, items.filter(Boolean).map(it => it === "sep" ? h("div", { class: "menu-separator" })
    : h("button", { class: "menu-item" + (it.warn ? " is-warning" : ""), role: "menuitem",
                    onclick: () => { hideMenu(); Promise.resolve(it.run()).catch(err => toast(err.message)); } }, icon(it.icon || "dot", "sm"), it.label)));
  m.classList.remove("hidden");
  const r = m.getBoundingClientRect();
  m.style.left = Math.min(x, innerWidth - r.width - 8) + "px";
  m.style.top = Math.min(y, innerHeight - r.height - 8) + "px";
}
function hideMenu() { $("#menu").classList.add("hidden"); }

// ---------------------------------------------------------------------------- search
async function renderSearch() {
  const q = S.search.trim(), info = $("#search-info"), out = $("#search-results");
  if (!q) { info.textContent = ""; fill(out, h("div", { class: "pane-empty", text: "Search the titles and prompts of every conversation and project." })); return; }
  await loadJobList();
  if (q !== S.search.trim()) return;
  const ql = q.toLowerCase(), groups = new Map();
  const group = tid => { if (!groups.has(tid)) groups.set(tid, { th: threadById(tid), jobs: [] }); return groups.get(tid); };
  for (const t of S.state?.threads || []) if (t.title.toLowerCase().includes(ql)) group(t.id);
  for (const j of S.jobList) if (j.thread_id && (j.prompt || "").toLowerCase().includes(ql)) group(j.thread_id).jobs.push(j);
  const list = [...groups.values()].filter(g => g.th);
  const n = list.reduce((a, g) => a + Math.max(1, g.jobs.length), 0);
  info.textContent = list.length ? `${n} result${n === 1 ? "" : "s"} in ${list.length} note${list.length === 1 ? "" : "s"}` : "No matches";
  const snip = (text, radius = 70) => {
    const i = text.toLowerCase().indexOf(ql); const a = Math.max(0, i - radius), b = Math.min(text.length, i + q.length + radius);
    return (a ? "…" : "") + text.slice(a, b).replace(/\s+/g, " ") + (b < text.length ? "…" : "");
  };
  fill(out, list.map(g => h("div", { class: "search-result" },
    h("div", { class: "search-result-title", onclick: () => openTab("thread", g.th.id) }, icon(g.th.kind === "project" ? "folder" : "message", "sm"),
      h("span", {}, highlight(g.th.title, q)), g.jobs.length ? h("span", { class: "tree-flair", text: String(g.jobs.length) }) : null),
    g.jobs.slice(0, 5).map(j => h("div", { class: "search-match", onclick: () => openJobInThread(j) }, highlight(snip(j.prompt), q))))));
}

// ============================================================================ status bar
function renderStatus() {
  const st = S.state; if (!st) return;
  const p = st.plan || {};
  fill($("#sb-plan"), h("span", { class: "sb-dot" + (p.ok ? "" : " warn") }), p.ok ? `${(p.plan || "max").replace(/^\w/, c => c.toUpperCase())} plan` : "Not signed in");
  $("#sb-plan").title = (p.message || "") + "\nClick to check again.";
  const running = st.active.filter(a => a.status === "running").length, queued = st.active.length - running;
  fill($("#sb-jobs"), running ? h("span", { class: "run-dot", style: "width:7px;height:7px;border-radius:50%;background:var(--accent);animation:pulse 1.2s infinite" }) : null,
       running || queued ? `${running} running${queued ? ` · ${queued} queued` : ""}` : "Idle");
  $("#sb-jobs").title = `Up to ${S.settings.max_jobs} prompts run at once. Click to open the running one.`;
  const u = { ...(st.usage_today || {}) };
  let liveIn = 0, liveOut = 0;
  for (const a of st.active) { const t = S.jobs.get(a.id); if (t) { liveIn += inTok(t.tokens); liveOut += t.tokens.output; } }
  $("#sb-tokens").textContent = `${fmtTok(inTok(u) + liveIn)} in · ${fmtTok((u.output || 0) + liveOut)} out today`;
  $("#sb-tokens").title = "Tokens today, including prompts still running. Click for usage and model verification.";
  const r = st.resources || {};
  $("#sb-cpu").textContent = `CPU ${Math.round(r.cpu_percent || 0)}%`;
  $("#sb-cpu").title = `${r.cpu_model || "CPU"} · ${r.cpu_limit || r.cpus} cores available to the container. Click for performance settings.`;
  $("#sb-mem").textContent = `RAM ${fmtBytes(r.mem_used)} / ${fmtBytes(r.mem_limit || r.mem_total)}`;
  $("#sb-model").textContent = `${S.settings.default_model} · ${S.settings.default_effort}`;
  $("#sb-model").title = "Default model and effort. Click to change.";
}

// ============================================================================ views
function viewHeader({ crumb = null, title = "", actions = [] } = {}) {
  const back = iconBtn("arrow-left", "Navigate back (Alt+←)", () => goHistory(-1));
  const fwd = iconBtn("arrow-right", "Navigate forward (Alt+→)", () => goHistory(1));
  back.disabled = !canGo(-1); fwd.disabled = !canGo(1);
  return h("div", { class: "view-header" }, back, fwd,
    h("div", { class: "view-header-title" }, crumb ? [h("span", { class: "crumb", text: crumb }), h("span", { class: "sep", text: "/" })] : null, h("span", { class: "title", text: title })),
    actions);
}
function page(header, ...content) { return [header, h("div", { class: "view-content" }, h("div", { class: "page" }, h("div", { class: "page-inner" }, content)))]; }
function renderView(opts = {}) {
  const view = $("#view");
  const t = currentTab();
  S.renderToken++;
  if (!t || t.type !== "thread") view._note = null;
  if (!t || t.type === "welcome") fill(view, viewHeader({ title: "New tab" }), h("div", { class: "view-content" }, welcome()));
  else if (t.type === "thread") renderThread(t.ref, opts);
  else if (t.type === "log") renderLog();
  else if (t.type === "usage") renderUsage();
  else if (t.type === "settings") renderSettings();
  else if (t.type === "tools") renderTools();
  else if (t.type === "graph") renderGraph();
  else fill(view, viewHeader({ title: "New tab" }), h("div", { class: "view-content" }, welcome()));
  renderInspector();
}
function welcome() {
  const action = (label, key, cmd) => h("button", { class: "empty-state-action", onclick: () => runCmd(cmd) }, label, key ? h("span", { class: "kbd", text: key }) : null);
  return h("div", { class: "empty-state" }, h("div", { class: "empty-state-container" },
    h("img", { class: "empty-state-logo", src: "/favicon.svg", alt: "" }),
    h("div", { class: "empty-state-product", text: "Advanced AI Technique Models" }),
    h("div", { class: "empty-state-title", text: "No conversation is open" }),
    h("div", { class: "empty-state-action-list" },
      action("Start a conversation", "Alt+N", "new-chat"),
      action("Build a project", null, "new-project"),
      action("Go to a conversation or project", "Ctrl+O", "switcher"),
      action("Open graph view", "Ctrl+G", "open-graph"),
      S.tabs.length ? action("Close", "Alt+W", "close-tab") : null),
    h("p", { class: "empty-state-note", text: "Every prompt runs on the server: close the page and come back, and the work and its steps are still here. Every model call is logged with the model the API reported." })));
}

// ---------------------------------------------------------------------------- a conversation or project
async function renderThread(tid, opts = {}) {
  const view = $("#view");
  const token = S.renderToken;
  const prev = view._note && view._note.tid === tid ? { top: view._note.scroller.scrollTop, follow: view._note.follow } : null;
  let data;
  try { data = await loadThread(tid, !!opts.reload); } catch (e) {
    fill(view, viewHeader({ title: "Not found" }), h("div", { class: "view-content" }, h("div", { class: "empty-state" },
      h("div", { class: "empty-state-container" }, h("div", { class: "empty-state-title", text: "This conversation no longer exists." })))));
    return;
  }
  if (token !== S.renderToken || currentTab()?.ref !== tid) return;
  const th = data.thread, isProject = th.kind === "project";
  const scroller = h("div", { class: "note-scroll" });
  const inner = h("div", { class: "note-inner" });
  const title = h("div", { class: "inline-title", text: th.title, spellcheck: "false", contenteditable: isProject ? null : "true",
    onblur: async e => { const v = e.target.textContent.trim(); if (v && v !== th.title) { await api(`/api/threads/${tid}`, { method: "PATCH", body: { title: v } }); th.title = v; S.sigs = {}; refreshState(); renderView({ keepScroll: true }); } },
    onkeydown: e => { if (e.key === "Enter") { e.preventDefault(); e.target.blur(); } if (e.key === "Escape") { e.target.textContent = th.title; e.target.blur(); } } });
  inner.append(title, properties(th, data));
  const activeIds = new Set((S.state?.active || []).map(a => a.id));
  const answered = new Set(data.messages.filter(m => m.role !== "user").map(m => m.job_id));
  let n = 0;
  for (const m of data.messages) {
    if (m.role === "user") {
      if (n++) inner.append(h("hr", { class: "exchange-sep" }));
      inner.append(promptCallout(m, n));
      if (activeIds.has(m.job_id) && !answered.has(m.job_id)) { inner.append(h("div", { data: { live: m.job_id } })); track(m.job_id); }
    } else inner.append(answerBlock(m, data));
  }
  if (!data.messages.length) inner.append(h("p", { class: "muted", text: isProject
    ? "Describe what to build or improve in this folder. Claude works inside the container; every build is recorded in AI_PROVENANCE.md."
    : "Ask anything below. Pick a mode to route the prompt through the technique models." }));
  scroller.append(inner);
  // code blocks get a copy button; headings get anchors for the outline
  for (const pre of $$(".md pre", inner)) pre.append(h("button", { class: "copy-code", text: "Copy", onclick: () => { navigator.clipboard.writeText(pre.querySelector("code")?.textContent || pre.textContent); toast("Copied"); } }));
  const jump = h("button", { class: "jump-latest hidden", onclick: () => { note.follow = true; scroller.scrollTo({ top: scroller.scrollHeight, behavior: "smooth" }); } }, icon("arrow-down", "sm"), "Jump to latest");
  const more = iconBtn("more", "More options", e => {
    const r = e.currentTarget.getBoundingClientRect();
    showMenu(r.left - 160, r.bottom + 4, isProject ? [
      { label: "Open AI_PROVENANCE.md", icon: "file-text", run: () => showProvenance(th.project) },
      { label: "Export prompts as Markdown", icon: "download", run: () => exportThread(tid) },
      { label: "Copy folder path", icon: "copy", run: () => { navigator.clipboard.writeText(`workspace/${th.project}`); toast("Copied"); } }] : [
      { label: "Rename…", icon: "pencil", run: () => renameThread(tid) },
      { label: "Export as Markdown", icon: "download", run: () => exportThread(tid) }, "sep",
      { label: "Delete", icon: "trash", warn: true, run: () => deleteThread(tid) }]);
  });
  const actions = [isProject ? iconBtn("file-text", "Open AI_PROVENANCE.md", () => showProvenance(th.project)) : null, more];
  fill(view, viewHeader({ crumb: isProject ? "Projects" : "Conversations", title: th.title, actions }),
       h("div", { class: "view-content" }, scroller, jump), composer(th));
  const note = { tid, scroller, follow: true, jump };
  view._note = note;
  renderLiveBlocks();
  const target = opts.scrollToJob && inner.querySelector(`[data-job="${opts.scrollToJob}"]`);
  if (target) { scroller.scrollTop = target.offsetTop - 16; note.follow = false; }
  else if (opts.keepScroll && prev && !prev.follow) { scroller.scrollTop = prev.top; note.follow = false; }
  else scroller.scrollTop = scroller.scrollHeight;
  let raf = 0;
  // Only the reader's own scrolling (wheel, touch, scrollbar, keys) stops following the newest output; scrolling done
  // by the page itself, such as "Jump to latest" or new steps arriving, never does.
  const userInput = e => {
    note.userAt = Date.now();
    if ((e.type === "wheel" && e.deltaY < 0) || (e.type === "keydown" && ["ArrowUp", "PageUp", "Home"].includes(e.key))) { note.follow = false; updateJump(note); }
  };
  for (const ev of ["wheel", "touchmove", "pointerdown", "keydown"]) scroller.addEventListener(ev, userInput, { passive: true });
  scroller.tabIndex = -1;
  scroller.addEventListener("scroll", () => {
    if (scroller.scrollHeight - scroller.scrollTop - scroller.clientHeight < 48) note.follow = true;
    else if (Date.now() - (note.userAt || 0) < 500) note.follow = false;
    updateJump(note);
    if (!raf) raf = setTimeout(() => { raf = 0; if (S.inspTab === "outline") markOutline(); }, 100);
  });
  updateJump(note);
  const live = data.jobs.find(j => activeIds.has(j.id));
  if (opts.job) S.inspJob = opts.job;
  else if (live) S.inspJob = live.id;
  else if (!data.jobs.some(j => j.id === S.inspJob)) S.inspJob = [...data.jobs].sort((a, b) => b.created - a.created)[0]?.id || null;
  renderInspector();
}
function updateJump(note) {
  const far = note.scroller.scrollHeight - note.scroller.scrollTop - note.scroller.clientHeight;
  note.jump.classList.toggle("hidden", note.follow || far < 300);
}
function properties(th, data) {
  const isProject = th.kind === "project";
  const prompts = data.messages.filter(m => m.role === "user").length;
  const models = new Set(); data.jobs.forEach(j => (j.models_reported || []).forEach(m => models.add(m)));
  const tokens = data.jobs.reduce((a, j) => ({ i: a.i + inTok(j.usage), o: a.o + (j.usage?.output || 0) }), { i: 0, o: 0 });
  const prop = (ic, key, ...value) => h("div", { class: "metadata-property" },
    h("div", { class: "metadata-property-key" }, icon(ic, "sm"), key), h("div", { class: "metadata-property-value" }, value));
  const box = h("div", { class: "metadata-container" + (localStorage.getItem("ai.props") === "closed" ? " is-collapsed" : "") });
  box.append(h("div", { class: "metadata-heading", onclick: () => { box.classList.toggle("is-collapsed"); localStorage.setItem("ai.props", box.classList.contains("is-collapsed") ? "closed" : "open"); } },
    icon("chevron-down", "sm"), "Properties"),
    h("div", { class: "metadata-properties" },
      prop("text", "type", h("span", { class: "pill accent", text: isProject ? "project" : "conversation" })),
      prop("calendar", "created", fmtTime(th.created)),
      isProject ? prop("folder", "folder", h("span", { class: "link", text: `workspace/${th.project}`, onclick: () => showProvenance(th.project), title: "Open AI_PROVENANCE.md" })) : null,
      isProject ? prop("link", "claude session", th.session_id ? [h("span", { text: th.session_id.slice(0, 8) + "…", title: th.session_id }), h("span", { class: "pill", text: "next prompt continues it" })] : h("span", { class: "faint", text: "none yet" })) : null,
      prop("hash", "prompts", String(prompts)),
      prop("sparkles", "models used", models.size ? [...models].map(m => h("span", { class: "pill model", text: m })) : h("span", { class: "faint", text: "none yet" })),
      prop("activity", "tokens", `${fmtTok(tokens.i)} in · ${fmtTok(tokens.o)} out`)));
  return box;
}
function promptCallout(m, n) {
  const meta = m.meta || {};
  return h("div", { class: "callout", data: { callout: "prompt", job: m.job_id || "" } },
    h("div", { class: "callout-title" }, h("span", { class: "callout-icon" }, icon("user")), `You`,
      h("span", { class: "meta" },
        h("span", { class: "pill", text: S.meta?.modes?.[meta.mode] || meta.mode || "chat" }),
        meta.model ? h("span", { class: "pill", text: `${meta.model}${meta.effort ? " · " + meta.effort : ""}` }) : null,
        meta.preset && !["check", "local", "build"].includes(meta.mode) ? h("span", { class: "pill", text: meta.preset }) : null,
        meta.resume ? h("span", { class: "pill", title: meta.resume, text: "continues " + meta.resume.slice(0, 8) }) : null,
        (meta.files || []).map(f => h("span", { class: "pill" }, icon("paperclip", "xs"), f)),
        h("span", { text: fmtTime(m.created) }))),
    h("div", { class: "callout-content prompt-text", text: m.content }));
}
function answerBlock(m, data) {
  const meta = m.meta || {}, u = meta.usage || {};
  const reported = Object.keys(u.by_model || {});
  const st = meta.status || "done";
  const job = data.jobs.find(j => j.id === m.job_id);
  const resumable = job?.kind === "build" && (job.session_id || data.thread.session_id) && st !== "done";
  return h("div", { class: "answer", data: { job: m.job_id || "" } },
    h("div", { class: "answer-head" },
      h("span", { class: "who" }, icon("sparkles", "sm"), "Claude"),
      reported.length ? reported.map(r => h("span", { class: "pill model", title: "Model reported by the API", text: r })) : h("span", { class: "pill", text: "no model call" }),
      h("span", { class: "pill " + (st === "done" ? "ok" : ["cancelled", "interrupted"].includes(st) ? "warn" : "err"), text: st }),
      u.output != null ? h("span", { class: "pill", title: "fresh input + cache read + cache write · output", text: `${fmtTok(inTok(u))} in · ${fmtTok(u.output)} out` }) : null,
      meta.seconds != null ? h("span", { class: "pill", text: fmtDur(meta.seconds) }) : null,
      meta.confidence != null ? h("span", { class: "pill", text: `confidence ${meta.confidence}` }) : null,
      resumable ? h("button", { class: "pill accent", onclick: () => resumeJob(m.job_id) }, icon("play", "xs"), "Resume build") : null,
      h("span", { class: "answer-actions" },
        iconBtn("copy", "Copy answer", () => { navigator.clipboard.writeText(m.content); toast("Copied"); }),
        iconBtn("list-checks", "Show steps", () => { S.inspJob = m.job_id; setInspTab("steps"); }))),
    h("div", { class: "md", html: m.html }));
}
function renderLiveBlocks() {
  const els = $$("[data-live]");
  if (!els.length) return;
  for (const el of els) {
    const t = S.jobs.get(el.dataset.live); if (!t) continue;
    const a = S.state?.active.find(x => x.id === t.id);
    const queued = t.status === "queued";
    const recent = t.steps.filter(s => s.state !== "text").slice(-5);
    fill(el, h("div", { class: "callout", data: { callout: "info", job: t.id } },
      h("div", { class: "callout-title" },
        queued ? h("span", { class: "callout-icon" }, icon("clock")) : h("span", { class: "spinner" }),
        queued ? "Waiting for a free slot" : "Working",
        h("span", { class: "live-meta" },
          h("span", { text: `${t.steps.length} steps` }),
          h("span", { text: `${fmtTok(inTok(t.tokens))} in · ${fmtTok(t.tokens.output)} out` }),
          h("span", { data: { since: a?.started || "" }, text: a?.started ? fmtDur(Date.now() / 1000 - a.started) : "" })),
        h("span", { class: "actions" },
          [...t.models].map(m => h("span", { class: "pill model", text: m })),
          h("button", { class: "mod", style: "height:24px;padding:0 10px;font-size:12px", onclick: () => cancelJob(t.id) }, icon("stop", "xs"), "Stop"))),
      h("div", { class: "callout-content" },
        t.todos.length ? h("ul", { class: "task-list" }, t.todos.map(td => h("li", { class: td.status }, h("span", { class: "task-check" }),
          h("span", { class: "task-text", text: td.status === "in_progress" ? (td.activeForm || td.content) : td.content })))) : null,
        h("ul", { class: "live-steps" }, recent.map(s => h("li", {},
          h("span", { class: "mark " + s.state, text: s.state === "run" ? "…" : s.state === "ok" ? "✓" : s.state === "err" ? "✗" : "·" }),
          h("span", { text: s.label + (s.detail ? ` · ${s.detail}` : "") })))),
        t.lastText ? h("div", { class: "live-text", text: t.lastText }) : null,
        activityView(t, a))));
  }
  // follow the newest output only while the reader is at the bottom
  const note = $("#view")._note;
  if (note?.follow) note.scroller.scrollTop = note.scroller.scrollHeight;
  if (note) updateJump(note);
}

// What a running build is doing on the machine, so "is it stuck?" answers itself: its busy processes (tests,
// evaluations, compiles it started), the cores and memory they use, and whether Claude itself is idle.
function activityView(t, a, compact = false) {
  const act = a?.activity;
  if (!act) return null;
  const idle = t.lastAt ? Date.now() / 1000 - t.lastAt : 0;
  const waiting = act.claude_cpu != null && act.claude_cpu < 3;
  const stalled = !act.busy_count && waiting && idle > 600;
  const head = act.busy_count
    ? `${act.busy_count} process${act.busy_count === 1 ? "" : "es"} busy · ${act.cores} core${act.cores === 1 ? "" : "s"} · ${fmtBytes(act.rss)}${waiting ? " · Claude is waiting for them" : ""}`
    : stalled ? `No new step for ${fmtDur(idle)} and nothing is busy: this build may be stalled. If it stays like this, stop it and resume it later.`
    : `Nothing busy on the machine right now; Claude is ${waiting ? "waiting for the model or a command" : "working"}.`;
  return h("div", { class: "activity" + (stalled ? " is-warning" : "") + (compact ? " compact" : ""), title: "Processes this build started, sampled every 2 seconds" },
    h("div", { class: "activity-head" }, icon(stalled ? "clock" : "cpu", "sm"), h("span", { text: head })),
    act.busy.map(p => h("div", { class: "activity-proc", title: `pid ${p.pid}` },
      h("span", { class: "proc-label", text: p.label }),
      h("span", { class: "proc-meta", text: `${Math.round(p.cpu)}% CPU · ${fmtDur(p.secs)} · ${fmtBytes(p.rss)}` }))),
    act.busy_count > act.busy.length ? h("div", { class: "activity-proc" }, h("span", { class: "proc-meta", text: `and ${act.busy_count - act.busy.length} more` })) : null);
}

// ---------------------------------------------------------------------------- composer
function toggle(on, onchange, label) {
  const b = h("button", { class: "toggle" + (on ? " is-on" : ""), role: "switch", "aria-checked": String(on), "aria-label": label || "toggle" });
  b.onclick = e => { e.preventDefault(); on = !on; b.classList.toggle("is-on", on); b.setAttribute("aria-checked", String(on)); onchange(on); };
  return b;
}
function composer(th) {
  const isProject = th.kind === "project";
  const prefs = LS("ai.composer", {});
  const sel = (name, options, value, title) => h("select", { class: "dropdown", name, title, "aria-label": name },
    options.map(o => h("option", { value: o.value ?? o, selected: (o.value ?? o) === value, text: o.label ?? o })));
  const mode = isProject ? null : sel("mode", Object.keys(MODE_HELP).map(k => ({ value: k, label: S.meta?.modes?.[k] || k })), prefs.mode || "chat", "Mode");
  const model = sel("model", (S.meta?.models || []).map(m => ({ value: m.name, label: m.name === m.model ? m.name : `${m.name} (${m.model})` })), prefs.model || S.settings.default_model, "Model");
  const effort = sel("effort", S.meta?.efforts || ["low", "medium", "high"], prefs.effort || S.settings.default_effort, "Effort");
  const preset = sel("preset", ["economy", "balanced", "thorough"], prefs.preset || S.settings.default_preset, "Preset");
  const hint = h("div", { class: "composer-hint" });
  const updateHint = () => { hint.textContent = (isProject ? "Builds run Claude Code's build-project skill in this folder, using every CPU core for tests and evaluations." : MODE_HELP[mode.value] || "") + "  ·  Ctrl+Enter to send"; };
  const ta = h("textarea", { placeholder: isProject ? "What should Claude build or improve in this project?" : "Ask anything…", "aria-label": "Prompt", rows: "2" });
  const grow = () => { ta.style.height = "auto"; ta.style.height = Math.min(ta.scrollHeight, innerHeight * 0.4) + "px"; };
  ta.addEventListener("input", () => { S.drafts.set(th.id, ta.value); grow(); });
  ta.value = S.drafts.get(th.id) || "";
  setTimeout(grow, 0);
  const files = S.pending.get(th.id) || [];
  const fileRow = h("div", { class: "composer-files" });
  const drawFiles = () => fill(fileRow, files.map((f, i) => h("span", { class: "pill" }, icon("paperclip", "xs"), f.name,
    h("button", { class: "clickable-icon", style: "padding:0", "aria-label": "Remove", onclick: () => { files.splice(i, 1); drawFiles(); } }, icon("x", "xs")))));
  drawFiles();
  const picker = h("input", { type: "file", multiple: true, class: "hidden", onchange: async e => {
    const fd = new FormData(); for (const f of e.target.files) fd.append("files", f);
    try { const up = await api("/api/upload", { method: "POST", body: fd }); files.push(...up); S.pending.set(th.id, files); drawFiles(); } catch (err) { toast("Upload failed: " + err.message); }
    e.target.value = "";
  } });
  let fresh = !th.session_id;
  const send = h("button", { class: "mod cta", title: "Ctrl+Enter" }, isProject ? "Build" : "Send");
  const go = async () => {
    const prompt = ta.value.trim(); if (!prompt) return;
    const p = { mode: mode?.value, model: model.value, effort: effort.value, preset: preset.value };
    localStorage.setItem("ai.composer", JSON.stringify(isProject ? { ...prefs, model: p.model, effort: p.effort } : p));
    send.disabled = true;
    try {
      const job = await api("/api/jobs", { method: "POST", body: {
        thread_id: th.id, mode: isProject ? "build" : p.mode, project: th.project, prompt, model: p.model, effort: p.effort, preset: p.preset,
        files: files.map(f => f.path), options: isProject ? { fresh } : (p.mode === "local" ? { max_new_tokens: 60 } : {}) } });
      ta.value = ""; S.drafts.delete(th.id); files.length = 0; S.pending.delete(th.id);
      S.inspJob = job.id; track(job.id);
      await refreshState(); await loadThread(th.id, true); renderView();
    } catch (e) { toast(e.message); }
    send.disabled = false;
  };
  send.onclick = go;
  ta.addEventListener("keydown", e => { if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) { e.preventDefault(); go(); } });
  mode?.addEventListener("change", updateHint);
  updateHint();
  return h("div", { class: "composer" },
    h("div", { class: "composer-card" }, ta, fileRow,
      h("div", { class: "composer-bar" },
        isProject ? h("span", { class: "pill" }, icon("folder", "xs"), `workspace/${th.project}`) : mode,
        model, effort, isProject ? null : preset,
        isProject ? h("label", { class: "toggle-label", title: "Start a new Claude session instead of continuing this project's last one" },
          toggle(fresh, v => { fresh = v; }, "Fresh session"), "Fresh session") : null,
        h("span", { class: "grow" }),
        iconBtn("paperclip", "Attach files", () => picker.click()), picker, send)),
    hint);
}

// ============================================================================ right sidebar: steps, outline, properties
function setInspTab(tab) {
  S.inspTab = tab; localStorage.setItem("ai.insp", tab);
  $("#app").classList.remove("no-insp");
  renderInspector();
}
function renderInspector() {
  $$(".insp-tab").forEach(b => b.classList.toggle("is-active", b.dataset.insp === S.inspTab));
  const body = $("#insp-body");
  const key = S.inspTab + ":" + (S.inspTab === "outline" ? currentTab()?.key : S.inspJob);
  const same = body._key === key;
  const keep = { top: body.scrollTop, bottom: body.scrollHeight - body.scrollTop - body.clientHeight < 30 };
  body._key = key; body._stale = false;
  if (S.inspTab === "outline") { fill(body, outlineView()); markOutline(); if (same) body.scrollTop = keep.top; return; }
  const jid = S.inspJob;
  if (!jid) {
    fill(body, h("div", { class: "pane-empty", text: S.inspTab === "steps"
      ? "The steps of the selected prompt appear here, live: each pipeline stage, every model call with the model that answered, tool use and tokens."
      : "Properties of the selected prompt appear here." }));
    return;
  }
  const t = S.jobs.get(jid);
  if (!t || !t.loaded) loadJob(jid);
  if (!t) { fill(body, h("div", { class: "pane-empty", text: "Loading…" })); return; }
  if (S.inspTab === "props") fill(body, propsView(t));
  else fill(body, stepsView(t, jid));
  if (S.inspTab === "steps" && (!same ? !t.ended : keep.bottom)) body.scrollTop = body.scrollHeight;
  else body.scrollTop = same ? keep.top : 0;
}
function stepsView(t, jid) {
  const done = t.steps.filter(s => s.state === "ok").length, total = t.steps.filter(s => ["ok", "run", "err"].includes(s.state)).length;
  return [
    h("div", { class: "pane-title" }, "Progress", h("span", { class: "grow" }), h("span", { class: "pill " + (t.status === "done" ? "ok" : t.status === "failed" ? "err" : FINISHED.includes(t.status) ? "warn" : "accent"), text: t.status })),
    t.todos.length ? [h("div", { class: "pane-title", text: "Task list" }),
      h("ul", { class: "task-list", style: "font-size:13px" }, t.todos.map(td => h("li", { class: td.status }, h("span", { class: "task-check" }), h("span", { class: "task-text", text: td.content }))))] : null,
    !t.ended ? activityView(t, S.state?.active.find(x => x.id === jid), true) : null,
    h("div", { class: "pane-title" }, "Steps", h("span", { class: "grow" }), h("span", { text: `${done}/${total} done` })),
    h("ul", { class: "steps" }, t.steps.slice(-400).map(s => h("li", { class: "step " + s.state, style: `--depth:${s.depth || 0}` },
      h("span", { class: "s-ic" }),
      h("div", {}, h("div", { class: "s-main", text: s.label }), s.detail ? h("div", { class: "s-meta", text: s.detail }) : null, s.meta ? h("div", { class: "s-meta", text: s.meta }) : null)))),
    h("div", { class: "pane-title", text: "Tokens" }),
    h("div", { class: "meter" }, "fresh input", h("span", { text: fmtInt(t.tokens.input) }), "cache read", h("span", { text: fmtInt(t.tokens.cache_read) }),
      "cache write", h("span", { text: fmtInt(t.tokens.cache_write) }), "output", h("span", { text: fmtInt(t.tokens.output) })),
    h("div", { class: "pane-title", text: "Models reported by the API" }),
    h("div", { style: "display:flex;gap:4px;flex-wrap:wrap;padding:0 2px" }, t.models.size ? [...t.models].map(m => h("span", { class: "pill model", text: m })) : h("span", { class: "faint", text: "none yet" })),
    !t.ended ? h("p", {}, h("button", { class: "mod", onclick: () => cancelJob(jid) }, icon("stop", "sm"), "Stop")) : null];
}
async function loadJob(jid) {
  const t = tracker(jid);
  if (t.loading) return;
  t.loading = true;
  try {
    const j = await api(`/api/jobs/${jid}`);
    t.job = j; t.loaded = true;
    for (const ev of j.events) applyEvent(t, ev);
    if (!FINISHED.includes(j.status)) track(jid); else t.ended = true;
  } catch (_) { /* gone */ }
  t.loading = false;
  renderInspector();
}
function propsView(t) {
  const j = t.job || {}, u = j.usage || {};
  const rows = [["job", j.id], ["status", j.status || t.status], ["mode", S.meta?.modes?.[j.mode] || j.mode], ["model requested", j.model], ["effort", j.effort], ["preset", j.preset],
    ["models reported", (j.models_reported || [...t.models]).join(", ")], ["project", j.project], ["claude session", j.session_id || t.session],
    ["created", fmtTime(j.created)], ["duration", j.started ? fmtDur((j.finished || Date.now() / 1000) - j.started) : ""],
    ["tokens in", fmtInt(inTok(u))], ["tokens out", fmtInt(u.output)]];
  const byModel = Object.entries(u.by_model || {});
  return [h("div", { class: "pane-title", text: "Properties" }),
    h("div", { class: "kv" }, rows.filter(r => r[1]).map(([k, v]) => [h("span", { class: "k", text: k }), h("span", { class: "v", text: String(v) })])),
    byModel.length ? [h("div", { class: "pane-title", text: "By model" }),
      h("table", { class: "mini" }, h("tr", {}, h("th", { text: "model" }), h("th", { class: "num", text: "in" }), h("th", { class: "num", text: "out" })),
        byModel.map(([m, x]) => h("tr", {}, h("td", { text: m }), h("td", { class: "num", text: fmtTok(inTok(x)) }), h("td", { class: "num", text: fmtTok(x.output) }))))] : null,
    j.kind === "build" && j.status !== "done" && j.session_id && FINISHED.includes(j.status) ? h("p", {}, h("button", { class: "mod", onclick: () => resumeJob(j.id) }, icon("play", "sm"), "Resume this build")) : null];
}
let outlineItems = [];
function outlineView() {
  const note = $("#view")._note;
  outlineItems = [];
  if (!note) return h("div", { class: "pane-empty", text: "Open a conversation to see its outline: every prompt, and the headings of each answer." });
  let n = 0;
  for (const el of $$('.callout[data-callout="prompt"], .answer .md h1, .answer .md h2, .answer .md h3', note.scroller)) {
    if (el.classList.contains("callout")) { n++; outlineItems.push({ el, depth: 0, prompt: true, label: `${n}. ${firstLine($(".prompt-text", el)?.textContent, 80)}` }); }
    else outlineItems.push({ el, depth: Number(el.tagName[1]), label: el.textContent });
  }
  if (!outlineItems.length) return h("div", { class: "pane-empty", text: "Nothing here yet." });
  return [h("div", { class: "pane-title", text: "Outline" }), outlineItems.map(it => {
    it.btn = h("button", { class: "outline-item" + (it.prompt ? " is-prompt" : ""), style: `--depth:${it.depth}`, title: it.label, text: it.label,
                           onclick: () => { note.follow = false; note.scroller.scrollTo({ top: it.el.offsetTop - 12, behavior: "smooth" }); } });
    return it.btn;
  })];
}
function markOutline() {
  const note = $("#view")._note; if (!note || !outlineItems.length) return;
  const y = note.scroller.scrollTop + 60;
  let cur = null;
  for (const it of outlineItems) if (it.el.offsetTop <= y) cur = it;
  for (const it of outlineItems) it.btn?.classList.toggle("is-current", it === cur);
}
async function cancelJob(jid) { try { await api(`/api/jobs/${jid}/cancel`, { method: "POST" }); toast("Stopping…"); } catch (e) { toast(e.message); } }
async function resumeJob(jid) {
  try { const job = await api(`/api/jobs/${jid}/resume`, { method: "POST", body: {} }); S.inspJob = job.id; track(job.id); await refreshState(); await loadThread(job.thread_id, true); renderView(); toast("Resuming the saved Claude session"); }
  catch (e) { toast(e.message); }
}
async function showProvenance(project) {
  const p = await api(`/api/projects/${encodeURIComponent(project)}/provenance`);
  const view = $("#view"); view._note = null;
  fill(view, page(viewHeader({ crumb: project, title: "AI_PROVENANCE.md", actions: [iconBtn("x", "Back to the project", () => renderView())] }),
    h("div", { class: "md", style: "font-size:15px", html: p.html })));
}
async function renameThread(tid) {
  const t = threadById(tid); if (!t) return;
  const v = await askText("New name", t.title);
  if (!v || v === t.title) return;
  await api(`/api/threads/${tid}`, { method: "PATCH", body: { title: v } });
  await refreshState(); S.sigs = {}; renderTabs(); renderSidebar();
  if (currentTab()?.ref === tid) renderView({ keepScroll: true });
}
async function deleteThread(tid) {
  const t = threadById(tid); if (!t) return;
  if (!confirm(`Delete "${t.title}"? Its prompts stay in the prompt log and its builds stay in AI_PROVENANCE.md.`)) return;
  await api(`/api/threads/${tid}`, { method: "DELETE" });
  S.threads.delete(tid);
  closeTab(`thread:${tid}`);
  await refreshState(); toast("Deleted");
}
async function exportThread(tid) {
  const d = await loadThread(tid, true);
  const lines = [`# ${d.thread.title}`, ""];
  for (const m of d.messages) {
    const when = new Date(m.created * 1000).toLocaleString();
    if (m.role === "user") lines.push(`## You · ${when}`, "", m.content, "");
    else { const models = Object.keys(m.meta?.usage?.by_model || {}).join(", "); lines.push(`## Claude${models ? ` (${models})` : ""} · ${when}`, "", m.content, ""); }
  }
  download(`${d.thread.title.replace(/[^\w.-]+/g, "-").replace(/^-|-$/g, "") || "conversation"}.md`, lines.join("\n"));
}

// ============================================================================ pages
async function renderLog() {
  const token = S.renderToken;
  const rows = await api("/api/jobs?limit=500");
  if (token !== S.renderToken) return;
  const filter = h("input", { class: "text", type: "search", placeholder: "Filter by prompt, model, status…", style: "min-width:300px" });
  const tbody = h("tbody");
  const draw = () => {
    const q = filter.value.toLowerCase();
    fill(tbody, rows.filter(j => !q || [j.prompt, j.model, (j.models_reported || []).join(" "), j.status, j.mode, j.project].join(" ").toLowerCase().includes(q)).map(j => {
      const u = j.usage || {};
      return h("tr", { class: "click", onclick: () => openJobInThread(j) },
        h("td", { text: fmtTime(j.created) }), h("td", { text: S.meta?.modes?.[j.mode] || j.mode }), h("td", { text: firstLine(j.prompt, 110) }),
        h("td", { text: `${j.model || ""}${j.effort ? " · " + j.effort : ""}` }), h("td", {}, (j.models_reported || []).map(m => h("span", { class: "pill model", text: m }))),
        h("td", {}, h("span", { class: "pill " + (j.status === "done" ? "ok" : j.status === "failed" ? "err" : FINISHED.includes(j.status) ? "warn" : "accent"), text: j.status })),
        h("td", { class: "num", text: fmtTok(inTok(u)) }), h("td", { class: "num", text: fmtTok(u.output) }),
        h("td", { class: "num", text: j.started ? fmtDur((j.finished || Date.now() / 1000) - j.started) : "" }));
    }));
  };
  filter.oninput = draw; draw();
  fill($("#view"), page(viewHeader({ title: "Prompt log" }),
    h("h1", { text: "Prompt log" }),
    h("p", { class: "sub", text: "Every prompt sent from this page: what was asked, the model requested and the models the API reported, tokens, time and outcome. Also written to workspace/.ai/prompt-log.md; builds add AI_PROVENANCE.md to their project and keep their full Claude transcript in workspace/.ai/runs." }),
    h("div", { class: "toolbar" }, filter, h("span", { class: "grow" }),
      h("a", { class: "mod", href: "/api/log/export?format=md", download: "" }, icon("download", "sm"), "Markdown"),
      h("a", { class: "mod", href: "/api/log/export?format=csv", download: "" }, icon("download", "sm"), "CSV"),
      h("a", { class: "mod", href: "/api/log/export?format=jsonl", download: "" }, icon("download", "sm"), "JSONL")),
    h("table", { class: "grid" }, h("thead", {}, h("tr", {}, ["When", "Mode", "Prompt", "Requested", "Reported by the API", "Status", "In", "Out", "Time"].map(x => h("th", { class: ["In", "Out", "Time"].includes(x) ? "num" : "", text: x })))), tbody)));
}
async function renderUsage() {
  const token = S.renderToken;
  const u = await api("/api/usage");
  if (token !== S.renderToken) return;
  const models = Object.entries(u.by_model || {});
  const days = Object.entries(u.by_day || {}).slice(0, 30);
  const pairs = Object.entries(u.requested_vs_reported || {});
  fill($("#view"), page(viewHeader({ title: "Usage" }),
    h("h1", { text: "Usage and model verification" }),
    h("p", { class: "sub", text: "Tokens as Claude Code reports them for your plan. Cache reads are context re-read on every turn: long builds are dominated by them, which is why builds compact their context earlier and avoid polling loops." }),
    h("div", { class: "cards" },
      h("div", { class: "card" }, h("h3", { text: "Requested → reported model" }),
        pairs.length ? h("table", { class: "grid" }, h("tr", {}, h("th", { text: "requested" }), h("th", { text: "reported by the API" }), h("th", { class: "num", text: "jobs" })),
          pairs.flatMap(([req, reps]) => Object.entries(reps).map(([rep, n]) => h("tr", {}, h("td", { text: req }), h("td", {}, h("span", { class: "pill model", text: rep })), h("td", { class: "num", text: n })))))
          : h("p", { class: "faint", text: "No model calls yet." }),
        h("p", { class: "faint", style: "margin:10px 0 0", text: "Light stages in the balanced preset run on the light model on purpose. Claude Code itself uses Haiku to read web pages it fetches." })),
      h("div", { class: "card" }, h("h3", { text: "How tokens are saved" }), h("ul", {},
        h("li", { text: "Balanced preset: routing, grading, reranking and judging on the light model at low effort." }),
        h("li", { text: "Engineering solver: one draft, re-drafted only when the deterministic checks fail." }),
        h("li", { text: "Builds continue the project's Claude session instead of rediscovering the project." }),
        h("li", { text: `Builds compact their context past ${S.settings.build_autocompact} tokens and are told not to poll or print whole logs.` })))),
    h("h3", { text: "By model" }),
    h("table", { class: "grid" }, h("tr", {}, ["model", "calls", "fresh input", "cache read", "cache write", "output"].map((x, i) => h("th", { class: i ? "num" : "", text: x }))),
      models.map(([m, x]) => h("tr", {}, h("td", {}, h("span", { class: "pill model", text: m })), ["calls", "input", "cache_read", "cache_write", "output"].map(k => h("td", { class: "num", text: fmtInt(x[k]) }))))),
    h("h3", { text: "By day" }),
    h("table", { class: "grid" }, h("tr", {}, ["day", "jobs", "fresh input", "cache read", "cache write", "output"].map((x, i) => h("th", { class: i ? "num" : "", text: x }))),
      days.map(([d, x]) => h("tr", {}, h("td", { text: d }), ["jobs", "input", "cache_read", "cache_write", "output"].map(k => h("td", { class: "num", text: fmtInt(x[k]) })))))));
}

// ---------------------------------------------------------------------------- settings (Obsidian's settings layout)
let settingsTimer = null;
function saveSetting(k, v) {
  S.settings = { ...S.settings, [k]: v };
  clearTimeout(settingsTimer);
  settingsTimer = setTimeout(async () => {
    try { S.settings = await api("/api/settings", { method: "POST", body: { [k]: v } }); toast("Saved"); refreshState(); } catch (e) { toast(e.message); }
  }, 350);
}
function settingItem(name, desc, ...control) {
  return h("div", { class: "setting-item" }, h("div", { class: "setting-item-info" }, h("div", { class: "setting-item-name", text: name }),
    desc ? h("div", { class: "setting-item-description" }, desc) : null), h("div", { class: "setting-item-control" }, control));
}
const heading = name => h("div", { class: "setting-item heading" }, h("div", { class: "setting-item-info" }, h("div", { class: "setting-item-name", text: name })));
const numInput = (k, min, max) => h("input", { class: "text", type: "number", min, max, value: S.settings[k], onchange: e => saveSetting(k, Number(e.target.value)) });
const pickInput = (k, options) => h("select", { class: "dropdown", onchange: e => saveSetting(k, e.target.value) }, options.map(o => h("option", { value: o, selected: o === S.settings[k], text: o })));
function renderSettings() {
  const tabs = [["performance", "Performance", "cpu"], ["models", "Models", "sparkles"], ["appearance", "Appearance", "moon"], ["account", "Account and about", "user"]];
  if (!tabs.some(t => t[0] === S.settingsTab)) S.settingsTab = "performance";
  const content = h("div", { class: "settings-content" });
  const nav = h("div", { class: "vertical-tabs" }, h("div", { class: "vertical-tab-group-title", text: "Options" }),
    tabs.map(([id, label, ic]) => h("button", { class: "vertical-tab-nav-item" + (id === S.settingsTab ? " is-active" : ""),
      onclick: () => { S.settingsTab = id; localStorage.setItem("ai.settingsTab", id); renderSettings(); } }, icon(ic, "sm"), label)));
  fill($("#view"), viewHeader({ title: "Settings" }), h("div", { class: "view-content" }, h("div", { class: "settings" }, nav, content)));
  const inner = h("div", { class: "settings-content-inner" });
  content.append(inner);
  const env = S.meta?.environment || {};
  if (S.settingsTab === "performance") {
    const res = h("div", { style: "width:280px" });
    const drawRes = async () => {
      if (!res.isConnected && res._started) return false;
      res._started = true;
      try {
        const r = await api("/api/resources"), memTotal = r.mem_limit || r.mem_total;
        fill(res, h("div", { class: "kv", style: "grid-template-columns:90px 1fr" },
          h("span", { class: "k", text: "CPU" }), h("div", {}, h("div", { class: "bar-meter" }, h("div", { style: `width:${Math.min(100, r.cpu_percent)}%` })),
            h("span", { class: "faint", text: `${r.cpu_percent}% of ${r.cpu_limit || r.cpus} cores${r.load ? ` · load ${r.load[0]}` : ""}` })),
          h("span", { class: "k", text: "Memory" }), h("div", {}, h("div", { class: "bar-meter" }, h("div", { style: `width:${Math.min(100, 100 * r.mem_used / memTotal)}%` })),
            h("span", { class: "faint", text: `${fmtBytes(r.mem_used)} of ${fmtBytes(memTotal)}` })),
          h("span", { class: "k", text: "Claude" }), h("span", { text: `${r.claude_processes} process${r.claude_processes === 1 ? "" : "es"} · ${fmtBytes(r.claude_rss)}` }),
          h("span", { class: "k", text: "Disk free" }), h("span", { text: fmtBytes(r.disk_free) })));
        res._r = r;
      } catch (_) { /* retry next tick */ }
      return true;
    };
    drawRes().then(() => { cpuName.textContent = res._r?.cpu_model ? `${res._r.cpu_model}, ${res._r.cpus} logical cores, all available to the container.` : ""; });
    const timer = setInterval(async () => { if (!(await drawRes())) clearInterval(timer); }, 2500);
    const cpuName = h("span");
    const cores = S.state?.resources?.cpus || 1;
    inner.append(h("h2", { text: "Performance" }),
      settingItem("Resources in the container", cpuName, res),
      settingItem("Prompts that run at the same time", "Conversations and projects run side by side; one build per project folder.", numInput("max_jobs", 1, 16)),
      settingItem("Parallel model calls per prompt", "Stages that can run side by side (for example the verification checks) use this many Claude processes.", numInput("call_concurrency", 1, 16)),
      settingItem("CPU cores for builds", `Builds are told to run tests, evaluations and compiles in parallel on this many cores (pytest -n, multiprocessing, make -j). 0 uses all ${cores}.`, numInput("build_cpus", 0, cores)),
      heading("Give Docker more power"),
      h("div", { class: "setting-item wide" }, h("div", { class: "setting-item-info" },
        h("div", { class: "setting-item-description" },
          "Docker already gets every CPU core. On a laptop, Windows' ", h("b", { text: "power mode" }), " decides how fast they may run: in ", h("i", { text: "Best power efficiency" }),
          " everything in the container is throttled. On your computer, run ", h("code", { text: ".\\Start-AI.cmd -PowerMode BestPerformance" }),
          " (it asks first, and only changes the plugged-in mode), or pick Best performance in Settings › System › Power & battery.")),
        h("div", { class: "setting-item-description", style: "margin-top:8px" },
          "Docker Desktop's WSL 2 VM gets half the RAM by default. To raise it: ", h("code", { text: ".\\Start-AI.cmd -MemoryGB 12" }),
          " (writes %UserProfile%\\.wslconfig after asking, with a backup, and restarts Docker).")));
  } else if (S.settingsTab === "models") {
    inner.append(h("h2", { text: "Models" }),
      settingItem("Default model", "Used when a prompt does not pick one. Every answer shows the model the API actually reported.", pickInput("default_model", (S.meta?.models || []).map(m => m.name))),
      settingItem("Default effort", "How hard Claude thinks. Higher effort uses more tokens.", pickInput("default_effort", S.meta?.efforts || [])),
      settingItem("Default preset", S.meta?.presets?.[S.settings.default_preset] || "economy, balanced or thorough", pickInput("default_preset", ["economy", "balanced", "thorough"])),
      settingItem("Light model", "Runs the quick stages (routing, grading, reranking) in the balanced preset.", pickInput("light_model", ["haiku", "sonnet", "claude-haiku-5-5", "claude-sonnet-5-5"])),
      settingItem("Build context compaction", "Builds summarize their context past this size (100k–1M, or auto). Smaller means fewer tokens re-read every turn.",
        h("input", { class: "text", value: S.settings.build_autocompact, style: "width:100px", onchange: e => saveSetting("build_autocompact", e.target.value) })),
      settingItem("Chat history sent with a prompt", "Earlier messages of a conversation sent along with a new prompt.", numInput("chat_history_turns", 1, 40)));
  } else if (S.settingsTab === "appearance") {
    inner.append(h("h2", { text: "Appearance" }),
      settingItem("Dark mode", "Obsidian's default dark theme, or its light theme.", toggle(S.settings.theme !== "light", on => { saveSetting("theme", on ? "dark" : "light"); S.settings.theme = on ? "dark" : "light"; applyTheme(); }, "Dark mode")),
      settingItem("Sort the file tree", "Conversations and projects by last change, or by name.", h("select", { class: "dropdown", onchange: e => { S.sort = e.target.value; localStorage.setItem("ai.sort", S.sort); renderSidebar(); } },
        h("option", { value: "modified", selected: S.sort === "modified", text: "Modified time (new to old)" }), h("option", { value: "name", selected: S.sort === "name", text: "Name (A to Z)" }))));
  } else {
    const plan = S.state?.plan || {};
    inner.append(h("h2", { text: "Account and about" }),
      settingItem("Claude sign-in", plan.message || "", h("button", { class: "mod", onclick: () => runCmd("refresh-signin") }, icon("rotate", "sm"), "Check again")),
      settingItem("Claude Code", "Runs every model call on your Claude plan; never the API.", h("span", { class: "pill", text: env.claude_code || "?" })),
      settingItem("Technique models", "The private Advanced-AI-Technique-Models package, built into this local image.", h("span", { class: "pill", text: env.models_package || "?" })),
      settingItem("Keyboard shortcuts", h("span", {}, "Command palette ", h("span", { class: "kbd", text: "Ctrl+P" }), " · quick switcher ", h("span", { class: "kbd", text: "Ctrl+O" }),
        " · search ", h("span", { class: "kbd", text: "Ctrl+Shift+F" }), " · graph ", h("span", { class: "kbd", text: "Ctrl+G" }), " · new conversation ", h("span", { class: "kbd", text: "Alt+N" }),
        " · close tab ", h("span", { class: "kbd", text: "Alt+W" }), " · back / forward ", h("span", { class: "kbd", text: "Alt+← / →" }))));
  }
}
function renderTools() {
  const task = h("input", { class: "text", style: "width:100%", placeholder: "Task (optional)" });
  const ans = h("textarea", { class: "text", style: "width:100%;min-height:160px;font-family:var(--font-mono)", placeholder: "Paste a worked answer, including the final answer" });
  const lmPrompt = h("input", { class: "text", style: "width:100%", value: "The pump casing" });
  const sliders = { temperature: 0.8, top_k: 50, top_p: 0.9, max_new_tokens: 40, seed: 0 };
  const slider = (k, min, max, step) => { const out = h("span", { class: "num", style: "width:44px", text: String(sliders[k]) });
    return settingItem(k.replace(/_/g, " "), null, h("input", { type: "range", min, max, step, value: sliders[k], style: "accent-color:var(--accent)", oninput: e => { sliders[k] = Number(e.target.value); out.textContent = e.target.value; } }), out); };
  const submit = async (mode, prompt, options) => {
    if (!prompt.trim()) return toast("Nothing to run");
    const job = await api("/api/jobs", { method: "POST", body: { mode, prompt, options } });
    track(job.id); S.inspJob = job.id; await refreshState(); openTab("thread", job.thread_id);
  };
  fill($("#view"), page(viewHeader({ title: "Tools" }),
    h("h1", { text: "Tools" }), h("p", { class: "sub", text: "Both run instantly and offline, with no model call. Results open as a conversation, so they are logged too." }),
    h("div", { class: "cards" },
      h("div", { class: "card" }, h("h3", { text: "Check an answer" }), task, h("div", { style: "height:8px" }), ans,
        h("p", { style: "margin:10px 0 0" }, h("button", { class: "mod cta", onclick: () => submit("check", ans.value, { task: task.value }) }, "Check"))),
      h("div", { class: "card" }, h("h3", { text: "Local language model" }), lmPrompt,
        slider("temperature", 0, 2, 0.05), slider("top_k", 0, 200, 1), slider("top_p", 0.05, 1, 0.05), slider("max_new_tokens", 1, 200, 1), slider("seed", 0, 99, 1),
        h("p", { style: "margin:10px 0 0" }, h("button", { class: "mod cta", onclick: () => submit("local", lmPrompt.value, sliders) }, "Generate"))))));
}

// ---------------------------------------------------------------------------- graph view
const graphOpts = { models: true, modes: false, orphans: true, center: 0.35, repel: 9, link: 110 };
async function renderGraph() {
  const token = S.renderToken;
  const wrap = h("div", { class: "graph-view" }), canvas = h("canvas");
  const legend = h("div", { class: "graph-legend" },
    h("span", {}, h("i", { style: "background:var(--text-muted)" }), "conversation"), h("span", {}, h("i", { style: "background:var(--accent)" }), "project"),
    h("span", {}, h("i", { style: "background:rgb(var(--green))" }), "model"), graphOpts.modes ? h("span", {}, h("i", { style: "background:rgb(var(--orange))" }), "mode") : null);
  const sim = { nodes: [], links: [], alpha: 1, k: 1, x: 0, y: 0, hover: null, drag: null };
  const slider = (label, key, min, max, step) => h("label", {}, label, h("input", { type: "range", min, max, step, value: graphOpts[key], oninput: e => { graphOpts[key] = Number(e.target.value); sim.alpha = Math.max(sim.alpha, .6); } }));
  const check = (label, key) => h("div", { class: "row" }, label, toggle(graphOpts[key], on => { graphOpts[key] = on; build(); }, label));
  const controls = h("div", { class: "graph-controls" }, h("div", { class: "gc-title" }, "Graph", iconBtn("rotate", "Animate again", () => { sim.alpha = 1; })),
    check("Models", "models"), check("Modes", "modes"), check("Conversations with no prompts", "orphans"),
    slider("Center force", "center", 0, 1, .05), slider("Repel force", "repel", 1, 20, .5), slider("Link distance", "link", 30, 260, 5));
  wrap.append(canvas, controls, legend);
  fill($("#view"), viewHeader({ title: "Graph view" }), h("div", { class: "view-content" }, wrap));
  await loadJobList();
  if (token !== S.renderToken) return;
  const css = getComputedStyle(document.body);
  const col = { chat: css.getPropertyValue("--text-muted").trim(), project: css.getPropertyValue("--accent").trim(),
                model: `rgb(${css.getPropertyValue("--green")})`, mode: `rgb(${css.getPropertyValue("--orange")})`,
                line: css.getPropertyValue("--border").trim(), text: css.getPropertyValue("--text").trim(), bg: css.getPropertyValue("--bg").trim() };
  function build() {
    const old = new Map(sim.nodes.map(n => [n.id, n]));
    const nodes = new Map(), links = new Map();
    const node = (id, kind, label, ref) => { if (!nodes.has(id)) { const o = old.get(id); nodes.set(id, { id, kind, label, ref, w: 0,
      x: o?.x ?? (Math.random() - .5) * 400, y: o?.y ?? (Math.random() - .5) * 400, vx: 0, vy: 0 }); } return nodes.get(id); };
    const link = (a, b) => { const key = a.id + "|" + b.id; const l = links.get(key) || { a, b, w: 0 }; l.w++; links.set(key, l); a.w++; b.w++; };
    for (const t of S.state?.threads || []) node("t:" + t.id, t.kind === "project" ? "project" : "chat", t.title, t.id);
    for (const j of S.jobList) {
      const tn = nodes.get("t:" + j.thread_id); if (!tn) continue;
      if (graphOpts.models) for (const m of j.models_reported || []) link(tn, node("m:" + m, "model", m));
      if (graphOpts.modes && j.mode) link(tn, node("o:" + j.mode, "mode", S.meta?.modes?.[j.mode] || j.mode));
    }
    sim.nodes = [...nodes.values()].filter(n => graphOpts.orphans || n.w > 0);
    const keep = new Set(sim.nodes);
    sim.links = [...links.values()].filter(l => keep.has(l.a) && keep.has(l.b));
    for (const n of sim.nodes) n.r = n.kind === "model" ? 6 + Math.sqrt(n.w) * 1.3 : n.kind === "project" ? 6 + Math.sqrt(n.w) * 1.6 : n.kind === "mode" ? 5 + Math.sqrt(n.w) : 4 + Math.sqrt(n.w) * 1.2;
    sim.alpha = 1;
  }
  build();
  const ctx = canvas.getContext("2d");
  let W = 0, H = 0;
  const resize = () => { const r = canvas.getBoundingClientRect(), d = devicePixelRatio || 1; W = r.width; H = r.height; canvas.width = W * d; canvas.height = H * d; ctx.setTransform(d, 0, 0, d, 0, 0); };
  const ro = new ResizeObserver(resize); ro.observe(canvas); resize();
  const toWorld = (px, py) => [(px - W / 2 - sim.x) / sim.k, (py - H / 2 - sim.y) / sim.k];
  const nodeAt = (px, py) => { const [x, y] = toWorld(px, py); let best = null, bd = Infinity;
    for (const n of sim.nodes) { const d = Math.hypot(n.x - x, n.y - y); if (d < Math.max(n.r + 4, 8 / sim.k) && d < bd) { best = n; bd = d; } } return best; };
  function tick() {
    const a = sim.alpha, ns = sim.nodes;
    for (let i = 0; i < ns.length; i++) for (let j = i + 1; j < ns.length; j++) {
      const p = ns[i], q = ns[j]; let dx = q.x - p.x, dy = q.y - p.y; let d2 = dx * dx + dy * dy;
      if (d2 < 1) { dx = Math.random() - .5; dy = Math.random() - .5; d2 = 1; }
      if (d2 > 250000) continue;
      const f = graphOpts.repel * 90 * a / d2; dx *= f; dy *= f;
      p.vx -= dx; p.vy -= dy; q.vx += dx; q.vy += dy;
    }
    for (const l of sim.links) {
      const dx = l.b.x - l.a.x, dy = l.b.y - l.a.y, d = Math.hypot(dx, dy) || 1;
      const f = (d - graphOpts.link) / d * 0.04 * a; l.a.vx += dx * f; l.a.vy += dy * f; l.b.vx -= dx * f; l.b.vy -= dy * f;
    }
    for (const n of ns) {
      n.vx -= n.x * graphOpts.center * 0.012 * a; n.vy -= n.y * graphOpts.center * 0.012 * a;
      if (n === sim.drag?.node) { n.vx = n.vy = 0; continue; }
      n.vx *= .82; n.vy *= .82; n.x += n.vx; n.y += n.vy;
    }
    sim.alpha = Math.max(sim.drag ? .3 : 0, a * .985);
  }
  function draw() {
    ctx.clearRect(0, 0, W, H);
    ctx.save(); ctx.translate(W / 2 + sim.x, H / 2 + sim.y); ctx.scale(sim.k, sim.k);
    const hv = sim.hover, near = new Set(hv ? [hv] : []);
    if (hv) for (const l of sim.links) { if (l.a === hv) near.add(l.b); if (l.b === hv) near.add(l.a); }
    for (const l of sim.links) {
      const on = hv && (l.a === hv || l.b === hv);
      ctx.globalAlpha = hv ? (on ? .9 : .12) : .55; ctx.strokeStyle = on ? col.project : col.line; ctx.lineWidth = (on ? 1.6 : 1) * Math.min(2.4, .7 + Math.sqrt(l.w) * .3) / sim.k;
      ctx.beginPath(); ctx.moveTo(l.a.x, l.a.y); ctx.lineTo(l.b.x, l.b.y); ctx.stroke();
    }
    for (const n of sim.nodes) {
      ctx.globalAlpha = hv && !near.has(n) ? .2 : 1;
      ctx.fillStyle = n === hv ? col.project : col[n.kind];
      ctx.beginPath(); ctx.arc(n.x, n.y, n.r, 0, Math.PI * 2); ctx.fill();
    }
    const labelAlpha = Math.max(0, Math.min(1, (sim.k - .55) / .5));
    ctx.font = `${12 / sim.k}px ${getComputedStyle(document.body).fontFamily}`; ctx.textAlign = "center"; ctx.textBaseline = "top";
    for (const n of sim.nodes) {
      const show = hv ? near.has(n) : labelAlpha > 0;
      if (!show) continue;
      ctx.globalAlpha = hv ? (near.has(n) ? 1 : 0) : labelAlpha * (n.kind === "chat" ? .75 : 1);
      ctx.fillStyle = col.text;
      ctx.fillText(firstLine(n.label, 40), n.x, n.y + n.r + 4 / sim.k);
    }
    ctx.restore(); ctx.globalAlpha = 1;
  }
  (function loop() {
    if (!canvas.isConnected) { ro.disconnect(); return; }
    if (sim.alpha > .005) tick();
    draw();
    requestAnimationFrame(loop);
  })();
  let down = null;
  canvas.addEventListener("pointerdown", e => {
    const r = canvas.getBoundingClientRect(), n = nodeAt(e.clientX - r.left, e.clientY - r.top);
    down = { x: e.clientX, y: e.clientY, moved: false, node: n, sx: sim.x, sy: sim.y };
    if (n) sim.drag = { node: n };
    canvas.setPointerCapture(e.pointerId); canvas.classList.add("dragging");
  });
  canvas.addEventListener("pointermove", e => {
    const r = canvas.getBoundingClientRect(), px = e.clientX - r.left, py = e.clientY - r.top;
    if (down) {
      if (Math.hypot(e.clientX - down.x, e.clientY - down.y) > 3) down.moved = true;
      if (down.node) { const [x, y] = toWorld(px, py); down.node.x = x; down.node.y = y; sim.alpha = Math.max(sim.alpha, .3); }
      else { sim.x = down.sx + e.clientX - down.x; sim.y = down.sy + e.clientY - down.y; }
    } else {
      const n = nodeAt(px, py); sim.hover = n; canvas.style.cursor = n ? "pointer" : "grab";
      canvas.title = n ? `${n.label}${n.kind === "model" || n.kind === "mode" ? ` · ${n.w} prompt${n.w === 1 ? "" : "s"}` : ""}` : "";
    }
  });
  canvas.addEventListener("pointerup", () => {
    if (down?.node && !down.moved && (down.node.kind === "chat" || down.node.kind === "project")) openTab("thread", down.node.ref);
    down = null; sim.drag = null; canvas.classList.remove("dragging");
  });
  canvas.addEventListener("pointerleave", () => { if (!down) sim.hover = null; });
  canvas.addEventListener("wheel", e => {
    e.preventDefault();
    const r = canvas.getBoundingClientRect(), px = e.clientX - r.left - W / 2, py = e.clientY - r.top - H / 2;
    const k2 = Math.max(.2, Math.min(4, sim.k * Math.exp(-e.deltaY * .0015)));
    sim.x = px - (px - sim.x) * k2 / sim.k; sim.y = py - (py - sim.y) * k2 / sim.k; sim.k = k2;
  }, { passive: false });
}

// ============================================================================ command palette, quick switcher, text prompt
function fuzzy(q, s) {
  q = q.toLowerCase(); const sl = s.toLowerCase();
  let i = 0, score = 0, last = -2; const idx = [];
  for (let k = 0; k < sl.length && i < q.length; k++) {
    if (sl[k] === q[i]) { idx.push(k); score += (k === last + 1 ? 3 : 1) + (k === 0 || /[\s\-_:./]/.test(sl[k - 1]) ? 2 : 0); last = k; i++; }
  }
  return i === q.length ? { score: score - sl.length / 200, idx } : null;
}
function hlText(s, idx) {
  if (!idx?.length) return [s];
  const set = new Set(idx), out = [];
  let buf = "", on = false;
  for (let k = 0; k < s.length; k++) {
    const m = set.has(k);
    if (m !== on && buf) { out.push(on ? h("span", { class: "suggestion-highlight", text: buf }) : buf); buf = ""; }
    on = m; buf += s[k];
  }
  if (buf) out.push(on ? h("span", { class: "suggestion-highlight", text: buf }) : buf);
  return out;
}
function openPrompt({ placeholder, items, empty = "No matches." }) {
  const pal = $("#palette"), input = $("#pal-input"), list = $("#pal-list");
  let sel = 0, shown = [];
  const draw = () => {
    const q = input.value.trim();
    shown = q ? items.map(it => ({ it, m: fuzzy(q, it.label) })).filter(x => x.m).sort((a, b) => b.m.score - a.m.score) : items.map(it => ({ it, m: null }));
    sel = Math.min(sel, Math.max(0, shown.length - 1));
    fill(list, shown.length ? shown.slice(0, 80).map(({ it, m }, i) => h("li", { class: "suggestion-item" + (i === sel ? " is-selected" : ""),
        onmousemove: () => { if (sel !== i) { sel = i; draw(); } }, onmousedown: e => { e.preventDefault(); choose(i); } },
      h("div", { class: "suggestion-main" }, it.icon ? icon(it.icon, "sm") : null, h("span", {}, hlText(it.label, m?.idx))),
      it.note ? h("span", { class: it.kbd ? "kbd" : "suggestion-note", text: it.note }) : null))
      : h("li", { class: "suggestion-empty", text: empty }));
    list.children[sel]?.scrollIntoView({ block: "nearest" });
  };
  const close = () => { pal.classList.add("hidden"); input.onkeydown = null; input.oninput = null; };
  const choose = i => { const x = shown[i]; close(); if (x) Promise.resolve(x.it.run()).catch(e => toast(e.message)); };
  input.value = ""; input.placeholder = placeholder; pal.classList.remove("hidden"); input.focus(); draw();
  input.oninput = () => { sel = 0; draw(); };
  input.onkeydown = e => {
    if (e.key === "ArrowDown") { sel = Math.min(shown.length - 1, sel + 1); draw(); e.preventDefault(); }
    else if (e.key === "ArrowUp") { sel = Math.max(0, sel - 1); draw(); e.preventDefault(); }
    else if (e.key === "Enter") { e.preventDefault(); choose(sel); }
    else if (e.key === "Escape") close();
  };
  pal.onmousedown = e => { if (e.target === pal) close(); };
}
function openPalette() {
  openPrompt({ placeholder: "Select a command…", items: COMMANDS.filter(c => !c.hidden).map(c => ({ label: c.name, icon: c.icon, note: c.key, kbd: !!c.key, run: c.run })) });
}
function openSwitcher() {
  const threads = [...(S.state?.threads || [])].sort((a, b) => (b.updated || 0) - (a.updated || 0));
  openPrompt({ placeholder: "Find a conversation or project…", empty: "No conversation or project matches.",
    items: threads.map(t => ({ label: t.title, icon: t.kind === "project" ? "folder" : "message", note: (t.kind === "project" ? "project · " : "") + fmtTime(t.updated), run: () => openTab("thread", t.id) })) });
}
function askText(placeholder, value = "") {
  return new Promise(resolve => {
    const pal = $("#palette"), input = $("#pal-input"), list = $("#pal-list");
    fill(list, h("li", { class: "suggestion-empty", text: "Enter to confirm · Esc to cancel" }));
    input.value = value; input.placeholder = placeholder; pal.classList.remove("hidden"); input.focus(); input.select();
    const done = v => { pal.classList.add("hidden"); input.onkeydown = null; input.oninput = null; pal.onmousedown = null; resolve(v); };
    input.oninput = null;
    input.onkeydown = e => { if (e.key === "Enter") { e.preventDefault(); done(input.value.trim() || null); } if (e.key === "Escape") done(null); };
    pal.onmousedown = e => { if (e.target === pal) done(null); };
  });
}

// ============================================================================ commands and keys
async function newChat() { const t = await api("/api/threads", { method: "POST", body: { kind: "chat", title: "New conversation" } }); await refreshState(); openTab("thread", t.id); }
function applyTheme() {
  const light = S.settings.theme === "light";
  document.body.className = light ? "theme-light" : "theme-dark";
  const b = $('[data-cmd="toggle-theme"]'); if (b && b.dataset.shown !== String(light)) { b.dataset.shown = String(light); setIcon(b, light ? "sun" : "moon"); }
}
const COMMANDS = [
  { id: "new-chat", name: "New conversation", key: "Alt+N", icon: "message-plus", run: newChat },
  { id: "new-project", name: "Build a project…", icon: "folder-plus", run: async () => { const n = await askText("Project folder name in workspace (for example beam-calculator)"); if (n) await openProject(n); } },
  { id: "new-tab", name: "Open a new tab", key: "Alt+T", icon: "plus", run: () => openTab("welcome", null, { newTab: true }) },
  { id: "switcher", name: "Quick switcher: open a conversation or project", key: "Ctrl+O", icon: "search-file", run: openSwitcher },
  { id: "search", name: "Search prompts and titles", key: "Ctrl+Shift+F", icon: "search", run: () => setSideTab("search", true) },
  { id: "open-graph", name: "Open graph view", key: "Ctrl+G", icon: "graph", run: () => openTab("graph") },
  { id: "open-log", name: "Open the prompt log", icon: "log", run: () => openTab("log") },
  { id: "open-usage", name: "Open usage and model verification", icon: "usage", run: () => openTab("usage") },
  { id: "open-settings", name: "Open settings", key: "Ctrl+,", icon: "settings", run: () => openTab("settings") },
  { id: "open-tools", name: "Open tools: check an answer, local model", icon: "tools", run: () => openTab("tools") },
  { id: "open-running", name: "Go to the running prompt", icon: "activity", run: () => { const a = S.state?.active[0]; if (a) openJob(a); else toast("Nothing is running"); } },
  { id: "show-steps", name: "Show steps", icon: "list-checks", run: () => setInspTab("steps") },
  { id: "show-outline", name: "Show outline", icon: "outline", run: () => setInspTab("outline") },
  { id: "show-props", name: "Show properties of the selected prompt", icon: "info", run: () => setInspTab("props") },
  { id: "toggle-theme", name: "Toggle light and dark mode", icon: "moon", run: async () => { const theme = S.settings.theme === "light" ? "dark" : "light"; S.settings = await api("/api/settings", { method: "POST", body: { theme } }); applyTheme(); } },
  { id: "toggle-sidebar", name: "Toggle left sidebar", key: "Ctrl+B", icon: "panel-left", run: () => $("#app").classList.toggle("no-side") },
  { id: "toggle-inspector", name: "Toggle right sidebar", key: "Ctrl+Alt+B", icon: "panel-right", run: () => $("#app").classList.toggle("no-insp") },
  { id: "sort", name: "Change sort order", icon: "sort", run: () => { S.sort = S.sort === "name" ? "modified" : "name"; localStorage.setItem("ai.sort", S.sort); renderSidebar(); toast(S.sort === "name" ? "Sorted by name" : "Sorted by last change"); } },
  { id: "collapse-all", name: "Collapse all folders", icon: "collapse", run: () => { S.expanded.clear(); ["sec:running", "sec:chats", "sec:projects"].forEach(k => S.collapsed.add(k)); saveTree(); renderSidebar(); } },
  { id: "close-tab", name: "Close this tab", key: "Alt+W", icon: "x", run: () => S.active && closeTab(S.active) },
  { id: "back", name: "Navigate back", key: "Alt+←", icon: "arrow-left", run: () => goHistory(-1) },
  { id: "forward", name: "Navigate forward", key: "Alt+→", icon: "arrow-right", run: () => goHistory(1) },
  { id: "export-note", name: "Export this conversation as Markdown", icon: "download", run: () => { const t = currentTab(); if (t?.type === "thread") exportThread(t.ref); else toast("Open a conversation first"); } },
  { id: "export-md", name: "Export the prompt log as Markdown", icon: "download", run: () => location.assign("/api/log/export?format=md") },
  { id: "export-csv", name: "Export the prompt log as CSV", icon: "download", run: () => location.assign("/api/log/export?format=csv") },
  { id: "refresh-signin", name: "Check the Claude sign-in again", icon: "rotate", run: async () => { const p = await api("/api/plan/refresh", { method: "POST" }); toast(p.message); refreshState(); } },
  { id: "home", name: "Home", icon: "home", run: () => openTab("welcome") },
  { id: "palette", name: "Command palette", key: "Ctrl+P", icon: "terminal", hidden: true, run: openPalette },
];
function runCmd(id) { const c = COMMANDS.find(c => c.id === id); if (c) Promise.resolve(c.run()).catch(e => toast(e.message)); }

// ============================================================================ boot
hydrateIcons();
document.addEventListener("click", e => { const b = e.target.closest("[data-cmd]"); if (b) runCmd(b.dataset.cmd); });
document.addEventListener("mousedown", e => { if (!e.target.closest("#menu")) hideMenu(); });
window.addEventListener("blur", hideMenu);
$$(".side-tab").forEach(b => b.addEventListener("click", () => setSideTab(b.dataset.side, true)));
$$(".insp-tab").forEach(b => b.addEventListener("click", () => setInspTab(b.dataset.insp)));
$("#insp-body").addEventListener("scroll", e => {
  const b = e.currentTarget;
  if (b._stale && b.scrollHeight - b.scrollTop - b.clientHeight <= 30) { b._stale = false; renderInspector(); }
});
let searchTimer = null;
$("#search").addEventListener("input", e => { S.search = e.target.value; clearTimeout(searchTimer); searchTimer = setTimeout(renderSearch, 180); });
document.addEventListener("keydown", e => {
  const mod = e.ctrlKey || e.metaKey, k = e.key.toLowerCase();
  if (e.key === "Escape") hideMenu();
  if (mod && k === "p") { e.preventDefault(); openPalette(); }
  else if (mod && !e.shiftKey && k === "o") { e.preventDefault(); openSwitcher(); }
  else if (mod && e.shiftKey && k === "f") { e.preventDefault(); setSideTab("search", true); }
  else if (mod && !e.shiftKey && k === "g") { e.preventDefault(); runCmd("open-graph"); }
  else if (mod && e.key === ",") { e.preventDefault(); runCmd("open-settings"); }
  else if (mod && e.altKey && k === "b") { e.preventDefault(); runCmd("toggle-inspector"); }
  else if (mod && !e.altKey && k === "b") { e.preventDefault(); runCmd("toggle-sidebar"); }
  else if (e.altKey && !mod && k === "n") { e.preventDefault(); runCmd("new-chat"); }
  else if (e.altKey && !mod && k === "t") { e.preventDefault(); runCmd("new-tab"); }
  else if (e.altKey && !mod && k === "w") { e.preventDefault(); runCmd("close-tab"); }
  else if (e.altKey && !mod && e.key === "ArrowLeft") { e.preventDefault(); goHistory(-1); }
  else if (e.altKey && !mod && e.key === "ArrowRight") { e.preventDefault(); goHistory(1); }
});
setInterval(() => { for (const el of $$("[data-since]")) if (el.dataset.since) el.textContent = fmtDur(Date.now() / 1000 - Number(el.dataset.since)); }, 1000);
(async () => {
  try { S.meta = await api("/api/meta"); } catch (_) { S.meta = { modes: {}, models: [], efforts: [] }; }
  await refreshState();
  await Promise.all([loadProjects(), loadJobList(true)]);
  if (S.state?.interrupted_at_start) toast(`${S.state.interrupted_at_start} job(s) were interrupted by a restart; builds can be resumed.`);
  S.tabs = S.tabs.filter(t => t.type !== "thread" || S.state.threads.some(x => x.id === t.ref));
  if (!S.tabs.some(t => t.key === S.active)) S.active = S.tabs[0]?.key || null;
  if (S.active) { S.hist = [S.active]; S.histPos = 0; }
  setSideTab("files");
  renderTabs(); renderSidebar(); renderView();
  setInterval(refreshState, 4000);
  setInterval(loadProjects, 30000);
  setInterval(() => loadJobList(), 20000);
})();
