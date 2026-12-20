/* Trend Radar — BottegaLayers private product discovery dashboard (Phase 1).
 * Plain JS, no build step. All external text is rendered with textContent (never innerHTML),
 * and links/images are limited to http(s) URLs. Data access is enforced server-side by
 * Postgres Row Level Security + security-definer RPCs that check the approved-users list. */
(() => {
"use strict";
const CFG = window.RADAR_CONFIG || {};
const TZ = "America/New_York";
const sb = window.supabase.createClient(CFG.supabaseUrl, CFG.supabaseKey, {
  auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true, storageKey: "radar-auth" },
});

// ---------------------------------------------------------------- helpers
const $ = (sel, root = document) => root.querySelector(sel);
function h(tag, attrs, ...kids) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs || {})) {
    if (v == null || v === false) continue;
    if (k === "class") el.className = v;
    else if (k === "text") el.textContent = v;
    else if (k.startsWith("on")) el.addEventListener(k.slice(2), v);
    else if (k === "href" || k === "src") { const u = safeUrl(v, k === "href"); if (u) el.setAttribute(k, u); }
    else if (k === "style" && typeof v === "object") Object.assign(el.style, v);
    else if (v === true) el.setAttribute(k, "");
    else el.setAttribute(k, String(v));
  }
  for (const c of kids.flat(Infinity)) if (c != null && c !== false) el.append(c.nodeType ? c : document.createTextNode(String(c)));
  return el;
}
function safeUrl(u, allowHash) {
  if (typeof u !== "string") return null;
  if (allowHash && u.startsWith("#")) return u;
  if (u.startsWith("/") && !u.startsWith("//")) return u;
  try { const x = new URL(u); return x.protocol === "https:" || x.protocol === "http:" ? x.toString() : null; } catch { return null; }
}
const SVG = (d, size = 16) => {
  const s = document.createElementNS("http://www.w3.org/2000/svg", "svg");
  s.setAttribute("viewBox", "0 0 24 24"); s.setAttribute("width", size); s.setAttribute("height", size);
  s.setAttribute("fill", "none"); s.setAttribute("stroke", "currentColor"); s.setAttribute("stroke-width", "2");
  s.setAttribute("stroke-linecap", "round"); s.setAttribute("stroke-linejoin", "round"); s.setAttribute("aria-hidden", "true");
  for (const p of d.split("|")) { const e = document.createElementNS("http://www.w3.org/2000/svg", "path"); e.setAttribute("d", p); s.append(e); }
  return s;
};
const I = {
  home: "M3 10.5L12 3l9 7.5|M5 9.5V20a1 1 0 0 0 1 1h4v-6h4v6h4a1 1 0 0 0 1-1V9.5",
  search: "M11 19a8 8 0 1 0 0-16 8 8 0 0 0 0 16z|M21 21l-4.3-4.3",
  feed: "M4 11a9 9 0 0 1 9 9|M4 4a16 16 0 0 1 16 16|M5 20a1 1 0 1 0 0-2 1 1 0 0 0 0 2z",
  unread: "M22 12h-6l-2 3h-4l-2-3H2|M5.5 5.1L2 12v6a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2v-6l-3.5-6.9A2 2 0 0 0 16.8 4H7.2a2 2 0 0 0-1.7 1.1z",
  trend: "M22 7l-8.5 8.5-5-5L2 17|M16 7h6v6",
  spark: "M12 3l1.9 5.8L20 11l-6.1 2.2L12 19l-1.9-5.8L4 11l6.1-2.2z",
  bookmark: "M19 21l-7-5-7 5V5a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2z",
  kanban: "M3 3h7v18H3z|M14 3h7v10h-7z",
  sources: "M12 20h9|M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4z",
  gear: "M12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6z|M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z",
  list: "M8 6h13|M8 12h13|M8 18h13|M3 6h.01|M3 12h.01|M3 18h.01",
  grid: "M3 3h7v7H3z|M14 3h7v7h-7z|M14 14h7v7h-7z|M3 14h7v7H3z",
  check: "M20 6L9 17l-5-5",
  x: "M18 6L6 18|M6 6l12 12",
  ext: "M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6|M15 3h6v6|M10 14L21 3",
  bulb: "M9 18h6|M10 22h4|M12 2a7 7 0 0 0-4 12.7V17h8v-2.3A7 7 0 0 0 12 2z",
  refresh: "M23 4v6h-6|M1 20v-6h6|M3.5 9a9 9 0 0 1 14.9-3.4L23 10|M1 14l4.6 4.4A9 9 0 0 0 20.5 15",
  layers: "M12 2l10 6-10 6L2 8z|M2 16l10 6 10-6|M2 12l10 6 10-6",
  moon: "M21 12.8A9 9 0 1 1 11.2 3a7 7 0 0 0 9.8 9.8z",
  more: "M12 13a1 1 0 1 0 0-2 1 1 0 0 0 0 2z|M19 13a1 1 0 1 0 0-2 1 1 0 0 0 0 2z|M5 13a1 1 0 1 0 0-2 1 1 0 0 0 0 2z",
  car: "M5 17h14|M6 17v2|M18 17v2|M3 13l2-6h14l2 6v4H3z|M7 13h.01|M17 13h.01",
};
const fmtNum = (n) => (n == null ? "–" : Number(n).toLocaleString("en-US"));
function rel(iso) {
  if (!iso) return "";
  const s = (Date.now() - new Date(iso).getTime()) / 1000;
  if (s < 60) return "just now";
  if (s < 3600) return `${Math.floor(s / 60)}m ago`;
  if (s < 86400) return `${Math.floor(s / 3600)}h ago`;
  if (s < 86400 * 7) return `${Math.floor(s / 86400)}d ago`;
  return new Date(iso).toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: TZ });
}
const absTime = (iso) => iso ? new Date(iso).toLocaleString("en-US", { dateStyle: "medium", timeStyle: "short", timeZone: TZ }) + " ET" : "";
const favicon = (domain) => domain ? `https://www.google.com/s2/favicons?domain=${encodeURIComponent(domain)}&sz=64` : null;
function toast(msg, ms = 2600) {
  document.querySelectorAll(".toast").forEach((t) => t.remove());
  const t = h("div", { class: "toast", role: "status", text: msg });
  document.body.append(t); setTimeout(() => t.remove(), ms);
}
const debounce = (fn, ms) => { let t; return (...a) => { clearTimeout(t); t = setTimeout(() => fn(...a), ms); }; };
const GN_TEMPLATE = (q) => `https://news.google.com/rss/search?q=${encodeURIComponent(q)}&hl=en-US&gl=US&ceid=US:en`;

// ---------------------------------------------------------------- state
const LS = (k, d) => { try { return JSON.parse(localStorage.getItem("radar." + k)) ?? d; } catch { return d; } };
const saveLS = (k, v) => localStorage.setItem("radar." + k, JSON.stringify(v));
const S = {
  session: null, view: "all", category: null, feedId: null, q: "", time: LS("time", "7d"), custom: LS("custom", { from: "", to: "" }),
  sort: LS("sort", "newest"), layout: LS("layout", "list"), theme: LS("theme", "auto"),
  items: [], offset: 0, done: false, loading: false, loadedAt: null, stats: null, categories: [], catById: {},
  newCount: 0, timers: [], expanded: new Set(),
};
const PAGE = 30;
const TIMES = [["1h", "Last hour", 1], ["6h", "Last 6 hours", 6], ["24h", "Last 24 hours", 24], ["3d", "Last 3 days", 72],
  ["7d", "Last 7 days", 168], ["30d", "Last 30 days", 720], ["all", "All time", null], ["custom", "Custom range…", null]];
const SORTS = [["newest", "Newest"], ["discovered", "Recently found"], ["coverage", "Most coverage"], ["oldest", "Oldest"]];
const VIEWS = {
  all: "All feeds", unread: "Unread", trending: "Trending", saved: "Saved",
  opportunities: "AI opportunities", backlog: "Product backlog", sources: "Manage sources", settings: "Settings", insights: "Insights",
};

function applyTheme() { document.documentElement.dataset.theme = S.theme; }
applyTheme();

// ---------------------------------------------------------------- boot / auth
async function boot() {
  if (!CFG.supabaseUrl || CFG.supabaseUrl.includes("YOUR-PROJECT")) {
    $("#app").replaceChildren(h("div", { class: "auth" }, h("div", { class: "auth-card" },
      h("h1", { text: "Trend Radar" }), h("p", { text: "Not configured yet: set supabaseUrl and supabaseKey in /radar/config.js." }))));
    return;
  }
  if ("serviceWorker" in navigator) navigator.serviceWorker.register("/radar/sw.js", { scope: "/radar/" }).catch(() => {});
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
  await loadCategories();
  renderShell();
  window.onhashchange = route;
  route();
  S.timers.push(setInterval(checkNew, 60_000), setInterval(loadStats, 120_000));
  document.addEventListener("visibilitychange", () => { if (!document.hidden) { checkNew(); loadStats(); } });
}

function renderAuth(mode = "in", note = "") {
  const email = h("input", { class: "input", type: "email", autocomplete: "email", required: true, placeholder: "you@example.com" });
  const pass = h("input", { class: "input", type: "password", autocomplete: mode === "in" ? "current-password" : "new-password", required: true, minlength: 8 });
  const msg = h("div", { class: "msg" + (note ? "" : ""), text: note });
  const btn = h("button", { class: "btn primary block", type: "submit", text: mode === "in" ? "Sign in" : "Create account" });
  const form = h("form", { onsubmit: async (e) => {
    e.preventDefault(); btn.disabled = true; msg.className = "msg"; msg.textContent = "…";
    const creds = { email: email.value.trim().toLowerCase(), password: pass.value };
    const { error } = mode === "in"
      ? await sb.auth.signInWithPassword(creds)
      : await sb.auth.signUp({ ...creds, options: { emailRedirectTo: location.origin + "/radar/" } });
    btn.disabled = false;
    if (error) { msg.className = "msg err"; msg.textContent = error.message; return; }
    if (mode === "up") { msg.textContent = "Check your email to confirm the account, then sign in."; }
  } },
    h("label", { class: "field" }, h("span", { text: "Email" }), email),
    h("label", { class: "field" }, h("span", { text: "Password" }), pass),
    btn, msg);
  $("#app").replaceChildren(h("div", { class: "auth" }, h("div", { class: "auth-card" },
    h("img", { src: "/radar/icons/icon-192.png", alt: "" }),
    h("h1", { text: "Trend Radar" }),
    h("p", { text: "Private product discovery for BottegaLayers. Approved accounts only." }),
    form,
    h("div", { class: "msg" }, mode === "in"
      ? ["First time? ", h("button", { class: "linkbtn", type: "button", text: "Create your account", onclick: () => renderAuth("up") })]
      : ["Have an account? ", h("button", { class: "linkbtn", type: "button", text: "Sign in", onclick: () => renderAuth("in") })]),
  )));
}

function renderDenied(error) {
  $("#app").replaceChildren(h("div", { class: "auth" }, h("div", { class: "auth-card" },
    h("h1", { text: "Not approved" }),
    h("p", { text: error ? `Could not check access: ${error.message}` : `${S.session.user.email} is signed in but is not on the approved list for Trend Radar.` }),
    h("button", { class: "btn block", text: "Sign out", onclick: () => sb.auth.signOut() }))));
}

// ---------------------------------------------------------------- data
async function loadCategories() {
  const { data } = await sb.rpc("radar_categories");
  S.categories = data || []; S.catById = Object.fromEntries(S.categories.map((c) => [c.id, c]));
}
function timeRange() {
  if (S.time === "custom") {
    return { since: S.custom.from ? new Date(S.custom.from + "T00:00:00").toISOString() : null,
             until: S.custom.to ? new Date(S.custom.to + "T23:59:59").toISOString() : null };
  }
  const t = TIMES.find((x) => x[0] === S.time);
  return { since: t && t[2] ? new Date(Date.now() - t[2] * 3600e3).toISOString() : null, until: null };
}
async function loadFeed(reset) {
  if (S.loading) return;
  if (reset) { S.items = []; S.offset = 0; S.done = false; S.loadedAt = new Date().toISOString(); S.newCount = 0; renderNewBar(); }
  if (S.done) return;
  S.loading = true; renderFeedList();
  const { since, until } = timeRange();
  const { data, error } = await sb.rpc("radar_feed", {
    p_view: ["unread", "saved", "trending"].includes(S.view) ? S.view : "all",
    p_category: S.category, p_feed: S.feedId, p_since: since, p_until: until, p_q: S.q || null,
    p_sort: S.view === "trending" && S.sort === "newest" ? "coverage" : S.sort, p_limit: PAGE, p_offset: S.offset,
    p_group: S.view !== "saved",
  });
  S.loading = false;
  if (error) { toast(error.message); renderFeedList(); return; }
  S.items = S.items.concat(data); S.offset += data.length; S.done = data.length < PAGE;
  renderFeedList();
}
async function loadStats() {
  const { data, error } = await sb.rpc("radar_stats");
  if (error) return;
  S.stats = data; renderKpis(); renderRail(); renderSideCounts();
}
async function checkNew() {
  if (!S.loadedAt || !["all", "unread", "category", "feed"].includes(S.view)) return;
  const { data } = await sb.rpc("radar_new_count", { p_since: S.loadedAt, p_category: S.category });
  if (typeof data === "number") { S.newCount = data; renderNewBar(); }
}
async function setState(id, patch) {
  const flag = (k) => (k in patch ? patch[k] != null : null);
  const { error } = await sb.rpc("radar_set_state", { p_ids: [id], p_read: flag("read_at"), p_saved: flag("saved_at"), p_dismissed: flag("dismissed_at") });
  if (error) toast(error.message);
  return !error;
}

// ---------------------------------------------------------------- shell
function navItem(href, icon, label, extra) {
  const on = location.hash === href || (href === "#/all" && (location.hash === "" || location.hash === "#/"));
  return h("a", { class: "nav-a" + (on ? " on" : ""), href, "data-href": href },
    h("span", { class: "ico" }, typeof icon === "string" ? SVG(I[icon]) : icon), h("span", { text: label }), extra || null);
}
function renderShell() {
  const side = h("nav", { class: "side", "aria-label": "Radar navigation" },
    h("a", { class: "brand", href: "/hq/", title: "Back to Bottega HQ", style: { color: "inherit", textDecoration: "none" } },
      h("img", { src: "/radar/icons/icon-192.png", alt: "" }),
      h("div", {}, h("b", { text: "Trend Radar" }), h("small", { text: "Part of Bottega HQ" }))),
    navItem("/hq/", "home", "Back to Bottega HQ"),
    navItem("#/all", "feed", "All feeds"),
    navItem("#/unread", "unread", "Unread", h("span", { class: "count", id: "cnt-unread" })),
    navItem("#/trending", "trend", "Trending"),
    navItem("#/opportunities", "spark", "AI opportunities", h("span", { class: "count", id: "cnt-ideas" })),
    navItem("#/saved", "bookmark", "Saved", h("span", { class: "count", id: "cnt-saved" })),
    navItem("#/backlog", "kanban", "Product backlog", h("span", { class: "soon", text: "Phase 4" })),
    h("div", { class: "nav-h", text: "Categories" }),
    h("div", { id: "side-cats" }, renderSideCats()),
    h("div", { class: "nav-h", text: "Admin" }),
    navItem("#/sources", "sources", "Manage sources"),
    navItem("#/settings", "gear", "Settings"),
    h("div", { class: "side-foot", id: "side-foot" }, S.session.user.email));
  const main = h("main", { class: "main", id: "main" });
  const rail = h("aside", { class: "rail", id: "rail", "aria-label": "Insights" });
  const bottom = h("nav", { class: "bottom", id: "bottom", "aria-label": "Radar navigation" },
    ...[["#/all", "feed", "Feed"], ["#/unread", "unread", "Unread"], ["#/trending", "trend", "Trending"], ["#/saved", "bookmark", "Saved"], ["#/more", "more", "More"]]
      .map(([href, ic, l]) => h("a", { href, "data-href": href }, SVG(I[ic]), h("span", { text: l }))));
  $("#app").replaceChildren(h("div", { class: "shell" }, side, main, rail), bottom);
  window.addEventListener("scroll", () => { const t = $(".top"); if (t) t.classList.toggle("scrolled", scrollY > 4); }, { passive: true });
  window.addEventListener("scroll", debounce(() => {
    if (["sources", "settings", "more", "insights", "opportunities", "backlog"].includes(S.view)) return;
    if (innerHeight + scrollY > document.body.offsetHeight - 600) loadFeed(false);
  }, 120), { passive: true });
}
function renderSideCats() {
  const counts = Object.fromEntries((S.stats?.categories || []).map((c) => [c.id, c]));
  return S.categories.map((c) => navItem(`#/c/${c.id}`, h("span", { class: "dot", style: { background: c.color } }), c.name,
    h("span", { class: "count", text: counts[c.id]?.day ? String(counts[c.id].day) : "" })));
}
function renderSideCounts() {
  const st = S.stats || {};
  const set = (id, v) => { const e = document.getElementById(id); if (e) e.textContent = v ? String(v) : ""; };
  set("cnt-unread", st.unread_today); set("cnt-saved", st.saved); set("cnt-ideas", st.queued_ideas);
  const sc = $("#side-cats"); if (sc) sc.replaceChildren(...renderSideCats());
}
function markNav() {
  const hsh = location.hash || "#/all";
  document.querySelectorAll("[data-href]").forEach((a) => {
    const href = a.getAttribute("data-href");
    const on = href === hsh || (href === "#/more" && ["#/more", "#/sources", "#/settings", "#/opportunities", "#/backlog", "#/insights"].includes(hsh))
      || (href === "#/more" && hsh.startsWith("#/c/"));
    a.classList.toggle("on", on);
  });
}

// ---------------------------------------------------------------- routing
function route() {
  const hsh = (location.hash || "#/all").slice(2).split("/");
  S.category = null; S.feedId = null; S.expanded.clear();
  let v = hsh[0] || "all";
  if (v === "c") { S.category = Number(hsh[1]) || null; v = "category"; }
  if (v === "feed") { S.feedId = Number(hsh[1]) || null; v = "feed"; }
  S.view = v;
  document.querySelector(".shell")?.classList.toggle("wide", ["sources", "settings", "backlog"].includes(v));
  markNav(); scrollTo(0, 0);
  if (v === "sources") return renderSources();
  if (v === "settings") return renderSettings();
  if (v === "opportunities") return renderOpportunities();
  if (v === "backlog") return renderBacklog();
  if (v === "more") return renderMore();
  if (v === "insights") return renderInsightsPage();
  renderFeedView();
}

function topBar() {
  const input = h("input", { type: "search", placeholder: "Search headlines, products, brands…", value: S.q, "aria-label": "Search", enterkeyhint: "search" });
  input.addEventListener("input", debounce(() => { S.q = input.value.trim(); loadFeed(true); }, 300));
  return h("div", { class: "top" },
    h("label", { class: "search" }, SVG(I.search), input),
    h("button", { class: "iconbtn", title: "Refresh feeds now", "aria-label": "Refresh feeds now", onclick: refreshNow }, SVG(I.refresh, 18)),
    h("button", { class: "iconbtn", title: "Theme", "aria-label": "Toggle dark mode", onclick: cycleTheme }, SVG(I.moon, 18)));
}
function cycleTheme() {
  S.theme = { auto: "dark", dark: "light", light: "auto" }[S.theme] || "auto";
  saveLS("theme", S.theme); applyTheme(); toast(`Theme: ${S.theme === "auto" ? "match device" : S.theme}`);
}
async function refreshNow(e) {
  const b = e?.currentTarget; if (b) b.disabled = true;
  toast("Checking feeds…", 8000);
  const { data, error } = await sb.functions.invoke("radar-ingest", { body: {} });
  if (b) b.disabled = false;
  if (error) return toast("Refresh failed: " + error.message);
  toast(data.feeds ? `Checked ${data.feeds} feeds · ${data.new_items} new articles` : "All feeds are up to date (checked in the last few minutes)");
  loadStats(); checkNew();
}

// ---------------------------------------------------------------- feed view
function renderFeedView() {
  const cat = S.category ? S.catById[S.category] : null;
  const title = cat ? cat.name : S.view === "feed" ? "Source" : VIEWS[S.view] || "All feeds";
  const sub = {
    all: "Every article from your sources, grouped by story.",
    unread: "Articles you haven't opened or marked read.",
    trending: "Stories covered by 2+ independent publishers. Coverage is a signal, not proof of demand.",
    saved: "Articles you saved.",
  }[S.view] || (cat ? "Category feed" : "");
  const timeSel = h("select", { class: "select", "aria-label": "Time range", onchange: (e) => {
    S.time = e.target.value; saveLS("time", S.time); customBox.hidden = S.time !== "custom"; if (S.time !== "custom") loadFeed(true);
  } }, TIMES.map(([v, l]) => h("option", { value: v, selected: S.time === v, text: l })));
  const from = h("input", { class: "select", type: "date", value: S.custom.from, "aria-label": "From" });
  const to = h("input", { class: "select", type: "date", value: S.custom.to, "aria-label": "To" });
  const customBox = h("span", { class: "row", hidden: S.time !== "custom" }, from, to,
    h("button", { class: "btn small", text: "Apply", onclick: () => { S.custom = { from: from.value, to: to.value }; saveLS("custom", S.custom); loadFeed(true); } }));
  const sortSel = h("select", { class: "select", "aria-label": "Sort", onchange: (e) => { S.sort = e.target.value; saveLS("sort", S.sort); loadFeed(true); } },
    SORTS.map(([v, l]) => h("option", { value: v, selected: S.sort === v, text: l })));
  const seg = h("div", { class: "seg", role: "group", "aria-label": "Layout" },
    h("button", { class: S.layout === "list" ? "on" : "", title: "List view", "aria-label": "List view", onclick: () => setLayout("list") }, SVG(I.list)),
    h("button", { class: S.layout === "grid" ? "on" : "", title: "Grid view", "aria-label": "Grid view", onclick: () => setLayout("grid") }, SVG(I.grid)));
  const chips = h("div", { class: "chips", role: "tablist", "aria-label": "Categories" },
    h("a", { class: "chip" + (!S.category ? " on" : ""), href: S.view === "category" ? "#/all" : location.hash || "#/all", text: "All" }),
    S.categories.map((c) => h("a", { class: "chip" + (S.category === c.id ? " on" : ""), href: `#/c/${c.id}` },
      h("span", { class: "dot", style: { background: c.color } }), c.name)));
  const markAll = h("button", { class: "btn small", text: "Mark page read", onclick: markPageRead });
  $("#main").replaceChildren(
    topBar(),
    h("div", { class: "title-row" }, h("div", {}, h("h1", { text: title }), h("div", { class: "sub", text: sub }))),
    S.view === "all" ? h("div", { class: "kpis", id: "kpis" }) : null,
    h("div", { class: "filters" }, chips, timeSel, customBox, sortSel, h("span", { class: "spacer" }), markAll, seg),
    h("div", { class: "newbar", id: "newbar" }),
    h("div", { id: "feed", class: "feed" + (S.layout === "grid" ? " grid" : "") }),
    h("div", { class: "loadmore", id: "loadmore" }),
    h("div", { class: "rail mobile", id: "rail-m", hidden: true }));
  renderKpis(); renderRail();
  loadFeed(true);
  if (!S.stats) loadStats();
}
function setLayout(l) { S.layout = l; saveLS("layout", l); renderFeedView(); }
async function markPageRead() {
  const ids = S.items.filter((a) => !a.read).map((a) => a.id);
  if (!ids.length) return toast("Nothing unread on this page");
  const { error } = await sb.rpc("radar_set_state", { p_ids: ids, p_read: true });
  if (error) return toast(error.message);
  S.items.forEach((a) => (a.read = true));
  if (S.view === "unread") loadFeed(true); else renderFeedList();
  toast(`Marked ${ids.length} read`); loadStats();
}
function renderNewBar() {
  const nb = $("#newbar"); if (!nb) return;
  nb.replaceChildren(S.newCount > 0 ? h("button", { onclick: () => { scrollTo({ top: 0, behavior: "smooth" }); loadFeed(true); loadStats(); },
    text: `↑ ${S.newCount} new article${S.newCount === 1 ? "" : "s"}` }) : "");
}
function renderKpis() {
  const k = $("#kpis"); if (!k) return;
  const st = S.stats;
  const item = (v, l, title) => h("div", { class: "kpi", title: title || l }, h("div", { class: "v" }, v), h("div", { class: "l", text: l }));
  k.replaceChildren(
    item(fmtNum(st?.new_today), "New articles today"),
    item(st ? [fmtNum(st.active_feeds), h("small", { text: st.failing_feeds ? ` · ${st.failing_feeds} failing` : "" })] : "–", "Active RSS feeds"),
    item(fmtNum(st?.emerging), "Emerging stories (48h)", "Stories covered by 3+ independent publishers in the last 48 hours"),
    item(st?.opportunities == null ? h("small", { text: "Phase 2" }) : fmtNum(st.opportunities), "High-priority opportunities"),
    item(fmtNum(st?.saved), "Saved ideas"),
    item(st?.last_sync ? rel(st.last_sync) : "–", "Last successful sync", st?.last_sync ? absTime(st.last_sync) : ""));
}
function renderFeedList() {
  const f = $("#feed"); if (!f) return;
  if (!S.items.length && S.loading) { f.replaceChildren(...Array.from({ length: 5 }, () => h("div", { class: "skel" }))); }
  else if (!S.items.length) {
    f.replaceChildren(h("div", { class: "empty" }, h("h3", { text: S.q ? "No matches" : "Nothing here yet" }),
      h("div", { text: S.q ? "Try a different search or a wider time range." :
        S.view === "saved" ? "Save articles with the bookmark button." : "Try a wider time range, or check Manage sources." })));
  } else f.replaceChildren(...S.items.map(card));
  const lm = $("#loadmore");
  if (lm) lm.replaceChildren(S.items.length && !S.done ? h("button", { class: "btn", text: S.loading ? "Loading…" : "Load more", disabled: S.loading, onclick: () => loadFeed(false) }) : "");
}

function card(a) {
  const cats = (a.categories || []).map((id) => S.catById[id]).filter(Boolean);
  const domain = a.publisher_domain;
  const open = () => { if (!a.read) { a.read = true; setState(a.id, { read_at: new Date().toISOString() }); el.classList.add("read"); updateReadBtn(); } };
  const readBtn = h("button", { class: "act", title: "Mark read / unread" });
  const updateReadBtn = () => { readBtn.replaceChildren(SVG(I.check), h("span", { class: "lbl", text: a.read ? "Read" : "Mark read" })); readBtn.classList.toggle("on", a.read); };
  updateReadBtn();
  readBtn.addEventListener("click", async () => {
    a.read = !a.read; el.classList.toggle("read", a.read); updateReadBtn();
    await setState(a.id, { read_at: a.read ? new Date().toISOString() : null });
  });
  const saveBtn = h("button", { class: "act" + (a.saved ? " on" : ""), title: "Save" }, SVG(I.bookmark), h("span", { class: "lbl", text: a.saved ? "Saved" : "Save" }));
  saveBtn.addEventListener("click", async () => {
    a.saved = !a.saved; saveBtn.classList.toggle("on", a.saved); saveBtn.lastChild.textContent = a.saved ? "Saved" : "Save";
    if (await setState(a.id, { saved_at: a.saved ? new Date().toISOString() : null })) { toast(a.saved ? "Saved" : "Removed from saved"); loadStats(); }
  });
  const dismissBtn = h("button", { class: "act", title: "Dismiss (hide this article)" }, SVG(I.x), h("span", { class: "lbl", text: "Dismiss" }));
  dismissBtn.addEventListener("click", async () => {
    if (await setState(a.id, { dismissed_at: new Date().toISOString() })) {
      el.remove(); S.items = S.items.filter((x) => x.id !== a.id);
      toast("Dismissed");
    }
  });
  const ideaBtn = h("button", { class: "act idea", title: "Queue this story for AI product-idea analysis" }, SVG(I.bulb), h("span", { class: "lbl", text: "Generate product ideas" }));
  ideaBtn.addEventListener("click", async () => {
    const { error } = await sb.rpc("radar_queue_idea", { p_article_id: a.id });
    if (error) return toast(error.message);
    ideaBtn.disabled = true; ideaBtn.lastChild.textContent = "Queued for ideas"; toast("Queued. The analysis agents pick these up first."); loadStats();
  });
  const link = h("a", { class: "hl", href: a.url, target: "_blank", rel: "noopener noreferrer", text: a.title, onclick: open });
  const extBtn = h("a", { class: "act", href: a.url, target: "_blank", rel: "noopener noreferrer", title: "Open original article", onclick: open }, SVG(I.ext), h("span", { class: "lbl", text: "Open" }));
  const moreN = (a.story_articles || 1) - 1;
  const moreBtn = moreN > 0 ? h("button", { class: "act", title: "Show other coverage of this story" }, SVG(I.layers),
    h("span", { text: `${moreN} more source${moreN === 1 ? "" : "s"}` })) : null;
  const moreBox = h("div", { class: "more-src", hidden: true });
  if (moreBtn) moreBtn.addEventListener("click", async () => {
    if (!moreBox.hidden) { moreBox.hidden = true; return; }
    moreBox.hidden = false; moreBox.replaceChildren(h("span", { class: "msg", text: "Loading…" }));
    const { data } = await sb.rpc("radar_story", { p_story_id: a.story_id });
    moreBox.replaceChildren(...(data || []).filter((x) => x.id !== a.id).map((x) =>
      h("a", { href: x.url, target: "_blank", rel: "noopener noreferrer" },
        h("b", { text: x.publisher || x.publisher_domain || "Source" }), h("span", { text: x.title }),
        x.is_syndicated ? h("span", { class: "tag synd", text: "syndicated" }) : null)));
  });
  const ts = a.published_at || a.discovered_at;
  const tags = h("div", { class: "tags" },
    a.opportunity_score != null ? h("span", { class: "tag score", style: { background: scoreColor(a.opportunity_score) }, text: `${a.opportunity_score}/100` }) : null,
    (a.story_publishers || 1) >= 2 ? h("span", { class: "tag cover", title: "Independent publishers covering this story", text: `${a.story_publishers} publishers` }) : null,
    cats.map((c) => h("a", { class: "tag cat", href: `#/c/${c.id}`, style: { color: c.color, borderColor: c.color + "55" }, text: c.name })),
    (a.keywords || []).slice(0, 4).map((k) => h("button", { class: "tag kw", text: k, onclick: () => { S.q = k; const i = $(".search input"); if (i) i.value = k; loadFeed(true); } })));
  const el = h("article", { class: "card" + (a.read ? " read" : "") },
    h("div", { class: "meta" },
      !a.read ? h("span", { class: "unread-dot", title: "Unread" }) : null,
      domain ? h("img", { src: favicon(domain), alt: "", loading: "lazy", referrerpolicy: "no-referrer" }) : null,
      h("span", { class: "pub", text: a.publisher || domain || "Unknown source" }),
      h("span", { text: "·" }),
      h("time", { datetime: ts, title: `Published ${absTime(a.published_at) || "unknown"} · First seen ${absTime(a.discovered_at)}`, text: rel(ts) }),
      a.published_at ? h("span", { class: "hide-m", text: "· " + new Date(a.published_at).toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: TZ }) }) : null),
    link,
    a.summary ? h("p", { class: "sum", text: a.summary }) : null,
    a.image_url ? h("img", { class: "thumb", src: a.image_url, alt: "", loading: "lazy", referrerpolicy: "no-referrer", onerror: (e) => e.target.remove() }) : null,
    tags,
    h("div", { class: "actions" }, saveBtn, readBtn, extBtn, ideaBtn, moreBtn, dismissBtn),
    moreBox);
  return el;
}
const scoreColor = (s) => s >= 90 ? "var(--green)" : s >= 80 ? "var(--blue)" : s >= 70 ? "var(--amber)" : "var(--gray)";

// ---------------------------------------------------------------- right rail
function railBoxes() {
  const st = S.stats || {};
  const stories = (st.top_stories || []);
  const total = (st.active_feeds || 0);
  const okN = st.healthy_feeds || 0, badN = st.failing_feeds || 0, pend = Math.max(total - okN - badN, 0);
  const pct = (n) => total ? `${(n / total) * 100}%` : "0";
  const searchFor = (q) => { S.q = q; if (!["all", "unread", "trending", "category"].includes(S.view)) location.hash = "#/all"; else { const i = $(".search input"); if (i) i.value = q; loadFeed(true); } };
  return [
    h("div", { class: "box" }, h("h3", {}, SVG(I.trend, 14), "Top emerging stories"),
      stories.length ? h("ol", {}, stories.map((s, i) => h("li", {}, h("span", { class: "n", text: i + 1 }),
        h("button", { class: "t", text: s.title, title: `${s.publishers} publishers · first seen ${absTime(s.first_seen)}`, onclick: () => searchFor(s.title.split(" ").slice(0, 6).join(" ")) }),
        h("span", { class: "n", text: `${s.publishers}×` }))))
        : h("div", { class: "placeholder", text: "No story has 2+ independent publishers in the last 48 hours yet." })),
    h("div", { class: "box" }, h("h3", {}, SVG(I.search, 14), "Trending keywords · 24h"),
      (st.top_keywords || []).length ? h("div", { class: "kwcloud" }, st.top_keywords.map((k) =>
        h("button", { onclick: () => searchFor(k.keyword) }, k.keyword, h("b", { text: k.count }))))
        : h("div", { class: "placeholder", text: "Signal keywords appear here as articles arrive." })),
    h("div", { class: "box" }, h("h3", {}, SVG(I.spark, 14), "Highest-scoring opportunities", h("span", { class: "soon", text: "Phase 2" })),
      h("div", { class: "placeholder", text: `AI scoring starts in Phase 2. ${st.queued_ideas || 0} stories queued for analysis.` })),
    h("div", { class: "box" }, h("h3", {}, SVG(I.layers, 14), "Most active publishers · 7d"),
      h("ol", {}, (st.top_publishers || []).map((p) => h("li", {},
        h("img", { src: favicon(p.domain), alt: "", width: 14, height: 14, style: { borderRadius: "3px", alignSelf: "center" }, referrerpolicy: "no-referrer" }),
        h("span", { class: "t", text: p.publisher || p.domain }), h("span", { class: "n", text: fmtNum(p.count) }))))),
    h("div", { class: "box" }, h("h3", {}, SVG(I.feed, 14), "Feed health"),
      h("div", { class: "health" }, h("div", { class: "bar" },
        h("i", { style: { width: pct(okN), background: "var(--green)" } }), h("i", { style: { width: pct(badN), background: "var(--red)" } }),
        h("i", { style: { width: pct(pend), background: "var(--gray)" } }))),
      h("div", { class: "legend" }, h("span", {}, h("i", { style: { background: "var(--green)" } }), `${okN} healthy`),
        h("span", {}, h("i", { style: { background: "var(--red)" } }), `${badN} failing`),
        pend ? h("span", {}, h("i", { style: { background: "var(--gray)" } }), `${pend} waiting`) : null),
      h("div", { class: "msg", text: st.last_sync ? `Last successful sync ${rel(st.last_sync)} · ${fmtNum(st.total_articles)} articles stored` : "No successful sync yet." }),
      h("a", { href: "#/sources", class: "msg", text: "Manage sources →" })),
  ];
}
function renderRail() {
  const r = $("#rail"); if (r) r.replaceChildren(...railBoxes());
}

// ---------------------------------------------------------------- mobile "More" + insights
function renderMore() {
  $("#main").replaceChildren(topBar(), h("div", { class: "title-row" }, h("h1", { text: "More" })),
    h("div", { class: "panel" }, h("nav", {},
      navItem("/hq/", "home", "Back to Bottega HQ"),
      navItem("#/insights", "trend", "Insights & feed health"),
      navItem("#/opportunities", "spark", "AI opportunities"),
      navItem("#/backlog", "kanban", "Product backlog"),
      navItem("#/sources", "sources", "Manage sources"),
      navItem("#/settings", "gear", "Settings"))),
    h("div", { class: "panel" }, h("h2", { text: "Categories" }), h("nav", {}, renderSideCats())));
  if (!S.stats) loadStats();
}
function renderInsightsPage() {
  $("#main").replaceChildren(topBar(), h("div", { class: "title-row" }, h("h1", { text: "Insights" })),
    h("div", { class: "kpis", id: "kpis" }), h("div", { class: "rail mobile", id: "rail-ins" }));
  const draw = () => { renderKpis(); const r = $("#rail-ins"); if (r) r.replaceChildren(...railBoxes()); };
  draw(); loadStats().then(draw);
}

// ---------------------------------------------------------------- opportunities / backlog (Phase 2/4 shells)
async function renderOpportunities() {
  const list = h("div", { class: "feed" }, h("div", { class: "skel" }));
  $("#main").replaceChildren(topBar(),
    h("div", { class: "title-row" }, h("div", {}, h("h1", { text: "AI opportunities" }),
      h("div", { class: "sub", text: "Phase 2 adds automatic product extraction, AI opportunity reports and scores. For now this lists stories you queued with “Generate product ideas”; the daily trend scout reads this queue." }))),
    list);
  const { data, error } = await sb.rpc("radar_ideas");
  if (error) return list.replaceChildren(h("div", { class: "empty", text: error.message }));
  if (!data.length) return list.replaceChildren(h("div", { class: "empty" }, h("h3", { text: "Queue is empty" }), h("div", { text: "Use “Generate product ideas” on any article card." })));
  list.replaceChildren(...data.map((r) => h("article", { class: "card" },
    h("div", { class: "meta" }, h("span", { class: `status ${r.status === "done" ? "ok" : r.status === "skipped" ? "off" : "warn"}` }, h("i"), r.status),
      h("span", { text: "· queued " + rel(r.requested_at) }), h("span", { class: "pub", text: "· " + (r.article?.publisher || "") })),
    h("a", { class: "hl", href: r.article?.url, target: "_blank", rel: "noopener noreferrer", text: r.article?.title || "(article removed)" }),
    r.article?.summary ? h("p", { class: "sum", text: r.article.summary }) : null,
    h("div", { class: "actions" }, h("button", { class: "act", onclick: async () => {
      await sb.rpc("radar_unqueue_idea", { p_id: r.id }); renderOpportunities(); loadStats();
    } }, SVG(I.x), h("span", { class: "lbl", text: "Remove" }))))));
}
function renderBacklog() {
  $("#main").replaceChildren(topBar(), h("div", { class: "title-row" }, h("h1", { text: "Product backlog" })),
    h("div", { class: "empty" }, h("h3", { text: "Kanban pipeline arrives in Phase 4" }),
      h("div", { text: "Discovered → Researching → Validating demand → Designing → Prototyping → Test printing → Photography → Listed on Etsy → Archived. Until then the backlog lives in the BottegaLayers Product Ideas sheet." }),
      h("p", {}, h("a", { href: "https://docs.google.com/spreadsheets/d/1Ct0xbvxWKjNf-NqusVelJ5rOdqWy6YzQrk1k5q7MteA/edit", target: "_blank", rel: "noopener noreferrer", text: "Open the Product Ideas sheet" }))));
}

// ---------------------------------------------------------------- sources
async function renderSources() {
  const main = $("#main");
  const form = sourceForm();
  const tableBox = h("div", { class: "panel" }, h("div", { class: "skel" }));
  main.replaceChildren(topBar(),
    h("div", { class: "title-row" }, h("div", {}, h("h1", { text: "Manage sources" }),
      h("div", { class: "sub", text: "Feeds are checked on the server every 5 minutes (each feed on its own interval), even when nobody has the site open." }))),
    form.el, tableBox);
  await drawFeedTable(tableBox, form);
}
function sourceForm() {
  let editing = null; let tested = null;
  const mode = h("select", { class: "select", "aria-label": "Source type" },
    h("option", { value: "rss", text: "RSS / Atom URL" }), h("option", { value: "gn", text: "Google News search" }));
  const url = h("input", { class: "input", type: "url", placeholder: "https://example.com/feed" });
  const query = h("input", { class: "input", placeholder: '("sold out" OR viral) toy when:7d' });
  const title = h("input", { class: "input", placeholder: "Optional, taken from the feed" });
  const cat = h("select", { class: "select", style: { width: "100%" } }, h("option", { value: "", text: "No category" }),
    S.categories.map((c) => h("option", { value: c.id, text: c.name })));
  const mins = h("input", { class: "input", type: "number", min: 5, max: 1440, value: 15 });
  const og = h("input", { type: "checkbox" });
  const urlField = h("label", { class: "field" }, h("span", { text: "Feed URL" }), url);
  const qField = h("label", { class: "field", hidden: true }, h("span", { text: "Google News query (we URL-encode it)" }), query);
  const out = h("div");
  const heading = h("h2", { text: "Add a source" });
  const saveBtn = h("button", { class: "btn primary", text: "Save source", disabled: true });
  const testBtn = h("button", { class: "btn", text: "Test feed" });
  const cancelBtn = h("button", { class: "btn", text: "Cancel edit", hidden: true });
  mode.addEventListener("change", () => { qField.hidden = mode.value !== "gn"; urlField.hidden = mode.value === "gn"; invalidate(); });
  const finalUrl = () => mode.value === "gn" ? (query.value.trim() ? GN_TEMPLATE(query.value.trim()) : "") : url.value.trim();
  const invalidate = () => { tested = null; saveBtn.disabled = !editing; out.replaceChildren(); };
  url.addEventListener("input", invalidate); query.addEventListener("input", invalidate);
  testBtn.addEventListener("click", async () => {
    const u = finalUrl(); if (!u) return toast("Enter a URL or query");
    testBtn.disabled = true; out.replaceChildren(h("div", { class: "preview", text: "Fetching on the server…" }));
    const { data, error } = await sb.functions.invoke("radar-ingest", { body: { test_url: u, source_type: mode.value === "gn" ? "google_news" : "rss" } });
    testBtn.disabled = false;
    if (error || !data?.ok) { out.replaceChildren(h("div", { class: "preview msg err", text: "Not a working feed: " + (error?.message || data?.error || "unknown error") })); return; }
    tested = { url: u, title: data.title };
    if (!title.value) title.placeholder = data.title || title.placeholder;
    saveBtn.disabled = false;
    out.replaceChildren(h("div", { class: "preview" }, h("b", { text: `✓ Valid ${data.kind.toUpperCase()} feed · ${data.count} items` }),
      h("ul", {}, data.sample.map((s) => h("li", { text: `${s.title}${s.publisher ? " — " + s.publisher : ""}` })))));
  });
  const reset = () => { editing = null; heading.textContent = "Add a source"; saveBtn.textContent = "Save source"; cancelBtn.hidden = true;
    url.value = ""; query.value = ""; title.value = ""; cat.value = ""; mins.value = 15; og.checked = false; mode.value = "rss"; mode.dispatchEvent(new Event("change")); };
  cancelBtn.addEventListener("click", reset);
  const el = h("div", { class: "panel" }, heading,
    h("p", { class: "help", text: "Every new source is fetched and parsed on the server before it is saved, so broken or made-up URLs can't be enabled." }),
    h("div", { class: "row" }, h("label", { class: "field", style: { flex: "0 0 auto", minWidth: "0" } }, h("span", { text: "Type" }), mode), urlField, qField),
    h("div", { class: "row", style: { marginTop: "10px" } },
      h("label", { class: "field" }, h("span", { text: "Title" }), title),
      h("label", { class: "field" }, h("span", { text: "Category" }), cat),
      h("label", { class: "field", style: { flex: "0 0 120px", minWidth: "0" } }, h("span", { text: "Check every (min)" }), mins),
      h("label", { class: "field", style: { flex: "0 0 auto", minWidth: "0", display: "flex", gap: "6px", alignItems: "center" }, title: "Fetch preview images from article pages when the feed has none (direct publisher feeds only)" }, og, h("span", { text: "Preview images", style: { margin: 0 } }))),
    h("div", { class: "row", style: { marginTop: "12px" } }, testBtn, saveBtn, cancelBtn), out);
  return {
    el, reset,
    edit(f) {
      editing = f; heading.textContent = "Edit source"; saveBtn.textContent = "Save changes"; saveBtn.disabled = false; cancelBtn.hidden = false;
      const isGN = f.source_type === "google_news" && f.query;
      mode.value = isGN ? "gn" : "rss"; mode.dispatchEvent(new Event("change"));
      url.value = f.url; query.value = f.query || ""; title.value = f.title; cat.value = f.category_id ?? ""; mins.value = f.refresh_minutes; og.checked = f.fetch_og_images;
      saveBtn.disabled = false; el.scrollIntoView({ behavior: "smooth" });
    },
    bindSave(after) {
      saveBtn.addEventListener("click", async () => {
        const u = finalUrl(); if (!u) return toast("Enter a URL or query");
        const urlChanged = !editing || editing.url !== u;
        if (urlChanged && (!tested || tested.url !== u)) return toast("Test the feed first");
        const row = {
          url: u, title: title.value.trim() || tested?.title || (mode.value === "gn" ? "Google News: " + query.value.trim() : u),
          source_type: mode.value === "gn" ? "google_news" : (/reddit\.com/.test(u) ? "reddit" : (editing?.source_type === "google_trends" ? "google_trends" : "rss")),
          query: mode.value === "gn" ? query.value.trim() : null, category_id: cat.value ? Number(cat.value) : null,
          refresh_minutes: Math.min(Math.max(Number(mins.value) || 15, 5), 1440), fetch_og_images: og.checked,
        };
        if (editing) row.id = editing.id;
        const { data, error } = await sb.rpc("radar_feed_save", { p: row });
        if (error) return toast(error.message.includes("duplicate") ? "That feed is already in the list" : error.message);
        toast(editing ? "Source updated" : "Source added, fetching now…");
        if (urlChanged) sb.functions.invoke("radar-ingest", { body: { feed_id: data.id } }).then(() => after());
        reset(); after();
      });
    },
  };
}
async function drawFeedTable(box, form) {
  const { data: feeds, error } = await sb.rpc("radar_feeds");
  if (error) return box.replaceChildren(h("div", { class: "msg err", text: error.message }));
  const redraw = () => drawFeedTable(box, form);
  if (!form._bound) { form.bindSave(redraw); form._bound = true; }
  const unverified = feeds.filter((f) => !f.verified_at && !f.last_fetch_at).length;
  const status = (f) => !f.enabled ? (f.verified_at ? ["off", "Paused"] : ["bad", f.last_error ? "Failed check" : "Unverified"])
    : f.consecutive_failures > 0 ? (f.consecutive_failures > 2 ? ["bad", "Failing"] : ["warn", "Retrying"])
    : f.last_success_at ? ["ok", "Healthy"] : ["warn", "Waiting"];
  const rows = feeds.map((f) => {
    const [cls, label] = status(f);
    const toggle = h("input", { type: "checkbox", checked: f.enabled, "aria-label": "Enabled" });
    toggle.addEventListener("change", async () => {
      if (toggle.checked && !f.verified_at) { toggle.checked = false; return toast("Run “Verify unverified feeds” first, or edit and test it"); }
      const { error } = await sb.rpc("radar_feed_set", { p_id: f.id, p_enabled: toggle.checked });
      if (error) { toast(error.message); toggle.checked = !toggle.checked; } else { toast(toggle.checked ? "Resumed" : "Paused"); redraw(); }
    });
    const catSel = h("select", { class: "select", "aria-label": "Category" }, h("option", { value: "", text: "—" }),
      S.categories.map((c) => h("option", { value: c.id, text: c.name, selected: f.category_id === c.id })));
    catSel.addEventListener("change", async () => {
      const { error } = await sb.rpc("radar_feed_set", catSel.value ? { p_id: f.id, p_category_id: Number(catSel.value) } : { p_id: f.id, p_clear_category: true });
      toast(error ? error.message : "Category updated (applies to new articles)");
    });
    return h("tr", {},
      h("td", {}, h("label", { class: "switch" }, toggle, h("span"))),
      h("td", {}, h("span", { class: `status ${cls}` }, h("i"), label)),
      h("td", {}, h("div", { class: "ttl" }, h("a", { href: `#/feed/${f.id}`, text: f.title, style: { color: "inherit", textDecoration: "none" } })),
        h("span", { class: "url", title: f.url, text: f.url }),
        f.last_error ? h("div", { class: "err", text: f.last_error }) : null,
        f.notes ? h("div", { class: "note", text: f.notes }) : null),
      h("td", { class: "hide-m" }, catSel),
      h("td", { class: "hide-m", text: `${f.refresh_minutes}m` }),
      h("td", { class: "hide-m", title: absTime(f.last_success_at), text: f.last_success_at ? rel(f.last_success_at) : "never" }),
      h("td", { class: "hide-m", text: f.last_success_at ? `${f.last_item_count} (${f.last_new_items} new)` : "–" }),
      h("td", {}, h("div", { class: "row", style: { flexWrap: "nowrap", gap: "4px" } },
        h("button", { class: "btn small", title: "Fetch now", onclick: async (e) => {
          e.currentTarget.disabled = true;
          const { data, error } = await sb.functions.invoke("radar-ingest", { body: { feed_id: f.id } });
          const r = data?.results?.[0];
          toast(error ? error.message : r ? (r.ok ? `${r.total} items, ${r.new_items} new` : `Failed: ${r.error}`) : "Done"); redraw(); loadStats();
        } }, SVG(I.refresh, 14)),
        h("button", { class: "btn small", text: "Edit", onclick: () => form.edit(f) }),
        h("button", { class: "btn small danger", text: "Delete", onclick: async () => {
          if (!confirmInline(f.title)) return;
          const { error } = await sb.rpc("radar_feed_delete", { p_id: f.id });
          toast(error ? error.message : "Deleted"); redraw();
        } }))));
  });
  box.replaceChildren(
    h("div", { class: "row", style: { justifyContent: "space-between", alignItems: "center", marginBottom: "8px" } },
      h("h2", { text: `${feeds.length} sources · ${feeds.filter((f) => f.enabled).length} active` }),
      h("div", { class: "row" },
        unverified ? h("button", { class: "btn small", text: `Verify ${unverified} unverified feeds`, onclick: async (e) => {
          e.currentTarget.disabled = true; toast("Verifying on the server…", 60000);
          const { data, error } = await sb.functions.invoke("radar-ingest", { body: { verify: true } });
          toast(error ? error.message : `${data.feeds - data.failed} verified and enabled, ${data.failed} failed`); redraw(); loadStats();
        } }) : null,
        h("button", { class: "btn small", text: "Refresh all due", onclick: refreshNow }))),
    h("div", { class: "tbl-wrap" }, h("table", { class: "tbl" },
      h("thead", {}, h("tr", {}, h("th", { text: "On" }), h("th", { text: "Status" }), h("th", { text: "Source" }),
        h("th", { class: "hide-m", text: "Category" }), h("th", { class: "hide-m", text: "Every" }), h("th", { class: "hide-m", text: "Last OK" }),
        h("th", { class: "hide-m", text: "Items" }), h("th", { text: "" }))),
      h("tbody", {}, rows))));
}
// A deliberate two-click delete instead of a blocking confirm() dialog.
const pendingDelete = { key: null, t: 0 };
function confirmInline(key) {
  if (pendingDelete.key === key && Date.now() - pendingDelete.t < 5000) { pendingDelete.key = null; return true; }
  pendingDelete.key = key; pendingDelete.t = Date.now(); toast(`Click Delete again to remove “${key}”`, 5000); return false;
}

// ---------------------------------------------------------------- settings
async function renderSettings() {
  const main = $("#main");
  const { data: st0 } = await sb.rpc("radar_settings");
  const st = st0 || {};
  const saveSetting = async (key, value) => {
    const { error } = await sb.rpc("radar_setting_set", { p_key: key, p_value: value });
    toast(error ? error.message : "Saved");
  };
  const listArea = (key, help) => {
    const ta = h("textarea", { class: "input", rows: 4 }); ta.value = (st[key] || []).join(", ");
    return h("div", { class: "panel" }, h("h2", { text: key === "signal_keywords" ? "Signal keywords" : "Excluded keywords" }),
      h("p", { class: "help", text: help }), ta,
      h("div", { class: "row", style: { marginTop: "8px" } }, h("button", { class: "btn primary small", text: "Save", onclick: () =>
        saveSetting(key, ta.value.split(/[,\n]/).map((s) => s.trim().toLowerCase()).filter(Boolean)) })));
  };
  const retention = h("input", { class: "input", type: "number", min: 7, max: 365, value: st.retention_days ?? 90 });
  const themeSel = h("select", { class: "select", onchange: (e) => { S.theme = e.target.value; saveLS("theme", S.theme); applyTheme(); } },
    [["auto", "Match device"], ["light", "Light"], ["dark", "Dark"]].map(([v, l]) => h("option", { value: v, text: l, selected: S.theme === v })));
  const catsBox = h("div");
  const drawCats = () => catsBox.replaceChildren(...S.categories.map((c) => {
    const name = h("input", { class: "input", value: c.name }); const color = h("input", { type: "color", value: c.color });
    return h("div", { class: "cat-row" }, color, name,
      h("button", { class: "btn small", text: "Save", onclick: async () => {
        const { error } = await sb.rpc("radar_category_save", { p: { id: c.id, name: name.value.trim() || c.name, color: color.value } });
        toast(error ? error.message : "Saved"); await loadCategories(); renderSideCounts();
      } }),
      h("button", { class: "btn small danger", text: "Delete", onclick: async () => {
        if (!confirmInline(c.name)) return;
        const { error } = await sb.rpc("radar_category_delete", { p_id: c.id });
        toast(error ? error.message : "Deleted"); await loadCategories(); drawCats(); renderSideCounts();
      } }));
  }));
  drawCats();
  const newCat = h("input", { class: "input", placeholder: "New category name" });
  const keysBox = h("div");
  const drawKeys = async () => {
    const { data } = await sb.rpc("radar_list_api_keys");
    keysBox.replaceChildren(...(data || []).map((k) => h("div", { class: "cat-row" },
      h("span", { class: `status ${k.revoked ? "off" : "ok"}` }, h("i")), h("b", { text: k.name }),
      h("span", { class: "msg", style: { margin: 0 }, text: `created ${rel(k.created_at)} · ${k.last_used_at ? "used " + rel(k.last_used_at) : "never used"}${k.revoked ? " · revoked" : ""}` }),
      h("span", { class: "spacer" }),
      k.revoked ? null : h("button", { class: "btn small danger", text: "Revoke", onclick: async () => {
        if (!confirmInline(k.name)) return; await sb.rpc("radar_revoke_api_key", { p_id: k.id }); drawKeys();
      } }))));
  };
  const keyName = h("input", { class: "input", placeholder: "e.g. Daily trend scout" });
  const keyOut = h("div");
  const logBox = h("div", { class: "skel" });
  main.replaceChildren(topBar(), h("div", { class: "title-row" }, h("h1", { text: "Settings" })),
    h("div", { class: "panel" }, h("h2", { text: "Appearance" }), h("div", { class: "row" }, h("label", { class: "field" }, h("span", { text: "Theme" }), themeSel))),
    h("div", { class: "panel" }, h("h2", { text: "Categories" }), h("p", { class: "help", text: "Rename, recolor, add or remove categories. Deleting one leaves its feeds uncategorized." }),
      catsBox, h("div", { class: "row", style: { marginTop: "10px" } }, newCat, h("button", { class: "btn primary", text: "Add category", onclick: async () => {
        const n = newCat.value.trim(); if (!n) return;
        const slug = n.toLowerCase().replace(/&/g, "and").replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
        const { error } = await sb.rpc("radar_category_save", { p: { name: n, slug, color: "#82B1CF", sort: 500 } });
        toast(error ? error.message : "Added"); newCat.value = ""; await loadCategories(); drawCats(); renderSideCounts();
      } }))),
    listArea("signal_keywords", "Articles mentioning these words get keyword tags (shown on cards and in Trending keywords). Cheap filtering before any AI step."),
    listArea("excluded_keywords", "Articles whose headline or summary contains any of these are skipped during ingestion."),
    h("div", { class: "panel" }, h("h2", { text: "Data retention" }), h("p", { class: "help", text: "Articles older than this are deleted daily, except saved ones and ones queued for ideas." }),
      h("div", { class: "row" }, h("label", { class: "field", style: { flex: "0 0 160px" } }, h("span", { text: "Keep articles (days)" }), retention),
        h("button", { class: "btn primary", text: "Save", onclick: () => saveSetting("retention_days", Math.min(Math.max(Number(retention.value) || 90, 7), 365)) }))),
    h("div", { class: "panel" }, h("h2", { text: "Agent API keys" }),
      h("p", { class: "help", text: "Give AI agents (daily trend scout, Instinct, others) read access to the radar as JSON. Keys are shown once and stored only as a hash." }),
      keysBox, h("div", { class: "row", style: { marginTop: "10px" } }, keyName, h("button", { class: "btn primary", text: "Create key", onclick: async () => {
        const { data, error } = await sb.rpc("radar_create_api_key", { p_name: keyName.value });
        if (error) return toast(error.message);
        keyName.value = "";
        keyOut.replaceChildren(h("p", { class: "help", text: "Copy this now. It won't be shown again:" }), h("div", { class: "codebox", text: data }),
          h("p", { class: "help", text: `Use: GET ${CFG.supabaseUrl}/functions/v1/radar-api?hours=24 with header x-api-key` }));
        drawKeys();
      } })), keyOut),
    h("div", { class: "panel" }, h("h2", { text: "Feed error log" }), h("p", { class: "help", text: "Last 50 failed fetches." }), logBox),
    h("div", { class: "panel" }, h("h2", { text: "Coming in later phases" }),
      h("p", { class: "help", text: "Phase 2: AI model + monthly budget, scoring weights, product extraction. Phase 3: push notifications, quiet hours, 7 AM digest, Google Sheets backlog sync. Phase 4: Kanban pipeline, extra data sources." })),
    h("div", { class: "panel" }, h("h2", { text: "Account" }), h("p", { class: "help", text: `Signed in as ${S.session.user.email}` }),
      h("button", { class: "btn", text: "Sign out", onclick: () => sb.auth.signOut() })));
  drawKeys();
  const { data: logs } = await sb.rpc("radar_fetch_errors", { p_limit: 50 });
  logBox.className = "tbl-wrap";
  logBox.replaceChildren(logs?.length ? h("table", { class: "tbl" }, h("thead", {}, h("tr", {}, ["When", "Feed", "HTTP", "Error"].map((t) => h("th", { text: t })))),
    h("tbody", {}, logs.map((l) => h("tr", {}, h("td", { title: absTime(l.started_at), text: rel(l.started_at) }), h("td", { class: "ttl", text: l.feed || "–" }),
      h("td", { text: l.http_status ?? "–" }), h("td", { class: "err", text: l.error }))))) : h("div", { class: "msg", text: "No errors logged in the last 14 days." }));
}

boot();
})();
