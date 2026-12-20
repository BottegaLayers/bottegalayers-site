// Bottega HQ: Etsy order sync in the cloud, so orders update with the Mac off.
// Called by pg_cron every 10 minutes and by the "Sync now" button (public.hq_sync_now), both through
// hq.kick_etsy() with the x-hq-cron token. READ-ONLY toward Etsy: only GET requests, on a separate
// read-only sign-in (transactions_r shops_r listings_r) stored in hq.config. Stores the same minimal
// fields as the Mac sync: buyer first name, items, options, personalization, ship-by, totals.
import postgres from "npm:postgres@3.4.5";

const sql = postgres(Deno.env.get("SUPABASE_DB_URL")!, { prepare: false, max: 2, idle_timeout: 20 });
const API = "https://api.etsy.com/v3/application";
const TOKEN_URL = "https://api.etsy.com/v3/public/oauth/token";
const LOOKBACK_DAYS = 21;
const json = (b: unknown, status = 200) =>
  new Response(JSON.stringify(b), { status, headers: { "Content-Type": "application/json" } });

type Cfg = Record<string, string>;
async function config(): Promise<Cfg> {
  const rows = await sql`select key, value from hq.config`;
  return Object.fromEntries(rows.map((r) => [r.key, r.value]));
}

// Refresh under a row lock so two runs never spend the same refresh token.
async function accessToken(): Promise<string> {
  return await sql.begin(async (tx) => {
    const rows = await tx`select key, value from hq.config
                          where key in ('etsy_access_token','etsy_expires_at','etsy_refresh_token','etsy_keystring')
                          for update`;
    const c: Cfg = Object.fromEntries(rows.map((r) => [r.key, r.value]));
    if (c.etsy_access_token && Number(c.etsy_expires_at) > Date.now() / 1000 + 120) return c.etsy_access_token;
    const res = await fetch(TOKEN_URL, {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({ grant_type: "refresh_token", client_id: c.etsy_keystring, refresh_token: c.etsy_refresh_token }),
    });
    if (!res.ok) throw new Error(`Etsy token refresh failed: HTTP ${res.status}`);
    const t = await res.json();
    const exp = String(Math.floor(Date.now() / 1000) + Number(t.expires_in || 3600));
    for (const [k, v] of [["etsy_access_token", t.access_token], ["etsy_refresh_token", t.refresh_token], ["etsy_expires_at", exp]]) {
      await tx`insert into hq.config (key, value, updated_at) values (${k}, ${v}, now())
               on conflict (key) do update set value = excluded.value, updated_at = now()`;
    }
    return t.access_token as string;
  });
}

async function get(c: Cfg, token: string, path: string, params: Record<string, string | number>) {
  const u = new URL(API + path);
  for (const [k, v] of Object.entries(params)) u.searchParams.set(k, String(v));
  const r = await fetch(u, { headers: { "x-api-key": `${c.etsy_keystring}:${c.etsy_shared_secret}`, Authorization: `Bearer ${token}` } });
  if (!r.ok) throw new Error(`Etsy API error on ${path}: HTTP ${r.status}`);
  return await r.json();
}

const money = (m: { amount: number; divisor: number } | null | undefined) => (m ? m.amount / m.divisor : 0);
const iso = (ts?: number | null) => (ts ? new Date(ts * 1000).toISOString() : null);

function monthStartET(): number {
  const now = new Date();
  const p = Object.fromEntries(new Intl.DateTimeFormat("en-US", { timeZone: "America/New_York", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", hour12: false })
    .formatToParts(now).map((x) => [x.type, x.value]));
  // midnight ET on the 1st: offset is -4 or -5 h; use -5 (one hour early at most during DST: harmless, wider window)
  return Date.UTC(Number(p.year), Number(p.month) - 1, 1, 5) / 1000;
}

async function sync() {
  const c = await config();
  if (!c.etsy_refresh_token || !c.etsy_keystring || !c.etsy_shop_id) return { ok: false, error: "Cloud Etsy sign-in not set up yet" };
  const token = await accessToken();
  const since = Math.floor(Math.min(monthStartET(), Date.now() / 1000 - LOOKBACK_DAYS * 86400));
  // deno-lint-ignore no-explicit-any
  const receipts: any[] = [];
  for (let offset = 0; ; offset += 100) {
    const r = await get(c, token, `/shops/${c.etsy_shop_id}/receipts`, { was_paid: "true", limit: 100, offset, min_created: since });
    receipts.push(...(r.results || []));
    if (offset + 100 >= (r.count || 0)) break;
  }
  const orders = receipts.map((rc) => {
    const status = String(rc.status || "");
    const shipBy: number[] = [];
    // deno-lint-ignore no-explicit-any
    const items = (rc.transactions || []).map((t: any) => {
      if (t.expected_ship_date) shipBy.push(t.expected_ship_date);
      const variations: Record<string, string> = {};
      let personalization: string | null = null;
      for (const v of t.variations || []) {
        const name = String(v.formatted_name || "");
        if (/personaliz/i.test(name)) personalization = v.formatted_value;
        else variations[name] = v.formatted_value;
      }
      return { listing_id: t.listing_id, title: t.title, quantity: t.quantity, price: money(t.price), variations, personalization };
    });
    const name = String(rc.name || "").trim();
    return {
      receipt_id: rc.receipt_id,
      buyer_first_name: name ? name.split(/\s+/)[0] : null,
      status,
      is_shipped: !!rc.is_shipped,
      created_at: iso(rc.create_timestamp ?? rc.created_timestamp),
      ship_by: shipBy.length ? iso(Math.min(...shipBy)) : null,
      is_gift: !!rc.is_gift,
      gift_message: rc.gift_message || null,
      buyer_note: rc.message_from_buyer || null,
      total: Math.round((money(rc.total_price) - money(rc.discount_amt)) * 100) / 100,
      items,
      canceled: ["canceled", "cancelled", "fully refunded"].includes(status.toLowerCase()),
    };
  });
  const payload = { source: "cloud", window_start: new Date(since * 1000).toISOString(), orders };
  const [r] = await sql`select public.hq_ingest(${sql.json(payload as never)}) as r`;
  return r.r;
}

Deno.serve(async (req) => {
  if (req.method !== "POST") return json({ error: "POST only" }, 405);
  const tok = req.headers.get("x-hq-cron") ?? "";
  const [ok] = await sql`select exists (select 1 from hq.config where key = 'cron_token' and value = ${tok}) as ok`;
  if (!tok || !ok.ok) return json({ error: "Not authorized" }, 401);
  try {
    const res = await sync();
    await sql`insert into hq.snapshots (key, data, updated_at) values ('cloud_sync', ${sql.json({ at: new Date().toISOString(), ...res } as never)}, now())
              on conflict (key) do update set data = excluded.data, updated_at = now()`;
    return json(res);
  } catch (e) {
    const msg = (e as Error).message;
    await sql`insert into hq.snapshots (key, data, updated_at) values ('cloud_sync', ${sql.json({ at: new Date().toISOString(), ok: false, error: msg } as never)}, now())
              on conflict (key) do update set data = excluded.data, updated_at = now()`;
    return json({ ok: false, error: msg }, 500);
  }
});
