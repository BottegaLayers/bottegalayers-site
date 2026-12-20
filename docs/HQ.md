# Bottega HQ (private control center at /hq)

Private shop control center for BottegaLayers. Phase 1: Today, Orders, Print queue, Printers. Trend Radar stays at
/radar/ and is linked from HQ. Same sign-in and approved-users list as the radar.

## Architecture

```
GitHub Pages /hq/ (static, noindex)  --rpc-->  Supabase scopa-saga, schema "hq" (walled off like "radar")
                                               public.hq_* SECURITY DEFINER functions check public.is_radar_user()
Mac (launchd, every 10 min)  --x-api-key-->    Edge Function hq-sync -> public.hq_ingest(payload)
  tools/hq/hq_sync.py: Etsy receipts (GET only, reuses ~/Etsy App/order-watch sign-in) + printer status
  (read-only LAN, ~/Etsy App/printer-watch)
```

* Schema `hq`: orders, queue (one line per order item, stage + position), printers, printer_events, snapshots,
  activity, ingest_keys. RLS on, no grants to anon/authenticated, not exposed through the Data API.
* Stored per order: buyer first name, items/options/personalization, ship-by, totals, gift and buyer notes.
  No addresses, emails or payment details.
* New order lines start as `new` (or `to_print` once the order thread has handled the receipt). Stages after that
  are set in the app (or by Claude over SQL). The app never writes to Etsy and never commands the printer.
* Ingest key: generated on the Mac (`hq_sync.py --setup`), only its sha256 is stored in `hq.ingest_keys`.
* Claude can log to the activity feed over SQL: `select public.hq_log('Daily trend scout', 'Listed X', 'https://...')`.

## Files

| Path | What |
|---|---|
| `hq/index.html`, `hq.css`, `hq.js` | The app (no build step); reuses `/radar/config.js` and `/radar/vendor/` |
| `hq/manifest.webmanifest`, `hq/sw.js` | Install on iPhone (Share > Add to Home Screen) |
| `supabase/migrations/20261220*_hq_*.sql` | Schema and functions |
| `supabase/functions/hq-sync/` | Ingest endpoint for the Mac |
| `tools/hq/hq_sync.py`, `tools/hq/com.bottegalayers.hq-sync.plist` | Mac sync script and launchd job |

## Cost

$0: GitHub Pages, Supabase free plan (shared project), launchd on the Mac. Orders and printer status refresh only
while the Mac is awake.
