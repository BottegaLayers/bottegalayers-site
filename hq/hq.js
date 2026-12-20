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
  orderTab: "open", timers: [] };
const NAV = [
  ["today", "Today"], ["orders", "Orders"], ["queue", "Print queue"], ["printers", "Printers"],
];
const LATER = [["Money", "Phase 2"], ["Listings & SEO", "Phase 2"], ["Website", "Phase 2"], ["Ideas", "Phase 3"], ["Activity log", "Phase 3"]];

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
    NAV.map(([id, label]) => h("a", { href: `#/${id}`, "data-v": id, text: label === "Print queue" ? "Queue" : label })),
    h("a", { href: "/radar/", text: "Trends" }));
  $("#app").replaceChildren(h("div", { class: "shell" }, side, h("main", { id: "main" }), bottom));
}
function route() {
  const v = (location.hash.replace(/^#\//, "") || "today").split("/")[0];
  S.view = NAV.some(([id]) => id === v) ? v : "today";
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
  const [today, trends] = await Promise.all([
    rpc("hq_today"), loadPrintSettings(),
    rpc("radar_agent_feed", { p_hours: 48, p_category: null, p_q: null, p_limit: 4, p_min_publishers: 2 }).catch(() => []),
  ]);
  S.today = today; S.trends = trends || [];
}
async function loadOrders() { S.orders = await rpc("hq_orders", { p_days: 45 }); }
async function loadQueue() {
  const [q] = await Promise.all([rpc("hq_queue"), loadPrintSettings(), rpc("hq_today").then((t) => { S.today = t; })]);
  S.queue = q;
}
async function loadPrintSettings() { S.ps = await rpc("hq_print_settings").catch(() => S.ps); }
async function loadPrinters() { S.printers = await rpc("hq_printers"); }
function render() {
  const main = $("#main");
  const view = { today: viewToday, orders: viewOrders, queue: viewQueue, printers: viewPrinters }[S.view];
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
    h("div", { class: "card", style: { marginBottom: "16px" } },
      h("div", { style: { display: "flex", justifyContent: "space-between", fontWeight: "800", fontSize: "14px", flexWrap: "wrap", gap: "6px" } },
        h("span", { text: "Pace toward the $3,000 monthly profit goal" }),
        h("span", { class: "muted", text: `${perDay.toFixed(1)} of ~${Math.round(needPerDay)} orders a day` })),
      h("div", { class: "bar" }, h("i", { style: { width: `${Math.min(100, (perDay / needPerDay) * 100)}%` } })),
      h("div", { class: "sub", style: { marginTop: "6px" }, text: `Estimate at about $${PROFIT_PER_ITEM.toFixed(2)} profit per item, from the profit tracker. Real profit arrives with the Money section.` })),
    h("div", { class: "grid two" },
      h("section", { class: "card" },
        h("div", { class: "card-h" }, h("h2", { text: "Print queue" }), h("a", { href: "#/queue", text: "Open queue" })),
        active.length ? active.slice(0, 6).map((l, i) => lineRow(l, i, plan.map)) : h("div", { class: "empty", text: "Nothing waiting. Nice." }),
        active.length > 6 ? h("div", { class: "sub", text: `+ ${active.length - 6} more` }) : null,
        plan.last ? h("div", { class: "sub", style: { marginTop: "8px" }, text: `Everything printed by ~${fmtWhen(plan.last)}, on your print schedule.` }) : null,
        tips.map((t) => h("div", { class: "tip", text: t }))),
      h("div", { class: "grid", style: { alignContent: "start" } },
        printerCard(printer, true),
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
        h("div", { class: "card-h" }, h("h2", { text: "Coming next" })),
        ["Money: profit, fees and the real goal bar", "Listings & SEO: views, favorites, audit flags", "Website: traffic and reviews", "Ideas race and activity log"]
          .map((t) => h("div", { class: "row" }, h("div", { class: "grow sub", text: t }))))));
}
function kpi(label, value, note, tone) {
  return h("div", { class: "card kpi" }, h("div", { class: "l", text: label }), h("div", { class: "v", text: value }),
    h("div", { class: `n ${tone || ""}`, text: note }));
}

// ---------------------------------------------------------------- Orders
function viewOrders() {
  const all = S.orders || [];
  const isOpen = (o) => !o.canceled && (o.lines || []).some((l) => l.stage !== "shipped");
  const list = S.orderTab === "open" ? all.filter(isOpen) : all;
  const tab = (id, label) => h("button", { class: "tab" + (S.orderTab === id ? " on" : ""), type: "button", "aria-pressed": String(S.orderTab === id),
    text: label, onclick: () => { S.orderTab = id; render(); } });
  return h("div", {},
    h("div", { class: "head" }, h("div", {}, h("div", { class: "eyebrow", text: "Etsy orders" }), h("h1", { text: "Orders" })),
      h("div", { class: "actions" }, syncButton())),
    h("div", { class: "tabs" }, tab("open", `Open (${all.filter(isOpen).length})`), tab("all", `Last 45 days (${all.length})`)),
    h("div", { class: "card" }, list.length ? list.map(orderBlock) : h("div", { class: "empty", text: "No orders here." })));
}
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
  return h("article", { class: "order" },
    h("div", { class: "order-h" },
      h("div", {}, h("span", { class: "t", text: o.buyer_first_name || "Buyer" }),
        h("span", { class: "sub", text: ` · ordered ${fmtDay(o.created_at)} · ${o.canceled ? "canceled or refunded" : shipLabel(o.ship_by)}` })),
      h("div", { style: { display: "flex", gap: "6px", alignItems: "center", flexWrap: "wrap" } },
        o.is_gift ? h("span", { class: "pill", text: "Gift" }) : null,
        o.is_shipped ? h("span", { class: "pill", text: "Label bought" }) : null,
        stages.map(stagePill),
        h("span", { class: "t", text: o.total != null ? `$${Number(o.total).toFixed(2)}` : "" }))),
    (o.items || []).map((it) => h("div", { class: "item" }, h("div", { class: "t", text: itemTitle(it) }),
      h("div", { class: "kv", text: itemDetail(it) || "No options" }))),
    o.buyer_note ? h("div", { class: "note", text: `Note from buyer: ${o.buyer_note}` }) : null,
    o.gift_message ? h("div", { class: "note", text: `Gift message: ${o.gift_message}` }) : null,
    h("div", { class: "order-f" }, h("span", { class: "sub", text: `Order #${o.receipt_id}` }), etsyLinks(o.receipt_id, o.items)));
}

// ---------------------------------------------------------------- Print queue
function viewQueue() {
  const lines = S.queue || [];
  const lanes = STAGES.filter(([id]) => id !== "hold" || lines.some((l) => l.stage === "hold"));
  const tips = plateTips(lines);
  const printer = ((S.today && S.today.printers) || [])[0];
  const plan = planQueue(lines, printer);
  const lateN = [...plan.map.values()].filter((e) => e.late).length;
  const schedBtn = h("button", { class: "btn", type: "button", text: S.showSched ? "Close schedule" : "Print schedule", onclick: () => { S.showSched = !S.showSched; render(); } });
  return h("div", {},
    h("div", { class: "head" }, h("div", {}, h("div", { class: "eyebrow", text: "Print order, top to bottom · scroll sideways for every step" }), h("h1", { text: "Print queue" })),
      h("div", { class: "actions" }, schedBtn, syncButton())),
    plan.last ? h("div", { class: "tip", style: { marginBottom: "14px" }, text: `At this pace everything is printed by ~${fmtWhen(plan.last)}.${lateN ? ` ${lateN} ${lateN === 1 ? "item misses" : "items miss"} the ship-by date: move ${lateN === 1 ? "it" : "them"} up or print on a two-up plate.` : " Every item makes its ship-by date."}` }) : null,
    S.showSched ? scheduleEditor() : null,
    tips.length ? h("div", { style: { marginBottom: "14px" } }, tips.map((t) => h("div", { class: "tip", text: t }))) : null,
    h("div", { class: "lanes", tabindex: "0", "aria-label": "Board, scroll sideways for more steps" }, lanes.map(([id, label]) => {
      const ls = lines.filter((l) => l.stage === id);
      const onPrinter = id === "printing" ? printerLaneCard(printer) : null;
      return h("section", { class: "lane", "aria-label": label },
        h("h3", {}, h("span", { text: label }), h("span", { text: String(ls.length) })),
        onPrinter,
        ls.length || onPrinter ? ls.map((l, i) => queueCard(l, i, ls, plan.map.get(l.id))) : h("div", { class: "empty", text: "Empty" }));
    })));
}
// What the printer is doing right now, shown at the top of the Printing column
function printerLaneCard(p) {
  const s = (p && p.status) || {};
  if (!["RUNNING", "PAUSE", "PREPARE", "SLICING"].includes(s.state)) return null;
  const left = s.minutes_left ? `${Math.floor(s.minutes_left / 60)} h ${s.minutes_left % 60} m left` : "";
  return h("div", { class: "qcard onprinter" },
    h("div", { class: "eyebrow", text: s.state === "PAUSE" ? "On the printer · paused" : "On the printer now" }),
    h("div", { class: "t", text: s.job || "Current plate" }),
    s.progress_pct != null ? h("div", { class: "bar" }, h("i", { style: { width: `${Math.min(100, s.progress_pct)}%` } })) : null,
    h("div", { class: "sub", text: [s.progress_pct != null ? `${s.progress_pct}%` : null, left, s.eta ? `done ${s.eta}` : null].filter(Boolean).join(" · ") }),
    h("div", { class: "sub", style: { marginTop: "6px" }, text: "Move the items on this plate to Printing to track them here." }));
}
function queueCard(l, i, lane, e) {
  const sel = h("select", { class: "select", "aria-label": `Stage for ${l.buyer || "order"}`, onchange: (e) => update(l, { p_stage: e.target.value }) },
    STAGES.map(([id, label]) => { const o = h("option", { value: id, text: label }); if (id === l.stage) o.selected = true; return o; }));
  const move = (dir) => {
    const other = lane[i + dir];
    if (!other) return;
    const after = lane[i + dir * 2];
    const pos = after ? (other.position + after.position) / 2 : other.position + dir;
    update(l, { p_position: pos });
  };
  const notes = h("textarea", { class: "textarea", rows: "2", placeholder: "Notes (plate, filament, proof status)", "aria-label": "Notes" });
  notes.value = l.notes || "";
  notes.addEventListener("change", () => update(l, { p_notes: notes.value }));
  const late = daysUntil(l.ship_by) != null && daysUntil(l.ship_by) < 0 && l.stage !== "shipped";
  return h("div", { class: "qcard" },
    h("a", { class: "t qlink", href: etsyOrderUrl(l.receipt_id), target: "_blank", rel: "noopener", title: "Open this order on Etsy", text: itemTitle(l.item) }),
    h("div", { class: "sub", text: `${l.buyer || "Buyer"} · ${shipLabel(l.ship_by)}` }),
    e ? h("div", { class: "sub plan", text: planText(e) }) : null,
    planPill(l, e) ? h("div", { style: { marginTop: "6px" } }, planPill(l, e)) : null,
    itemDetail(l.item) ? h("div", { class: "kv", style: { marginTop: "4px" }, text: itemDetail(l.item) }) : null,
    l.buyer_note ? h("div", { class: "note", text: `Buyer note: ${l.buyer_note}` }) : null,
    late ? h("div", { style: { marginTop: "6px" } }, h("span", { class: "pill late", text: "Late" })) : null,
    h("div", { class: "ctl" },
      sel,
      h("button", { class: "btn icon small", type: "button", "aria-label": "Move up", disabled: i === 0, onclick: () => move(-1), text: "↑" }),
      h("button", { class: "btn icon small", type: "button", "aria-label": "Move down", disabled: i === lane.length - 1, onclick: () => move(1), text: "↓" }),
      l.pod || !["new", "proof_sent", "to_print", "printing", "hold"].includes(l.stage) ? null : minutesInput(l)),
    h("div", { style: { marginTop: "8px" } }, notes),
    etsyLinks(l.receipt_id, [l.item], true));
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
    await loadQueue(); render(); toast(v == null ? "Using the product's print time" : `Print time set to ${fmtDur(v)}`);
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
        await Promise.all([loadPrintSettings(), loadQueue()]); render(); toast("Print time saved");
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
  await loadQueue(); render();
  if ("p_stage" in patch) toast(`Moved to ${STAGE_NAME[patch.p_stage]}`);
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
