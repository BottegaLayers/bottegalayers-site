#!/usr/bin/env python3
"""Bottega HQ sync: sends open Etsy orders + live printer status from this Mac to the private HQ app.

Runs every 10 minutes from launchd (com.bottegalayers.hq-sync). Read-only toward Etsy (GET only) and the
printer (status request only). Sends only what HQ shows: buyer FIRST name, items, options, personalization,
ship-by date, totals. Never addresses, emails or payment details. Never prints keys or tokens.

Usage:
  python3 hq_sync.py            # one sync
  python3 hq_sync.py --setup    # create config.json (next to this script) with a new ingest key; prints its sha256 only
  python3 hq_sync.py --dry-run  # build the payload and print a summary, send nothing
"""
import fcntl, hashlib, json, os, secrets, subprocess, sys, time, urllib.error, urllib.request
from datetime import datetime, timezone
from pathlib import Path
from zoneinfo import ZoneInfo

HERE = Path(__file__).resolve().parent
APP = HERE.parent                                   # ~/Etsy App
sys.path.insert(0, str(APP / "order-watch"))
import check_orders as co                           # reuses the Etsy sign-in + token refresh lock

CONF_DIR = HERE
CONF = CONF_DIR / "config.json"           # mode 600, never committed
URL = "https://uzflapbczybqeqvawrkw.supabase.co/functions/v1/hq-sync"
PRINTER_DIR = APP / "printer-watch"
ET = ZoneInfo("America/New_York")
LOG = HERE / "last_sync.json"


def iso(ts):
    return datetime.fromtimestamp(ts, timezone.utc).isoformat() if ts else None


def setup():
    CONF_DIR.mkdir(parents=True, exist_ok=True)
    if CONF.exists():
        sys.exit(f"{CONF} already exists; delete it first to make a new key.")
    key = "hq_" + secrets.token_hex(24)
    fd = os.open(CONF, os.O_WRONLY | os.O_CREAT | os.O_EXCL, 0o600)
    with os.fdopen(fd, "w") as f:
        json.dump({"url": URL, "key": key}, f)
    print("Saved key to", CONF, "(mode 600)")
    print("sha256:", hashlib.sha256(key.encode()).hexdigest())


def orders():
    env = co.load_env()
    shop_id = json.loads((co.API_DIR / "shop_config.json").read_text())["shop_id"]
    now = datetime.now(ET)
    month_start = now.replace(day=1, hour=0, minute=0, second=0, microsecond=0)
    since = min(int(month_start.timestamp()), int(time.time()) - co.LOOKBACK_DAYS * 86400)
    handled = set(co.load_processed())
    receipts, offset = [], 0
    while True:
        r = co.get(env, f"/shops/{shop_id}/receipts", was_paid="true", limit=100, offset=offset, min_created=since)
        receipts += r.get("results", [])
        offset += 100
        if offset >= r.get("count", 0):
            break
    out = []
    for rc in receipts:
        status = (rc.get("status") or "")
        items, ship_by = [], []
        for t in rc.get("transactions", []):
            if t.get("expected_ship_date"):
                ship_by.append(t["expected_ship_date"])
            variations, personalization = {}, None
            for v in t.get("variations", []):
                name = v.get("formatted_name", "")
                if "personaliz" in name.lower():
                    personalization = v.get("formatted_value")
                else:
                    variations[name] = v.get("formatted_value")
            items.append({"listing_id": t.get("listing_id"), "title": t.get("title"), "quantity": t.get("quantity"),
                          "price": co.money(t.get("price")), "variations": variations,
                          "personalization": personalization})
        sale = (co.money(rc.get("total_price")) or 0) - (co.money(rc.get("discount_amt")) or 0)
        name = (rc.get("name") or "").strip()
        out.append({
            "receipt_id": rc["receipt_id"],
            "buyer_first_name": name.split()[0] if name else None,
            "status": status,
            "is_shipped": bool(rc.get("is_shipped")),
            "created_at": iso(rc.get("create_timestamp") or rc.get("created_timestamp")),
            "ship_by": iso(min(ship_by)) if ship_by else None,
            "is_gift": bool(rc.get("is_gift")),
            "gift_message": rc.get("gift_message") or None,
            "buyer_note": rc.get("message_from_buyer") or None,
            "total": round(sale, 2),
            "items": items,
            "handled": rc["receipt_id"] in handled,
            "canceled": status.lower() in ("canceled", "cancelled", "fully refunded"),
        })
    return out, datetime.fromtimestamp(since, timezone.utc).isoformat()


def printer():
    py = PRINTER_DIR / ".venv" / "bin" / "python"
    cfg = Path.home() / "BottegaLayers" / "printer" / "config.json"
    if not (py.exists() and cfg.exists()):
        return None, []
    try:
        subprocess.run([str(py), str(PRINTER_DIR / "printer_status.py"), "--json"], cwd=PRINTER_DIR,
                       capture_output=True, timeout=45)
    except subprocess.TimeoutExpired:
        pass
    status, events = None, []
    sf = PRINTER_DIR / "status.json"
    if sf.exists() and time.time() - sf.stat().st_mtime < 20 * 60:
        status = json.loads(sf.read_text())
        status["name"] = "P1S"
    elif sf.exists():
        status = {"name": "P1S", "state": "OFFLINE", "job": None, "updated": None}
    ef = PRINTER_DIR / "events.jsonl"
    if ef.exists():
        for line in ef.read_text().splitlines()[-60:]:
            try:
                e = json.loads(line)
                events.append({"printer": "P1S", "time": e["time"], "event": e["event"], "job": e.get("job")})
            except (ValueError, KeyError):
                pass
    return status, events


def main():
    if "--setup" in sys.argv:
        return setup()
    dry = "--dry-run" in sys.argv
    lock = open(HERE / ".lock", "a")
    try:
        fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
    except BlockingIOError:
        return print("another sync is running")
    conf = json.loads(CONF.read_text())
    payload = {"source": "mac"}
    # Once the cloud sync has its own Etsy sign-in (cloud_auth.py), set "orders": false in config.json:
    # the Mac then sends only the printer, and also adds the order thread's "handled" marks.
    if conf.get("orders", True) or "--orders" in sys.argv:
        try:
            payload["orders"], payload["window_start"] = orders()
        except SystemExit as e:                     # Etsy error: still send the printer, never a partial order list
            print("orders skipped:", e, file=sys.stderr)
    # Once the Raspberry Pi sends the printer (tools/hq/pi), set "printer": false in config.json.
    payload["printer"], payload["printer_events"] = printer() if conf.get("printer", True) else (None, [])
    if payload["printer"] is None:
        payload.pop("printer")
    if dry:
        print(json.dumps({"orders": len(payload.get("orders", [])), "printer": (payload.get("printer") or {}).get("state"),
                          "events": len(payload["printer_events"])}))
        return
    req = urllib.request.Request(conf["url"], data=json.dumps(payload).encode(), method="POST",
                                 headers={"x-api-key": conf["key"], "Content-Type": "application/json"})
    try:
        with urllib.request.urlopen(req, timeout=60) as r:
            res = json.load(r)
    except urllib.error.HTTPError as e:
        res = {"error": f"HTTP {e.code}", "body": e.read()[:300].decode("utf-8", "replace")}
    res["at"] = datetime.now(ET).strftime("%Y-%m-%d %H:%M ET")
    LOG.write_text(json.dumps(res))
    print(json.dumps(res))


if __name__ == "__main__":
    main()
