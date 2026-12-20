#!/usr/bin/env python3
"""Bottega HQ printer push (Raspberry Pi). Sends the P1S status to HQ around the clock.

printer_status.py --watch (service bl-printer-watch) keeps status.json and events.jsonl fresh over the home LAN
(read-only: it only ever asks the printer for status). This loop sends them to HQ's hq-sync endpoint every
60 s while printing and every 5 min otherwise. Never prints the key.

Usage: python3 pi_push.py            (runs forever; started by the bl-hq-push service)
       python3 pi_push.py --setup    (creates hq_config.json with a new key; prints only its sha256)
"""
import hashlib, json, os, secrets, sys, time, urllib.error, urllib.request
from pathlib import Path

HERE = Path(__file__).resolve().parent
CONF = HERE / "hq_config.json"
URL = "https://uzflapbczybqeqvawrkw.supabase.co/functions/v1/hq-sync"


def setup():
    if CONF.exists():
        sys.exit(f"{CONF} exists; delete it to make a new key")
    key = "hq_" + secrets.token_hex(24)
    fd = os.open(CONF, os.O_WRONLY | os.O_CREAT | os.O_EXCL, 0o600)
    with os.fdopen(fd, "w") as f:
        json.dump({"url": URL, "key": key}, f)
    print("sha256:", hashlib.sha256(key.encode()).hexdigest())


def payload():
    sf, ef = HERE / "status.json", HERE / "events.jsonl"
    p = {"source": "pi", "printer_events": []}
    if sf.exists():
        s = json.loads(sf.read_text())
        if time.time() - sf.stat().st_mtime > 15 * 60:   # watcher lost the printer (off or asleep)
            s = {"state": "OFFLINE", "job": s.get("job"), "ams": s.get("ams"), "updated": s.get("updated")}
        s["name"] = "P1S"
        p["printer"] = s
    if ef.exists():
        for line in ef.read_text().splitlines()[-60:]:
            try:
                e = json.loads(line)
                p["printer_events"].append({"printer": "P1S", "time": e["time"], "event": e["event"], "job": e.get("job")})
            except (ValueError, KeyError):
                pass
    return p


def send(conf, p):
    req = urllib.request.Request(conf["url"], data=json.dumps(p).encode(), method="POST",
                                 headers={"x-api-key": conf["key"], "Content-Type": "application/json"})
    with urllib.request.urlopen(req, timeout=30) as r:
        return json.load(r)


def main():
    if "--setup" in sys.argv:
        return setup()
    conf = json.loads(CONF.read_text())
    last_sent, last_body = 0.0, ""
    while True:
        try:
            p = payload()
            state = (p.get("printer") or {}).get("state")
            body = json.dumps(p, sort_keys=True)
            every = 60 if state in ("RUNNING", "PREPARE", "PAUSE") else 300
            if body != last_body and time.time() - last_sent >= 60 or time.time() - last_sent >= every:
                send(conf, p)
                last_sent, last_body = time.time(), body
        except (urllib.error.URLError, OSError, ValueError) as e:
            print("push failed:", e, file=sys.stderr, flush=True)
        time.sleep(20)


if __name__ == "__main__":
    main()
