/* Bottega HQ: BottegaLayers private shop control center (Phase 1: Today, Orders, Print queue, Printers).
 * Plain JS, no build step. All data text is rendered with textContent (never innerHTML), links are limited
 * to http(s). Access is enforced in the database: every hq_* function checks the approved-users list. */
(() => {
"use strict";
const CFG = window.RADAR_CONFIG || {};
const TZ = "America/New_York";
// Same storage key as the radar, so one sign-in covers both.
const sb = window.supabase.createClient(CFG.supabaseUrl, CFG.supabaseKey, {
  auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true, storageKey: "radar-auth" },
});
const GOAL_PROFIT = 3000;          // monthly profit goal
const PROFIT_PER_ITEM = 8.8;       // from the profit tracker (Dec 18): used only for the pace line
const STAGES = [
  ["new", "New"], ["proof_sent", "Proof sent"], ["to_print", "To print"], ["printing", "Printing"],
  ["printed", "Printed, to pack"], ["shipped", "Shipped"], ["delivered", "Delivered"], ["hold", "On hold"],
];
const STAGE_NAME = Object.fromEntries(STAGES);

// ---------------------------------------------------------------- helpers
const $ = (sel, root = document) => root.querySelector(sel);
function h(tag, attrs, ...kids) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs || {})) {
    if (v == null || v === false) continue;
    if (k === "class") el.className = v;
    else if (k === "text") el.textContent = v;
    else if (k.startsWith("on")) el.addEventListener(k.slice(2), v);
    else if (k === "href") { const u = safeUrl(v); if (u) el.setAttribute(k, u); }
    else if (k === "style" && typeof v === "object") Object.assign(el.style, v);
    else if (v === true) el.setAttribute(k, "");
    else el.setAttribute(k, String(v));
  }
  for (const c of kids.flat(Infinity)) if (c != null && c !== false) el.append(c.nodeType ? c : document.createTextNode(String(c)));
  return el;
}
function safeUrl(u) {
  if (typeof u !== "string") return null;
  if (u.startsWith("#") || (u.startsWith("/") && !u.startsWith("//"))) return u;
  try { const x = new URL(u); return x.protocol === "https:" || x.protocol === "http:" ? x.toString() : null; } catch { return null; }
}
const fmtMoney = (n) => "$" + Number(n || 0).toLocaleString("en-US", { maximumFractionDigits: 0 });
const fmtDay = (iso) => iso ? new Date(iso).toLocaleDateString("en-US", { timeZone: TZ, month: "short", day: "numeric" }) : "";
const fmtTime = (iso) => iso ? new Date(iso).toLocaleTimeString("en-US", { timeZone: TZ, hour: "numeric", minute: "2-digit" }) : "";
const fmtDayTime = (iso) => iso ? `${fmtDay(iso)}, ${fmtTime(iso)}` : "";
function ago(iso) {
  if (!iso) return "never";
  const m = Math.round((Date.now() - new Date(iso)) / 60000);
  if (m < 1) return "just now";
  if (m < 60) return `${m} min ago`;
  const hrs = Math.round(m / 60);
  if (hrs < 48) return `${hrs} h ago`;
  return `${Math.round(hrs / 24)} days ago`;
}
function etDate(d = new Date()) { return d.toLocaleDateString("en-CA", { timeZone: TZ }); } // YYYY-MM-DD
function daysUntil(iso) {
  if (!iso) return null;
  const a = new Date(etDate() + "T00:00:00"), b = new Date(etDate(new Date(iso)) + "T00:00:00");
  return Math.round((b - a) / 86400000);
}
function shipLabel(iso) {
  const d = daysUntil(iso);
  if (d == null) return "";
  if (d < 0) return `ship by ${fmtDay(iso)} (late)`;
  if (d === 0) return "ship today";
  if (d === 1) return "ship tomorrow";
  return `ship by ${fmtDay(iso)}`;
}
function toast(msg) {
  const t = h("div", { class: "toast", role: "status", text: msg });
  document.body.append(t); setTimeout(() => t.remove(), 3500);
}
// Item helpers: Etsy variations are {name: value}; find the color-like ones.
function colors(item) {
  const v = (item && item.variations) || {};
  return Object.entries(v).filter(([k]) => /colou?r|filament|finish/i.test(k)).map(([, val]) => val);
}
function itemTitle(item) {
  const t = (item && item.title) || "Item";
  return t.length > 70 ? t.slice(0, 68).trimEnd() + "…" : t;
}
function itemDetail(item) {
  const parts = [];
  for (const [k, val] of Object.entries((item && item.variations) || {})) parts.push(`${k}: ${val}`);
  if (item && item.personalization) parts.push(`Personalization: ${item.personalization}`);
  if (item && item.quantity > 1) parts.push(`Qty ${item.quantity}`);
  return parts.join(" · ");
}

// ---------------------------------------------------------------- state
const S = { session: null, today: null, queue: null, orders: null, printers: null, trends: null, ps: null, showSched: false, view: "today",
  orderTab: "board", timers: [], plates: null, ops: null, calOff: 0, calSel: null, calScroll: null,
  ideaF: { who: "", status: "", q: "" }, printerF: (() => { try { return localStorage.getItem("hq-printer-filter") || ""; } catch { return ""; } })() };
const NAV = [
  ["today", "Today", "Today"], ["orders", "Orders", "Orders"], ["queue", "Print queue", "Queue"], ["ideas", "Ideas", "Ideas"],
  ["ops", "Agents & jobs", "Jobs"], ["printers", "Printers", null],
];
const LATER = [["Money", "Next"], ["Listings & SEO", "Next"], ["Website", "Next"]];

// ---------------------------------------------------------------- boot / auth
async function boot() {
  if ("serviceWorker" in navigator) navigator.serviceWorker.register("/hq/sw.js", { scope: "/hq/" }).catch(() => {});
  const { data } = await sb.auth.getSession();
  S.session = data.session;
  sb.auth.onAuthStateChange((ev, session) => {
    const had = !!S.session; S.session = session;
    if (ev === "SIGNED_OUT" || (!had && session)) start();
  });
  start();
}
async function start() {
  S.timers.forEach(clearInterval); S.timers = [];
  if (!S.session) return renderAuth();
  const { data: ok, error } = await sb.rpc("is_radar_user");
  if (error || ok !== true) return renderDenied(error);
  renderShell();
  window.onhashchange = route;
  route();
  S.timers.push(setInterval(() => refresh(true), 60_000));
  document.addEventListener("visibilitychange", () => { if (!document.hidden) refresh(true); });
}
function renderAuth(note = "") {
  const email = h("input", { class: "input", type: "email", autocomplete: "email", required: true });
  const pass = h("input", { class: "input", type: "password", autocomplete: "current-password", required: true });
  const msg = h("div", { class: "msg", text: note });
  const btn = h("button", { class: "btn primary block", type: "submit", text: "Sign in" });
  const form = h("form", { onsubmit: async (e) => {
    e.preventDefault(); btn.disabled = true; msg.className = "msg"; msg.textContent = "Signing in…";
    const { error } = await sb.auth.signInWithPassword({ email: email.value.trim().toLowerCase(), password: pass.value });
    btn.disabled = false;
    if (error) { msg.className = "msg err"; msg.textContent = error.message; }
  } },
    h("label", { class: "field" }, h("span", { text: "Email" }), email),
    h("label", { class: "field" }, h("span", { text: "Password" }), pass), btn, msg);
  $("#app").replaceChildren(h("div", { class: "auth" }, h("div", { class: "auth-card" },
    h("img", { src: "/radar/icons/icon-192.png", alt: "" }),
    h("h1", { text: "Bottega HQ" }),
    h("p", { class: "muted", text: "Private control center for BottegaLayers. Use your Trend Radar sign-in." }), form)));
}
function renderDenied(error) {
  $("#app").replaceChildren(h("div", { class: "auth" }, h("div", { class: "auth-card" },
    h("h1", { text: "Not approved" }),
    h("p", { text: error ? `Could not check access: ${error.message}` : `${S.session.user.email} is not on the approved list.` }),
    h("button", { class: "btn block", text: "Sign out", onclick: () => sb.auth.signOut() }))));
}

// ---------------------------------------------------------------- shell + routing
function renderShell() {
  const navA = (id, label, extra) => h("a", { class: "nav-a", href: `#/${id}`, "data-v": id }, label, extra);
  const side = h("nav", { class: "side", "aria-label": "Sections" },
    h("div", { class: "brand" }, "Bottega ", h("span", { text: "HQ" })),
    NAV.map(([id, label]) => navA(id, label, h("span", { class: "badge", id: `b-${id}` }))),
    h("a", { class: "nav-a", href: "/radar/" }, "Trend Radar", h("span", { class: "badge", text: "↗" })),
    h("div", { class: "nav-h", text: "Coming next" }),
    LATER.map(([label, phase]) => h("div", { class: "nav-a", style: { color: "var(--text-2)" } }, label, h("span", { class: "soon", text: phase }))),
    h("div", { class: "side-foot" },
      h("div", { id: "sync-line", text: "" }),
      h("button", { class: "linkbtn", type: "button", text: "Sign out", onclick: () => sb.auth.signOut() })));
  const bottom = h("nav", { class: "bottom", "aria-label": "Sections" },
    NAV.filter((n) => n[2]).map(([id, , short]) => h("a", { href: `#/${id}`, "data-v": id, text: short })));
  $("#app").replaceChildren(h("div", { class: "shell" }, side, h("main", { id: "main" }), bottom));
}
function route() {
  const v = (location.hash.replace(/^#\//, "") || "today").split("/")[0];
  S.view = NAV.some(([id]) => id === v) ? v : "today";
  S.boardSel = null;
  document.querySelectorAll("[data-v]").forEach((a) => {
    const on = a.dataset.v === S.view;
    a.classList.toggle("on", on);
    if (on) a.setAttribute("aria-current", "page"); else a.removeAttribute("aria-current");
  });
  document.title = (NAV.find(([id]) => id === S.view) || [, "Today"])[1] + " · Bottega HQ";
  refresh(false);
}
async function refresh(quiet) {
  const main = $("#main");
  if (!main) return;
  if (!quiet) main.replaceChildren(h("div", { class: "empty", text: "Loading…" }));
  try {
    if (S.view === "today") await loadToday();
    else if (S.view === "orders") await loadOrders();
    else if (S.view === "queue") await loadQueue();
    else if (S.view === "printers") await loadPrinters();
    else if (S.view === "ideas" || S.view === "ops") await loadOps();
  } catch (e) { if (!quiet) main.replaceChildren(h("div", { class: "empty", text: `Could not load: ${e.message}` })); return; }
  // don't redraw under the user while they edit notes
  if (quiet && document.activeElement && /TEXTAREA|INPUT|SELECT/.test(document.activeElement.tagName)) return;
  render();
}
async function rpc(name, args) {
  const { data, error } = await sb.rpc(name, args || {});
  if (error) throw error;
  return data;
}
async function loadToday() {
  const [today, , trends, ops] = await Promise.all([
    rpc("hq_today"), loadPrintSettings(),
    rpc("radar_agent_feed", { p_hours: 48, p_category: null, p_q: null, p_limit: 4, p_min_publishers: 2 }).catch(() => []),
    rpc("hq_ops").catch(() => null),
  ]);
  S.today = today; S.trends = trends || []; if (ops) S.ops = ops;
}
async function loadOrders() {
  const [q, o] = await Promise.all([rpc("hq_queue"), rpc("hq_orders", { p_days: 45 }), loadPrintSettings(),
    rpc("hq_today").then((t) => { S.today = t; })]);
  S.queue = q; S.orders = o;
}
async function loadQueue() {
  const [q, plates, printers] = await Promise.all([rpc("hq_queue"), rpc("hq_plates").catch(() => null), rpc("hq_printers").catch(() => null),
    loadPrintSettings(), rpc("hq_today").then((t) => { S.today = t; })]);
  S.queue = q; S.plates = plates; if (printers) S.printers = printers;
}
async function loadOps() { const [o, a] = await Promise.all([rpc("hq_ops"), rpc("hq_alerts_status").catch(() => null)]); S.ops = o; S.alerts = a; }
async function reloadView() {
  if (S.view === "orders") await loadOrders();
  else if (S.view === "queue") await loadQueue();
  else if (S.view === "ideas" || S.view === "ops") await loadOps();
  else await loadToday();
}
async function loadPrintSettings() { S.ps = await rpc("hq_print_settings").catch(() => S.ps); }
async function loadPrinters() { S.printers = await rpc("hq_printers"); }
function render() {
  const main = $("#main");
  const view = { today: viewToday, orders: viewOrders, queue: viewQueue, printers: viewPrinters, ideas: viewIdeas, ops: viewOps }[S.view];
  main.replaceChildren(view());
  renderSyncLine();
}
function renderSyncLine() {
  const sync = S.today && S.today.snapshots && S.today.snapshots.sync;
  const el = $("#sync-line");
  if (el && sync) el.textContent = `Last sync ${ago(sync.at)}`;
  if (S.today) {
    const open = (S.today.open_lines || []).length;
    const b = $("#b-queue"); if (b) b.textContent = open ? String(open) : "";
  }
}

// ---------------------------------------------------------------- Sync now
function syncButton() {
  const b = h("button", { class: "btn", type: "button", text: "Sync now" });
  b.addEventListener("click", async () => {
    b.disabled = true; b.textContent = "Syncing…";
    const { data, error } = await sb.rpc("hq_sync_now");
    if (error) { toast(error.message); b.disabled = false; b.textContent = "Sync now"; return; }
    if (data && data.skipped) toast("A sync just ran. Refreshing.");
    // the cloud sync takes a few seconds; refresh twice to pick it up
    setTimeout(() => refresh(true), 6000);
    setTimeout(async () => { await refresh(true); toast("Synced with Etsy"); }, 15000);
  });
  return b;
}

// ---------------------------------------------------------------- shared pieces
function stagePill(stage) { return h("span", { class: `pill ${stage}`, text: STAGE_NAME[stage] || stage }); }
function lineRow(l, i, plan) {
  const e = plan && plan.get(l.id);
  const late = daysUntil(l.ship_by) != null && daysUntil(l.ship_by) < 0 && !["shipped"].includes(l.stage);
  return h("div", { class: "row" },
    h("div", { class: "num", text: String(i + 1) }),
    h("div", { class: "grow" },
      h("div", { class: "t", text: `${itemTitle(l.item)}${l.buyer ? " · " + l.buyer : ""}` }),
      h("div", { class: "sub", text: [colors(l.item).join(" + "), l.item && l.item.personalization ? `"${l.item.personalization}"` : null, shipLabel(l.ship_by)].filter(Boolean).join(" · ") }),
      e && e.done ? h("div", { class: "sub plan", text: `Done ~${fmtWhen(e.done)}` }) : null),
    late ? h("span", { class: "pill late", text: "Late" }) : planPill(l, e) || stagePill(l.stage));
}
function plateTips(lines) {
  // same-color items waiting to print -> suggest sharing a plate (Alessandro's print queue rule)
  const groups = {};
  for (const l of lines.filter((x) => ["to_print", "new", "proof_sent"].includes(x.stage))) {
    const c = colors(l.item)[0];
    if (!c) continue;
    const key = c.toLowerCase();
    (groups[key] = groups[key] || { color: c, lines: [] }).lines.push(l);
  }
  return Object.values(groups).filter((g) => g.lines.length > 1)
    .map((g) => `${g.lines.length} items in ${g.color} (${g.lines.map((l) => l.buyer || "buyer").join(", ")}): print them on one plate.`);
}

// ---------------------------------------------------------------- print time plan
// Simulates the printer from now: the running plate finishes, then each queued item starts at the next
// moment Alessandro can start a plate (his schedule windows, ET), runs its print time, and so on.
const DAYS = ["sun", "mon", "tue", "wed", "thu", "fri", "sat"];
function etParts(d) {
  const p = Object.fromEntries(new Intl.DateTimeFormat("en-US", { timeZone: TZ, hourCycle: "h23", year: "numeric", month: "2-digit",
    day: "2-digit", hour: "2-digit", minute: "2-digit", weekday: "short" }).formatToParts(d).map((x) => [x.type, x.value]));
  return { y: +p.year, m: +p.month, d: +p.day, wd: p.weekday.slice(0, 3).toLowerCase() };
}
function etToDate(y, m, d, hhmm) {          // ET wall-clock -> Date (handles DST)
  const [hh, mm] = hhmm.split(":").map(Number);
  let t = Date.UTC(y, m - 1, d, hh, mm);
  for (let i = 0; i < 2; i++) {
    const p = new Intl.DateTimeFormat("en-US", { timeZone: TZ, hourCycle: "h23", year: "numeric", month: "2-digit", day: "2-digit",
      hour: "2-digit", minute: "2-digit" }).formatToParts(new Date(t)).reduce((a, x) => (a[x.type] = x.value, a), {});
    const shown = Date.UTC(+p.year, +p.month - 1, +p.day, +p.hour, +p.minute);
    t += Date.UTC(y, m - 1, d, hh, mm) - shown;
  }
  return new Date(t);
}
function nextStart(from, sched) {           // earliest time >= from inside a schedule window
  const days = (sched && sched.days) || {};
  for (let i = 0; i < 21; i++) {
    const p = etParts(new Date(from.getTime() + i * 86400000));
    const ymd = `${p.y}-${String(p.m).padStart(2, "0")}-${String(p.d).padStart(2, "0")}`;
    // "away": [["2026-12-24", "2026-12-27"]] = ET dates (inclusive) when nobody can start a plate.
    if (((sched && sched.away) || []).some(([f, t]) => ymd >= f && ymd <= (t || f))) continue;
    for (const [a, b] of (days[p.wd] || []).slice().sort()) {
      const ws = etToDate(p.y, p.m, p.d, a), we = etToDate(p.y, p.m, p.d, b);
      if (from < we) return from > ws ? from : ws;
    }
  }
  return from;                               // no windows set: assume any time
}
function lineMinutes(l, sched) {
  const per = l.print_min != null ? l.print_min : l.product_min != null ? l.product_min : ((sched && sched.default_min) || 120);
  return per * Math.max(1, (l.item && l.item.quantity) || 1);
}
function planQueue(lines, printer) {
  const sched = S.ps && S.ps.schedule;
  const swap = (sched && sched.swap_min) || 10;
  const out = new Map();
  const now = new Date();
  let free = now;
  const st = (printer && printer.status) || {};
  if (st.state === "RUNNING" && st.minutes_left) free = new Date(now.getTime() + st.minutes_left * 60000);
  const rank = { printing: 0, to_print: 1, proof_sent: 2, new: 3 };
  const todo = lines.filter((l) => l.stage in rank && !l.pod).sort((a, b) => rank[a.stage] - rank[b.stage] || a.position - b.position);
  for (const l of todo) {
    const min = lineMinutes(l, sched);
    if (l.stage === "printing") { out.set(l.id, { min, start: null, done: free }); continue; }
    const start = nextStart(free, sched);
    const done = new Date(start.getTime() + (swap + min) * 60000);
    out.set(l.id, { min, start, done, late: l.ship_by ? done > new Date(l.ship_by) : false, waiting: l.stage !== "to_print" });
    free = done;
  }
  return { map: out, last: free > now ? free : null };
}
const fmtDur = (m) => m >= 60 ? `${Math.floor(m / 60)} h${m % 60 ? " " + (m % 60) + " m" : ""}` : `${m} m`;
const fmtWhen = (d) => {
  const same = etDate(d) === etDate(), tmr = etDate(d) === etDate(new Date(Date.now() + 86400000));
  const day = same ? "today" : tmr ? "tomorrow" : d.toLocaleDateString("en-US", { timeZone: TZ, weekday: "short", month: "short", day: "numeric" });
  return `${day} ${fmtTime(d.toISOString())}`;
};
function planText(e) {
  if (!e) return "";
  if (!e.start) return `printing now · done ~${fmtWhen(e.done)}`;
  return `${fmtDur(e.min)} · start ~${fmtWhen(e.start)} · done ~${fmtWhen(e.done)}${e.waiting ? " (once approved)" : ""}`;
}
function planPill(l, e) {
  if (l.pod) return h("span", { class: "pill", text: "Printify makes it" });
  if (e && e.late) return h("span", { class: "pill late", text: "Misses ship-by" });
  return null;
}

function printerCard(p, compact) {
  if (!p) return h("div", { class: "card" }, h("div", { class: "card-h" }, h("h2", { text: "Printer" })),
    h("div", { class: "empty", text: "No printer status yet. It appears after the first Mac sync." }));
  const s = p.status || {};
  if (s.setup === "pending") return h("div", { class: "card" }, h("div", { class: "card-h" }, h("h2", { text: p.name }), h("span", { class: "pill", text: "Not connected" })),
    h("div", { class: "sub", text: "Once it's on the Wi-Fi, the Raspberry Pi gets set up to watch it too, and its status shows here." }));
  const st = s.state || "UNKNOWN";
  const label = { RUNNING: "Printing", PREPARE: "Preparing", PAUSE: "Paused", FINISH: "Finished", FAILED: "Failed", IDLE: "Idle", OFFLINE: "Offline" }[st] || st;
  const stale = Date.now() - new Date(p.updated_at) > 30 * 60000;
  const pct = Number(s.progress_pct || 0);
  const kids = [
    h("div", { class: "card-h" }, h("h2", { text: compact ? "Printer" : p.name || "Printer" }), h("span", { class: `pill ${st}`, text: stale ? `${label} (old)` : label })),
    h("div", { class: "t", text: `${p.name || "P1S"}${s.job ? " · " + s.job : ""}` }),
  ];
  if (st === "RUNNING" || st === "PAUSE" || st === "PREPARE") {
    kids.push(h("div", { class: "bar green" }, h("i", { style: { width: `${Math.max(0, Math.min(100, pct))}%` } })),
      h("div", { class: "sub", style: { display: "flex", justifyContent: "space-between", marginTop: "6px", fontWeight: "700" } },
        h("span", { text: `${pct}%${s.layer ? ` · layer ${s.layer} of ${s.total_layers}` : ""}` }),
        h("span", { text: s.minutes_left ? `${Math.floor(s.minutes_left / 60)} h ${s.minutes_left % 60} m left${s.eta ? " · done " + s.eta : ""}` : "" })));
  }
  if (s.error_code) kids.push(h("div", { class: "note", text: `Printer error code ${s.error_code}` }));
  const slots = (s.ams || []).flatMap((u) => u.slots || []).filter((x) => !x.empty);
  if (slots.length) kids.push(h("div", { class: "chips" }, slots.map((x) =>
    h("span", { class: "swatch" + (x.active ? " on" : ""), title: x.active ? "In use" : "" },
      h("i", { style: { background: /^#[0-9a-f]{6}$/i.test(x.color || "") ? x.color : "transparent" } }),
      `${x.slot}: ${x.color_name || ""} ${x.type || ""}`.trim()))));
  kids.push(h("div", { class: "sub", style: { marginTop: "8px" }, text: `Updated ${ago(p.updated_at)}` }));
  return h("div", { class: "card" }, kids);
}

// ---------------------------------------------------------------- Today
function viewToday() {
  const T = S.today || {};
  const lines = T.open_lines || [];
  const active = lines.filter((l) => l.stage !== "hold");
  const shipToday = active.filter((l) => daysUntil(l.ship_by) != null && daysUntil(l.ship_by) <= 0);
  const shipSoon = active.filter((l) => daysUntil(l.ship_by) != null && daysUntil(l.ship_by) <= 2);
  const month = T.month || {}, week = T.week || {};
  const days = Number(month.days || 1);
  const perDay = (Number(month.orders || 0) / days);
  const needPerDay = GOAL_PROFIT / PROFIT_PER_ITEM / 30;
  // Money pace: estimated PROFIT (not sales) = orders x profit per item, against the $3,000 monthly profit goal
  const now0 = new Date();
  const dim = new Date(Date.UTC(now0.getUTCFullYear(), Number(etDate().slice(5, 7)), 0)).getUTCDate();
  const estProfit = Number(month.orders || 0) * PROFIT_PER_ITEM;
  const projProfit = (estProfit / days) * dim;
  const shouldBe = (GOAL_PROFIT * days) / dim;
  const pct = Math.min(100, (estProfit / GOAL_PROFIT) * 100);
  const hour = Number(new Date().toLocaleString("en-US", { timeZone: TZ, hour: "numeric", hour12: false }));
  const hello = hour < 12 ? "Buongiorno" : hour < 18 ? "Buon pomeriggio" : "Buonasera";
  const headline = shipToday.length ? `${shipToday.length} ${shipToday.length === 1 ? "item ships" : "items ship"} today.`
    : active.length ? `${active.length} open ${active.length === 1 ? "item" : "items"} in the queue.` : "The queue is clear.";
  const printer = (T.printers || [])[0];

  // needs-you list
  const todo = [];
  const sync = T.snapshots && T.snapshots.sync;
  if (!sync) todo.push(["red", "No sync yet.", "Orders and the printer show up after the first sync."]);
  else if (Date.now() - new Date(sync.at) > 45 * 60000) todo.push(["amber", "Order sync is behind.", `Last sync ${ago(sync.at)}.`]);
  const cloud = T.snapshots && T.snapshots.cloud_sync;
  if (cloud && cloud.ok === false && cloud.error && !/not set up/.test(cloud.error))
    todo.push(["red", "Cloud order sync failed.", cloud.error]);
  for (const l of lines.filter((x) => daysUntil(x.ship_by) != null && daysUntil(x.ship_by) < 0 && !["printed"].includes(x.stage)))
    todo.push(["red", `${l.buyer || "An order"} is late.`, `${itemTitle(l.item)} was due ${fmtDay(l.ship_by)}.`]);
  for (const l of lines.filter((x) => x.stage === "new"))
    todo.push(["blue", `New order: ${l.buyer || "buyer"}.`, `${itemTitle(l.item)}, ${shipLabel(l.ship_by)}.`]);
  for (const l of lines.filter((x) => x.stage === "proof_sent" && Date.now() - new Date(x.updated_at) > 20 * 3600000))
    todo.push(["amber", `${l.buyer || "A buyer"} hasn't approved the proof.`, `Sent ${ago(l.updated_at)}. Nudge them?`]);
  for (const l of lines.filter((x) => x.buyer_note && x.stage === "new"))
    todo.push(["amber", `${l.buyer || "Buyer"} left a note.`, l.buyer_note]);
  // Etsy alerts: listings that sold out (from the Etsy webhook), until restocked and dismissed.
  for (const a of ((T.snapshots && T.snapshots.alerts) || {}).sold_out || [])
    todo.push(["red", `Sold out: ${a.title || "a listing"}.`, `Since ${ago(a.at)}. Restock it on Etsy, then dismiss it on Agents & jobs.`]);
  for (const a of ((T.snapshots && T.snapshots.alerts) || {}).low_reviews || [])
    todo.push(["red", `${a.rating}-star review on ${a.title || "a listing"}.`, `${a.review ? `"${a.review}" ` : ""}Reply on Etsy, then dismiss it on Agents & jobs.`]);
  if (printer && ["FAILED", "PAUSE"].includes((printer.status || {}).state))
    todo.push(["red", `Printer is ${(printer.status.state || "").toLowerCase()}.`, printer.status.job || ""]);
  const tips = plateTips(lines);
  const plan = planQueue(lines, printer);

  return h("div", {},
    h("div", { class: "head" },
      h("div", {}, h("div", { class: "eyebrow", text: new Date().toLocaleDateString("en-US", { timeZone: TZ, weekday: "long", month: "short", day: "numeric" }) }),
        h("h1", { text: `${hello}. ${headline}` })),
      h("div", { class: "actions" }, syncButton(), h("a", { class: "btn", href: "#/queue", style: { display: "inline-flex", alignItems: "center", textDecoration: "none" }, text: "Open print queue" }))),
    h("section", { class: "grid kpis", "aria-label": "Key numbers" },
      kpi("Open items", String(active.length), shipSoon.length ? `${shipSoon.length} ship in 2 days` : "nothing due soon", shipSoon.length ? "warn" : ""),
      kpi("Sales this month", fmtMoney(month.sales), `${month.orders || 0} orders`, ""),
      kpi("Sales last 7 days", fmtMoney(week.sales), `${week.orders || 0} orders`, ""),
      kpi("Orders per day", perDay.toFixed(1), `goal pace about ${Math.round(needPerDay)}/day`, perDay >= needPerDay ? "good" : "")),
    h("section", { class: "card pace", style: { marginBottom: "16px" }, "aria-label": "Monthly profit goal" },
      h("div", { class: "pace-top" },
        h("div", {}, h("div", { class: "l", text: "Profit this month (estimate)" }),
          h("div", { class: "pace-v" }, h("b", { text: fmtMoney(estProfit) }), h("span", { text: ` of ${fmtMoney(GOAL_PROFIT)} profit goal · ${Math.round(pct)}%` }))),
        h("div", { class: "pace-side" },
          h("div", {}, h("span", { class: "l", text: "Revenue (sales) " }), h("b", { text: fmtMoney(month.sales) })),
          h("div", {}, h("span", { class: "l", text: "On pace for " }), h("b", { class: projProfit >= GOAL_PROFIT ? "goodtxt" : "", text: `${fmtMoney(projProfit)} profit` })))),
      h("div", { class: "bar big" }, h("i", { style: { width: `${pct}%` } }),
        h("span", { class: "mark", style: { left: `${Math.min(100, (shouldBe / GOAL_PROFIT) * 100)}%` }, title: `Where you'd be today on goal pace: ${fmtMoney(shouldBe)}` })),
      h("div", { class: "sub", style: { marginTop: "8px" }, text: `${month.orders || 0} orders × about $${PROFIT_PER_ITEM.toFixed(2)} profit each (profit tracker). The tick is where you'd be today on goal pace (${fmtMoney(shouldBe)}). You need about ${Math.round(needPerDay)} orders a day; you're at ${perDay.toFixed(1)}.` })),
    h("div", { class: "grid two" },
      h("section", { class: "card" },
        h("div", { class: "card-h" }, h("h2", { text: "Print queue" }), h("a", { href: "#/queue", text: "Open queue" })),
        active.length ? active.slice(0, 6).map((l, i) => lineRow(l, i, plan.map)) : h("div", { class: "empty", text: "Nothing waiting. Nice." }),
        active.length > 6 ? h("div", { class: "sub", text: `+ ${active.length - 6} more` }) : null,
        plan.last ? h("div", { class: "sub", style: { marginTop: "8px" }, text: `Everything printed by ~${fmtWhen(plan.last)}, on your print schedule.` }) : null,
        tips.map((t) => h("div", { class: "tip", text: t }))),
      h("div", { class: "grid", style: { alignContent: "start" } },
        (T.printers || []).length > 1 ? T.printers.map((p) => printerCard(p, false)) : printerCard(printer, true),
        h("section", { class: "card" },
          h("div", { class: "card-h" }, h("h2", { text: "Needs you" }), h("span", { class: "sub", text: todo.length ? `${todo.length}` : "" })),
          todo.length ? todo.slice(0, 8).map(([c, t, d]) => h("div", { class: "todo" }, h("span", { class: `dot ${c}` }),
            h("div", {}, h("strong", { text: t }), " ", h("span", { class: "muted", text: d }))))
            : h("div", { class: "empty", text: "All clear." })))),
    h("div", { class: "grid three" },
      h("section", { class: "card" },
        h("div", { class: "card-h" }, h("h2", { text: "Trending now" }), h("a", { href: "/radar/", text: "Open Radar" })),
        (S.trends || []).length ? S.trends.slice(0, 4).map((a) => h("div", { class: "row" }, h("div", { class: "grow" },
          h("a", { class: "t", href: a.url, target: "_blank", rel: "noopener noreferrer", style: { color: "var(--text)", textDecoration: "none" }, text: a.title }),
          h("div", { class: "sub", text: [a.publisher, a.story_publishers > 1 ? `${a.story_publishers} sources` : null, ago(a.published_at || a.discovered_at)].filter(Boolean).join(" · ") }))))
          : h("div", { class: "empty", text: "No stories covered by 2+ sources in the last 2 days." })),
      h("section", { class: "card" },
        h("div", { class: "card-h" }, h("h2", { text: "Recent activity" })),
        (T.activity || []).length ? T.activity.map((a) => h("div", { class: "row" }, h("div", { class: "grow" },
          a.link ? h("a", { class: "t", href: a.link, target: "_blank", rel: "noopener noreferrer", text: a.text }) : h("div", { class: "t", text: a.text }),
          h("div", { class: "sub", text: `${a.source} · ${ago(a.at)}` }))))
          : h("div", { class: "empty", text: "Claude and the daily jobs will log what they do here." })),
      h("section", { class: "card" },
        h("div", { class: "card-h" }, h("h2", { text: "Ran today" }), h("a", { href: "#/ops", text: "Agents & jobs" })),
        S.ops ? (() => { const f = opsFeed(S.ops); return f.length ? f.slice(0, 7).map(feedRow) : h("div", { class: "empty", text: "Nothing has run yet today." }); })()
          : h("div", { class: "empty", text: "Loading…" }))));
}
function kpi(label, value, note, tone) {
  return h("div", { class: "card kpi" }, h("div", { class: "l", text: label }), h("div", { class: "v", text: value }),
    h("div", { class: `n ${tone || ""}`, text: note }));
}

// ---------------------------------------------------------------- tags + buyer messages
const MSG_STEPS = [["to_send", "Message to send"], ["waiting", "Waiting for reply"], ["after_delivery", "Message after delivery"], ["done", "Messages done"]];
function shortTitle(item) {
  const t = ((item && item.title) || "order").split(/[,|–—]| - /)[0].trim();
  return t.length > 48 ? t.slice(0, 46).trimEnd() + "…" : t;
}
function kidName(item) {
  const p = ((item && item.personalization) || "").split(/[\n,;]/)[0].trim();
  return p && p.length <= 18 && !/\d{3}|not requested|none|n\/a/i.test(p) ? p : "";
}
// Tags shown on a card: reprint, gift, hand delivery, refunds, a print file Claude made, the plate it's on.
function lineTags(l, opts = {}) {
  const out = [];
  const tags = l.tags || [];
  if (l.reprint || tags.includes("Reprint")) out.push(["reprint", "Reprint"]);
  if (l.is_gift) out.push(["gift", "Gift"]);
  for (const t of tags) if (t !== "Reprint") out.push([/refund|cancel/i.test(t) ? "bad" : /hand/i.test(t) ? "hand" : "", t]);
  const file = l.file_path || ((l.plates || []).find((p) => p.file_path) || {}).file_path;
  if (file) out.push(["file", "Print file ✓"]);
  if (!opts.noPlate) for (const p of l.plates || []) out.push(["plate", `Plate ${p.name.replace(/^plate\s*/i, "").split(/ [-–] /)[0]}`]);
  return out;
}
const tagRow = (tags) => tags.length ? h("div", { class: "tags" }, tags.map(([c, t]) => h("span", { class: `tag ${c}`, text: t }))) : null;
// The next message to send the buyer, from Alessandro's message rules (short, signed, no "no need to reply").
function nextMessage(x) {
  if (x.msg_step === "done") return null;
  const hi = `Hi ${x.buyer || "there"}!`, sign = "The BottegaLayers team", kid = kidName(x.item), what = shortTitle(x.item);
  const hand = (x.tags || []).some((t) => /hand/i.test(t));
  const xmas = new Date().toLocaleDateString("en-US", { timeZone: TZ, month: "numeric" }) === "12" ? "\n\nMerry Christmas!" : "";
  if (x.reprint && ["new", "to_print", "printing", "printed"].includes(x.stage) && x.msg_step !== "after_delivery")
    return { label: "Free remake heads-up", text: `${hi} We improved the design of the ${what} you ordered, so we're making you a new one for free. We'll send it as soon as it's printed. Thank you for your patience!\n\n${sign}` };
  if (["new", "proof_sent"].includes(x.stage))
    return { label: "Thanks + proof", text: `${hi} Thank you so much for your order! Here's a preview of your ${what}${kid ? ` with ${kid}'s name` : ""}. Does it look good? Let us know tonight or as soon as you can so it makes the next print.\n\n${sign}` };
  if (["shipped", "delivered"].includes(x.stage) || x.msg_step === "after_delivery")
    return { label: hand ? "Dropped off note" : "Delivered note", text: `${hi} Your order ${hand ? "was dropped off" : "has arrived"}. We hope ${kid || "you"} ${kid ? "loves" : "love"} it! If you have any issues at all, please message us right here and we'll make it right.\n\nIf you have a moment, an honest review on Etsy helps our small shop a lot.${xmas}\n\n${sign}` };
  if (x.msg_step === "to_send")
    return { label: "Thanks, it's in the queue", text: `${hi} Thank you so much for your order! It's in our print queue and ships by ${fmtDay(x.ship_by)}.\n\n${sign}` };
  return null;
}
async function copyText(text, what) {
  try { await navigator.clipboard.writeText(text); toast(`${what} copied`); }
  catch { toast("Couldn't copy. Press and hold the text to copy it."); }
}
function msgBox(x) {
  const sel = h("select", { class: "select msgsel", "aria-label": `Message step for ${x.buyer || "this order"}` },
    h("option", { value: "", text: "No message step" }),
    MSG_STEPS.map(([id, label]) => { const o = h("option", { value: id, text: label }); if (id === x.msg_step) o.selected = true; return o; }));
  sel.addEventListener("change", async () => {
    const { error } = await sb.rpc("hq_order_meta_set", { p_receipt_id: x.receipt_id, p_tags: null, p_msg_step: sel.value, p_note: null });
    if (error) { toast(error.message); return; }
    await reloadView(); render(); toast("Message step saved");
  });
  const m = nextMessage(x);
  const owed = x.msg_step === "to_send" || x.msg_step === "after_delivery";
  return h("div", { class: "msgbox" + (owed ? " owed" : "") },
    h("div", { class: "msgline" }, h("span", { class: "msgdot", "aria-hidden": "true" }), sel),
    m ? h("details", { class: "msgtext" },
      h("summary", { text: `Next message: ${m.label}` }),
      h("p", { text: m.text }),
      h("button", { class: "btn small primary", type: "button", text: "Copy message", onclick: () => copyText(m.text, "Message") })) : null,
    x.meta_note ? h("div", { class: "sub nextstep", text: `Next step: ${x.meta_note}` }) : null);
}
function pathRow(path) {
  const segs = String(path).split("/").filter(Boolean);
  const shortP = segs.length > 2 ? `…/${segs.slice(-2).join("/")}` : path;
  return h("div", { class: "pathrow", title: path }, h("code", { text: shortP }),
    h("button", { class: "btn small", type: "button", text: "Copy path", onclick: () => copyText(path, "File path") }));
}

// ---------------------------------------------------------------- Orders (board + list)
function viewOrders() {
  const lines = S.queue || [];
  const all = S.orders || [];
  const isOpen = (o) => !o.canceled && (o.lines || []).some((l) => !["shipped", "delivered"].includes(l.stage));
  const tab = (id, label) => h("button", { class: "tab" + (S.orderTab === id ? " on" : ""), type: "button", "aria-pressed": String(S.orderTab === id),
    text: label, onclick: () => { S.orderTab = id; render(); } });
  const owed = all.filter((o) => o.msg_step === "to_send" || o.msg_step === "after_delivery").length;
  const head = h("div", { class: "head" }, h("div", {}, h("div", { class: "eyebrow", text: "Every order line, step by step" }), h("h1", { text: "Orders" })),
    h("div", { class: "actions" }, syncButton()));
  const tabs = h("div", { class: "tabs" }, tab("board", "Board"), tab("open", `Open orders (${all.filter(isOpen).length})`), tab("all", `Last 45 days (${all.length})`),
    owed ? h("span", { class: "tag owe", text: `${owed} ${owed === 1 ? "message" : "messages"} to send` }) : null);
  if (S.orderTab !== "board") {
    const list = S.orderTab === "open" ? all.filter(isOpen) : all;
    return h("div", {}, head, tabs, h("div", { class: "card" }, list.length ? list.map(orderBlock) : h("div", { class: "empty", text: "No orders here." })));
  }
  // Shipped and delivered lines are history: the board ends at "Printed, to pack"; the list tabs keep the rest.
  const lanes = STAGES.filter(([id]) => !["shipped", "delivered"].includes(id) && (id !== "hold" || lines.some((l) => l.stage === "hold")));
  const printers = (S.today && S.today.printers) || [];
  const plan = planQueue(lines, printers[0]);
  const sel = lines.find((l) => l.id === S.boardSel);
  return h("div", {}, head, tabs,
    h("div", { class: "lanes", tabindex: "0", "aria-label": "Order board" }, lanes.map(([id, label]) => {
      const ls = lines.filter((l) => l.stage === id);
      const onPrinter = id === "printing" ? printers.map((p, i) => printerLaneCard(p, printers.length > 1 ? `P${i + 1}` : "")).filter(Boolean) : [];
      return h("section", { class: "lane", "aria-label": label },
        h("h3", {}, h("span", { text: label }), h("span", { class: "count", text: String(ls.length) })),
        onPrinter,
        ls.length || onPrinter.length ? ls.map((l) => boardCard(l, plan.map.get(l.id))) : h("div", { class: "empty lane-empty", text: "Nothing here" }));
    })),
    sel ? lineDrawer(sel, lines.filter((l) => l.stage === sel.stage), plan.map.get(sel.id)) : null);
}
function closeDrawer() { S.boardSel = null; render(); }
// Links into Etsy (opens the Etsy app or site). The order page is where you buy the label, print it or mark it shipped.
const etsyOrderUrl = (rid) => `https://www.etsy.com/your/orders/sold?order_id=${encodeURIComponent(rid)}`;
const etsyListingUrl = (lid) => `https://www.etsy.com/listing/${encodeURIComponent(lid)}`;
function etsyLinks(rid, items, compact) {
  const lids = [...new Set((items || []).map((it) => it && it.listing_id).filter(Boolean))];
  return h("div", { class: "etsy-links" },
    rid ? h("a", { class: "btn small primary", href: etsyOrderUrl(rid), target: "_blank", rel: "noopener", text: compact ? "Order & label ↗" : "Order & label on Etsy ↗" }) : null,
    lids.map((lid) => h("a", { class: "btn small", href: etsyListingUrl(lid), target: "_blank", rel: "noopener",
      text: lids.length > 1 ? `Listing ${lids.indexOf(lid) + 1} ↗` : "Listing ↗" })));
}
function orderBlock(o) {
  const stages = [...new Set((o.lines || []).map((l) => l.stage))];
  const reprints = (o.lines || []).filter((l) => l.reprint);
  const tags = lineTags({ tags: o.tags, is_gift: o.is_gift, reprint: reprints.length > 0 });
  const firstLine = (o.lines || []).find((l) => !l.reprint) || (o.lines || [])[0] || {};
  const r = reprints[0];
  return h("article", { class: "order" },
    h("div", { class: "order-h" },
      h("div", {}, h("span", { class: "t", text: o.buyer_first_name || "Buyer" }),
        h("span", { class: "sub", text: ` · ordered ${fmtDay(o.created_at)} · ${o.canceled ? "canceled or refunded" : shipLabel(o.ship_by)}` })),
      h("div", { style: { display: "flex", gap: "6px", alignItems: "center", flexWrap: "wrap" } },
        o.is_shipped ? h("span", { class: "pill", text: "Label bought" }) : null,
        stages.map(stagePill),
        h("span", { class: "t", text: o.total != null ? `$${Number(o.total).toFixed(2)}` : "" }))),
    tagRow(tags),
    (o.items || []).map((it) => h("div", { class: "item" }, h("div", { class: "t", text: itemTitle(it) }),
      h("div", { class: "kv", text: itemDetail(it) || "No options" }))),
    reprints.map((l) => l.reason ? h("div", { class: "sub remake", text: `Remake: ${l.reason}` }) : null),
    o.buyer_note ? h("div", { class: "note", text: `Note from buyer: ${o.buyer_note}` }) : null,
    o.gift_message ? h("div", { class: "note", text: `Gift message: ${o.gift_message}` }) : null,
    msgBox({ receipt_id: o.receipt_id, buyer: o.buyer_first_name, msg_step: o.msg_step, meta_note: o.meta_note, tags: o.tags, item: (o.items || [])[0],
      stage: r ? r.stage : firstLine.stage, reprint: !!r, ship_by: o.ship_by }),
    h("div", { class: "order-f" }, h("span", { class: "sub", text: `Order #${o.receipt_id}` }), etsyLinks(o.receipt_id, o.items)));
}
// What the printer is doing right now, shown at the top of the Printing column
function printerLaneCard(p, short) {
  const s = (p && p.status) || {};
  if (!["RUNNING", "PAUSE", "PREPARE", "SLICING"].includes(s.state)) return null;
  const left = s.minutes_left ? `${Math.floor(s.minutes_left / 60)} h ${s.minutes_left % 60} m left` : "";
  return h("a", { class: "qcard onprinter", href: "#/queue", style: { display: "block", color: "inherit", textDecoration: "none" } },
    h("div", { class: "eyebrow", text: `${short ? short + " · " : ""}${s.state === "PAUSE" ? "paused" : "printing now"}` }),
    h("div", { class: "t", text: s.job || "Current plate" }),
    s.progress_pct != null ? h("div", { class: "bar green" }, h("i", { style: { width: `${Math.min(100, s.progress_pct)}%` } })) : null,
    h("div", { class: "sub", text: [s.progress_pct != null ? `${s.progress_pct}%` : null, left, s.eta ? `done ${s.eta}` : null].filter(Boolean).join(" · ") }));
}
// A compact card on the board; tap it to open everything about the line in a side panel.
function boardCard(l, e) {
  const late = daysUntil(l.ship_by) != null && daysUntil(l.ship_by) < 0 && !["shipped", "delivered"].includes(l.stage);
  const owed = l.msg_step === "to_send" || l.msg_step === "after_delivery";
  const tags = lineTags(l);
  if (owed) tags.unshift(["owe", "Message to send"]);
  if (l.buyer_note) tags.push(["", "Buyer note"]);
  const when = l.pod ? "Printify makes it" : e ? (e.start ? `${fmtDur(e.min)} · starts ${fmtWhen(e.start)}` : "printing now") : "";
  const open = () => { S.boardSel = l.id; render(); };
  return h("button", { class: "qcard compact" + (late || (e && e.late) ? " late" : "") + (l.reprint ? " reprint" : "") + (S.boardSel === l.id ? " sel" : ""),
    type: "button", "aria-label": `${l.buyer || "Order"}: ${shortTitle(l.item)}. Open details`, onclick: open },
    h("div", { class: "qtop" },
      h("span", { class: "t", text: l.buyer || "Buyer" }),
      h("span", { class: `sub${late ? " latetxt" : ""}`, text: late ? "Late" : shipLabel(l.ship_by).replace("ship by ", "by ") })),
    h("div", { class: "qitem", text: [shortTitle(l.item), colors(l.item).join(" + ")].filter(Boolean).join(" · ") }),
    tagRow(tags),
    when ? h("div", { class: `sub plan${e && e.late ? " latetxt" : ""}`, text: when + (e && e.late ? " · misses ship-by" : "") }) : null);
}
function lineDrawer(l, lane, e) {
  const i = lane.indexOf(l);
  const sel = h("select", { class: "select", "aria-label": "Step", onchange: (ev) => update(l, { p_stage: ev.target.value }) },
    STAGES.map(([id, label]) => { const o = h("option", { value: id, text: label }); if (id === l.stage) o.selected = true; return o; }));
  const move = (dir) => {
    const other = lane[i + dir];
    if (!other) return;
    const after = lane[i + dir * 2];
    update(l, { p_position: after ? (other.position + after.position) / 2 : other.position + dir });
  };
  const notes = h("textarea", { class: "textarea", rows: "3", placeholder: "Notes (filament, proof status)", "aria-label": "Notes" });
  notes.value = l.notes || "";
  notes.addEventListener("change", () => update(l, { p_notes: notes.value }));
  const file = l.file_path || ((l.plates || []).find((p) => p.file_path) || {}).file_path;
  const open = ["new", "proof_sent", "to_print", "printing", "hold"].includes(l.stage);
  const section = (title, ...kids) => h("div", { class: "dsec" }, h("div", { class: "dsec-h", text: title }), ...kids);
  const panel = h("aside", { class: "drawer", role: "dialog", "aria-modal": "true", "aria-label": `${l.buyer || "Order"} details` },
    h("div", { class: "drawer-h" },
      h("div", {}, h("div", { class: "eyebrow", text: `${STAGE_NAME[l.stage] || l.stage} · ${shipLabel(l.ship_by)}` }), h("h2", { text: l.buyer || "Buyer" })),
      h("button", { class: "btn icon", type: "button", "aria-label": "Close", text: "×", onclick: closeDrawer })),
    h("div", { class: "drawer-b" },
      h("div", { class: "t", text: itemTitle(l.item) }),
      itemDetail(l.item) ? h("div", { class: "kv", text: itemDetail(l.item) }) : null,
      tagRow(lineTags(l)),
      l.reason ? h("div", { class: "sub remake", text: `Remake: ${l.reason}` }) : null,
      l.buyer_note ? h("div", { class: "note", text: `Buyer note: ${l.buyer_note}` }) : null,
      e || l.pod ? h("div", { class: "sub plan", text: l.pod ? "Printify makes it" : planText(e) + (e && e.late ? " · misses ship-by" : "") }) : null,
      section("Step",
        h("div", { class: "ctl" }, sel,
          h("button", { class: "btn icon small", type: "button", "aria-label": "Move up in this column", disabled: i <= 0, onclick: () => move(-1), text: "↑" }),
          h("button", { class: "btn icon small", type: "button", "aria-label": "Move down in this column", disabled: i === lane.length - 1, onclick: () => move(1), text: "↓" })),
        l.pod || !open ? null : h("div", { class: "ctl" }, h("span", { class: "sub", text: "Print time" }), minutesInput(l))),
      section("Message", msgBox(l)),
      file ? section("Print file", pathRow(file)) : null,
      section("Notes", notes),
      section("Etsy", etsyLinks(l.receipt_id, [l.item]))));
  return h("div", { class: "drawer-wrap" }, h("div", { class: "scrim", onclick: closeDrawer }), panel);
}
document.addEventListener("keydown", (ev) => { if (ev.key === "Escape" && S.boardSel) closeDrawer(); });

// ---------------------------------------------------------------- Print queue: a calendar of print plates
const HOUR_PX = 50;
const hm = (d) => d.toLocaleTimeString("en-US", { timeZone: TZ, hour: "numeric", minute: "2-digit" });
function addDays(ds, n) { const [y, m, d] = ds.split("-").map(Number); return new Date(Date.UTC(y, m - 1, d + n)).toISOString().slice(0, 10); }
function dayStart(ds) { const [y, m, d] = ds.split("-").map(Number); return etToDate(y, m, d, "00:00"); }
// "PLATE W1 - Whitney + 2 pink holders (pink, white)" and "W1 Whitney + 2 pink holders" are the same plate:
// drop a leading "plate", file endings and punctuation, then match by prefix or by the plate code (W1, R7B).
const normJob = (s) => String(s || "").toLowerCase().replace(/\.(3mf|gcode)$/, "").replace(/^\s*plate\b/, "").replace(/[^a-z0-9]+/g, " ").trim();
// A plate code is "W1", "R7B", or, after a leading "PLATE", a short word like "BOS" or "NYC".
// "PLATE <code>" anywhere in the name wins (jobs can be named "P1-2 overnight - PLATE DC - ...").
const plateCode = (raw) => { const m = String(raw || "").toLowerCase().match(/\bplate[^a-z0-9]+([a-z][a-z0-9]{0,4})\b/);
  if (m) return m[1]; const c = normJob(raw).split(" ")[0]; return /^[a-z]{1,2}\d+[a-z]?$/.test(c) ? c : ""; };
function plateMatches(p, job) {
  const a = normJob(p.name), b = normJob(job);
  if (!a || !b) return false;
  if (b.startsWith(a) || a.startsWith(b)) return true;
  const ca = plateCode(p.name); return !!ca && ca === plateCode(job);
}
function plateMinutes(p, sched) {
  if (p.minutes) return p.minutes;
  const items = p.items || [];
  return items.length ? Math.max(...items.map((l) => lineMinutes(l, sched))) : (sched && sched.default_min) || 120;
}
function plateShort(name) { return String(name || "Plate").replace(/^plate\s+/i, "").trim(); }
function printerList() {
  const ps = (S.plates && S.plates.printers) || (S.today && S.today.printers) || [];
  return ps.length ? ps : [{ name: "P1S", status: {} }];
}
const printerShort = (name, i) => (printerList().length > 1 ? `P${i + 1}` : name);
function printerState(pr) {
  const st = (pr && pr.status) || {};
  if (st.setup === "pending") return ["gray", "not connected yet"];
  if (["RUNNING", "PREPARE"].includes(st.state)) return ["green", `printing${st.minutes_left ? `, ${fmtDur(st.minutes_left)} left` : ""}`];
  if (st.state === "PAUSE") return ["amber", "paused"];
  if (st.state === "FAILED") return ["red", "failed"];
  if (pr && pr.updated_at && Date.now() - new Date(pr.updated_at) > 30 * 60000) return ["gray", "no recent status"];
  return ["blue", "free"];
}
// Builds the calendar for every printer: past plates from each printer's start/finish events, the plate printing now,
// then planned plates (in queue order) and items not on a plate yet. A plate pinned to a printer waits for that printer;
// an unpinned plate or item goes to whichever printer is free first. "Don't start before" times are respected.
function calBlocks() {
  const P = S.plates || {};
  const plates = P.plates || [];
  const lines = S.queue || [];
  const printers = printerList();
  const names = printers.map((p) => p.name);
  const all = (P.runs || (S.printers && S.printers.events) || []).slice().sort((a, b) => new Date(a.at) - new Date(b.at));
  const sched = S.ps && S.ps.schedule;
  const swap = (sched && sched.swap_min) || 10;
  const now = new Date();
  const blocks = [], used = new Set(), free = {};
  printers.forEach((pr) => {
    const st = pr.status || {};
    const running = ["RUNNING", "PAUSE", "PREPARE"].includes(st.state);
    // a "started" right after a pause of the same job is a resume, not a new plate
    const evs = all.filter((e) => (e.printer || names[0]) === pr.name).filter((e, i, arr) => {
      if (e.event !== "started") return true;
      const prev = arr.slice(0, i).reverse().find((x) => x.event === "started" || x.event === "finished" || x.event === "failed");
      return !(prev && prev.event === "started" && prev.job === e.job);
    });
    evs.forEach((e, i) => {
      if (e.event !== "started") return;
      let end = null, kind = "done";
      for (let j = i + 1; j < evs.length; j++) {
        const f = evs[j];
        if (f.event === "started") { end = new Date(f.at); break; }
        if ((f.event === "finished" || f.event === "failed") && f.job === e.job) { end = new Date(f.at); kind = f.event === "failed" ? "failed" : "done"; break; }
      }
      if (!end) {
        if (!running || normJob(st.job) !== normJob(e.job)) return;
        end = new Date(now.getTime() + (st.minutes_left || 0) * 60000); kind = "printing";
      }
      const plate = plates.find((p) => (!p.printer || p.printer === pr.name) && plateMatches(p, e.job));
      if (plate) used.add(plate.id);
      // "finished" may only be logged when the next plate starts; cap at the plate's expected time (else 4 h)
      let est = false;
      if (kind !== "printing") {
        const startNext = evs.some((x) => x.event === "started" && Math.abs(new Date(x.at) - end) < 3 * 60000);
        const expect = ((plate && plate.minutes) || 240) * 1.15 * 60000;
        if (startNext && end - new Date(e.at) > expect) { end = new Date(new Date(e.at).getTime() + expect); est = true; }
      }
      blocks.push({ key: `run-${pr.name}-${e.at}`, kind, start: new Date(e.at), end, est, title: plate ? plate.name : e.job, plate, job: e.job,
        printer: pr.name, pct: kind === "printing" ? st.progress_pct : null });
    });
    if (running && !blocks.some((b) => b.kind === "printing" && b.printer === pr.name)) {
      const plate = plates.find((p) => p.status === "printing" && (p.printer || names[0]) === pr.name) || plates.find((p) => plateMatches(p, st.job));
      const left = st.minutes_left || 0, pct = Number(st.progress_pct || 0);
      const start = plate && plate.started_at ? new Date(plate.started_at)
        : new Date(now.getTime() - (pct > 0 && pct < 100 ? (left * pct) / (100 - pct) : 30) * 60000);
      if (plate) used.add(plate.id);
      blocks.push({ key: `run-${pr.name}-now`, kind: "printing", start, end: new Date(now.getTime() + left * 60000), title: plate ? plate.name : st.job || "Printing now",
        plate, job: st.job, printer: pr.name, pct: st.progress_pct });
    }
    free[pr.name] = running ? new Date(now.getTime() + (st.minutes_left || 0) * 60000) : now;
  });
  // a plate marked printing that no printer reports (e.g. not connected yet) still holds its printer
  for (const p of plates.filter((x) => x.status === "printing" && !used.has(x.id))) {
    const pr = names.includes(p.printer) ? p.printer : names[0];
    const start = p.started_at ? new Date(p.started_at) : now;
    const end = new Date(Math.max(now.getTime() + 10 * 60000, start.getTime() + plateMinutes(p, sched) * 60000));
    blocks.push({ key: `plate-${p.id}`, kind: "printing", start, end, title: p.name, plate: p, printer: pr });
    used.add(p.id); free[pr] = end > free[pr] ? end : free[pr];
  }
  const pick = (pinned, after) => {
    const cands = names.includes(pinned) ? [pinned] : names;
    let best = cands[0], bestT = null;
    for (const n of cands) { const t = nextStart(new Date(Math.max(free[n], after || 0)), sched); if (!bestT || t < bestT) { best = n; bestT = t; } }
    return [best, bestT];
  };
  const place = (key, kind, title, min, pinned, after, extra) => {
    const [pr, start] = pick(pinned, after);
    const end = new Date(start.getTime() + (swap + min) * 60000);
    blocks.push({ key, kind, start, end, title, min, printer: pr, ...extra(end) });
    free[pr] = end;
  };
  for (const p of plates.filter((x) => x.status === "planned" && !used.has(x.id)).sort((a, b) => a.position - b.position)) {
    const items = p.items || [];
    place(`plate-${p.id}`, "planned", p.name, plateMinutes(p, sched), p.printer, p.start_after ? new Date(p.start_after) : null, (end) => ({ plate: p,
      late: items.some((l) => l.ship_by && end > new Date(l.ship_by)),
      waiting: items.some((l) => ["new", "proof_sent", "hold"].includes(l.stage)) }));
  }
  const plated = new Set(plates.flatMap((p) => (p.items || []).map((l) => l.id)));
  const rank = { to_print: 1, proof_sent: 2, new: 3 };
  const loose = lines.filter((l) => l.stage in rank && !l.pod && !plated.has(l.id) && !(l.plates || []).length)
    .sort((a, b) => rank[a.stage] - rank[b.stage] || a.position - b.position);
  for (const l of loose) place(`line-${l.id}`, "loose", `${l.buyer || "Buyer"}: ${shortTitle(l.item)}`, lineMinutes(l, sched), null, null,
    (end) => ({ line: l, late: l.ship_by ? end > new Date(l.ship_by) : false, waiting: l.stage !== "to_print" }));
  const lastT = Math.max(...Object.values(free).map((d) => d.getTime()));
  return { blocks, last: lastT > now.getTime() ? new Date(lastT) : null, loose, plates, printers };
}
function viewQueue() {
  const phone = window.innerWidth < 820;
  const C = calBlocks();
  const names = C.printers.map((p) => p.name);
  if (S.printerF && !names.includes(S.printerF)) S.printerF = "";
  const lanes = S.printerF ? [S.printerF] : names;
  // Fewer, wider days when each day is split into a lane per printer.
  const nDays = phone ? (lanes.length > 1 ? 2 : 3) : (lanes.length > 1 ? 4 : 7);
  const today = etDate();
  const first = addDays(today, (phone ? 0 : -1) + (S.calOff || 0));
  const days = Array.from({ length: nDays }, (_, i) => addDays(first, i));
  const shown = C.blocks.filter((b) => lanes.includes(b.printer));
  const sched = (S.ps && S.ps.schedule) || {};
  const nav = (label, aria, fn) => h("button", { class: "btn small", type: "button", "aria-label": aria, text: label, onclick: () => { fn(); render(); } });
  const lateN = shown.filter((b) => b.late).length;
  // One "now / next" card per printer instead of a run-on sentence.
  const nowNext = h("div", { class: "nownext" }, lanes.map((n) => {
    const i = names.indexOf(n), pr = C.printers[i];
    const bs = shown.filter((b) => b.printer === n);
    const now = bs.find((b) => b.kind === "printing");
    const next = bs.find((b) => b.kind === "planned" || b.kind === "loose");
    const [dot, txt] = pr ? printerState(pr) : ["", ""];
    const go = (b) => () => { S.calSel = b.key; render(); };
    return h("div", { class: "nn" },
      h("div", { class: "nn-h" }, h("span", { class: `dot ${dot}`, "aria-hidden": "true" }), h("b", { text: printerShort(n, i) }), h("span", { class: "sub", text: `${n} · ${txt}` })),
      now ? h("button", { class: "nn-row", type: "button", onclick: go(now) }, h("span", { class: "nn-k", text: "Now" }),
        h("span", { class: "nn-v", text: plateShort(now.title) }), h("span", { class: "sub", text: `until ${dowShort(now.end) === "today" ? "" : dowShort(now.end) + " "}${hm(now.end)}` }))
        : h("div", { class: "nn-row" }, h("span", { class: "nn-k", text: "Now" }), h("span", { class: "nn-v muted", text: "Free" })),
      next ? h("button", { class: "nn-row", type: "button", onclick: go(next) }, h("span", { class: "nn-k", text: "Next" }),
        h("span", { class: "nn-v", text: plateShort(next.title) }), h("span", { class: "sub", text: `${dowShort(next.start)} ${hm(next.start)}` }))
        : h("div", { class: "nn-row" }, h("span", { class: "nn-k", text: "Next" }), h("span", { class: "nn-v muted", text: "Nothing planned" })));
  }));
  const summary = (C.last && !S.printerF ? `Everything planned is done ~${dowShort(C.last)} ${hm(C.last)} ET` : "");
  const plateCount = C.plates.filter((p) => ["planned", "printing"].includes(p.status)).length;
  const multi = lanes.length > 1;
  const body = h("div", { class: "cal-scroll", id: "calscroll" },
    h("div", { class: "cal-head", style: { gridTemplateColumns: `52px repeat(${nDays}, minmax(0,1fr))` } },
      h("div", { class: "gut etlabel", text: "ET" }),
      days.map((d) => {
        const dt = dayStart(d);
        return h("div", { class: "dh" + (d === today ? " today" : "") },
          h("span", { text: dt.toLocaleDateString("en-US", { timeZone: TZ, weekday: "short" }) }),
          h("b", { text: dt.toLocaleDateString("en-US", { timeZone: TZ, day: "numeric" }) }),
          h("span", { class: "mon", text: dt.toLocaleDateString("en-US", { timeZone: TZ, month: "short" }) }),
          multi ? h("div", { class: "lanelbl" }, lanes.map((n) => h("span", { text: printerShort(n, names.indexOf(n)) }))) : null);
      })),
    h("div", { class: "cal-grid", style: { gridTemplateColumns: `52px repeat(${nDays}, minmax(0,1fr))`, height: `${24 * HOUR_PX}px` } },
      h("div", { class: "gut hours" }, Array.from({ length: 24 }, (_, i) => h("span", { style: { top: `${i * HOUR_PX}px` }, text: i ? `${i % 12 || 12} ${i < 12 ? "AM" : "PM"}` : "" }))),
      days.map((d) => dayCol(d, shown, sched, d === today, lanes))));
  body.addEventListener("scroll", () => { S.calScroll = body.scrollTop; }, { passive: true });
  requestAnimationFrame(() => {
    const el = $("#calscroll");
    if (!el) return;
    if (S.calScroll != null) el.scrollTop = S.calScroll;
    else { const hr = Number(new Date().toLocaleString("en-US", { timeZone: TZ, hour: "numeric", hourCycle: "h23" })); el.scrollTop = Math.max(0, (hr - 3) * HOUR_PX); }
  });
  const chip = (val, label, pr) => {
    const [dot, txt] = pr ? printerState(pr) : [null, null];
    return h("button", { class: "tab" + ((S.printerF || "") === val ? " on" : ""), type: "button", "aria-pressed": String((S.printerF || "") === val),
      onclick: () => { S.printerF = val; try { localStorage.setItem("hq-printer-filter", val); } catch {} render(); } },
      dot ? h("span", { class: `dot ${dot}`, "aria-hidden": "true" }) : null, label);
  };
  return h("div", {},
    h("div", { class: "head" },
      h("div", {}, h("div", { class: "eyebrow", text: "Print plates by time of day · Eastern time (ET)" }), h("h1", { text: "Print queue" })),
      h("div", { class: "actions" },
        nav("←", "Earlier days", () => { S.calOff = (S.calOff || 0) - nDays; }),
        nav("Today", "Back to today", () => { S.calOff = 0; S.calScroll = null; }),
        nav("→", "Later days", () => { S.calOff = (S.calOff || 0) + nDays; }),
        S.plates ? h("button", { class: "btn small primary", type: "button", text: "+ New plate", onclick: () => newPlate() }) : null,
        h("button", { class: "btn small", type: "button", text: S.showSched ? "Close schedule" : "Print schedule", onclick: () => { S.showSched = !S.showSched; render(); } }))),
    C.printers.length > 1 ? h("div", { class: "tabs" }, chip("", "All printers"), C.printers.map((p, i) => chip(p.name, `${printerShort(p.name, i)} · ${p.name}`, p))) : null,
    nowNext,
    summary || lateN ? h("div", { class: "sub calsum2" }, summary,
      lateN ? h("span", { class: "latetxt", text: `${summary ? " · " : ""}${lateN} ${lateN === 1 ? "plate misses" : "plates miss"} a ship-by date` }) : null) : null,
    S.showSched ? scheduleEditor() : null,
    h("div", { class: "calwrap" },
      h("div", { class: "card calcard" }, body,
        h("div", { class: "legend" },
          [["done", "Printed"], ["printing", "Printing now"], ["planned", `Planned plate${plateCount ? ` (${plateCount})` : ""}`], ["loose", "Not on a plate yet"], ["failed", "Failed"]]
            .map(([c, t]) => h("span", {}, h("i", { class: `blk-sw ${c}` }), t)),
          h("span", {}, h("i", { class: "blk-sw win" }), "When you can start a plate"),
          multi ? h("span", { text: `Each day: ${lanes.map((n) => `${printerShort(n, names.indexOf(n))} = ${n}`).join(", ")}` }) : null)),
      h("aside", { class: "calside" }, plateDetail(C), looseTray(C))));
}
const dowShort = (d) => etDate(d) === etDate() ? "today" : etDate(d) === etDate(new Date(Date.now() + 86400000)) ? "tomorrow"
  : d.toLocaleDateString("en-US", { timeZone: TZ, weekday: "short" });
// "PLATE TX2 - Jennifer Texas base (brown)" -> "TX2" for the block's first line, the rest below it.
const blkCode = (t) => plateShort(t).split(/ [-–] /)[0];
const blkRest = (t) => plateShort(t).split(/ [-–] /).slice(1).join(" - ");
const fmtDurShort = (m) => { m = Math.round(m); return m >= 60 ? `${Math.floor(m / 60)}h${m % 60 ? String(m % 60).padStart(2, "0") : ""}` : `${m}m`; };
function dayCol(ds, blocks, sched, isToday, lanes) {
  const d0 = dayStart(ds), d1 = dayStart(addDays(ds, 1)), span = d1 - d0, H = 24 * HOUR_PX;
  const y = (t) => ((t - d0) / span) * H;
  const wd = etParts(new Date(d0.getTime() + 12 * 3600000)).wd;
  const [yy, mm, dd] = ds.split("-").map(Number);
  const n = lanes.length;
  const kids = ((sched.days || {})[wd] || []).map(([a, b]) => {
    const t0 = y(etToDate(yy, mm, dd, a)), t1 = y(etToDate(yy, mm, dd, b));
    return h("div", { class: "win", style: { top: `${t0}px`, height: `${Math.max(0, t1 - t0)}px` } });
  });
  for (let i = 1; i < n; i++) kids.push(h("div", { class: "lanesep", style: { left: `${(i / n) * 100}%` } }));
  for (const b of blocks) {
    if (b.end <= d0 || b.start >= d1) continue;
    const s = Math.max(b.start, d0), e = Math.min(b.end, d1);
    const top = y(s), hgt = Math.max(22, y(e) - top);
    const items = b.plate ? (b.plate.items || []) : b.line ? [b.line] : [];
    const who = [...new Set(items.map((l) => l.buyer).filter(Boolean))].join(", ");
    const sel = S.calSel === b.key;
    const li = Math.max(0, lanes.indexOf(b.printer));
    const pos = n > 1 ? { left: `calc(${(li / n) * 100}% + 2px)`, right: "auto", width: `calc(${100 / n}% - 4px)` } : {};
    kids.push(h("button", { type: "button", class: `blk ${b.kind}${b.late ? " late" : ""}${b.waiting ? " waiting" : ""}${sel ? " sel" : ""}`,
      style: { top: `${top}px`, height: `${hgt}px`, ...pos },
      "aria-label": `${plateShort(b.title)}, ${b.printer || ""}, ${hm(b.start)} to ${hm(b.end)}`,
      onclick: () => { S.calSel = b.key; render(); } },
      h("b", { text: blkCode(b.title) }),
      hgt > 34 ? h("span", { text: `${fmtDurShort((b.end - b.start) / 60000)} · ${hm(b.start).replace(/:00/, "").replace(" AM", "a").replace(" PM", "p")}${b.pct != null ? ` · ${b.pct}%` : ""}` }) : null,
      hgt > 56 ? h("span", { class: "who", text: who || blkRest(b.title) }) : null,
      hgt > 76 && b.late ? h("span", { class: "who", text: "Misses ship-by" }) : null));
  }
  if (isToday) kids.push(h("div", { class: "nowline", style: { top: `${y(new Date())}px` } }));
  return h("div", { class: "daycol" + (isToday ? " today" : "") }, kids);
}
async function plateSave(p, msg) {
  const { data, error } = await sb.rpc("hq_plate_save", { p });
  if (error) { toast(error.message); return null; }
  await reloadView(); render(); if (msg) toast(msg);
  return data;
}
async function plateAssign(args, msg) {
  const { data, error } = await sb.rpc("hq_plate_assign", { p_plate_id: null, p_from: null, p_new_name: null, p_part: null, ...args });
  if (error) { toast(error.message); return null; }
  if (data && data.plate_id) S.calSel = `plate-${data.plate_id}`;
  await reloadView(); render(); if (msg) toast(msg);
  return data;
}
async function newPlate(line) {
  const c = line ? colors(line.item)[0] : "";
  const name = line ? `${line.buyer || "New"}${c ? ` (${String(c).toLowerCase()})` : ""}` : "New plate";
  if (line) return plateAssign({ p_queue_id: line.id, p_new_name: name }, "New plate made");
  const r = await plateSave({ name }, "New plate made");
  if (r && r.id) { S.calSel = `plate-${r.id}`; render(); }
}
function addToPlate(l, plates, label) {
  const open = plates.filter((p) => ["planned", "printing"].includes(p.status));
  const sel = h("select", { class: "select", "aria-label": `${label || "Add to a plate"}: ${l.buyer || ""}` },
    h("option", { value: "", text: label || "Add to plate…" }),
    open.map((p) => h("option", { value: String(p.id), text: plateShort(p.name) })),
    h("option", { value: "new", text: "+ New plate" }));
  sel.addEventListener("change", () => {
    if (!sel.value) return;
    if (sel.value === "new") newPlate(l);
    else plateAssign({ p_queue_id: l.id, p_plate_id: Number(sel.value) }, "Added to plate");
  });
  return sel;
}
function itemLine(l, plate) {
  return h("div", { class: "pitem" },
    h("div", { class: "grow" },
      h("a", { class: "t qlink", href: etsyOrderUrl(l.receipt_id), target: "_blank", rel: "noopener", text: `${l.buyer || "Buyer"} · ${shortTitle(l.item)}` }),
      h("div", { class: "sub", text: [l.part, colors(l.item).join(" + "), l.item && l.item.personalization ? `"${l.item.personalization}"` : null, shipLabel(l.ship_by)].filter(Boolean).join(" · ") }),
      l.reason ? h("div", { class: "sub remake", text: `Remake: ${l.reason}` }) : null,
      tagRow(lineTags(l, { noPlate: true }))),
    plate && plate.status !== "printing" ? h("button", { class: "btn icon small", type: "button", "aria-label": `Take ${l.buyer || "item"} off this plate`, text: "×",
      onclick: () => plateAssign({ p_queue_id: l.id, p_from: plate.id }, "Taken off the plate") }) : null);
}
function plateDetail(C) {
  const b = C.blocks.find((x) => x.key === S.calSel) || C.blocks.find((x) => x.kind === "printing") || C.blocks.find((x) => x.kind === "planned");
  if (!b) return h("section", { class: "card" }, h("div", { class: "empty", text: "Tap a block on the calendar to see what's on that plate." }));
  const p = b.plate;
  const when = `${dowShort(b.start)} ${hm(b.start)} – ${etDate(b.end) !== etDate(b.start) ? dowShort(b.end) + " " : ""}${hm(b.end)} ET${b.est ? " (finish time estimated)" : ""}`;
  const label = { done: "Printed", failed: "Failed", printing: "Printing now", planned: "Planned", loose: "Not on a plate yet" }[b.kind];
  const head = h("div", { class: "card-h" }, h("h2", { text: plateShort(b.title) }), h("span", { class: `pill ${b.kind === "printing" ? "RUNNING" : b.kind === "failed" ? "FAILED" : b.kind === "loose" ? "proof_sent" : b.kind === "planned" ? "to_print" : ""}`, text: label }));
  const prIdx = C.printers.findIndex((x) => x.name === b.printer);
  const meta = h("div", { class: "sub", text: `${b.printer ? `${C.printers.length > 1 ? printerShort(b.printer, prIdx) + " · " : ""}${b.printer}${p && !p.printer && b.kind === "planned" ? " (first free)" : ""} · ` : ""}${when}${b.min ? ` · ${fmtDur(b.min)}` : ""}${b.late ? " · misses a ship-by date" : ""}${b.waiting ? " · waiting on a proof" : ""}` });
  if (b.line) {
    const l = b.line;
    return h("section", { class: "card" }, head, meta, itemLine(l), itemDetail(l.item) ? h("div", { class: "kv", text: itemDetail(l.item) } ) : null,
      S.plates ? h("div", { class: "ctl" }, addToPlate(l, C.plates)) : null);
  }
  if (!p) return h("section", { class: "card" }, head, meta, h("div", { class: "sub", text: b.job ? `Bambu plate name: ${b.job}` : "" }),
    S.plates ? h("div", { class: "sub", style: { marginTop: "8px" }, text: "No plate card matches this print. Plates are matched by name, so name the plate in Bambu Studio the same way." }) : null);
  const items = p.items || [];
  const name = h("input", { class: "input", value: p.name, "aria-label": "Plate name (match the Bambu plate name)" });
  const prSel = h("select", { class: "select", "aria-label": "Printer for this plate" }, h("option", { value: "", text: "Whichever printer is free first" }),
    C.printers.map((x, i) => { const o = h("option", { value: x.name, text: `${printerShort(x.name, i)} · ${x.name}` }); if (x.name === p.printer) o.selected = true; return o; }));
  prSel.addEventListener("change", () => plateSave({ id: p.id, printer: prSel.value }, "Printer saved"));
  const localVal = (iso) => { if (!iso) return ""; const d = new Date(iso); const z = (n) => String(n).padStart(2, "0");
    return `${d.getFullYear()}-${z(d.getMonth() + 1)}-${z(d.getDate())}T${z(d.getHours())}:${z(d.getMinutes())}`; };
  const after = h("input", { class: "input", type: "datetime-local", value: localVal(p.start_after), "aria-label": "Don't start before" });
  after.addEventListener("change", () => plateSave({ id: p.id, start_after: after.value ? new Date(after.value).toISOString() : "" }, "Start time saved"));
  name.addEventListener("change", () => plateSave({ id: p.id, name: name.value }, "Plate renamed"));
  const mins = h("input", { class: "input mins", type: "number", min: "0", max: "2880", step: "5", inputmode: "numeric", value: p.minutes != null ? String(p.minutes) : "",
    placeholder: String(plateMinutes({ items }, S.ps && S.ps.schedule)), "aria-label": "Print time for the whole plate, minutes" });
  mins.addEventListener("change", () => plateSave({ id: p.id, minutes: mins.value.trim() === "" ? "" : String(Math.round(Number(mins.value))) }, "Print time saved"));
  const file = h("input", { class: "input", value: p.file_path || "", placeholder: "~/Desktop/Etsy Prints/…/plate.3mf", "aria-label": "Print file on your Mac" });
  file.addEventListener("change", () => plateSave({ id: p.id, file_path: file.value }, "File path saved"));
  const notes = h("textarea", { class: "textarea", rows: "2", placeholder: "Filament slots, settings", "aria-label": "Plate notes" });
  notes.value = p.notes || "";
  notes.addEventListener("change", () => plateSave({ id: p.id, notes: notes.value }, "Notes saved"));
  const planned = C.plates.filter((x) => x.status === "planned").sort((a, c) => a.position - c.position);
  const idx = planned.findIndex((x) => x.id === p.id);
  const moveTo = (j) => {
    const o = planned[j]; if (!o) return;
    const beyond = planned[j + (j > idx ? 1 : -1)];
    plateSave({ id: p.id, position: String(beyond ? (o.position + beyond.position) / 2 : o.position + (j > idx ? 1 : -1)) }, "Moved");
  };
  const loose = C.loose;
  return h("section", { class: "card" }, head, meta,
    p.image_url ? h("img", { class: "plateimg", src: p.image_url, alt: `Plate preview: ${p.name}` }) : null,
    p.colors ? h("div", { class: "sub", text: `Filament: ${p.colors}` }) : null,
    p.start_after && p.status === "planned" && new Date(p.start_after) > new Date() ? h("div", { class: "sub", text: `Not before ${dowShort(new Date(p.start_after))} ${hm(new Date(p.start_after))} ET` }) : null,
    p.notes ? h("div", { class: "sub", text: p.notes }) : null,
    h("div", { class: "pitems" }, items.length ? items.map((l) => itemLine(l, p)) : h("div", { class: "empty", text: "No items on this plate yet." })),
    loose.length && p.status !== "done" ? h("div", { class: "ctl" }, addToThis(p, loose)) : null,
    p.file_path ? pathRow(p.file_path) : null,
    h("div", { class: "ctl stat-btns" },
      p.status === "planned" ? [
        h("button", { class: "btn small", type: "button", text: "↑ Earlier", disabled: idx <= 0, onclick: () => moveTo(idx - 1) }),
        h("button", { class: "btn small", type: "button", text: "↓ Later", disabled: idx < 0 || idx >= planned.length - 1, onclick: () => moveTo(idx + 1) }),
        h("button", { class: "btn small primary", type: "button", text: "Started printing", onclick: () => plateSave({ id: p.id, status: "printing" }, "Marked as printing") })] : null,
      p.status === "printing" ? [
        h("button", { class: "btn small primary", type: "button", text: "Printed", onclick: () => plateSave({ id: p.id, status: "done" }, "Plate done, items moved to Printed") }),
        h("button", { class: "btn small", type: "button", text: "Failed", onclick: () => plateSave({ id: p.id, status: "failed" }, "Marked failed") })] : null,
      p.status === "failed" ? h("button", { class: "btn small", type: "button", text: "Print again", onclick: () => plateSave({ id: p.id, status: "planned" }, "Back in the queue") }) : null),
    h("details", { class: "notes" }, h("summary", { text: "Edit plate" }),
      h("label", { class: "field" }, h("span", { text: "Name (same as the Bambu plate name, so it's matched automatically)" }), name),
      h("label", { class: "field" }, h("span", { text: "Printer" }), prSel),
      h("label", { class: "field" }, h("span", { text: "Don't start before (your time)" }), after),
      h("label", { class: "field" }, h("span", { text: "Print time for the plate (minutes)" }), mins),
      h("label", { class: "field" }, h("span", { text: "Print file on your Mac" }), file),
      h("label", { class: "field" }, h("span", { text: "Notes" }), notes),
      p.status !== "printing" ? h("button", { class: "linkbtn danger", type: "button", text: "Delete this plate", onclick: async () => {
        const { error } = await sb.rpc("hq_plate_delete", { p_id: p.id });
        if (error) { toast(error.message); return; }
        S.calSel = null; await reloadView(); render(); toast("Plate deleted; its items are back in the tray");
      } }) : null));
}
function addToThis(p, loose) {
  const sel = h("select", { class: "select", "aria-label": "Add an item to this plate" },
    h("option", { value: "", text: "+ Add an item to this plate…" }),
    loose.map((l) => h("option", { value: String(l.id), text: `${l.buyer || "Buyer"} · ${shortTitle(l.item)}${colors(l.item)[0] ? ` (${colors(l.item)[0]})` : ""}` })));
  sel.addEventListener("change", () => { if (sel.value) plateAssign({ p_queue_id: Number(sel.value), p_plate_id: p.id }, "Added to plate"); });
  return sel;
}
function looseTray(C) {
  const loose = C.loose;
  const tips = plateTips(loose);
  return h("section", { class: "card" },
    h("div", { class: "card-h" }, h("h2", { text: "Not on a plate yet" }), h("span", { class: "sub", text: String(loose.length) })),
    tips.map((t) => h("div", { class: "tip", text: t })),
    loose.length ? loose.map((l) => h("div", { class: "pitem" },
      h("div", { class: "grow" },
        h("a", { class: "t qlink", href: etsyOrderUrl(l.receipt_id), target: "_blank", rel: "noopener", text: `${l.buyer || "Buyer"} · ${shortTitle(l.item)}` }),
        h("div", { class: "sub", text: [colors(l.item).join(" + "), STAGE_NAME[l.stage], shipLabel(l.ship_by)].filter(Boolean).join(" · ") }),
        tagRow(lineTags(l, { noPlate: true })),
        S.plates ? h("div", { class: "ctl" }, addToPlate(l, C.plates)) : null)))
      : h("div", { class: "empty", text: "Every open item is on a plate." }));
}

function minutesInput(l) {
  const sched = S.ps && S.ps.schedule;
  const inp = h("input", { class: "input mins", type: "number", min: "0", max: "2880", step: "5", inputmode: "numeric",
    "aria-label": "Print time in minutes for this item", title: "Print time (minutes). Clear to use the product's time.",
    placeholder: String(l.product_min != null ? l.product_min : (sched && sched.default_min) || 120) });
  if (l.print_min != null) inp.value = String(l.print_min);
  inp.addEventListener("change", async () => {
    const v = inp.value.trim() === "" ? null : Math.max(0, Math.min(2880, Math.round(Number(inp.value))));
    const { error } = await sb.rpc("hq_queue_set_minutes", { p_id: l.id, p_minutes: v });
    if (error) { toast(error.message); return; }
    await reloadView(); render(); toast(v == null ? "Using the product's print time" : `Print time set to ${fmtDur(v)}`);
  });
  return h("label", { class: "minwrap" }, inp, h("span", { text: "min" }));
}
// "07:00-08:30, 17:30-23:00" <-> [["07:00","08:30"],["17:30","23:00"]]
const winText = (ws) => (ws || []).map(([a, b]) => `${a}-${b}`).join(", ");
function parseWins(t) {
  if (!t.trim() || /^off$/i.test(t.trim())) return [];
  return t.split(",").map((x) => {
    const m = x.trim().match(/^(\d{1,2})(?::(\d\d))?\s*-\s*(\d{1,2})(?::(\d\d))?$/);
    if (!m) throw new Error(`Can't read "${x.trim()}". Use 17:30-23:00.`);
    const f = (hh, mm) => { if (+hh > 24 || +(mm || 0) > 59) throw new Error(`Bad time in "${x.trim()}"`); return `${String(+hh).padStart(2, "0")}:${mm || "00"}`; };
    const a = f(m[1], m[2]), b = f(m[3], m[4]);
    if (b <= a) throw new Error(`"${x.trim()}" ends before it starts.`);
    return [a, b];
  });
}
function scheduleEditor() {
  const sched = (S.ps && S.ps.schedule) || { days: {}, swap_min: 10, default_min: 120 };
  const names = { mon: "Monday", tue: "Tuesday", wed: "Wednesday", thu: "Thursday", fri: "Friday", sat: "Saturday", sun: "Sunday" };
  const inputs = {};
  const swap = h("input", { class: "input", type: "number", min: "0", max: "120", value: String(sched.swap_min ?? 10), "aria-label": "Minutes to clear a plate and start the next" });
  const save = h("button", { class: "btn primary", type: "button", text: "Save schedule" });
  save.addEventListener("click", async () => {
    try {
      const days = {};
      for (const k of Object.keys(names)) days[k] = parseWins(inputs[k].value);
      const next = { ...sched, days, swap_min: Math.max(0, Math.min(120, Math.round(Number(swap.value) || 0))) };
      const { error } = await sb.rpc("hq_set_print_schedule", { p: next });
      if (error) throw error;
      await loadPrintSettings(); render(); toast("Schedule saved");
    } catch (e) { toast(e.message); }
  });
  const prods = ((S.ps && S.ps.products) || []);
  return h("section", { class: "card", style: { marginBottom: "16px" } },
    h("div", { class: "card-h" }, h("h2", { text: "Print schedule" })),
    h("div", { class: "sub", text: "When you can start or swap a plate (Eastern time). Prints can run outside these times, like overnight; the next plate waits for your next window. Write \"off\" for a day you don't print." }),
    h("div", { class: "schedgrid" }, Object.entries(names).map(([k, label]) => {
      inputs[k] = h("input", { class: "input", value: winText((sched.days || {})[k]) || "off", "aria-label": `${label} print times` });
      return h("label", { class: "field" }, h("span", { text: label }), inputs[k]);
    }),
    h("label", { class: "field" }, h("span", { text: "Minutes to swap a plate" }), swap)),
    save,
    h("div", { class: "card-h", style: { marginTop: "18px" } }, h("h2", { text: "Print time per product" })),
    h("div", { class: "sub", text: "Minutes per item. A single item in the queue can override this. Tick Printify for items you don't print." }),
    prods.map((p) => {
      const m = h("input", { class: "input mins", type: "number", min: "0", max: "2880", step: "5", value: p.minutes != null ? String(p.minutes) : "",
        placeholder: String(sched.default_min || 120), "aria-label": `Print minutes for ${p.label}` });
      const pod = h("input", { type: "checkbox", "aria-label": `${p.label} is made by Printify` }); pod.checked = !!p.pod;
      const saveP = async () => {
        const v = m.value.trim() === "" ? (sched.default_min || 120) : Math.max(0, Math.min(2880, Math.round(Number(m.value))));
        const { error } = await sb.rpc("hq_set_print_time", { p_listing_id: p.listing_id, p_minutes: v, p_pod: pod.checked, p_label: p.label });
        if (error) { toast(error.message); return; }
        await Promise.all([loadPrintSettings(), reloadView()]); render(); toast("Print time saved");
      };
      m.addEventListener("change", saveP); pod.addEventListener("change", saveP);
      return h("div", { class: "row" },
        h("div", { class: "grow" }, h("div", { class: "t", text: itemTitle({ title: p.label }) }),
          h("div", { class: "sub", text: p.pod ? "Made by Printify" : p.set ? fmtDur(p.minutes) : "No time set yet (using the default)" })),
        h("label", { class: "minwrap" }, m, h("span", { text: "min" })),
        h("label", { class: "podwrap" }, pod, h("span", { text: "Printify" })));
    }));
}

async function update(l, patch) {
  const { error } = await sb.rpc("hq_queue_update", { p_id: l.id, p_stage: null, p_notes: null, p_position: null, ...patch });
  if (error) { toast(error.message); return; }
  await reloadView(); render();
  if ("p_stage" in patch) toast(`Moved to ${STAGE_NAME[patch.p_stage]}`);
}

// ---------------------------------------------------------------- Ideas (mirror of the shared Ideas sheet)
function ideaStatusClass(s) {
  s = String(s || "").toLowerCase();
  if (/live|listed|posted|sold|published/.test(s)) return "printing";
  if (/drop|reject|skip|no\b|kill|pass/.test(s)) return "hold";
  if (/test|design|progress|draft|making|proto/.test(s)) return "proof_sent";
  return "";
}
function linkify(text) {
  const parts = String(text || "").split(/(https?:\/\/[^\s,;)]+)/g);
  let n = 0;
  return parts.map((p) => /^https?:\/\//.test(p)
    ? h("a", { href: p, target: "_blank", rel: "noopener noreferrer", text: (() => { try { return new URL(p).hostname.replace(/^www\./, ""); } catch { return `link ${++n}`; } })() })
    : p);
}
function viewIdeas() {
  const all = (S.ops && S.ops.ideas) || [];
  const f = S.ideaF;
  const by = {};
  for (const i of all) { const k = i.submitter || "Unknown"; by[k] = (by[k] || 0) + 1; }
  const statuses = [...new Set(all.map((i) => i.status).filter(Boolean))].sort();
  const sync = S.ops && S.ops.snapshots && S.ops.snapshots.ideas_sync;
  const listed = all.filter((i) => ideaStatusClass(i.status) === "printing").length;
  const sold = all.reduce((s, i) => s + (Number(i.units_sold) || 0), 0);
  const todayStr = etDate();
  const newToday = all.filter((i) => String(i.date_added || "").slice(0, 10) === todayStr).length;
  const wrap = h("div", { class: "ideas" });
  const fill = () => {
    const q = f.q.trim().toLowerCase();
    const rows = all.filter((i) => (!f.who || (i.submitter || "Unknown") === f.who) && (!f.status || i.status === f.status) &&
      (!q || [i.idea, i.type, i.fits, i.design, i.demand, i.notes].join(" ").toLowerCase().includes(q)));
    const cols = [["Idea", "idea"], ["By", "submitter"], ["Status", "status"], ["Type", "type"], ["Effort", "effort"], ["Added", "date_added"], ["Sold", "units_sold"],
      ["Listing", "listing_url"], ["Demand & market gap", "demand"], ["Design & next step", "design"], ["Fits / related", "fits"], ["Results / notes", "notes"], ["Sources", "sources"]];
    wrap.replaceChildren(h("div", { class: "sub", style: { margin: "0 0 8px" }, text: `${rows.length} of ${all.length} ideas` }),
      h("div", { class: "tablewrap" }, h("table", { class: "itable" },
        h("thead", {}, h("tr", {}, cols.map(([t]) => h("th", { scope: "col", text: t })))),
        h("tbody", {}, rows.map((i) => h("tr", { onclick: (e) => { if (e.target.tagName !== "A") e.currentTarget.classList.toggle("open"); } },
          cols.map(([t, k]) => {
            const v = i[k];
            let cell;
            if (k === "status") cell = v ? h("span", { class: `pill ${ideaStatusClass(v)}`, text: v }) : "";
            else if (k === "listing_url") cell = v ? (/^\d+$/.test(String(v)) ? h("a", { href: etsyListingUrl(v), target: "_blank", rel: "noopener", text: "On Etsy ↗" }) : linkify(v)) : "";
            else if (k === "sources") cell = linkify(v);
            else if (k === "date_added") cell = v ? fmtDay(String(v).length === 10 ? `${v}T12:00:00Z` : v) : "";
            else cell = v == null ? "" : String(v);
            const long = ["demand", "design", "fits", "notes", "sources"].includes(k);
            return h("td", { "data-label": t, class: long ? "long" : k === "idea" ? "ideacell" : "" }, long || k === "idea" ? h("div", { class: "clamp" }, cell) : cell);
          })))))));
  };
  const chip = (who, n) => h("button", { class: "tab" + (f.who === who ? " on" : ""), type: "button", "aria-pressed": String(f.who === who),
    text: `${who || "Everyone"} (${n})`, onclick: () => { f.who = who; render(); } });
  const status = h("select", { class: "select", "aria-label": "Filter by status" }, h("option", { value: "", text: "Any status" }),
    statuses.map((s) => { const o = h("option", { value: s, text: s }); if (s === f.status) o.selected = true; return o; }));
  status.addEventListener("change", () => { f.status = status.value; fill(); });
  const search = h("input", { class: "input", type: "search", placeholder: "Search ideas", value: f.q, "aria-label": "Search ideas" });
  search.addEventListener("input", () => { f.q = search.value; fill(); });
  fill();
  return h("div", {},
    h("div", { class: "head" },
      h("div", {}, h("div", { class: "eyebrow", text: `From the shared Ideas sheet${sync ? ` · copied ${ago(sync._updated_at || sync.at)}` : ""}` }), h("h1", { text: "Ideas" })),
      h("div", { class: "actions" }, h("a", { class: "btn", href: "https://docs.google.com/spreadsheets/d/1Ct0xbvxWKjNf-NqusVelJ5rOdqWy6YzQrk1k5q7MteA/edit", target: "_blank", rel: "noopener", style: { display: "inline-flex", alignItems: "center", textDecoration: "none" }, text: "Open the sheet ↗" }))),
    h("section", { class: "grid kpis" },
      kpi("Ideas", String(all.length), newToday ? `${newToday} added today` : "none added today", newToday ? "good" : ""),
      kpi("Listed", String(listed), "status says live or listed", ""),
      kpi("Units sold", String(sold), "from the sheet's Units sold", sold ? "good" : ""),
      kpi("Submitters", String(Object.keys(by).length), Object.entries(by).sort((a, b) => b[1] - a[1]).slice(0, 2).map(([k, n]) => `${k} ${n}`).join(", "), "")),
    h("div", { class: "tabs" }, chip("", all.length), Object.entries(by).sort((a, b) => b[1] - a[1]).map(([k, n]) => chip(k, n))),
    h("div", { class: "filters" }, search, status),
    h("div", { class: "card" }, all.length ? wrap : h("div", { class: "empty", text: "The ideas list hasn't been copied in yet." })));
}

// ---------------------------------------------------------------- Agents & jobs: did everything run today?
const JOB_NAMES = {
  "radar-ingest-every-5-min": ["Trend Radar news fetch", "every 5 minutes"],
  "radar-cleanup-daily": ["Trend Radar cleanup", "daily"],
  "hq-etsy-every-10-min": ["Etsy order sync", "every 10 minutes"],
};
const DEVICE_NAMES = { mac: ["Mac", "sends Etsy orders as a backup"], pi: ["Raspberry Pi", "sends printer status 24/7"] };
function opsFeed(O) {
  const day0 = new Date(O.day_start || dayStart(etDate()));
  const isToday = (t) => t && new Date(t) >= day0;
  const feed = [];
  for (const a of O.activity || []) if (isToday(a.at)) feed.push({ at: a.at, ok: !/fail|error/i.test(a.text), who: a.source, text: a.text, link: a.link });
  for (const e of O.printer_events || []) if (isToday(e.at) && e.event !== "paused")
    feed.push({ at: e.at, ok: e.event !== "failed", who: "Printer", text: `${e.event === "started" ? "Started" : e.event === "finished" ? "Finished" : "Failed"} ${plateShort(e.job)}` });
  for (const o of O.new_orders || []) if (isToday(o.at)) feed.push({ at: o.at, ok: true, who: "Etsy", text: `New order from ${o.buyer || "a buyer"}: ${shortTitle({ title: o.title })}`, link: etsyOrderUrl(o.receipt_id) });
  for (const k of O.api_keys || []) if (Number(k.today) > 0) feed.push({ at: k.last_used_at, ok: true, who: k.name, text: `Read the Trend Radar ${k.today} ${Number(k.today) === 1 ? "time" : "times"}` });
  for (const j of O.cron || []) {
    const [name] = JOB_NAMES[j.jobname] || [j.jobname];
    if (Number(j.ok_today) > 0) feed.push({ at: j.last_ok, ok: true, who: "Cloud", text: `${name} ran ${j.ok_today} ${Number(j.ok_today) === 1 ? "time" : "times"}` });
    if (Number(j.failed_today) > 0) feed.push({ at: j.last_ok || O.now, ok: false, who: "Cloud", text: `${name} failed ${j.failed_today} ${Number(j.failed_today) === 1 ? "time" : "times"}` });
  }
  for (const s of ((O.snapshots || {}).schedules || {}).items || []) if (isToday(s.last_run))
    feed.push({ at: s.last_run, ok: !/fail|error/i.test(s.last_status || ""), who: "Claude", text: `${s.name}${s.last_status ? ` (${String(s.last_status).toLowerCase()})` : ""}` });
  return feed.sort((a, b) => new Date(b.at) - new Date(a.at));
}
function feedRow(f) {
  return h("div", { class: "feedrow" },
    h("span", { class: `dot ${f.ok ? "green" : "red"}`, "aria-label": f.ok ? "OK" : "Problem" }),
    h("span", { class: "ftime", text: hm(new Date(f.at)) }),
    h("div", { class: "grow" }, f.link ? h("a", { class: "t qlink", href: f.link, target: "_blank", rel: "noopener noreferrer", text: f.text }) : h("div", { class: "t", text: f.text }),
      h("div", { class: "sub", text: f.who })));
}
function statusDot(state) { return h("span", { class: `dot ${state}`, "aria-hidden": "true" }); }
function viewOps() {
  const O = S.ops || {};
  const day0 = new Date(O.day_start || dayStart(etDate()));
  const isToday = (t) => t && new Date(t) >= day0;
  const feed = opsFeed(O);
  const fails = feed.filter((f) => !f.ok).length;
  const keys = O.api_keys || [];
  const activeKeys = keys.filter((k) => Number(k.today) > 0 || isToday(k.last_used_at)).length;
  const sch = (O.snapshots || {}).schedules;
  const ideas = O.ideas || [];
  const todayStr = etDate();
  const ideasBy = {};
  for (const i of ideas) if (String(i.date_added || "").slice(0, 10) === todayStr) { const k = (i.submitter || "").toLowerCase(); ideasBy[k] = (ideasBy[k] || 0) + 1; }
  const ideasFor = (name) => Object.entries(ideasBy).filter(([k]) => k && (name.toLowerCase().includes(k) || k.includes(name.toLowerCase().split(" ")[0]))).reduce((s, [, n]) => s + n, 0);
  const row = (state, title, sub, right) => h("div", { class: "row" }, statusDot(state), h("div", { class: "grow" }, h("div", { class: "t", text: title }), h("div", { class: "sub", text: sub })),
    right ? h("span", { class: "sub strong", text: right }) : null);
  return h("div", {},
    h("div", { class: "head" }, h("div", {}, h("div", { class: "eyebrow", text: "Did everything run today?" }), h("h1", { text: "Agents & jobs" }))),
    h("section", { class: "grid kpis" },
      kpi("Ran OK today", String(feed.filter((f) => f.ok).length), "things in the feed below", "good"),
      kpi("Problems today", String(fails), fails ? "see the red rows" : "none", fails ? "bad" : "good"),
      kpi("Agents active", `${activeKeys} of ${keys.length}`, "used their Radar key today", activeKeys ? "good" : "warn"),
      kpi("Ideas added today", String(Object.values(ideasBy).reduce((s, n) => s + n, 0)), "in the Ideas sheet", "")),
    h("div", { class: "grid two" },
      h("section", { class: "card" },
        h("div", { class: "card-h" }, h("h2", { text: "Other agents" }), h("span", { class: "sub", text: "Radar API keys" })),
        keys.length ? keys.map((k) => {
          const ran = Number(k.today) > 0 || isToday(k.last_used_at), n = ideasFor(k.name);
          return row(ran ? "green" : k.last_used_at ? "amber" : "gray", k.name,
            `${ran ? "Ran today" : k.last_used_at ? `Last ran ${ago(k.last_used_at)}` : "Never used its key"}${n ? ` · ${n} new ${n === 1 ? "idea" : "ideas"}` : ""}`,
            `${k.today || 0} today · ${k.week || 0} this week`);
        }) : h("div", { class: "empty", text: "No agent keys yet." }),
        h("div", { class: "sub", style: { marginTop: "8px" }, text: "Counted since Dec 20. An agent that reads the Radar another way won't show here." })),
      h("section", { class: "card" },
        h("div", { class: "card-h" }, h("h2", { text: "Claude's schedules" }), sch ? h("span", { class: "sub", text: `checked ${ago(sch._updated_at || sch.at)}` }) : null),
        sch && (sch.items || []).length ? sch.items.map((s) => {
          const bad = /fail|error/i.test(s.last_status || "");
          return row(bad ? "red" : isToday(s.last_run) ? "green" : "gray", s.name,
            `${s.when || ""}${s.last_run ? ` · last ran ${fmtDayTime(s.last_run)}${s.last_status ? ` (${String(s.last_status).toLowerCase()})` : ""}` : ""}`,
            s.next_run ? `next ${dowShort(new Date(s.next_run))} ${hm(new Date(s.next_run))}` : null);
        }) : h("div", { class: "empty", text: "Claude reports its schedules here." }))),
    h("div", { class: "grid two" },
      h("section", { class: "card" },
        h("div", { class: "card-h" }, h("h2", { text: "Today's feed" }), h("span", { class: "sub", text: String(feed.length) })),
        feed.length ? feed.slice(0, 60).map(feedRow) : h("div", { class: "empty", text: "Nothing has run yet today." })),
      h("div", { class: "grid", style: { alignContent: "start" } },
        h("section", { class: "card" },
          h("div", { class: "card-h" }, h("h2", { text: "Cloud jobs" })),
          (O.cron || []).map((j) => {
            const [name, every] = JOB_NAMES[j.jobname] || [j.jobname, j.schedule];
            return row(Number(j.failed_today) > 0 ? "red" : isToday(j.last_ok) ? "green" : "gray", name,
              `${every} · last OK ${ago(j.last_ok)}`, `${j.ok_today || 0} OK${Number(j.failed_today) ? ` · ${j.failed_today} failed` : ""}`);
          }),
          O.radar_today ? h("div", { class: "sub", style: { marginTop: "8px" }, text: `Trend Radar today: ${O.radar_today.ok} of ${O.radar_today.fetches} feed checks OK, ${O.radar_today.new_items} new stories.` }) : null),
        h("section", { class: "card" },
          h("div", { class: "card-h" }, h("h2", { text: "Devices" })),
          (O.devices || []).map((d) => {
            const [name, what] = DEVICE_NAMES[d.name] || [d.name, ""];
            const fresh = d.last_used_at && Date.now() - new Date(d.last_used_at) < 30 * 60000;
            return row(fresh ? "green" : d.last_used_at ? "amber" : "gray", name, `${what} · last check-in ${ago(d.last_used_at)}`);
          }),
          h("div", { class: "sub", style: { marginTop: "8px" }, text: "The Mac can sleep: the cloud syncs Etsy orders on its own." })),
        alertsCard())));
}

// Etsy alerts (webhooks): status, the signing secret (write-only), and sold-out alerts to dismiss.
function alertsCard() {
  const A = S.alerts || {}, last = A.last;
  const alerts = (((S.today && S.today.snapshots) || (S.ops && S.ops.snapshots) || {}).alerts || {});
  const soldOut = alerts.sold_out || [], lowReviews = alerts.low_reviews || [];
  const input = h("input", { class: "input", type: "password", autocomplete: "off", placeholder: "whsec_…", "aria-label": "Etsy webhook signing secret" });
  const save = h("button", { class: "btn", type: "button", style: { whiteSpace: "nowrap" }, text: A.secret_set ? "Replace secret" : "Save secret" });
  save.addEventListener("click", async () => {
    const { error } = await sb.rpc("hq_set_webhook_secret", { p: input.value });
    if (error) { toast(error.message || "Couldn't save it."); return; }
    input.value = ""; toast("Secret saved"); await loadOps(); render();
  });
  const st = !A.secret_set ? ["gray", "Not set up yet", "Add the endpoint in Etsy's Webhook Portal, then paste its signing secret here."]
    : last ? ["green", "Receiving alerts", `Last: ${last.type} ${ago(last.at)} · ${A.count_7d || 0} in 7 days`]
    : ["amber", "Secret saved, no alerts yet", "The first one comes with the next order, shipment or delivery."];
  return h("section", { class: "card" },
    h("div", { class: "card-h" }, h("h2", { text: "Etsy alerts" }), h("span", { class: "sub", text: "delivered, orders, sold out, low reviews" })),
    h("div", { class: "row" }, statusDot(st[0]), h("div", { class: "grow" }, h("div", { class: "t", text: st[1] }), h("div", { class: "sub", text: st[2] }))),
    soldOut.map((a) => {
      const b = h("button", { class: "btn small", type: "button", text: "Dismiss" });
      b.addEventListener("click", async () => { const { error } = await sb.rpc("hq_alert_dismiss", { p_listing_id: a.listing_id });
        if (error) toast(error.message || "Couldn't dismiss it."); else { await loadToday(); await loadOps(); render(); } });
      return h("div", { class: "row" }, statusDot("red"), h("div", { class: "grow" }, h("div", { class: "t", text: `Sold out: ${a.title || "listing"}` }),
        h("a", { class: "sub", href: `https://www.etsy.com/your/shops/me/listing-editor/edit/${encodeURIComponent(a.listing_id)}`, target: "_blank", rel: "noopener noreferrer", text: "Restock on Etsy" })), b);
    }),
    lowReviews.map((a) => {
      const b = h("button", { class: "btn small", type: "button", text: "Dismiss" });
      b.addEventListener("click", async () => { const { error } = await sb.rpc("hq_review_dismiss", { p_transaction_id: a.transaction_id });
        if (error) toast(error.message || "Couldn't dismiss it."); else { await loadToday(); await loadOps(); render(); } });
      return h("div", { class: "row" }, statusDot("red"), h("div", { class: "grow" }, h("div", { class: "t", text: `${a.rating}-star review: ${a.title || "listing"}` }),
        a.review ? h("div", { class: "sub", text: `"${a.review}"` }) : null,
        h("a", { class: "sub", href: "https://www.etsy.com/your/shops/me/reviews", target: "_blank", rel: "noopener noreferrer", text: "Open reviews on Etsy" })), b);
    }),
    h("div", { class: "row", style: { gap: "8px" } }, input, save),
    h("div", { class: "sub", style: { marginTop: "8px" }, text: "The secret is stored privately and never shown again. The 10-minute sync still runs as a backup." }));
}

// ---------------------------------------------------------------- Printers
function viewPrinters() {
  const P = S.printers || {};
  const ps = P.printers || [];
  const ev = P.events || [];
  return h("div", {},
    h("div", { class: "head" }, h("div", {}, h("div", { class: "eyebrow", text: "Live from the Mac sync" }), h("h1", { text: "Printers" }))),
    h("div", { class: "grid two" },
      ps.length ? ps.map((p) => h("div", {}, printerCard(p, false), printerStats(p))) : printerCard(null),
      h("section", { class: "card" },
        h("div", { class: "card-h" }, h("h2", { text: "Plate history" })),
        ev.length ? ev.slice(0, 20).map((e) => h("div", { class: "row" },
          h("div", { class: "grow" }, h("div", { class: "t", text: e.job || "Plate" }), h("div", { class: "sub", text: fmtDayTime(e.at) })),
          h("span", { class: `pill ${e.event === "failed" ? "FAILED" : e.event === "started" ? "RUNNING" : e.event === "paused" ? "PAUSE" : ""}`, text: e.event })))
          : h("div", { class: "empty", text: "No plate events yet." }))));
}
function printerStats(p) {
  const s = p.status || {};
  const stat = (l, v) => h("div", { class: "stat" }, h("div", { class: "l", text: l }), h("div", { class: "v", text: v }));
  const ams = (s.ams || [])[0] || {};
  return h("div", { class: "card", style: { marginTop: "16px" } },
    h("div", { class: "card-h" }, h("h2", { text: "Details" })),
    h("div", { class: "stats" },
      stat("Nozzle", s.nozzle_c != null ? `${Math.round(s.nozzle_c)}°C` : "–"),
      stat("Bed", s.bed_c != null ? `${Math.round(s.bed_c)}°C` : "–"),
      stat("Stage", s.stage || "–"),
      stat("AMS humidity", ams.humidity_level ? `level ${ams.humidity_level}` : "–")),
    h("div", { class: "sub", style: { marginTop: "10px" }, text: "Read-only: HQ never sends commands to the printer." }));
}

boot();
})();
