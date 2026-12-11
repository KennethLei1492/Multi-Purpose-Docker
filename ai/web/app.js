/* Advanced AI Technique Models: front end (no external libraries). */
"use strict";

// ----------------------------------------------------------------------------- helpers
const $ = (s, el = document) => el.querySelector(s);
const $$ = (s, el = document) => [...el.querySelectorAll(s)];
function h(tag, attrs = {}, ...kids) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs || {})) {
    if (v == null || v === false) continue;
    if (k === "class") el.className = v;
    else if (k === "text") el.textContent = v;
    else if (k === "html") el.innerHTML = v; // only for server-rendered markdown (raw HTML disabled there)
    else if (k.startsWith("on")) el.addEventListener(k.slice(2), v);
    else if (k === "data") Object.assign(el.dataset, v);
    else el.setAttribute(k, v === true ? "" : v);
  }
  for (const kid of kids.flat()) if (kid != null && kid !== false) el.append(kid.nodeType ? kid : document.createTextNode(String(kid)));
  return el;
}
// replaceChildren with optional pieces: arrays are flattened and null/false dropped (the DOM method would print them)
function fill(el, ...kids) {
  el.replaceChildren(...kids.flat(Infinity).filter(k => k != null && k !== false).map(k => k.nodeType ? k : document.createTextNode(String(k))));
  return el;
}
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
const fmtInt = n => (n || 0).toLocaleString();
const fmtTok = n => n >= 1e6 ? (n / 1e6).toFixed(1) + "M" : n >= 1e3 ? (n / 1e3).toFixed(1) + "k" : String(n || 0);
const fmtBytes = b => b == null ? "?" : b >= 2 ** 30 ? (b / 2 ** 30).toFixed(1) + " GB" : (b / 2 ** 20).toFixed(0) + " MB";
const fmtTime = t => t ? new Date(t * 1000).toLocaleString([], { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" }) : "";
function fmtDur(s) { s = Math.max(0, Math.round(s)); const m = Math.floor(s / 60), r = s % 60; return m >= 60 ? `${Math.floor(m / 60)}h ${m % 60}m` : `${m}:${String(r).padStart(2, "0")}`; }
function toast(msg) { const t = $("#toast"); t.textContent = msg; t.classList.remove("hidden"); clearTimeout(toast._t); toast._t = setTimeout(() => t.classList.add("hidden"), 3500); }
function prettyStage(name, component) {
  if (!name) return "Step";
  const parts = String(name).split(".");
  const last = parts[parts.length - 1].replace(/_/g, " ");
  const comp = (component || (parts.length > 1 ? parts[0] : "")).replace(/_/g, " ");
  const label = last.charAt(0).toUpperCase() + last.slice(1);
  return comp && comp.toLowerCase() !== last.toLowerCase() ? `${label} · ${comp}` : label;
}

// ----------------------------------------------------------------------------- state
const S = {
  meta: null, state: null, settings: {}, projects: [],
  tabs: JSON.parse(localStorage.getItem("ai.tabs") || "[]"),
  active: localStorage.getItem("ai.active") || null,
  threads: new Map(),         // tid -> {thread, messages, jobs}
  jobs: new Map(),            // jid -> tracker
  inspJob: null, inspTab: "steps",
  pending: new Map(),         // tid -> files attached in the composer
  drafts: new Map(),          // tid -> unsent prompt text, kept across re-renders
  search: "",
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
function saveTabs() { localStorage.setItem("ai.tabs", JSON.stringify(S.tabs)); localStorage.setItem("ai.active", S.active || ""); }

// ----------------------------------------------------------------------------- job tracking (live steps)
function tracker(jid) {
  let t = S.jobs.get(jid);
  if (!t) {
    t = { id: jid, events: [], lastSeq: 0, steps: [], byId: new Map(), todos: [], tokens: { input: 0, output: 0, cache_read: 0, cache_write: 0 },
          models: new Set(), status: "queued", session: null, lastText: "", es: null, ended: false };
    S.jobs.set(jid, t);
  }
  return t;
}
function applyEvent(t, ev) {
  if (ev.seq <= t.lastSeq) return;
  t.lastSeq = ev.seq;
  const d = ev.data || {};
  const add = step => { t.steps.push(step); if (step.key) t.byId.set(step.key, step); };
  switch (ev.type) {
    case "status": t.status = d.status; break;
    case "stage_start": add({ key: "s" + d.id, label: prettyStage(d.name, d.component), state: "run", depth: d.depth || 0, t0: ev.ts }); break;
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
let liveQueued = false;
function scheduleLive() { if (!liveQueued) { liveQueued = true; requestAnimationFrame(() => { liveQueued = false; renderLiveBlocks(); renderInspector(); }); } }
async function onJobEnded(jid) {
  const tr = S.jobs.get(jid); if (tr) tr.loaded = false;  // reload final properties
  await refreshState();
  for (const [tid, data] of S.threads) if (data.jobs.some(j => j.id === jid) || data.messages.some(m => m.job_id === jid)) await loadThread(tid, true);
  const tab = currentTab();
  if (tab?.type === "thread") renderView();
}

// ----------------------------------------------------------------------------- data loading
async function refreshState() {
  try {
    S.state = await api("/api/state");
    S.settings = S.state.settings;
    document.body.className = S.settings.theme === "light" ? "theme-light" : "theme-dark";
    for (const j of S.state.active) track(j.id);
    renderSidebar(); renderStatus(); renderTabs();
  } catch (e) { $("#sb-plan").textContent = "Server unreachable, retrying…"; }
}
async function loadProjects() { try { S.projects = await api("/api/projects"); } catch (_) { S.projects = []; } renderSidebar(); }
async function loadThread(tid, force = false) {
  if (!force && S.threads.has(tid)) return S.threads.get(tid);
  const data = await api(`/api/threads/${tid}`);
  S.threads.set(tid, data);
  return data;
}

// ----------------------------------------------------------------------------- tabs
function currentTab() { return S.tabs.find(t => t.key === S.active); }
function openTab(type, ref = null, title = "") {
  const key = type === "thread" ? `thread:${ref}` : type;
  if (!S.tabs.some(t => t.key === key)) S.tabs.push({ key, type, ref, title });
  else if (title) S.tabs.find(t => t.key === key).title = title;
  S.active = key; saveTabs(); renderTabs(); renderView();
}
function closeTab(key) {
  const i = S.tabs.findIndex(t => t.key === key);
  if (i < 0) return;
  S.tabs.splice(i, 1);
  if (S.active === key) S.active = S.tabs[Math.min(i, S.tabs.length - 1)]?.key || null;
  saveTabs(); renderTabs(); renderView();
}
function tabTitle(t) {
  if (t.type === "thread") { const th = S.state?.threads.find(x => x.id === t.ref); return th ? th.title : (t.title || "Conversation"); }
  return { log: "Prompt log", usage: "Usage", settings: "Settings", tools: "Tools", welcome: "Welcome" }[t.type] || t.type;
}
function renderTabs() {
  const bar = $("#tabbar");
  bar.replaceChildren(...S.tabs.map(t => {
    const running = t.type === "thread" && S.state?.active.some(a => a.thread_id === t.ref);
    return h("div", { class: "tab" + (t.key === S.active ? " active" : ""), role: "tab", title: tabTitle(t), onclick: () => { S.active = t.key; saveTabs(); renderTabs(); renderView(); },
                      onauxclick: e => { if (e.button === 1) closeTab(t.key); } },
      running ? h("span", { class: "dot", title: "running" }) : null,
      h("span", { class: "tt", text: tabTitle(t) }),
      h("button", { class: "x", "aria-label": "Close tab", text: "×", onclick: e => { e.stopPropagation(); closeTab(t.key); } }));
  }));
}

// ----------------------------------------------------------------------------- sidebar
const ICON = {
  chat: '<svg class="ic" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M4 5h16v11H8l-4 4z"/></svg>',
  folder: '<svg class="ic" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M3 7h7l2 2h9v10H3z"/></svg>',
  run: '<svg class="ic" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="8"/><path d="M12 8v4l3 2"/></svg>',
};
function li(icon, title, opts = {}) {
  const el = h("li", { class: opts.active ? "active" : "", onclick: opts.onclick, title });
  el.insertAdjacentHTML("afterbegin", ICON[icon]);
  el.append(h("span", { class: "t", text: title }));
  if (opts.badge) el.append(h("span", { class: "badge", text: opts.badge }));
  return el;
}
function renderSidebar() {
  if (!S.state) return;
  const q = S.search.toLowerCase();
  const match = s => !q || (s || "").toLowerCase().includes(q);
  const cur = currentTab();
  const act = S.state.active;
  $("#list-active").replaceChildren(...(act.length ? act.map(a => li("run", a.title, { badge: a.status, onclick: () => openJob(a) }))
                                                      : [h("li", { class: "empty-row", text: "Nothing running" })]));
  const chats = S.state.threads.filter(t => t.kind === "chat" && match(t.title));
  $("#list-chats").replaceChildren(...(chats.length ? chats.map(t => li("chat", t.title, { active: cur?.ref === t.id, badge: t.active ? "running" : null, onclick: () => openTab("thread", t.id, t.title) }))
                                                     : [h("li", { class: "empty-row", text: q ? "No matches" : "No conversations yet" })]));
  const names = new Set(S.projects.map(p => p.name));
  const projThreads = S.state.threads.filter(t => t.kind === "project");
  projThreads.forEach(t => names.add(t.project));
  const projs = [...names].filter(match).sort();
  $("#list-projects").replaceChildren(...(projs.length ? projs.map(n => {
    const th = projThreads.find(t => t.project === n);
    return li("folder", n, { active: th && cur?.ref === th.id, badge: th?.active ? "building" : null, onclick: () => openProject(n) });
  }) : [h("li", { class: "empty-row", text: "No projects yet" })]));
}
async function openJob(a) {
  if (a.thread_id) { openTab("thread", a.thread_id); S.inspJob = a.id; renderInspector(); }
}
async function openProject(name) {
  const th = await api("/api/threads", { method: "POST", body: { kind: "project", project: name } });
  await refreshState();
  openTab("thread", th.id, th.title);
}

// ----------------------------------------------------------------------------- status bar
function renderStatus() {
  const st = S.state; if (!st) return;
  const p = st.plan || {};
  $("#sb-plan").replaceChildren(h("span", { class: "sb-dot" + (p.ok ? "" : " warn") }), p.ok ? `Claude ${(p.plan || "max")} plan · signed in` : "Not signed in");
  $("#sb-plan").title = p.message || "";
  const running = st.active.filter(a => a.status === "running").length, queued = st.active.length - running;
  $("#sb-jobs").textContent = `${running} running${queued ? ` · ${queued} queued` : ""} · up to ${S.settings.max_jobs} at once`;
  const u = st.usage_today || {};
  $("#sb-tokens").textContent = `Today: ${fmtTok((u.input || 0) + (u.cache_read || 0) + (u.cache_write || 0))} in · ${fmtTok(u.output)} out`;
  const r = st.resources || {};
  $("#sb-cpu").textContent = `CPU ${Math.round(r.cpu_percent || 0)}% of ${r.cpu_limit || r.cpus} cores`;
  $("#sb-mem").textContent = `RAM ${fmtBytes(r.mem_used)} / ${fmtBytes(r.mem_limit || r.mem_total)}`;
  $("#sb-model").textContent = `${S.settings.default_model} · ${S.settings.default_effort} · ${S.settings.default_preset}`;
}

// ----------------------------------------------------------------------------- views
function renderView() {
  const view = $("#view");
  const t = currentTab();
  if (!t) { view.replaceChildren(welcome()); renderInspector(); return; }
  if (t.type === "thread") renderThread(t.ref);
  else if (t.type === "log") renderLog();
  else if (t.type === "usage") renderUsage();
  else if (t.type === "settings") renderSettings();
  else if (t.type === "tools") renderTools();
  else view.replaceChildren(welcome());
  renderInspector();
}
function welcome() {
  return h("div", { class: "page" }, h("div", { class: "empty-state" },
    h("h2", { text: "Advanced AI Technique Models" }),
    h("p", { text: "Start a conversation, or build a project in your workspace. Every prompt runs on the server: close the page and come back, the work and its steps are still here." }),
    h("p", {}, h("button", { class: "btn primary", text: "New conversation", onclick: () => runCmd("new-chat") }), " ",
                h("button", { class: "btn", text: "Build a project", onclick: () => runCmd("new-project") })),
    h("p", { class: "faint" }, "Command palette ", h("span", { class: "kbd", text: "Ctrl+Shift+P" }), " · new chat ", h("span", { class: "kbd", text: "Ctrl+N" }),
      " · send ", h("span", { class: "kbd", text: "Ctrl+Enter" }))));
}

async function renderThread(tid) {
  const view = $("#view");
  let data;
  try { data = await loadThread(tid); } catch (e) { view.replaceChildren(h("div", { class: "empty-state", text: "This conversation no longer exists." })); return; }
  if (currentTab()?.ref !== tid) return;
  const th = data.thread;
  const isProject = th.kind === "project";
  const scroller = h("div", { class: "note-scroll" });
  const inner = h("div", { class: "note-inner" });
  const title = h("h1", { class: "note-title", contenteditable: "true", spellcheck: "false", text: th.title,
    onblur: async e => { const v = e.target.textContent.trim(); if (v && v !== th.title) { await api(`/api/threads/${tid}`, { method: "PATCH", body: { title: v } }); th.title = v; refreshState(); } },
    onkeydown: e => { if (e.key === "Enter") { e.preventDefault(); e.target.blur(); } } });
  const props = h("div", { class: "props" },
    h("span", { class: "k", text: "type" }), h("span", { class: "v", text: isProject ? "project build" : "conversation" }),
    h("span", { class: "k", text: "created" }), h("span", { class: "v", text: fmtTime(th.created) }),
    isProject ? [h("span", { class: "k", text: "folder" }), h("span", { class: "v", text: `workspace/${th.project}` })] : null,
    isProject ? [h("span", { class: "k", text: "claude session" }), h("span", { class: "v", text: th.session_id ? `${th.session_id} (kept: new prompts continue it)` : "none yet" })] : null,
    h("span", { class: "k", text: "prompts" }), h("span", { class: "v", text: String(data.messages.filter(m => m.role === "user").length) }));
  inner.append(title, props);
  if (isProject) inner.append(h("p", {}, h("button", { class: "btn ghost", text: "Open AI_PROVENANCE.md", onclick: () => showProvenance(th.project) })));
  if (!data.messages.length) inner.append(h("p", { class: "muted", text: isProject ? "Describe what to build or improve in this folder. Claude works inside the container; every build is recorded in AI_PROVENANCE.md." : "Ask anything below." }));
  const activeIds = new Set((S.state?.active || []).map(a => a.id));
  for (const m of data.messages) {
    if (m.role === "user") inner.append(userMsg(m));
    else inner.append(aiMsg(m, data));
  }
  // live blocks for jobs of this thread still running
  for (const m of data.messages.filter(m => m.role === "user" && activeIds.has(m.job_id))) {
    inner.append(h("div", { class: "msg ai", data: { live: m.job_id } }));
    track(m.job_id);
  }
  scroller.append(inner);
  const minimap = h("div", { class: "minimap", title: "Minimap" });
  const wrap = h("div", { class: "note-wrap" }, scroller, minimap);
  const note = h("div", { class: "note" }, wrap, composer(th));
  view.replaceChildren(note);
  renderLiveBlocks();
  scroller.scrollTop = scroller.scrollHeight;
  drawMinimap(scroller, inner, minimap);
  scroller.addEventListener("scroll", () => drawMinimap(scroller, inner, minimap));
  if (!S.inspJob || !data.jobs.some(j => j.id === S.inspJob)) S.inspJob = data.jobs[0]?.id || null;
  renderInspector();
}
function userMsg(m) {
  const meta = m.meta || {};
  return h("div", { class: "msg user" },
    h("div", { class: "msg-head" }, h("span", { class: "who", text: "You" }),
      h("span", { class: "chip", text: (S.meta?.modes?.[meta.mode] || meta.mode || "chat") }),
      meta.model ? h("span", { class: "chip", text: `${meta.model} · ${meta.effort || ""}` }) : null,
      meta.preset && !["check", "local", "build"].includes(meta.mode) ? h("span", { class: "chip", text: meta.preset }) : null,
      meta.resume ? h("span", { class: "chip", text: "continues session " + meta.resume.slice(0, 8) }) : null,
      (meta.files || []).map(f => h("span", { class: "chip", text: "📎 " + f })),
      h("span", { class: "faint", text: fmtTime(m.created) })),
    h("div", { class: "msg-body", text: m.content }));
}
function aiMsg(m, data) {
  const meta = m.meta || {};
  const u = meta.usage || {};
  const reported = Object.keys(u.by_model || {});
  const st = meta.status || "done";
  const job = data.jobs.find(j => j.id === m.job_id);
  const actions = h("div", { class: "msg-actions" },
    h("button", { class: "btn ghost", text: "Copy", onclick: () => { navigator.clipboard.writeText(m.content); toast("Copied"); } }),
    h("button", { class: "btn ghost", text: "Steps", onclick: () => { S.inspJob = m.job_id; S.inspTab = "steps"; renderInspector(); } }),
    job?.kind === "build" && (job.session_id || data.thread.session_id) && st !== "done"
      ? h("button", { class: "btn", text: "Resume build", onclick: () => resumeJob(m.job_id) }) : null);
  return h("div", { class: "msg ai" },
    h("div", { class: "msg-head" }, h("span", { class: "who", text: "Claude" }),
      reported.length ? reported.map(r => h("span", { class: "chip model", title: "Model reported by the API", text: r })) : h("span", { class: "chip", text: "no model call" }),
      h("span", { class: "chip " + (st === "done" ? "ok" : st === "cancelled" || st === "interrupted" ? "warn" : "err"), text: st }),
      u.output != null ? h("span", { class: "chip", title: "fresh input · cache read · cache write · output", text: `${fmtTok((u.input || 0) + (u.cache_read || 0) + (u.cache_write || 0))} in · ${fmtTok(u.output)} out` }) : null,
      meta.seconds != null ? h("span", { class: "chip", text: fmtDur(meta.seconds) }) : null,
      meta.confidence != null ? h("span", { class: "chip", text: `confidence ${meta.confidence}` }) : null),
    h("div", { class: "msg-body md", html: m.html }), actions);
}
function renderLiveBlocks() {
  for (const el of $$("[data-live]")) {
    const t = S.jobs.get(el.dataset.live); if (!t) continue;
    const a = S.state?.active.find(x => x.id === t.id);
    const recent = t.steps.filter(s => s.state !== "text").slice(-4);
    const head = h("div", { class: "live-head" },
      t.status === "queued" ? h("span", { class: "chip", text: "queued" }) : h("span", { class: "spin" }),
      h("b", { text: t.status === "queued" ? "Waiting for a free slot" : "Working" }),
      h("span", { class: "faint", text: `${t.steps.length} steps · ${fmtTok(t.tokens.input + t.tokens.cache_read + t.tokens.cache_write)} in · ${fmtTok(t.tokens.output)} out` }),
      h("span", { class: "elapsed", data: { since: a?.started || "" }, text: a?.started ? fmtDur(Date.now() / 1000 - a.started) : "" }),
      h("button", { class: "btn ghost", text: "Stop", onclick: () => cancelJob(t.id) }));
    const todos = t.todos.length ? h("ul", { class: "todos" }, t.todos.map(td => h("li", { class: td.status }, h("span", { class: "box" }), h("span", { class: "tx", text: td.status === "in_progress" ? (td.activeForm || td.content) : td.content })))) : null;
    const steps = h("ul", { class: "live-steps" }, recent.map(s => h("li", {}, h("span", { text: s.state === "run" ? "…" : s.state === "ok" ? "✓" : s.state === "err" ? "✗" : "·" }), h("span", { text: s.label + (s.detail ? ` · ${s.detail}` : "") }))));
    fill(el, h("div", { class: "msg-head" }, h("span", { class: "who", text: "Claude" }), [...t.models].map(m => h("span", { class: "chip model", text: m }))),
      h("div", { class: "live" }, head, todos, steps, t.lastText ? h("div", { class: "live-text", text: t.lastText }) : null));
  }
}
function drawMinimap(scroller, inner, mm) {
  const total = inner.scrollHeight || 1, H = mm.clientHeight || 1, k = Math.min(1, (H - 8) / total);
  if (!mm.dataset.built || mm.childElementCount - 1 !== $$(".msg", inner).length) {
    mm.replaceChildren(...$$(".msg", inner).map(m => h("div", { class: "mm-block " + (m.classList.contains("user") ? "user" : "ai"), style: `height:${Math.max(3, m.offsetHeight * k)}px;margin-bottom:${Math.max(1, 22 * k)}px` })), h("div", { class: "mm-view" }));
    mm.dataset.built = "1";
    mm.onclick = e => { const r = mm.getBoundingClientRect(); scroller.scrollTop = (e.clientY - r.top) / k - scroller.clientHeight / 2; };
  }
  const v = $(".mm-view", mm);
  if (v) { v.style.top = `${scroller.scrollTop * k}px`; v.style.height = `${Math.max(12, scroller.clientHeight * k)}px`; }
}

// ----------------------------------------------------------------------------- composer
function composer(th) {
  const isProject = th.kind === "project";
  const prefs = JSON.parse(localStorage.getItem("ai.composer") || "{}");
  const sel = (name, options, value) => h("select", { class: "sel", name, "aria-label": name }, options.map(o => h("option", { value: o.value ?? o, selected: (o.value ?? o) === value, text: o.label ?? o })));
  const mode = isProject ? null : sel("mode", Object.keys(MODE_HELP).map(k => ({ value: k, label: S.meta?.modes?.[k] || k })), prefs.mode || "chat");
  const model = sel("model", (S.meta?.models || []).map(m => ({ value: m.name, label: m.name === m.model ? m.name : `${m.name} (${m.model})` })), prefs.model || S.settings.default_model);
  const effort = sel("effort", S.meta?.efforts || ["low", "medium", "high"], prefs.effort || S.settings.default_effort);
  const preset = sel("preset", ["economy", "balanced", "thorough"], prefs.preset || S.settings.default_preset);
  const help = h("span", { class: "faint", style: "font-size:12px" });
  const updateHelp = () => { help.textContent = isProject ? "Builds run Claude Code's build-project skill in this folder." : MODE_HELP[mode.value] || ""; };
  const ta = h("textarea", { placeholder: isProject ? "What should Claude build or improve in this project?" : "Ask anything. Ctrl+Enter to send.", "aria-label": "Prompt",
                            oninput: e => S.drafts.set(th.id, e.target.value) });
  ta.value = S.drafts.get(th.id) || "";
  const files = S.pending.get(th.id) || [];
  const fileRow = h("div", { class: "files" });
  const drawFiles = () => fileRow.replaceChildren(...files.map((f, i) => h("span", { class: "chip" }, "📎 " + f.name, h("button", { class: "x icon-btn small", "aria-label": "Remove", text: "×", onclick: () => { files.splice(i, 1); drawFiles(); } }))));
  drawFiles();
  const picker = h("input", { type: "file", multiple: true, class: "hidden", onchange: async e => {
    const fd = new FormData(); for (const f of e.target.files) fd.append("files", f);
    try { const up = await api("/api/upload", { method: "POST", body: fd }); files.push(...up); S.pending.set(th.id, files); drawFiles(); } catch (err) { toast("Upload failed: " + err.message); }
    e.target.value = "";
  } });
  const fresh = isProject ? h("input", { type: "checkbox", checked: !th.session_id }) : null;
  const send = h("button", { class: "btn primary", text: isProject ? "Build" : "Send" });
  const go = async () => {
    const prompt = ta.value.trim(); if (!prompt) return;
    const p = { mode: mode?.value, model: model.value, effort: effort.value, preset: preset.value };
    localStorage.setItem("ai.composer", JSON.stringify(isProject ? { ...prefs, model: p.model, effort: p.effort } : p));
    send.disabled = true;
    try {
      const job = await api("/api/jobs", { method: "POST", body: {
        thread_id: th.id, mode: isProject ? "build" : p.mode, project: th.project, prompt, model: p.model, effort: p.effort, preset: p.preset,
        files: files.map(f => f.path), options: isProject ? { fresh: fresh.checked } : (p.mode === "local" ? { max_new_tokens: 60 } : {}) } });
      ta.value = ""; S.drafts.delete(th.id); files.length = 0; S.pending.delete(th.id);
      S.inspJob = job.id; track(job.id);
      await refreshState(); await loadThread(th.id, true); renderView();
    } catch (e) { toast(e.message); }
    send.disabled = false;
  };
  send.onclick = go;
  ta.addEventListener("keydown", e => { if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) { e.preventDefault(); go(); } });
  mode?.addEventListener("change", updateHelp);
  updateHelp();
  return h("div", { class: "composer" }, h("div", { class: "composer-inner" },
    h("div", { class: "bar" },
      mode ? [h("label", { text: "Mode" }), mode] : [h("span", { class: "chip", text: `📁 workspace/${th.project}` })],
      h("label", { text: "Model" }), model, h("label", { text: "Effort" }), effort,
      isProject ? null : [h("label", { text: "Preset" }), preset],
      isProject ? h("label", { class: "check", title: "Start a new Claude session instead of continuing this project's last one" }, fresh, "fresh start") : null),
    ta, h("div", { class: "send-row" }, help, fileRow, h("button", { class: "btn ghost", text: "Attach", onclick: () => picker.click() }), picker, send)));
}

// ----------------------------------------------------------------------------- inspector
function renderInspector() {
  $$(".insp-tab").forEach(b => b.classList.toggle("active", b.dataset.insp === S.inspTab));
  const body = $("#insp-body");
  const jid = S.inspJob;
  if (!jid) { body.replaceChildren(h("p", { class: "faint", text: "Steps of the selected prompt appear here: each pipeline stage, every model call with the model that answered, tool use and tokens." })); return; }
  const t = S.jobs.get(jid);
  if (!t || !t.loaded) loadJob(jid);
  if (!t) { body.replaceChildren(h("p", { class: "faint", text: "Loading…" })); return; }
  if (S.inspTab === "props") { fill(body, propsView(t)); return; }
  const done = t.steps.filter(s => s.state === "ok").length;
  fill(body,
    h("div", { class: "insp-title", text: `Progress · ${t.status}` }),
    t.todos.length ? [h("div", { class: "insp-title", text: "Task list" }),
      h("ul", { class: "todos" }, t.todos.map(td => h("li", { class: td.status }, h("span", { class: "box" }), h("span", { class: "tx", text: td.content }))))] : null,
    h("div", { class: "insp-title", text: `Steps · ${done}/${t.steps.filter(s => ["ok", "run", "err"].includes(s.state)).length} done` }),
    h("ul", { class: "steps" }, t.steps.slice(-400).map(s => h("li", { class: "step " + s.state, style: `padding-left:${(s.depth || 0) * 12}px` },
      h("span", { class: "s-ic" }),
      h("div", {}, h("div", { class: "s-main", text: s.label }), s.detail ? h("div", { class: "s-meta", text: s.detail }) : null, s.meta ? h("div", { class: "s-meta", text: s.meta }) : null)))),
    h("div", { class: "insp-title", text: "Tokens" }),
    h("div", { class: "meter" },
      "fresh input", h("span", { text: fmtInt(t.tokens.input) }), "cache read", h("span", { text: fmtInt(t.tokens.cache_read) }),
      "cache write", h("span", { text: fmtInt(t.tokens.cache_write) }), "output", h("span", { text: fmtInt(t.tokens.output) })),
    h("div", { class: "insp-title", text: "Models reported by the API" }),
    h("div", {}, [...t.models].length ? [...t.models].map(m => h("span", { class: "chip model", text: m })) : h("span", { class: "faint", text: "none yet" })),
    !t.ended ? h("p", {}, h("button", { class: "btn", text: "Stop", onclick: () => cancelJob(jid) })) : null);
}
async function loadJob(jid) {
  const t = tracker(jid);
  if (t.loading) return;
  t.loading = true;
  try {
    const j = await api(`/api/jobs/${jid}`);
    t.job = j; t.loaded = true;
    for (const ev of j.events) applyEvent(t, ev);
    if (!["done", "failed", "cancelled", "interrupted"].includes(j.status)) track(jid); else t.ended = true;
  } catch (_) { /* gone */ }
  t.loading = false;
  renderInspector();
}
function propsView(t) {
  const j = t.job || {};
  const u = j.usage || {};
  const rows = [["job", j.id], ["status", j.status || t.status], ["mode", S.meta?.modes?.[j.mode] || j.mode], ["model requested", j.model], ["effort", j.effort], ["preset", j.preset],
    ["models reported", (j.models_reported || [...t.models]).join(", ")], ["project", j.project], ["claude session", j.session_id || t.session],
    ["created", fmtTime(j.created)], ["duration", j.started ? fmtDur((j.finished || Date.now() / 1000) - j.started) : ""],
    ["tokens in", fmtInt((u.input || 0) + (u.cache_read || 0) + (u.cache_write || 0))], ["tokens out", fmtInt(u.output)]];
  const kv = h("div", { class: "kv" }, rows.filter(r => r[1]).map(([k, v]) => [h("span", { class: "k", text: k }), h("span", { class: "v", text: String(v) })]));
  const byModel = Object.entries(u.by_model || {});
  return [h("div", { class: "insp-title", text: "Properties" }), kv,
    byModel.length ? [h("div", { class: "insp-title", text: "By model" }),
      h("table", { class: "grid" }, h("tr", {}, h("th", { text: "model" }), h("th", { class: "num", text: "in" }), h("th", { class: "num", text: "out" })),
        byModel.map(([m, x]) => h("tr", {}, h("td", { text: m }), h("td", { class: "num", text: fmtTok(x.input + x.cache_read + x.cache_write) }), h("td", { class: "num", text: fmtTok(x.output) }))))] : null,
    j.kind === "build" && j.status !== "done" && (j.session_id) ? h("p", {}, h("button", { class: "btn", text: "Resume this build", onclick: () => resumeJob(j.id) })) : null];
}
async function cancelJob(jid) { try { await api(`/api/jobs/${jid}/cancel`, { method: "POST" }); toast("Stopping…"); } catch (e) { toast(e.message); } }
async function resumeJob(jid) {
  try { const job = await api(`/api/jobs/${jid}/resume`, { method: "POST", body: {} }); S.inspJob = job.id; track(job.id); await refreshState(); await loadThread(job.thread_id, true); renderView(); toast("Resuming the saved Claude session"); }
  catch (e) { toast(e.message); }
}
async function showProvenance(project) {
  const p = await api(`/api/projects/${encodeURIComponent(project)}/provenance`);
  $("#view").replaceChildren(h("div", { class: "page" }, h("div", { class: "page-inner" },
    h("p", {}, h("button", { class: "btn ghost", text: "← Back", onclick: () => renderView() })), h("div", { class: "md", html: p.html }))));
}

// ----------------------------------------------------------------------------- pages
async function renderLog() {
  const rows = await api("/api/jobs?limit=500");
  const filter = h("input", { class: "field", placeholder: "Filter by prompt, model, status…", style: "min-width:280px" });
  const tbody = h("tbody");
  const draw = () => {
    const q = filter.value.toLowerCase();
    tbody.replaceChildren(...rows.filter(j => !q || [j.prompt, j.model, (j.models_reported || []).join(" "), j.status, j.mode, j.project].join(" ").toLowerCase().includes(q)).map(j => {
      const u = j.usage || {};
      return h("tr", { class: "click", onclick: () => { if (j.thread_id) { openTab("thread", j.thread_id); S.inspJob = j.id; renderInspector(); } } },
        h("td", { text: fmtTime(j.created) }), h("td", { text: S.meta?.modes?.[j.mode] || j.mode }), h("td", { text: j.prompt.length > 90 ? j.prompt.slice(0, 90) + "…" : j.prompt }),
        h("td", { text: `${j.model || ""} · ${j.effort || ""}` }), h("td", {}, (j.models_reported || []).map(m => h("span", { class: "chip model", text: m }))),
        h("td", { text: j.status }), h("td", { class: "num", text: fmtTok((u.input || 0) + (u.cache_read || 0) + (u.cache_write || 0)) }), h("td", { class: "num", text: fmtTok(u.output) }),
        h("td", { class: "num", text: j.started ? fmtDur((j.finished || Date.now() / 1000) - j.started) : "" }));
    }));
  };
  filter.oninput = draw; draw();
  $("#view").replaceChildren(h("div", { class: "page" }, h("div", { class: "page-inner" },
    h("h1", { text: "Prompt log" }),
    h("p", { class: "sub", text: "Every prompt sent from this page: what was asked, the model requested and the models the API reported, tokens, time and outcome. Also written to workspace/.ai/prompt-log.md; builds add AI_PROVENANCE.md to their project and save their full Claude transcript in workspace/.ai/runs." }),
    h("div", { class: "toolbar" }, filter,
      h("a", { class: "btn", href: "/api/log/export?format=md", download: "", text: "Export Markdown" }),
      h("a", { class: "btn", href: "/api/log/export?format=csv", download: "", text: "Export CSV" }),
      h("a", { class: "btn", href: "/api/log/export?format=jsonl", download: "", text: "Export JSONL" })),
    h("table", { class: "grid" }, h("thead", {}, h("tr", {}, ["When", "Mode", "Prompt", "Requested", "Reported by API", "Status", "In", "Out", "Time"].map(x => h("th", { class: ["In", "Out", "Time"].includes(x) ? "num" : "", text: x })))), tbody))));
}
async function renderUsage() {
  const u = await api("/api/usage");
  const models = Object.entries(u.by_model || {});
  const days = Object.entries(u.by_day || {}).slice(0, 30);
  const pairs = Object.entries(u.requested_vs_reported || {});
  $("#view").replaceChildren(h("div", { class: "page" }, h("div", { class: "page-inner" },
    h("h1", { text: "Usage and model verification" }),
    h("p", { class: "sub", text: "Tokens as Claude Code reports them for your plan. Cache reads are context re-read on every turn: long builds are dominated by them, which is why builds compact their context earlier and avoid polling loops." }),
    h("div", { class: "cards" },
      h("div", { class: "card" }, h("h3", { text: "Requested → reported model" }),
        pairs.length ? h("table", { class: "grid" }, h("tr", {}, h("th", { text: "requested" }), h("th", { text: "reported by the API" }), h("th", { class: "num", text: "jobs" })),
          pairs.flatMap(([req, reps]) => Object.entries(reps).map(([rep, n]) => h("tr", {}, h("td", { text: req }), h("td", {}, h("span", { class: "chip model", text: rep })), h("td", { class: "num", text: n })))))
          : h("p", { class: "faint", text: "No model calls yet." }),
        h("p", { class: "faint", style: "margin-top:8px", text: "Light stages in the balanced preset run on the light model on purpose. Claude Code itself uses Haiku to read web pages it fetches." })),
      h("div", { class: "card" }, h("h3", { text: "How tokens are saved" }), h("ul", {},
        h("li", { text: "Balanced preset: routing, grading, reranking and judging on the light model at low effort." }),
        h("li", { text: "Engineering solver: one draft, re-drafted only when the deterministic checks fail." }),
        h("li", { text: "Builds continue the project's Claude session instead of rediscovering the project." }),
        h("li", { text: `Builds compact their context past ${S.settings.build_autocompact} tokens and are told not to poll or print whole logs.` })))),
    h("h3", { text: "By model" }),
    h("table", { class: "grid" }, h("tr", {}, ["model", "calls", "fresh input", "cache read", "cache write", "output"].map((x, i) => h("th", { class: i ? "num" : "", text: x }))),
      models.map(([m, x]) => h("tr", {}, h("td", {}, h("span", { class: "chip model", text: m })), ["calls", "input", "cache_read", "cache_write", "output"].map(k => h("td", { class: "num", text: fmtInt(x[k]) }))))),
    h("h3", { text: "By day" }),
    h("table", { class: "grid" }, h("tr", {}, ["day", "jobs", "fresh input", "cache read", "cache write", "output"].map((x, i) => h("th", { class: i ? "num" : "", text: x }))),
      days.map(([d, x]) => h("tr", {}, h("td", { text: d }), ["jobs", "input", "cache_read", "cache_write", "output"].map(k => h("td", { class: "num", text: fmtInt(x[k]) }))))))));
}
async function renderSettings() {
  const s = { ...S.settings };
  const env = S.meta?.environment || {};
  const num = (k, min, max) => h("input", { class: "field", type: "number", min, max, value: s[k], oninput: e => s[k] = Number(e.target.value) });
  const pick = (k, options) => h("select", { class: "sel", onchange: e => s[k] = e.target.value }, options.map(o => h("option", { value: o, selected: o === s[k], text: o })));
  const text = k => h("input", { class: "field", value: s[k], oninput: e => s[k] = e.target.value });
  const res = h("div");
  const drawRes = async () => {
    const r = await api("/api/resources");
    const memTotal = r.mem_limit || r.mem_total;
    res.replaceChildren(h("div", { class: "kv" },
      h("span", { class: "k", text: "CPU" }), h("div", {}, h("div", { class: "bar-meter" }, h("div", { style: `width:${Math.min(100, r.cpu_percent)}%` })), h("span", { class: "faint", text: `${r.cpu_percent}% of ${r.cpu_limit || r.cpus} cores${r.load ? ` · load ${r.load.join(" / ")}` : ""}` })),
      h("span", { class: "k", text: "Memory" }), h("div", {}, h("div", { class: "bar-meter" }, h("div", { style: `width:${Math.min(100, 100 * r.mem_used / memTotal)}%` })), h("span", { class: "faint", text: `${fmtBytes(r.mem_used)} of ${fmtBytes(memTotal)}` })),
      h("span", { class: "k", text: "Claude processes" }), h("span", { text: `${r.claude_processes} using ${fmtBytes(r.claude_rss)}` }),
      h("span", { class: "k", text: "Disk free" }), h("span", { text: fmtBytes(r.disk_free) })));
  };
  drawRes();
  const timer = setInterval(() => { if (currentTab()?.type !== "settings") clearInterval(timer); else drawRes(); }, 3000);
  const save = async () => { try { S.settings = await api("/api/settings", { method: "POST", body: s }); toast("Saved"); refreshState(); } catch (e) { toast(e.message); } };
  const refreshPlan = async () => { const p = await api("/api/plan/refresh", { method: "POST" }); toast(p.message); refreshState(); };
  $("#view").replaceChildren(h("div", { class: "page" }, h("div", { class: "page-inner" },
    h("h1", { text: "Settings and performance" }),
    h("div", { class: "cards" },
      h("div", { class: "card" }, h("h3", { text: "Resources in the container" }), res),
      h("div", { class: "card" }, h("h3", { text: "Give Docker more power" }),
        h("p", { class: "muted", text: "Docker Desktop on Windows runs inside WSL 2, which by default gets half of your RAM. To raise it (and the CPU count), run on your computer:" }),
        h("p", {}, h("code", { class: "pre", text: ".\\Start-AI.cmd -MemoryGB 12 -Cpus 14" })),
        h("p", { class: "faint", text: "It writes %UserProfile%\\.wslconfig (after asking, with a backup) and restarts Docker. Most of the waiting is the model itself, so raising parallel jobs and parallel model calls below usually helps more." })),
      h("div", { class: "card" }, h("h3", { text: "Claude sign-in" }), h("p", { class: "muted", text: S.state?.plan?.message || "" }), h("button", { class: "btn", text: "Check again", onclick: refreshPlan }),
        h("p", { class: "faint", style: "margin-top:10px", text: `Claude Code ${env.claude_code || "?"} · models ${env.models_package || "?"}` }))),
    h("div", { class: "card" }, h("h3", { text: "Defaults and limits" }),
      h("div", { class: "form" },
        h("label", { text: "Prompts that run at the same time" }), num("max_jobs", 1, 16),
        h("div", { class: "help", text: "Several conversations and projects can run at once; one build per project folder." }),
        h("label", { text: "Parallel model calls per prompt" }), num("call_concurrency", 1, 16),
        h("div", { class: "help", text: "Stages that can run side by side (for example verification checks) use this many Claude processes." }),
        h("label", { text: "Default model" }), pick("default_model", (S.meta?.models || []).map(m => m.name)),
        h("label", { text: "Default effort" }), pick("default_effort", S.meta?.efforts || []),
        h("label", { text: "Default preset" }), pick("default_preset", ["economy", "balanced", "thorough"]),
        h("div", { class: "help", text: S.meta?.presets?.[s.default_preset] || "" }),
        h("label", { text: "Light model (quick stages)" }), pick("light_model", ["haiku", "sonnet", "claude-haiku-5-5", "claude-sonnet-5-5"]),
        h("label", { text: "Build context compaction" }), text("build_autocompact"),
        h("div", { class: "help", text: "Builds summarize their context past this size (100k–1M, or auto). Smaller = fewer tokens re-read per turn." }),
        h("label", { text: "Chat history sent with a prompt" }), num("chat_history_turns", 1, 40)),
      h("p", {}, h("button", { class: "btn primary", text: "Save", onclick: save }))))));
}
function renderTools() {
  const task = h("input", { class: "field", style: "width:100%", placeholder: "Task (optional)" });
  const ans = h("textarea", { class: "field", style: "width:100%;min-height:160px;font-family:var(--font-mono)", placeholder: "Paste a worked answer, including the final answer" });
  const lmPrompt = h("input", { class: "field", style: "width:100%", value: "The pump casing" });
  const sliders = { temperature: 0.8, top_k: 50, top_p: 0.9, max_new_tokens: 40, seed: 0 };
  const slider = (k, min, max, step) => h("label", { class: "check", style: "display:grid;grid-template-columns:120px 1fr 48px" }, k.replace(/_/g, " "),
    h("input", { type: "range", min, max, step, value: sliders[k], oninput: e => { sliders[k] = Number(e.target.value); e.target.nextSibling.textContent = e.target.value; } }), h("span", { text: String(sliders[k]) }));
  const submit = async (mode, prompt, options) => {
    if (!prompt.trim()) return toast("Nothing to run");
    const job = await api("/api/jobs", { method: "POST", body: { mode, prompt, options } });
    track(job.id); S.inspJob = job.id; await refreshState(); openTab("thread", job.thread_id);
  };
  $("#view").replaceChildren(h("div", { class: "page" }, h("div", { class: "page-inner" },
    h("h1", { text: "Tools" }), h("p", { class: "sub", text: "Both run instantly, offline, with no model call. Results open as a conversation so they are logged too." }),
    h("div", { class: "cards" },
      h("div", { class: "card" }, h("h3", { text: "Check an answer" }), task, h("div", { style: "height:8px" }), ans,
        h("p", {}, h("button", { class: "btn primary", text: "Check", onclick: () => submit("check", ans.value, { task: task.value }) }))),
      h("div", { class: "card" }, h("h3", { text: "Local language model" }), lmPrompt,
        slider("temperature", 0, 2, 0.05), slider("top_k", 0, 200, 1), slider("top_p", 0.05, 1, 0.05), slider("max_new_tokens", 1, 200, 1), slider("seed", 0, 99, 1),
        h("p", {}, h("button", { class: "btn primary", text: "Generate", onclick: () => submit("local", lmPrompt.value, sliders) })))))));
}

// ----------------------------------------------------------------------------- commands and palette
async function askText(placeholder) {
  return new Promise(resolve => {
    const pal = $("#palette"), input = $("#pal-input"), list = $("#pal-list");
    pal.classList.remove("hidden"); list.replaceChildren(h("li", { class: "faint", text: "Enter to confirm · Esc to cancel" }));
    input.value = ""; input.placeholder = placeholder; input.focus();
    const done = v => { pal.classList.add("hidden"); input.onkeydown = null; input.placeholder = "Type a command or a conversation name"; resolve(v); };
    input.onkeydown = e => { if (e.key === "Enter") done(input.value.trim() || null); if (e.key === "Escape") done(null); };
  });
}
const COMMANDS = [
  { id: "new-chat", name: "New conversation", key: "Ctrl+N", run: async () => { const t = await api("/api/threads", { method: "POST", body: { kind: "chat", title: "New conversation" } }); await refreshState(); openTab("thread", t.id, t.title); } },
  { id: "new-project", name: "Build a project…", run: async () => { const n = await askText("Project folder name in workspace (for example beam-calculator)"); if (n) openProject(n).catch(e => toast(e.message)); } },
  { id: "open-log", name: "Open prompt log", run: () => openTab("log") },
  { id: "open-usage", name: "Open usage and model verification", run: () => openTab("usage") },
  { id: "open-settings", name: "Open settings and performance", run: () => openTab("settings") },
  { id: "open-tools", name: "Open tools: check an answer, local model", run: () => openTab("tools") },
  { id: "toggle-theme", name: "Toggle light / dark theme", run: async () => { const theme = S.settings.theme === "light" ? "dark" : "light"; S.settings = await api("/api/settings", { method: "POST", body: { theme } }); document.body.className = "theme-" + theme; } },
  { id: "toggle-sidebar", name: "Toggle sidebar", key: "Ctrl+B", run: () => $("#app").classList.toggle("no-side") },
  { id: "toggle-inspector", name: "Toggle steps panel", key: "Ctrl+Alt+B", run: () => $("#app").classList.toggle("no-insp") },
  { id: "close-tab", name: "Close tab", key: "Ctrl+W", run: () => S.active && closeTab(S.active) },
  { id: "export-md", name: "Export prompt log as Markdown", run: () => location.assign("/api/log/export?format=md") },
  { id: "export-csv", name: "Export prompt log as CSV", run: () => location.assign("/api/log/export?format=csv") },
  { id: "refresh-signin", name: "Check Claude sign-in again", run: async () => { const p = await api("/api/plan/refresh", { method: "POST" }); toast(p.message); refreshState(); } },
  { id: "palette", name: "Command palette", key: "Ctrl+Shift+P", run: () => openPalette() },
];
function runCmd(id) { const c = COMMANDS.find(c => c.id === id); if (c) Promise.resolve(c.run()).catch(e => toast(e.message)); }
function fuzzy(q, s) { q = q.toLowerCase(); s = s.toLowerCase(); let i = 0, score = 0; for (const ch of s) { if (ch === q[i]) { i++; score++; } } return i === q.length ? score - s.length / 100 : -1; }
function openPalette() {
  const pal = $("#palette"), input = $("#pal-input"), list = $("#pal-list");
  const items = [...COMMANDS.filter(c => c.id !== "palette").map(c => ({ label: c.name, key: c.key || "command", run: c.run })),
    ...(S.state?.threads || []).map(t => ({ label: (t.kind === "project" ? "Project: " : "Open: ") + t.title, key: fmtTime(t.updated), run: () => openTab("thread", t.id, t.title) }))];
  let sel = 0, shown = items;
  const draw = () => {
    const q = input.value.trim();
    shown = q ? items.map(it => [fuzzy(q, it.label), it]).filter(x => x[0] >= 0).sort((a, b) => b[0] - a[0]).map(x => x[1]) : items;
    sel = Math.min(sel, Math.max(0, shown.length - 1));
    list.replaceChildren(...shown.slice(0, 60).map((it, i) => h("li", { class: i === sel ? "sel" : "", onmousedown: e => { e.preventDefault(); choose(i); } }, h("span", { text: it.label }), h("span", { class: "k", text: it.key }))));
  };
  const close = () => { pal.classList.add("hidden"); input.onkeydown = null; input.oninput = null; };
  const choose = i => { const it = shown[i]; close(); if (it) Promise.resolve(it.run()).catch(e => toast(e.message)); };
  input.value = ""; pal.classList.remove("hidden"); input.focus(); draw();
  input.oninput = () => { sel = 0; draw(); };
  input.onkeydown = e => {
    if (e.key === "ArrowDown") { sel = Math.min(shown.length - 1, sel + 1); draw(); e.preventDefault(); }
    else if (e.key === "ArrowUp") { sel = Math.max(0, sel - 1); draw(); e.preventDefault(); }
    else if (e.key === "Enter") choose(sel);
    else if (e.key === "Escape") close();
  };
  pal.onmousedown = e => { if (e.target === pal) close(); };
}

// ----------------------------------------------------------------------------- boot
document.addEventListener("click", e => { const b = e.target.closest("[data-cmd]"); if (b) runCmd(b.dataset.cmd); });
$$(".insp-tab").forEach(b => b.addEventListener("click", () => { S.inspTab = b.dataset.insp; renderInspector(); }));
$("#search").addEventListener("input", e => { S.search = e.target.value; renderSidebar(); });
document.addEventListener("keydown", e => {
  const mod = e.ctrlKey || e.metaKey;
  if (mod && e.shiftKey && e.key.toLowerCase() === "p") { e.preventDefault(); openPalette(); }
  else if (mod && !e.shiftKey && e.key.toLowerCase() === "p") { e.preventDefault(); openPalette(); }
  else if (mod && e.key.toLowerCase() === "n") { e.preventDefault(); runCmd("new-chat"); }
  else if (mod && e.key.toLowerCase() === "w") { e.preventDefault(); runCmd("close-tab"); }
  else if (mod && e.altKey && e.key.toLowerCase() === "b") { e.preventDefault(); runCmd("toggle-inspector"); }
  else if (mod && e.key.toLowerCase() === "b") { e.preventDefault(); runCmd("toggle-sidebar"); }
});
setInterval(() => { for (const el of $$("[data-since]")) if (el.dataset.since) el.textContent = fmtDur(Date.now() / 1000 - Number(el.dataset.since)); }, 1000);
(async () => {
  try { S.meta = await api("/api/meta"); } catch (_) { S.meta = { modes: {}, models: [], efforts: [] }; }
  await refreshState();
  await loadProjects();
  if (S.state?.interrupted_at_start) toast(`${S.state.interrupted_at_start} job(s) were interrupted by a restart; builds can be resumed.`);
  S.tabs = S.tabs.filter(t => t.type !== "thread" || S.state.threads.some(x => x.id === t.ref));
  if (!S.tabs.some(t => t.key === S.active)) S.active = S.tabs[0]?.key || null;
  renderTabs(); renderView();
  setInterval(refreshState, 4000);
  setInterval(loadProjects, 30000);
})();
