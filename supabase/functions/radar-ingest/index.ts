// Trend Radar: RSS / Atom ingestion.
// Called every 5 minutes by pg_cron (header x-radar-cron), or by an approved user from the
// dashboard (Authorization: Bearer <user JWT>) for "Refresh now", "Test feed" and "Verify feeds".
//
// Body (all optional):
//   {}                                   -> fetch every enabled feed that is due
//   { "feed_id": 12 }                    -> fetch one feed now
//   { "test_url": "https://..." }        -> fetch + parse only, nothing stored (preview a new feed)
//   { "verify": true }                   -> fetch every unverified feed; enable the ones that return items
import { createClient } from "npm:@supabase/supabase-js@2";
import postgres from "npm:postgres@3.4.5";
import { isPrivateIp, parseFeed, safeHttpUrl } from "./lib.ts";

const SUPABASE_URL = Deno.env.get("SUPABASE_URL")!;
const ANON_KEY = Deno.env.get("SUPABASE_ANON_KEY")!;
// Direct Postgres connection: the "radar" schema is deliberately not exposed through the Data API.
const sql = postgres(Deno.env.get("SUPABASE_DB_URL")!, { prepare: false, max: 6, idle_timeout: 20 });

const UA = "BottegaLayersTrendRadar/1.0 (+https://bottegalayers.com; private RSS reader)";
const FETCH_TIMEOUT_MS = 15_000;
const MAX_FEED_BYTES = 5_000_000;
const MAX_HTML_BYTES = 400_000;
const RUN_BUDGET_MS = 110_000;
const CONCURRENCY = 6;
const MAX_FEEDS_PER_RUN = 30; // keeps each run inside the edge CPU budget; the rest are picked up next run
const OG_PER_RUN = 10;

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type, x-radar-cron",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...CORS, "Content-Type": "application/json" } });

// ---------------------------------------------------------------------------
// SSRF-safe fetch: http(s) only, default ports, public IPs only, manual redirects re-checked.
// ---------------------------------------------------------------------------
async function assertPublicUrl(raw: string): Promise<URL> {
  let u: URL;
  try { u = new URL(raw); } catch { throw new Error("Invalid URL"); }
  if (u.protocol !== "https:" && u.protocol !== "http:") throw new Error("Only http and https URLs are allowed");
  if (u.username || u.password) throw new Error("URLs with credentials are not allowed");
  if (u.port && u.port !== "80" && u.port !== "443") throw new Error("Non-standard ports are not allowed");
  const host = u.hostname.replace(/^\[|\]$/g, "");
  if (/^[\d.]+$/.test(host) || host.includes(":")) {
    if (isPrivateIp(host)) throw new Error("Private addresses are not allowed");
    return u;
  }
  if (host === "localhost" || host.endsWith(".local") || host.endsWith(".internal") || !host.includes(".")) {
    throw new Error("Internal hostnames are not allowed");
  }
  let ips: string[] = [];
  try { ips = await Deno.resolveDns(host, "A"); } catch { /* may be IPv6-only */ }
  try { ips = ips.concat(await Deno.resolveDns(host, "AAAA")); } catch { /* ignore */ }
  if (!ips.length) throw new Error("Host does not resolve");
  if (ips.some(isPrivateIp)) throw new Error("Host resolves to a private address");
  return u;
}

async function safeFetch(raw: string, headers: Record<string, string>, maxBytes: number) {
  let url = raw;
  for (let hop = 0; hop < 5; hop++) {
    const u = await assertPublicUrl(url);
    const ctrl = new AbortController();
    const t = setTimeout(() => ctrl.abort(), FETCH_TIMEOUT_MS);
    let res: Response;
    try {
      res = await fetch(u, { headers: { "User-Agent": UA, ...headers }, redirect: "manual", signal: ctrl.signal });
    } catch (e) {
      clearTimeout(t);
      throw new Error((e as Error).name === "AbortError" ? "Timed out after 15 s" : `Network error: ${(e as Error).message}`);
    }
    if ([301, 302, 303, 307, 308].includes(res.status)) {
      clearTimeout(t);
      const loc = res.headers.get("location");
      await res.body?.cancel();
      if (!loc) throw new Error(`Redirect ${res.status} without location`);
      url = new URL(loc, u).toString();
      continue;
    }
    if (res.status === 304 || !res.ok) { clearTimeout(t); await res.body?.cancel(); return { res, text: "", finalUrl: url }; }
    // read with a size cap
    const reader = res.body!.getReader();
    const chunks: Uint8Array[] = []; let size = 0;
    try {
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        size += value.length;
        if (size > maxBytes) { await reader.cancel(); break; }
        chunks.push(value);
      }
    } finally { clearTimeout(t); }
    const buf = new Uint8Array(Math.min(size, maxBytes)); let off = 0;
    for (const c of chunks) { buf.set(c.subarray(0, Math.min(c.length, buf.length - off)), off); off += c.length; if (off >= buf.length) break; }
    return { res, text: new TextDecoder("utf-8", { fatal: false }).decode(buf), finalUrl: url };
  }
  throw new Error("Too many redirects");
}

// ---------------------------------------------------------------------------
// Feed processing
// ---------------------------------------------------------------------------
type Feed = {
  id: number; title: string; url: string; site_url: string | null; source_type: string; enabled: boolean;
  refresh_minutes: number; etag: string | null; last_modified: string | null; consecutive_failures: number;
  verified_at: string | null;
};

async function loadSettings() {
  const data = await sql`select key, value from radar.settings where key in ('signal_keywords', 'excluded_keywords')`;
  const m = Object.fromEntries(data.map((r) => [r.key, r.value]));
  const lower = (a: unknown) => (Array.isArray(a) ? a.map((x) => String(x).toLowerCase().trim()).filter(Boolean) : []);
  return { signals: lower(m.signal_keywords), excluded: lower(m.excluded_keywords) };
}

async function processFeed(f: Feed, s: { signals: string[]; excluded: string[] }, trigger: string, verify = false) {
  const started = Date.now();
  const headers: Record<string, string> = {
    Accept: "application/rss+xml, application/atom+xml, application/xml;q=0.9, text/xml;q=0.8, */*;q=0.5",
  };
  if (!verify && f.etag) headers["If-None-Match"] = f.etag;
  if (!verify && f.last_modified) headers["If-Modified-Since"] = f.last_modified;
  let status = 0; let newItems = 0; let total = 0; let error: string | null = null; let retryAfterMin = 0;
  let etag: string | null = f.etag; let lastMod: string | null = f.last_modified;
  try {
    const { res, text } = await safeFetch(f.url, headers, MAX_FEED_BYTES);
    status = res.status;
    if (status === 304) { /* not modified */ }
    else if (status === 429 || status === 503) {
      const ra = Number(res.headers.get("retry-after"));
      retryAfterMin = Math.min(Math.max(isNaN(ra) ? 30 : Math.ceil(ra / 60), 15), 360);
      throw new Error(`Rate limited (HTTP ${status})`);
    } else if (!res.ok) throw new Error(`HTTP ${status}`);
    else {
      etag = res.headers.get("etag"); lastMod = res.headers.get("last-modified");
      const parsed = await parseFeed(text, f.url, f, s.signals, s.excluded);
      total = parsed.items.length;
      if (verify && total === 0) throw new Error("Feed parsed but has no items");
      if (total) {
        try {
          const [r] = await sql`select public.radar_ingest_items(${f.id}, ${sql.json(parsed.items)}) as n`;
          newItems = r.n as number;
        } catch (e) { throw new Error(`DB: ${(e as Error).message}`); }
      }
    }
  } catch (e) { error = (e as Error).message.slice(0, 500); }

  const ok = !error;
  const fails = ok ? 0 : f.consecutive_failures + 1;
  const backoff = ok ? f.refresh_minutes : Math.max(retryAfterMin, Math.min(f.refresh_minutes * 2 ** fails, 360));
  const patch: Record<string, unknown> = {
    last_fetch_at: new Date().toISOString(), last_status: status || null, last_error: error,
    consecutive_failures: fails, next_fetch_at: new Date(Date.now() + backoff * 60_000).toISOString(),
  };
  if (ok) {
    Object.assign(patch, { last_success_at: new Date().toISOString(), etag, last_modified: lastMod });
    if (status !== 304) Object.assign(patch, { last_new_items: newItems, last_item_count: total });
  }
  if (verify) {
    patch.verified_at = ok ? new Date().toISOString() : null;
    patch.enabled = ok;
  }
  await sql`update radar.feeds set ${sql(patch)} where id = ${f.id}`;
  await sql`insert into radar.fetch_log ${sql({
    feed_id: f.id, duration_ms: Date.now() - started, http_status: status || null, ok,
    new_items: newItems, total_items: total, error, trigger,
  })}`;
  return { id: f.id, title: f.title, ok, status, new_items: newItems, total, error };
}

async function pool<T, R>(items: T[], n: number, fn: (x: T) => Promise<R>, deadline: number): Promise<R[]> {
  const out: R[] = []; let i = 0;
  async function worker() {
    while (i < items.length && Date.now() < deadline) { const x = items[i++]; out.push(await fn(x)); }
  }
  await Promise.all(Array.from({ length: Math.min(n, items.length) }, worker));
  return out;
}

// Open Graph images for recent articles from feeds that allow it (direct publisher feeds only).
async function fillOgImages(deadline: number) {
  const arts = await sql`
    select a.id, a.url from radar.articles a
    where a.image_url is null and not a.og_checked and a.discovered_at > now() - interval '2 days'
      and a.feed_ids && (select coalesce(array_agg(id), '{}') from radar.feeds where fetch_og_images)
    order by a.discovered_at desc limit ${OG_PER_RUN}`;
  let n = 0;
  await pool(arts ?? [], 4, async (a) => {
    let img: string | null = null;
    try {
      const { res, text } = await safeFetch(a.url, { Accept: "text/html" }, MAX_HTML_BYTES);
      if (res.ok) {
        const head = text.split(/<\/head>/i)[0];
        const m = head.match(/<meta[^>]+(?:property|name)=["'](?:og:image|twitter:image)["'][^>]*content=["']([^"']+)["']/i) ??
          head.match(/<meta[^>]+content=["']([^"']+)["'][^>]*(?:property|name)=["'](?:og:image|twitter:image)["']/i);
        img = m ? safeHttpUrl(m[1], a.url) : null;
      }
    } catch { /* ignore */ }
    await sql`update radar.articles set og_checked = true, image_url = coalesce(${img}, image_url) where id = ${a.id}`;
    if (img) n++;
  }, deadline);
  return n;
}

// ---------------------------------------------------------------------------
// Auth: scheduler token or approved user JWT
// ---------------------------------------------------------------------------
async function authorize(req: Request): Promise<"cron" | "user" | null> {
  const token = req.headers.get("x-radar-cron");
  if (token) {
    const [r] = await sql`select exists (select 1 from radar.config where key = 'cron_token' and value = ${token}) as ok`;
    return r.ok ? "cron" : null;
  }
  const auth = req.headers.get("authorization") ?? "";
  if (!auth.startsWith("Bearer ")) return null;
  const userClient = createClient(SUPABASE_URL, ANON_KEY, {
    global: { headers: { Authorization: auth } }, auth: { persistSession: false },
  });
  const { data } = await userClient.rpc("is_radar_user");
  return data === true ? "user" : null;
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS });
  if (req.method !== "POST") return json({ error: "POST only" }, 405);
  const who = await authorize(req);
  if (!who) return json({ error: "Not authorized" }, 401);
  const body = await req.json().catch(() => ({}));
  const deadline = Date.now() + RUN_BUDGET_MS;
  const settings = await loadSettings();

  // Preview a feed URL without storing anything (dashboard "Test" button)
  if (body.test_url && who === "user") {
    try {
      const { res, text } = await safeFetch(String(body.test_url), {}, MAX_FEED_BYTES);
      if (!res.ok) return json({ ok: false, error: `HTTP ${res.status}` });
      const p = await parseFeed(text, String(body.test_url), { source_type: body.source_type }, settings.signals, []);
      return json({ ok: p.items.length > 0, kind: p.kind, title: p.title, count: p.items.length,
        sample: p.items.slice(0, 5).map((i) => ({ title: i.title, publisher: i.publisher, published_at: i.published_at })),
        error: p.items.length ? null : "Feed has no items" });
    } catch (e) { return json({ ok: false, error: (e as Error).message }); }
  }

  const cols = sql`id, title, url, site_url, source_type, enabled, refresh_minutes, etag, last_modified, consecutive_failures, verified_at`;
  let feeds: Feed[];
  try {
    feeds = body.feed_id
      ? await sql<Feed[]>`select ${cols} from radar.feeds where id = ${Number(body.feed_id)}`
      : body.verify
      ? await sql<Feed[]>`select ${cols} from radar.feeds where verified_at is null and last_fetch_at is null order by id limit 20`
      : await sql<Feed[]>`select ${cols} from radar.feeds where enabled and next_fetch_at <= now()
                          order by next_fetch_at limit ${MAX_FEEDS_PER_RUN}`;
  } catch (e) { return json({ error: (e as Error).message }, 500); }

  const trigger = body.verify ? "verify" : body.feed_id ? "manual" : who;
  const results = await pool(feeds, CONCURRENCY, (f) => processFeed(f, settings, trigger, !!body.verify), deadline);
  const og = Date.now() < deadline - 20_000 ? await fillOgImages(deadline) : 0;
  return json({
    ok: true, trigger, feeds: results.length, new_items: results.reduce((a, r) => a + r.new_items, 0),
    failed: results.filter((r) => !r.ok).length, og_images: og,
    results: who === "user" || body.verify ? results : undefined,
  });
});
