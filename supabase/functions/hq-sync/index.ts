// Bottega HQ: ingest endpoint for the Mac sync (orders, printer, snapshots).
// Auth: header "x-api-key: hq_..." (sha256 stored in hq.ingest_keys). Write-only: it returns counts, never data.
// POST /functions/v1/hq-sync  {source, window_start, orders:[...], printer:{...}, printer_events:[...], snapshots:{...}}
import postgres from "npm:postgres@3.4.5";

const sql = postgres(Deno.env.get("SUPABASE_DB_URL")!, { prepare: false, max: 2, idle_timeout: 20 });
const json = (b: unknown, status = 200) =>
  new Response(JSON.stringify(b), { status, headers: { "Content-Type": "application/json" } });

async function sha256(s: string) {
  const d = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(s));
  return [...new Uint8Array(d)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

Deno.serve(async (req) => {
  if (req.method !== "POST") return json({ error: "POST only" }, 405);
  const key = req.headers.get("x-api-key") ?? "";
  if (!/^hq_[0-9a-f]{48}$/.test(key)) return json({ error: "Missing or malformed x-api-key" }, 401);
  const used = await sql`update hq.ingest_keys set last_used_at = now()
                         where key_hash = ${await sha256(key)} and not revoked returning id`;
  if (!used.length) return json({ error: "Invalid API key" }, 401);

  const text = await req.text();
  if (text.length > 4_000_000) return json({ error: "Body too large" }, 413);
  let body: Record<string, unknown>;
  try { body = JSON.parse(text); } catch { return json({ error: "Body must be JSON" }, 400); }
  if (typeof body !== "object" || body === null || Array.isArray(body)) return json({ error: "Body must be an object" }, 400);
  if ("orders" in body && !Array.isArray(body.orders)) return json({ error: "orders must be an array" }, 400);
  try {
    const [r] = await sql`select public.hq_ingest(${sql.json(body as never)}) as r`;
    return json(r.r);
  } catch (e) {
    return json({ error: (e as Error).message }, 500);
  }
});
