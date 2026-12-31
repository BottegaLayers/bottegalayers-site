"""Sync listings, images and reviews from a local clone of the private site-stats repo.

Usage: python3 tools/sync_from_stats.py /path/to/site-stats
Copies data/listings.json and data/reviews.json into tools/, converts new or
changed data/listing-img/<id>.jpg to img/l/<id>.webp (570px), deletes images of
listings that are no longer active, then prints what changed. Run build.py after.
"""
import json, os, shutil, sys
from pathlib import Path
from PIL import Image

stats = Path(sys.argv[1])
site = Path(__file__).resolve().parent.parent
tools, imgdir = site / "tools", site / "img" / "l"

old = {str(x["listing_id"]): x for x in json.loads((tools / "listings.json").read_text())}
new_list = json.loads((stats / "data" / "listings.json").read_text())
new = {str(x["listing_id"]): x for x in new_list}
if len(new) < 0.5 * len(old):
    sys.exit(f"refusing: export has {len(new)} listings vs {len(old)} on the site (looks broken)")

added = [i for i in new if i not in old]
removed = [i for i in old if i not in new]
changed_img = [i for i in new if i in old and new[i].get("image_id") != old[i].get("image_id")]

for lid in new:
    src = stats / "data" / "listing-img" / f"{lid}.jpg"
    dst = imgdir / f"{lid}.webp"
    if src.exists() and (not dst.exists() or lid in changed_img or lid in added):
        im = Image.open(src).convert("RGB")
        if im.width > 570:
            im = im.resize((570, round(im.height * 570 / im.width)), Image.LANCZOS)
        im.save(dst, "WEBP", quality=80)
for lid in removed:
    (imgdir / f"{lid}.webp").unlink(missing_ok=True)

# Gallery photos of featured listings: data/listing-img/<id>_<n>.jpg -> img/l/<id>_<n>.webp (1200px) + -sm (640px).
# Re-converted when the photo at that position changes on Etsy; files for photos that no longer exist are removed.
changed_gallery = []
for lid, x in new.items():
    old_ids = [g.get("image_id") for g in old.get(lid, {}).get("gallery", [])]
    for n, g in enumerate(x.get("gallery", []), 1):
        src = stats / "data" / "listing-img" / f"{lid}_{n}.jpg"
        dst = imgdir / f"{lid}_{n}.webp"
        if not src.exists():
            continue
        if dst.exists() and len(old_ids) >= n and old_ids[n - 1] == g.get("image_id"):
            continue
        im = Image.open(src).convert("RGB")
        for width, out in ((1200, dst), (640, imgdir / f"{lid}_{n}-sm.webp")):
            r = im if im.width <= width else im.resize((width, round(im.height * width / im.width)), Image.LANCZOS)
            r.save(out, "WEBP", quality=82)
        changed_gallery.append(f"{lid}_{n}")
for f in imgdir.glob("*_*.webp"):
    lid, n = f.stem.replace("-sm", "").split("_")
    if not (stats / "data" / "listing-img" / f"{lid}_{n}.jpg").exists():
        f.unlink()

(tools / "listings.json").write_text(json.dumps(new_list, indent=1, ensure_ascii=False) + "\n")
rv = stats / "data" / "reviews.json"
if rv.exists() and "error" not in json.loads(rv.read_text()):
    shutil.copy(rv, tools / "reviews.json")

# YouTube: add newly public videos from data/youtube.json (public feed) to tools/videos.json.
# Videos already listed are kept, so a feed outage never removes anything.
new_videos = []
yt = stats / "data" / "youtube.json"
if yt.exists():
    feed = json.loads(yt.read_text())
    vpath = tools / "videos.json"
    have = json.loads(vpath.read_text()) if vpath.exists() else []
    known = {v["id"] for v in have}
    for v in feed.get("videos", []):
        if v.get("id") and v["id"] not in known:
            have.append({"id": v["id"], "title": v.get("title", ""), "published": v.get("published", ""),
                         "short": "/shorts/" in v.get("link", "") or "#shorts" in v.get("title", "").lower(),
                         "duration": 15, "description": v.get("description", "")})
            new_videos.append(v.get("title", v["id"]))
    if new_videos:
        vpath.write_text(json.dumps(have, indent=1, ensure_ascii=False) + "\n")

print(json.dumps({"added": [(i, new[i]["title"][:60]) for i in added],
                  "removed": [(i, old[i]["title"][:60]) for i in removed],
                  "new_images": changed_img, "new_gallery_photos": changed_gallery, "new_videos": new_videos}, ensure_ascii=False, indent=1))
