#!/usr/bin/env python3
"""One-time: give Bottega HQ's cloud sync its OWN read-only Etsy sign-in, so orders sync with the Mac off.

Opens Etsy's approval page (scopes transactions_r shops_r listings_r: read only). After you approve, the new
tokens go straight to HQ's private database through hq-sync (using the key in config.json). They are never
printed and never written to ~/BottegaLayers/etsy-api/tokens.json, so the Mac's own sign-in is untouched.

Usage: /usr/bin/python3 cloud_auth.py
"""
import base64, hashlib, json, secrets, subprocess, time, urllib.error, urllib.parse, urllib.request
from http.server import BaseHTTPRequestHandler, HTTPServer
from pathlib import Path

HERE = Path(__file__).resolve().parent
API_DIR = Path.home() / "BottegaLayers" / "etsy-api"
REDIRECT = "http://localhost:3003/callback"
SCOPES = "transactions_r shops_r listings_r"
TOKEN_URL = "https://api.etsy.com/v3/public/oauth/token"


def load_env():
    env = {}
    for line in (API_DIR / ".env").read_text().splitlines():
        if "=" in line and not line.lstrip().startswith("#"):
            k, v = line.split("=", 1)
            env[k.strip()] = v.strip().strip("\"'")
    return env


env = load_env()
shop_id = str(json.loads((API_DIR / "shop_config.json").read_text())["shop_id"])
conf = json.loads((HERE / "config.json").read_text())
verifier = secrets.token_urlsafe(64)
challenge = base64.urlsafe_b64encode(hashlib.sha256(verifier.encode()).digest()).rstrip(b"=").decode()
state = secrets.token_urlsafe(24)
result = {}


class H(BaseHTTPRequestHandler):
    def do_GET(self):
        u = urllib.parse.urlparse(self.path)
        q = {k: v[0] for k, v in urllib.parse.parse_qs(u.query).items()}
        ok = u.path == "/callback" and secrets.compare_digest(q.get("state", "").encode(), state.encode())
        if ok:
            result.update(q)
        self.send_response(200 if ok else 400)
        self.send_header("Content-Type", "text/plain")
        self.end_headers()
        self.wfile.write(b"Received. You can close this tab." if ok else b"Ignored.")

    def log_message(self, *a):  # the request line holds the auth code
        pass


srv = HTTPServer(("127.0.0.1", 3003), H)
srv.timeout = 5
url = "https://www.etsy.com/oauth/connect?" + urllib.parse.urlencode({
    "response_type": "code", "client_id": env["ETSY_KEYSTRING"], "redirect_uri": REDIRECT,
    "scope": SCOPES, "state": state, "code_challenge": challenge, "code_challenge_method": "S256"},
    quote_via=urllib.parse.quote)
subprocess.run(["open", url], check=True)
print("Etsy approval page opened (read-only access for Bottega HQ). Waiting up to 15 minutes...", flush=True)
end = time.time() + 900
while not result and time.time() < end:
    srv.handle_request()
srv.server_close()
if "code" not in result:
    raise SystemExit(f"No approval: {result.get('error', 'timed out')}")

data = urllib.parse.urlencode({"grant_type": "authorization_code", "client_id": env["ETSY_KEYSTRING"],
                               "redirect_uri": REDIRECT, "code": result["code"], "code_verifier": verifier}).encode()
try:
    with urllib.request.urlopen(urllib.request.Request(TOKEN_URL, data=data), timeout=30) as r:
        t = json.load(r)
except urllib.error.HTTPError as e:
    raise SystemExit(f"Token request failed: HTTP {e.code}")

payload = {"etsy_setup": {
    "keystring": env["ETSY_KEYSTRING"], "shared_secret": env["ETSY_SHARED_SECRET"],
    "refresh_token": t["refresh_token"], "access_token": t["access_token"],
    "expires_at": str(int(time.time()) + int(t.get("expires_in", 3600))), "shop_id": shop_id}}
req = urllib.request.Request(conf["url"], data=json.dumps(payload).encode(), method="POST",
                             headers={"x-api-key": conf["key"], "Content-Type": "application/json"})
try:
    with urllib.request.urlopen(req, timeout=60) as r:
        print("HQ:", json.load(r))
except urllib.error.HTTPError as e:
    raise SystemExit(f"Upload to HQ failed: HTTP {e.code}")
print("Done. HQ's cloud sync now has its own read-only Etsy sign-in.")
