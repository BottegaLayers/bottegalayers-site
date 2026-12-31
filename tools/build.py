#!/usr/bin/env python3
"""Builds the BottegaLayers.com static site into ../site (or argv[1]).
Edit PRODUCTS / PAGES below, then run: python3 build.py <outdir>
"""
import json, sys, html, datetime, re
from pathlib import Path

OUT = Path(sys.argv[1] if len(sys.argv) > 1 else "../site")
DOMAIN = "https://bottegalayers.com"
SHOP = "https://www.etsy.com/shop/BottegaLayers"
INSTAGRAM = "https://www.instagram.com/bottegalayers/"
YOUTUBE = "https://www.youtube.com/channel/UCeRu_P_t3Jdjyug2TNudWXw"
TODAY = datetime.date.today().isoformat()
import hashlib
CSS_V = hashlib.md5((Path(__file__).resolve().parent.parent / "assets" / "style.css").read_bytes()).hexdigest()[:8]
UTM = "utm_source=bottegalayers.com&utm_medium=website"


def etsy(listing_id, campaign):
    return f"https://www.etsy.com/listing/{listing_id}?{UTM}&utm_campaign={campaign}"


def shop_link(campaign, query=None):
    q = f"search_query={query.replace(' ', '+')}&" if query else ""
    return f"{SHOP}?{q}{UTM}&utm_campaign={campaign}"


# Every live product shown on the home page. page = our SEO landing page (or None).
PRODUCTS = [
    dict(key="tincan", name="Personalized Tin Can Phone Wall Mount", price="From $25", img="tincan-room",
         id="4637943808", page="personalized-tin-can-phone-wall-mount",
         alt="Lavender phone wall mount with the name Maya holding a pink kids phone in a bedroom"),
    dict(key="nursery", name="Personalized Nursery Shelf for Sound Machines & Monitors", price="From $24", img="nursery-olivia",
         id="4639020105", page="personalized-nursery-shelf",
         alt="Sage green nursery wall shelf with the name Olivia holding a white sound machine above a crib"),
    dict(key="owala", name="Custom Name Plate for Owala FreeSip Bottles", price="From $5", img="owala-bottle",
         id="4634980046", page="owala-name-plate",
         alt="Pink name plate reading Olivia on the lid of a sage water bottle"),
    dict(key="stand", name="State & Country Outline Stands", price="From $24", img="stand-ca-desk",
         id=None, page="state-outline-stand",
         alt="Black California outline stand on a desk next to a laptop and coffee mug"),
    dict(key="sweatshirt", name="Minimalist Italian Flag Embroidered Sweatshirt", price="$57.99", img="sweatshirt-flatlay",
         id="4641495409", page="italian-flag-embroidered-shirt",
         alt="Cream crewneck sweatshirt with a small embroidered Italian flag on the left chest, styled with knit accessories"),
    dict(key="tee", name="Minimalist Italian Flag Embroidered T-Shirt", price="$47.99", img="tee-flatlay",
         id="4641486426", page="italian-flag-embroidered-shirt",
         alt="Ivory Comfort Colors t-shirt with a small embroidered Italian flag on the left chest"),
    dict(key="leash", name="Personalized Dog Leash Holder", price="From $20", img="leash",
         id="4635709747", page=None, alt="Sage leash holder with the dog name Biscuit and three hooks holding leashes"),
    dict(key="tonie", name="Personalized Toniebox Wall Shelf", price="From $29", img="tonie",
         id="4636214134", page=None, alt="Pink wall shelf with the name Emma holding an audio player cube and figures"),
    dict(key="cupholder", name="Big Bottle Cup Holder Adapter with Name", price="From $20", img="cupholder",
         id="4636577558", page=None, alt="Pink cup holder adapter with the name Sofia holding a large bottle in a car console"),
    dict(key="ereader", name="Personalized E-Reader Stand", price="$25", img="ereader",
         id="4634979692", page=None, alt="Sage e-reader stand with the name Max on a nightstand"),
    dict(key="propagation", name="Wave Propagation Station", price="From $19", img="propagation",
         id="4634851130", page=None, alt="Three-tube plant propagation station with cuttings on a windowsill"),
    dict(key="nex", name="Game Console Wall Shelf", price="From $22", img="nex",
         id="4634975781", page=None, alt="Wall shelf holding a small game console cube and remote"),
]

NAV = [("Kids & nursery", "/kids-room/"),
       ("Personalized gifts", "/personalized-gifts/"),
       ("Funny office gifts", "/funny-office-gifts/"),
       ("Map stands", "/state-outline-stand/"),
       ("Italian gifts", "/italian-gifts/")]

# All live Etsy listings (exported from the Etsy API into tools/listings.json).
LISTINGS = {str(x["listing_id"]): x for x in json.load(open(Path(__file__).with_name("listings.json")))}
for _x in LISTINGS.values():
    _x["title"] = html.unescape(_x["title"])
    _x.pop("description", None)
# Listings that have their own landing page on this site.
LANDING = {"4652014003": "custom-golf-ball-markers", "4637943808": "personalized-tin-can-phone-wall-mount", "4639020105": "personalized-nursery-shelf",
           "4634980046": "owala-name-plate", "4641495409": "italian-flag-embroidered-shirt",
           "4641486426": "italian-flag-embroidered-shirt", "4643632964": "yoto-mini-wall-mount",
           "4643633174": "yoto-mini-wall-mount", "4639472947": "tin-can-phone-number-cards",
           "4639810278": "personalized-light-switch-guard", "4643024763": "personalized-tooth-fairy-box"}


def short_title(t):
    for full in ("Do Not Disturb, Already Disturbed", "Please Hold, Brain Buffering"):
        if t.startswith(full):
            return t.split(",")[0] + "," + t.split(",")[1]
    return t.split(",")[0].strip()


def lcard(lid, campaign="grid"):
    x = LISTINGS[str(lid)]
    page = LANDING.get(str(lid))
    href = f"/{page}/" if page else etsy(lid, campaign)
    ext = "" if page else ' rel="noopener"'
    go = "See details" if page else "View on Etsy"
    name = short_title(x["title"])
    price = f"From ${x['price']:.2f}".replace(".00", "")
    return (f'<a class="card" href="{href}"{ext}><img src="/img/l/{lid}.webp" width="{x["w"]}" height="{x["h"]}" '
            f'alt="{e(name)}" loading="lazy" decoding="async">'
            f'<div class="body"><h3>{e(name)}</h3><span class="price">{price}</span>'
            f'<span class="go">{go} &rarr;</span></div></a>')


def lgrid(ids, campaign="grid"):
    return '<div class="grid">' + "".join(lcard(i, campaign) for i in ids if str(i) in LISTINGS) + "</div>"


def by(pred):
    return [k for k, x in LISTINGS.items() if pred(x)]


def _office_groups():
    off = by(lambda x: x["section"] == "Funny Office Gifts")
    t = lambda i: LISTINGS[i]["title"]
    signs = [i for i in off if "Desk Sign" in t(i)]
    buddies = [i for i in off if "Desk Buddy" in t(i)]
    pens = [i for i in off if "Pen Holder" in t(i)]
    rest = [i for i in off if i not in signs + buddies + pens] + ["4643020304", "4639469777", "4643880156"]
    return [("Funny desk signs", signs), ("Emotional support desk buddies", buddies),
            ("Funny pen holders", pens), ("More office fun", rest)]


_DESIGN_ORDER = ["Moka Pot", "Lemon", "Mount Etna", "Trinacria", "Sicily", "Italian Flag", "Little Italian Car", "Vintage Sports Car", "Retro Supercar", "Wedge Supercar"]
_KIND_ORDER = ["Sweatshirt", "Shirt", "T-Shirt", "Hat"]
def _apparel_key(i):
    t = LISTINGS[i]["title"]
    d = next((n for n, k in enumerate(_DESIGN_ORDER) if k in t.split(",")[0]), 99)
    first = t.split(",")[0]
    k = next((n for n, w in enumerate(_KIND_ORDER) if first.endswith(w)), 9)
    return (d, k)
_APPAREL_WORDS = ("Shirt", "Tee", "Sweatshirt", "Crewneck", "Hat", "Cap", "Hoodie")
ITALIAN_APPAREL = sorted(set(by(lambda x: x["section"] is None and any(w in x["title"].split(",")[0] for w in _APPAREL_WORDS))
                             + [i for i in ("4641495409", "4641486426") if i in LISTINGS]), key=_apparel_key)


def money(lid, default=""):
    """Current Etsy price of a listing, e.g. $25 or $29.99 (from tools/listings.json)."""
    x = LISTINGS.get(str(lid))
    if not x:
        return default
    v = float(x["price"])
    return f"${v:.0f}" if v == int(v) else f"${v:.2f}"


def from_price(lid, default=""):
    m = money(lid)
    return f"From {m}" if m else default


IMG_L = Path(__file__).resolve().parent.parent / "img" / "l"


def etsy_img(lid, n=1):
    """Name of a listing photo as used on Etsy now: gallery photo n if synced, else the main 570px image."""
    lid = str(lid)
    return f"l/{lid}_{n}" if (IMG_L / f"{lid}_{n}.webp").exists() else f"l/{lid}"


def etsy_photos(lid, alt, k=4, start=1):
    """Up to k photos of a listing in Etsy order, as (name, alt) pairs for a page gallery."""
    lid = str(lid)
    out = [(f"l/{lid}_{n}", f"{alt}, photo {n}") for n in range(start, start + k) if (IMG_L / f"{lid}_{n}.webp").exists()]
    if out:
        out[0] = (out[0][0], alt)
    return out or [(f"l/{lid}", alt)]


for _p in PRODUCTS:
    if _p.get("id") and str(_p["id"]) in LISTINGS:
        _p["price"] = ("" if _p["key"] in ("sweatshirt", "tee") else "From ") + money(_p["id"])
        _p["img"] = etsy_img(_p["id"])
    elif _p["key"] == "stand":
        _p["img"] = etsy_img("4634218084")

_rv_path = Path(__file__).with_name("reviews.json")
REVIEWS = []
if _rv_path.exists():
    _rv = json.load(open(_rv_path))
    _rv = _rv.get("reviews", []) if isinstance(_rv, dict) else _rv
    for r in _rv:
        r.setdefault("text", r.get("review", ""))
        if isinstance(r.get("created_timestamp"), (int, float)):
            r["created"] = r["created_timestamp"]
        elif not isinstance(r.get("created"), (int, float)):
            r["created"] = 0
    REVIEWS = [r for r in _rv if r.get("text") and r.get("rating", 5) == 5]
    REVIEWS.sort(key=lambda r: r.get("created", 0), reverse=True)


def reviews_section(ids=None, n=3, heading="What buyers say on Etsy", fill=True, cls=""):
    ids = set(str(i) for i in ids) if ids else None
    mine = [r for r in REVIEWS if ids is None or str(r.get("listing_id")) in ids]
    if fill and ids is not None:
        mine += [r for r in REVIEWS if r not in mine]
    mine = mine[:n]
    if not mine:
        return ""
    def one(r):
        t = html.unescape(r["text"]).strip()
        if len(t) > 300:
            t = t[:297].rsplit(" ", 1)[0] + "..."
        lid = str(r.get("listing_id"))
        prod = short_title(LISTINGS[lid]["title"]) if lid in LISTINGS else ""
        when = datetime.datetime.fromtimestamp(r["created"], datetime.timezone.utc).strftime("%B %Y") if r.get("created") else ""
        meta = " · ".join(x for x in ("Verified Etsy buyer", prod, when) if x)
        return f'<figure class="review"><div class="stars" aria-label="5 out of 5 stars">★★★★★</div><blockquote>{e(t)}</blockquote><figcaption>{e(meta)}</figcaption></figure>'
    return (f'<section class="{cls}"><div class="wrap"><h2 class="center">{e(heading)}</h2>'
            f'<div class="reviews">{"".join(one(r) for r in mine)}</div>'
            f'<p class="center note"><a href="{SHOP}?utm_source=bottegalayers.com&amp;utm_medium=website&amp;utm_campaign=reviews#reviews" rel="noopener">Read all reviews on Etsy</a></p></div></section>')


_vid_path = Path(__file__).with_name("videos.json")
VIDEOS = json.load(open(_vid_path)) if _vid_path.exists() else []
for _v in VIDEOS:
    _v["listings"] = re.findall(r"etsy\.com/listing/(\d+)", _v.get("description", ""))
    _v["name"] = re.sub(r"\s*(\|\s*BottegaLayers|#shorts)\s*$", "", _v["title"]).strip()
VIDEOS.sort(key=lambda v: v.get("published", ""), reverse=True)


def videos_for(ids=None, n=4):
    """Videos showing any of these listings (all when ids is None). A Short is used only when no full video covers its listing."""
    ids = set(str(i) for i in ids) if ids is not None else None
    full = [v for v in VIDEOS if not v.get("short") and (ids is None or ids & set(v["listings"]))]
    covered = {l for v in full for l in v["listings"]}
    shorts = [v for v in VIDEOS if v.get("short") and (ids is None or ids & set(v["listings"]))
              and not covered & set(v["listings"])]
    return (full + shorts)[:n]


def video_ld(v):
    return {"@context": "https://schema.org", "@type": "VideoObject", "name": v["name"],
            "description": re.sub(r"\s*Shop:.*$", "", v.get("description", ""), flags=re.S).strip() or v["name"],
            "thumbnailUrl": f"https://i.ytimg.com/vi/{v['id']}/hqdefault.jpg", "uploadDate": v["published"],
            "duration": f"PT{int(v.get('duration') or 15)}S",
            "embedUrl": f"https://www.youtube-nocookie.com/embed/{v['id']}",
            "contentUrl": f"https://www.youtube.com/watch?v={v['id']}"}


def videos_section(vids, heading="See it in action", cls=""):
    if not vids:
        return ""
    def one(v):
        sh = " short" if v.get("short") else ""
        return (f'<figure class="video{sh}"><button class="yt" type="button" data-yt="{e(v["id"])}" aria-label="Play video: {e(v["name"])}">'
                f'<img src="https://i.ytimg.com/vi/{e(v["id"])}/hqdefault.jpg" alt="" loading="lazy" decoding="async" width="480" height="360">'
                f'<span class="play" aria-hidden="true"></span></button><figcaption>{e(v["name"])}</figcaption></figure>')
    return (f'<section class="{cls}"><div class="wrap"><h2 class="center">{e(heading)}</h2>'
            f'<div class="videos{" one" if len(vids) == 1 else ""}">{"".join(one(v) for v in vids)}</div>'
            f'<p class="center note"><a href="{YOUTUBE}" rel="noopener">More videos on our YouTube channel</a></p></div></section>')

CATS = [
    dict(slug="kids-room", href="/kids-room/", label="Kids & nursery", og="4643632964",
         title="Personalized Kids Room & Nursery Accessories | BottegaLayers",
         desc="Personalized wall mounts, shelves and keepsakes for kids' rooms and nurseries: Tin Can phone mounts, Yoto Mini and Toniebox shelves, kids camera mounts, squishy shelves and tooth fairy boxes.",
         h1="Personalized kids' room & nursery accessories",
         intro="""<p>Kids' rooms fill up fast with small gadgets: a first phone, an audio player, a sound machine, a box of collectible figures.
We design wall mounts and shelves that give each one a home, up off the dresser and out of the way of little hands, with your child's name
printed in a second color. Every piece is an original BottegaLayers design, made to order in the colors you pick.</p>""",
         groups=[("Phone, camera, audio player and device mounts", ["4637943808", "4639472947", "4643632964", "4643633174", "4636214134", "4643771280", "4639020105", "4634975781"]),
                 ("Display shelves and desk organizers", ["4642167445", "4643777853", "4643771364"]),
                 ("Keepsakes and room details", ["4643024763", "4643029822", "4639810278"])],
         faqs=[("Are these safe for kids' rooms?", "Our mounts and shelves screw to the wall so they stay put, and we keep them out of reach of toddlers where it matters. Small items like the tooth fairy box are for kids 3 and up with adult supervision."),
               ("Can I order without a name?", "Yes. Almost every item has a plain option, or you can leave the personalization box blank."),
               ("Do the device mounts fit my exact model?", "Each listing says which model it is made for, such as the Tin Can phone, Yoto Mini 4th Gen or Toniebox 1 and 2. If you are unsure, message us on Etsy before ordering.")]),
    dict(slug="personalized-gifts", href="/personalized-gifts/", label="Personalized gifts", og="4634980046",
         title="Personalized 3D Printed Gifts with Names | BottegaLayers",
         desc="Custom name gifts, made to order: kids' room shelves, wine bottle coasters, first home run and hole in one ball stands, water bottle name plates and desk signs.",
         h1="Personalized gifts with a name on them",
         intro="""<p>A name turns an everyday object into a gift. These pieces all take personalization: type a name, a date or a short
message on Etsy and we print it raised in a second color. They make easy birthday, teacher, coworker and new-baby gifts, and most
cost less than a dinner out.</p>""",
         groups=[("For kids and families", ["4637943808", "4643632964", "4643633174", "4639020105", "4636214134", "4643771280", "4643777853", "4643771364", "4642167445", "4643024763", "4639472947"]),
                 ("For couples, home and holidays", ["4643883751", "4643886291", "4643883617", "4643777955", "4643770730", "4643771178", "4635709747", "4639810278"]),
                 ("Sports, running and equestrian keepsakes", by(lambda x: x["section"] in ("Sports & Keepsakes", "Equestrian"))),
                 ("For gamers", by(lambda x: x["section"] == "Gamer Gear")),
                 ("For water bottles, cars and reading", ["4634980046", "4634984733", "4643771442", "4636577558", "4634979692", "4643778045"]),
                 ("For desk and garden", ["4643012528", "4643031997", "4643031677", "4643040291", "4634980104", "4634975781"])],
         faqs=[("How do I add the name?", "On the Etsy listing, type the name or text exactly as you want it in the personalization box. Most items also let you pick the main color and the color of the text."),
               ("How long are names allowed to be?", "It depends on the item and is listed on each Etsy page, usually around 10 characters per line so the letters stay big and easy to read."),
               ("Will I see a preview?", "For personalized orders we can send a preview to approve before we print. Just message us on Etsy if you want one.")]),
    dict(slug="funny-office-gifts", href="/funny-office-gifts/", label="Funny office gifts", og="4643011814",
         title="Funny Office Gifts: Desk Signs, Desk Buddies & Pen Holders | BottegaLayers",
         desc="Funny desk signs, emotional support desk buddies and sarcastic pen holders. Cheap, made-to-order coworker gifts, Secret Santa ideas and boss gifts.",
         h1="Funny office gifts for coworkers",
         intro="""<p>For the coworker who has survived one meeting too many. Our desk signs, emotional support desk buddies and pen holders
are 3D printed in bold colors with raised lettering, so they read from across the room and hold up on a busy desk. Most are under $20,
which makes them easy Secret Santa, white elephant, new job and boss's day gifts. Want your own joke? The custom desk sign and custom pen
holder take any text.</p>""",
         groups=_office_groups(),
         faqs=[("Can I make a desk sign with my own text?", "Yes. The custom desk sign and custom pen holder take your own text. Type it in the personalization box on Etsy."),
               ("How big are the desk signs?", "They are sized to sit on a desk or monitor shelf without taking over. Exact sizes are on each Etsy listing."),
               ("Are these good for Secret Santa?", "Yes. Most are under $20, ship quickly and come ready to give.")]),
    dict(slug="funny-trinket-dishes", href="/funny-trinket-dishes/", label="Funny trinket dishes", og="4643019658",
         title="Funny Trinket Dishes & Ring Holders | BottegaLayers",
         desc="Funny ring dishes and trinket trays for rings, keys, hair ties and bobby pins. Heart and cloud shapes in pastel colors, plus a custom text dish.",
         h1="Funny ring dishes & trinket trays",
         intro="""<p>Rings by the sink, keys by the door, hair ties everywhere. These little dishes give the small stuff a place to land,
with a joke printed right in the bottom. Heart, round and cloud shapes in soft colors, plus a custom version with any text you like.
They make easy gifts for moms, sisters, best friends and bridesmaids.</p>""",
         groups=[("Ring dishes and catchall trays", by(lambda x: x["section"] == "Funny Gifts" and ("Dish" in x["title"].split(",")[0] or "Tray" in x["title"].split(",")[0]) and x["listing_id"] not in (4643020304, 4643041995, 4643030282, 4643040291)))],
         faqs=[("Can I put my own words on a dish?", "Yes. The custom text ring dish takes a name or short message."),
               ("Are they waterproof?", "They are made of PLA plastic, fine near a sink for rings and jewelry. Wipe clean with a damp cloth; not dishwasher safe."),
               ("Are they food safe?", "No. They are for rings, keys and trinkets, not food.")]),
    dict(slug="plant-gifts", href="/plant-gifts/", label="Plant & garden", og="4643030282",
         title="Plant Markers, Propagation Stations & Plant Gifts | BottegaLayers",
         desc="Funny plant markers, herb garden markers, custom plant stakes, a fluted propagation station and display stands for brick flower sets. Gifts for plant lovers.",
         h1="Plant markers & gifts for plant lovers",
         intro="""<p>For the windowsill gardener and the person with too many cuttings in jars. Funny and herb plant markers, custom garden
stakes with any text, a fluted propagation station for glass test tubes, and stands and vases that show off brick-built flower sets.</p>""",
         groups=[("Plant markers", ["4643030282", "4643041995", "4643040291"]),
                 ("Propagation and display", ["4634851130", "4643013096", "4634980104"])],
         faqs=[("Can the plant markers stay outside?", "They are printed in PLA, which works well indoors and in pots. Outdoors in full sun they can soften over time."),
               ("Can I choose the words on the markers?", "Yes. The custom plant markers set takes any text, such as plant names or a garden name.")]),
    dict(slug="italian-gifts", href="/italian-gifts/", label="Italian gifts", og="4641495409",
         title="Italian & Sicilian Gifts, Tees and Home Decor | BottegaLayers",
         desc="Minimalist Italian gifts: embroidered and oversized back print tees (Napoli, Roma, Sicilia, espresso, retro scooters), dad hats, Trinacria decor and Italy coasters.",
         h1="Minimalist Italian & Sicilian gifts",
         intro="""<p>Quiet nods to Italy and Sicily for people with Italian roots or a love for la dolce vita. Small, clean embroidery on tees,
crewnecks and dad hats: a moka pot, a Sicilian lemon, Mount Etna, the outline of Sicily, a slim Italian flag and classic Italian-style cars.
Plus 3D printed pieces for the home: the Sicilian Trinacria on a wall plaque and valet tray, an Italy coaster set, the peninsula drawn in one
line on a stand, and a pinched-fingers bread clip for anyone who talks with their hands.</p>""",
         groups=[("Tees, sweatshirts and hats", [i for i in ITALIAN_APPAREL if "Back Print" not in LISTINGS[i]["title"]]),
                 ("Oversized back print tees", by(lambda x: "Back Print" in x["title"])),
                 ("Italian and Sicilian home gifts", ["4643884661", "4634997841", "4635002898", "4634698132", "4639462340"])],
         faqs=[("Are the shirts printed or embroidered?", "Both. The minimalist designs are embroidered small on the left chest of the tee or crewneck, or on the front of the hat. The oversized back print tees have a large printed design on the back."),
               ("Who makes the apparel?", "Our embroidered apparel is stitched to order by our production partner and ships directly to you. The 3D printed pieces are made on our own printers."),
               ("What is the Trinacria?", "The Trinacria is the symbol of Sicily: a head surrounded by three bent legs, standing for the island's three corners. It appears on the Sicilian flag."),
               ("What sizes are available?", "Sizes and colors are listed on each Etsy page, along with a size chart.")]),
]


# Every live listing lands somewhere: drop ids no longer active on Etsy, then put
# any listing not yet placed into a category group based on its Etsy section.
_SECTION_HOME = {
    "Kids Room": ("kids-room", "Display shelves and desk organizers"),
    "Bottle, Car & Device": ("personalized-gifts", "For water bottles, cars and reading"),
    "Love & Holidays": ("personalized-gifts", "For couples, home and holidays"),
    "Sports & Keepsakes": ("personalized-gifts", "Sports, running and equestrian keepsakes"),
    "Equestrian": ("personalized-gifts", "Sports, running and equestrian keepsakes"),
    "Gamer Gear": ("personalized-gifts", "For gamers"),
    "Funny Office Gifts": ("funny-office-gifts", "More office fun"),
    "Funny Gifts": ("personalized-gifts", "For desk and garden"),
    "Home & Plants": ("personalized-gifts", "For couples, home and holidays"),
    "Italian": ("italian-gifts", "Italian and Sicilian home gifts"),
    None: ("italian-gifts", "Tees, sweatshirts and hats"),
}
_bycat = {c["slug"]: c for c in CATS}
for c in CATS:
    c["groups"] = [(h, [i for i in dict.fromkeys(g) if i in LISTINGS]) for h, g in c["groups"]]
_placed = {i for c in CATS for _, g in c["groups"] for i in g} | set(by(lambda x: x["section"] == "Map Outline Stands"))
for _lid, _x in sorted(LISTINGS.items(), key=lambda kv: kv[0], reverse=True):
    if _lid in _placed:
        continue
    _slug, _head = _SECTION_HOME.get(_x["section"], ("personalized-gifts", "More new designs"))
    _groups = _bycat[_slug]["groups"]
    _hit = next((g for h, g in _groups if h == _head), None)
    if _hit is None:
        _groups.append((_head, [_lid]))
    else:
        _hit.append(_lid)
for c in CATS:
    c["groups"] = [(h, g) for h, g in c["groups"] if g]

CAT_LINKS = [(c["label"], c["href"]) for c in CATS[:3]] + [("Map outline stands", "/state-outline-stand/")] + \
    [(c["label"], c["href"]) for c in CATS[3:]] + [("Water bottle name plates", "/owala-name-plate/")]

ORG = {
    "@context": "https://schema.org", "@type": "Organization", "name": "BottegaLayers",
    "url": DOMAIN + "/", "logo": DOMAIN + "/apple-touch-icon.png", "sameAs": [SHOP, INSTAGRAM, YOUTUBE],
}


def e(s):
    return html.escape(s, quote=True)


def img_tag(name, alt, cls="", sizes="(max-width: 860px) 100vw, 560px", lazy=True, w=1200, h=1200):
    dims = {"owala-bottle": (1200, 896), "owala-plates": (1200, 900), "stand-ca-desk": (1200, 896),
            "stand-ca-shelf": (1200, 896), "stand-tx": (1200, 896), "stand-pr": (1200, 960),
            "stand-it": (1200, 961), "stand-size": (1200, 900), "ereader": (1200, 896),
            "propagation": (1200, 896), "nex": (1200, 900)}
    w, h = dims.get(name, (w, h))
    c = f' class="{cls}"' if cls else ""
    ld = ' loading="lazy" decoding="async"' if lazy else ' fetchpriority="high"'
    if name.startswith("l/") and "_" in name:
        lid, n = name[2:].split("_")
        g = (LISTINGS.get(lid, {}).get("gallery") or [{}] * int(n))[int(n) - 1]
        gw, gh = g.get("w") or 1200, g.get("h") or 1200
        return (f'<img{c} src="/img/{name}.webp" srcset="/img/{name}-sm.webp 640w, /img/{name}.webp 1200w" '
                f'sizes="{sizes}" width="{gw}" height="{gh}" alt="{e(alt)}"{ld}>')
    if name.startswith("l/"):
        x = LISTINGS[name[2:]]
        return f'<img{c} src="/img/{name}.webp" width="{x["w"]}" height="{x["h"]}" alt="{e(alt)}"{ld}>'
    return (f'<img{c} src="/img/{name}.webp" srcset="/img/{name}-sm.webp 640w, /img/{name}.webp 1200w" '
            f'sizes="{sizes}" width="{w}" height="{h}" alt="{e(alt)}"{ld}>')


def layout(path, title, desc, body, og="4637943808", jsonld=()):
    url = DOMAIN + path
    lds = "\n".join(f'<script type="application/ld+json">{json.dumps(j, ensure_ascii=False)}</script>'
                    for j in (ORG, *jsonld))
    nav = "".join(f'<a href="{h}">{t}</a>' for t, h in NAV)
    foot_links = "".join(f'<li><a href="{h}">{t}</a></li>' for t, h in NAV)
    return f"""<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<script async src="https://www.googletagmanager.com/gtag/js?id=G-NFM2S88ST1"></script>
<script>window.dataLayer=window.dataLayer||[];function gtag(){{dataLayer.push(arguments);}}gtag('js',new Date());gtag('config','G-NFM2S88ST1');document.addEventListener('click',function(e){{var a=e.target.closest&&e.target.closest('a[href*="etsy.com"]');if(!a)return;var u=new URL(a.href),m=u.pathname.match(/listing\\/(\\d+)/),c=u.searchParams.get('utm_campaign')||'';gtag('event','etsy_click',{{listing_id:m?m[1]:'shop',link_location:c,page_path:location.pathname,link_url:a.href,transport_type:'beacon'}});}},true);document.addEventListener('click',function(e){{var b=e.target.closest&&e.target.closest('button[data-yt]');if(!b)return;var id=b.getAttribute('data-yt'),f=document.createElement('iframe');f.src='https://www.youtube-nocookie.com/embed/'+encodeURIComponent(id)+'?autoplay=1&rel=0';f.title=b.getAttribute('aria-label');f.allow='autoplay; encrypted-media; picture-in-picture';f.allowFullscreen=true;b.replaceWith(f);gtag('event','video_play',{{video_id:id,page_path:location.pathname}});}});</script>
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>{e(title)}</title>
<meta name="description" content="{e(desc)}">
<link rel="canonical" href="{url}">
<meta property="og:type" content="website">
<meta property="og:site_name" content="BottegaLayers">
<meta property="og:title" content="{e(title)}">
<meta property="og:description" content="{e(desc)}">
<meta property="og:url" content="{url}">
<meta property="og:image" content="{DOMAIN}/img/og-{og}.jpg">
<meta name="twitter:card" content="summary_large_image">
<meta name="theme-color" content="#AECEE0">
<link rel="preconnect" href="https://fonts.googleapis.com"><link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Fraunces:opsz,wght,SOFT,WONK@9..144,600..900,100,0&display=swap">
<link rel="icon" href="/favicon.ico" sizes="any">
<link rel="icon" type="image/svg+xml" href="/favicon.svg">
<link rel="icon" type="image/png" sizes="192x192" href="/favicon.png">
<link rel="apple-touch-icon" href="/apple-touch-icon.png">
<link rel="stylesheet" href="/assets/style.css?v={CSS_V}">
{lds}
</head>
<body>
<a class="skip" href="#main">Skip to content</a>
<div class="awning" aria-hidden="true"></div>
<header class="site-head"><div class="wrap">
  <a class="brand" href="/"><img src="/img/wordmark.svg" width="221" height="46" alt="BottegaLayers"></a>
  <nav class="nav" aria-label="Main"><div class="nav-links">{nav}</div>
  <details class="menu"><summary>Menu</summary><div>{nav}</div></details>
  <a class="btn small" href="{shop_link('nav')}" rel="noopener">Shop on Etsy</a></nav>
</div></header>
<main id="main">
{body}
</main>
<footer class="site-foot"><div class="wrap">
  <div class="cols">
    <div><h3>BottegaLayers</h3><p>Small-batch, personalized 3D printed gifts and home goods, designed and made to order in the USA.</p></div>
    <div><h3>Categories</h3><ul>{"".join(f'<li><a href="{h}">{l}</a></li>' for l, h in CAT_LINKS)}</ul></div>
    <div><h3>Popular</h3><ul><li><a href="/personalized-tin-can-phone-wall-mount/">Tin Can phone wall mount</a></li>
      <li><a href="/tin-can-phone-number-cards/">Tin Can phone number cards</a></li><li><a href="/yoto-mini-wall-mount/">Yoto Mini wall mount</a></li>
      <li><a href="/personalized-nursery-shelf/">Nursery shelf</a></li><li><a href="/personalized-tooth-fairy-box/">Tooth fairy box</a></li><li><a href="/custom-golf-ball-markers/">Custom golf ball markers</a></li>
      <li><a href="/personalized-light-switch-guard/">Light switch guard</a></li><li><a href="/italian-flag-embroidered-shirt/">Italian flag shirts</a></li></ul></div>
    <div><h3>Shop</h3><ul><li><a href="{shop_link('footer')}" rel="noopener">Our Etsy shop</a></li>
      <li><a href="/#how-it-works">How ordering works</a></li><li><a href="/#faq">FAQ</a></li><li><a href="/privacy/">Privacy policy</a></li></ul>
      <h3 style="margin-top:18px">Follow us</h3><ul><li><a href="{INSTAGRAM}" rel="noopener me">Instagram</a></li><li><a href="{YOUTUBE}" rel="noopener me">YouTube</a></li></ul></div>
  </div>
  <p class="fine">&copy; {datetime.date.today().year} BottegaLayers. All orders are placed and paid securely through Etsy.
  Brand names such as Tin Can, Yoto, Owala, HydroJug, Hatch, Nanit, Owlet, Toniebox, Kindle, Stickerbox, Camp Snap, Nex Playground and Tesla are used only to describe compatibility.
  We are not affiliated with or endorsed by those companies. Some product photos are digital mockups.</p>
</div></footer>
</body>
</html>
"""


def crumbs(name, path):
    return {"@context": "https://schema.org", "@type": "BreadcrumbList", "itemListElement": [
        {"@type": "ListItem", "position": 1, "name": "Home", "item": DOMAIN + "/"},
        {"@type": "ListItem", "position": 2, "name": name, "item": DOMAIN + path}]}


def faq_ld(faqs):
    return {"@context": "https://schema.org", "@type": "FAQPage", "mainEntity": [
        {"@type": "Question", "name": q, "acceptedAnswer": {"@type": "Answer", "text": a}} for q, a in faqs]}


def faq_html(faqs):
    return "".join(f"<details><summary>{e(q)}</summary><p>{e(a)}</p></details>" for q, a in faqs)


def card(p):
    href = f"/{p['page']}/" if p["page"] else etsy(p["id"], "home-grid")
    ext = "" if p["page"] else ' rel="noopener"'
    go = "See details" if p["page"] else "View on Etsy"
    return (f'<a class="card" href="{href}"{ext}>{img_tag(p["img"], p["alt"], sizes="(max-width: 600px) 100vw, 280px")}'
            f'<div class="body"><h3>{e(p["name"])}</h3><span class="price">{p["price"]}</span>'
            f'<span class="go">{go} &rarr;</span></div></a>')


# ---------------------------------------------------------------- home
BESTSELLERS = ["4637943808", "4639472947", "4634980046", "4643632964", "4639020105", "4643011814", "4643012680", "4634230325"]
BESTSELLERS = [i for i in BESTSELLERS if i in LISTINGS]
CAT_TILES = [(c["label"], c["href"], c["og"], len([i for _, g in c["groups"] for i in g])) for c in CATS[:3]] + \
    [("Map outline stands", "/state-outline-stand/", "4634218084", len(by(lambda x: x["section"] == "Map Outline Stands")))] + \
    [(c["label"], c["href"], c["og"], len([i for _, g in c["groups"] for i in g])) for c in CATS[3:]]


def cat_tile(t):
    label, href, lid, n = t
    x = LISTINGS[lid]
    return (f'<a class="card" href="{href}"><img src="/img/l/{lid}.webp" width="{x["w"]}" height="{x["h"]}" alt="" loading="lazy" decoding="async">'
            f'<div class="body"><h3>{e(label)}</h3><span class="price">{n} designs</span><span class="go">Browse &rarr;</span></div></a>')


HOME_FAQ = [
    ("How do I order?", "Every product is sold through our Etsy shop, so checkout, payment and buyer protection are handled by Etsy. Pick a product here, then tap the button to open it on Etsy and add your personalization."),
    ("Can I choose the colors and the name?", "Yes. Most items let you pick the main color and a second color for the name, and type the name exactly as you want it in the personalization box on Etsy."),
    ("How fast do you ship?", "Each piece is printed to order and usually ships within a few business days from the USA. Each Etsy listing shows its current processing time."),
    ("What are the products made of?", "We print in PLA, a plant-based plastic, using fine layer settings for a clean, smooth finish."),
    ("Will it fit my device or bottle?", "We design each accessory around the product it is made for and list the measurements on every page. If you are unsure, send us a message on Etsy with your model and we will check for you."),
]

home_body = f"""
<section class="hero"><div class="wrap">
  <div>
    <div class="kicker">Personalized 3D printed gifts</div>
    <h1>Made-to-order pieces with your name on them</h1>
    <p class="lead">BottegaLayers designs and prints personalized accessories for the things families use every day:
    wall mounts for the kids' phone and audio player, nursery shelves, water bottle name plates, funny desk signs
    and trinket dishes, outline stands of the places you love, and minimalist Italian gifts.</p>
    <div class="ctas"><a class="btn" href="{shop_link('home-hero')}" rel="noopener">Shop on Etsy</a>
    <a class="btn ghost" href="#products">Browse products</a></div>
  </div>
  {img_tag(etsy_img("4637943808"), PRODUCTS[0]["alt"], lazy=False)}
</div></section>

<section class="alt" id="products"><div class="wrap">
  <h2 class="center">Shop by category</h2>
  <p class="sub center">More than {len(LISTINGS)} original designs, all made to order. Pick a category, then order on Etsy.</p>
  <div class="grid">{''.join(cat_tile(c) for c in CAT_TILES)}</div>
</div></section>

<section><div class="wrap">
  <h2 class="center">Customer favorites</h2>
  {lgrid(BESTSELLERS, "home-favorites")}
</div></section>
{reviews_section(n=6, cls="alt")}
{videos_section(videos_for(None, n=4), heading="Watch our designs in action")}

<section id="how-it-works"><div class="wrap">
  <h2 class="center">How it works</h2>
  <div class="features">
    <div class="feature"><div class="icon">1</div><h3>Pick a design</h3><p>Choose the product, size and colors you like.</p></div>
    <div class="feature"><div class="icon">2</div><h3>Add your name</h3><p>Type the name in the personalization box on Etsy. Leave it blank for a plain version.</p></div>
    <div class="feature"><div class="icon">3</div><h3>We print it</h3><p>Your piece is printed to order with fine layers for a smooth finish.</p></div>
    <div class="feature"><div class="icon">4</div><h3>It ships fast</h3><p>Made to order and shipped within a few business days, with Etsy's buyer protection.</p></div>
  </div>
</div></section>

<section class="alt"><div class="wrap">
  <div class="features">
    <div class="feature"><h3>Original designs</h3><p>We design every product ourselves. No copied files, no generic catalog items.</p></div>
    <div class="feature"><h3>Personal touch</h3><p>Names in a second color turn an everyday accessory into a gift.</p></div>
    <div class="feature"><h3>Made to order</h3><p>A small US shop. 3D printed pieces come off our own printers; embroidered apparel is stitched for you by our production partner.</p></div>
  </div>
</div></section>

<section id="faq"><div class="wrap prose" style="margin:0 auto">
  <h2>Questions</h2>
  {faq_html(HOME_FAQ)}
</div></section>

<section><div class="wrap"><div class="band">
  <div><h2>Ready to make it yours?</h2><p>All orders are placed securely on Etsy.</p></div>
  <a class="btn" href="{shop_link('home-band')}" rel="noopener">Visit our Etsy shop</a>
</div></div></section>
"""

# ---------------------------------------------------------------- landing pages
def product_ld(lid, page_url):
    x = LISTINGS[str(lid)]
    return {"@context": "https://schema.org", "@type": "Product", "name": short_title(x["title"]),
            "image": f"{DOMAIN}/img/l/{lid}.webp", "description": x["title"],
            "brand": {"@type": "Brand", "name": "BottegaLayers"}, "url": page_url,
            "offers": {"@type": "Offer", "price": f"{x['price']:.2f}", "priceCurrency": x.get("currency", "USD"),
                       "availability": "https://schema.org/InStock", "url": x["url"].split("?")[0],
                       "seller": {"@type": "Organization", "name": "BottegaLayers"}}}


def cat_strip():
    links = "".join(f'<a href="{h}">{e(l)}</a>' for l, h in CAT_LINKS)
    return f'<section><div class="wrap"><h2 class="center">Shop by category</h2><div class="catlinks">{links}</div></div></section>'


def product_page(slug, title, desc, h1, crumb, og, gallery, price, bullets, cta_href, cta_text, body, faqs, related, cta2=None, extra='', products=(), related_ids=()):
    path = f"/{slug}/"
    body = body.replace("SWEAT_PRICE", money("4641495409", "$57.99")).replace("TEE_PRICE", money("4641486426", "$47.99"))
    main_img, main_alt = gallery[0]
    thumbs = "".join(img_tag(n, a, sizes="(max-width: 860px) 33vw, 180px") for n, a in gallery[1:4])
    rel = [p for p in PRODUCTS if p["key"] in related]
    page = f"""
<div class="wrap"><nav class="crumbs" aria-label="Breadcrumb"><a href="/">Home</a> / {e(crumb)}</nav></div>
<div class="wrap product">
  <div class="gallery">{img_tag(main_img, main_alt, cls="main", lazy=False)}<div class="thumbs">{thumbs}</div></div>
  <div class="buybox">
    <h1>{e(h1)}</h1>
    <div class="price">{price}</div>
    <ul>{''.join(f'<li>{b}</li>' for b in bullets)}</ul>
    <a class="btn" href="{cta_href}" rel="noopener">{cta_text}</a>{f' <a class="btn ghost" href="{cta2[0]}" rel="noopener">{cta2[1]}</a>' if cta2 else ''}
    <p class="note">Checkout, payment and buyer protection are handled by Etsy.</p>
  </div>
</div>
{reviews_section(products, n=3, cls="")}
{videos_section(videos_for(products, n=2))}
<section class="alt"><div class="wrap prose">{body}</div></section>
{extra}
<section><div class="wrap prose"><h2>Frequently asked questions</h2>{faq_html(faqs)}</div></section>
<section class="alt"><div class="wrap"><h2>You may also like</h2>{lgrid(related_ids, slug) if related_ids else '<div class="grid">' + ''.join(card(p) for p in rel) + '</div>'}</div></section>
{cat_strip()}
"""
    lds = [crumbs(crumb, path), faq_ld(faqs)] + [product_ld(i, DOMAIN + path) for i in products] + [video_ld(v) for v in videos_for(products, n=2)]
    return path, layout(path, title, desc, page, og=og, jsonld=lds)


PAGES = []

# Tin Can
tc_faq = [
    ("Which phone does this mount fit?", "It is made for the Tin Can kids Wi-Fi phone: the ribbed handset sitting in its base. The base sits in the cradle and the handset lifts out to answer."),
    ("How is it attached to the wall?", "Two screw holes sit behind the phone, so the screws are hidden once it is in place. Screws are not included; standard drywall anchors work well."),
    ("Can I order it without a name?", "Yes. Choose the Plain option, or leave the personalization box blank, for a mount with no name."),
    ("What colors can I pick?", "Pick any mount color and a separate color for the name. Pastels like lavender, pink and mint are popular, and we also offer a pastel rainbow."),
    ("Does the cord still fit?", "Yes. The floor has an opening so the cord hangs straight down below the mount."),
    ("Is this made by Tin Can?", "No. It is an original BottegaLayers accessory that fits the Tin Can phone. We are not affiliated with or endorsed by Tin Can."),
]
PAGES.append(product_page(
    "personalized-tin-can-phone-wall-mount",
    "Personalized Tin Can Phone Holder & Wall Mount with Name | BottegaLayers",
    "A wall mount and holder that fits the Tin Can kids phone, with your child's name on top. Hidden screws, cord opening, custom colors. Made to order in the USA.",
    "Personalized Tin Can Phone Wall Mount", "Tin Can phone wall mount", "4637943808",
    etsy_photos("4637943808", "Personalized Tin Can phone wall mount with a child's name, holding a kids phone"),
    from_price("4637943808", "From $25"),
    ["Fits the Tin Can kids Wi-Fi phone (sold separately)", "Your child's name raised on top, in a second color",
     "Holds the base so the handset lifts out easily", "Screw holes hidden behind the phone, cord opening in the floor",
     "About 3.6 in wide x 8 in tall x 2.5 in deep"],
    etsy("4637943808", "tincan-page"), "Order on Etsy",
    """<h2>A home on the wall for your kid's first phone</h2>
<p>The Tin Can phone has become the go-to first phone for kids: a simple landline they can use to call grandparents
and friends without a screen. Left on a dresser, though, it gets knocked over and the cord gets tangled.
Our personalized wall mount gives it a proper spot, at a height your child can reach, with their name right on top.</p>
<h2>How it works</h2>
<ol class="steps">
<li><strong>Mount it.</strong> Screw the mount to the wall. The two screw holes are hidden behind the phone.</li>
<li><strong>Clip in the base.</strong> The phone's base sits snugly in the cradle, with the cord running out the bottom.</li>
<li><strong>Pick up and hang up.</strong> Your child lifts the handset to answer and sets it back down to hang up.</li>
</ol>
<h2>Details</h2>
<table class="spec">
<tr><th>Fits</th><td>Tin Can kids Wi-Fi phone (handset and base)</td></tr>
<tr><th>Size</th><td>About 3.6 in wide x 8 in tall x 2.5 in deep</td></tr>
<tr><th>Name</th><td>Up to 10 characters, raised, in the color you choose</td></tr>
<tr><th>Material</th><td>PLA, printed with fine layers for a smooth finish</td></tr>
<tr><th>Mounting</th><td>2 screw holes (screws not included)</td></tr>
<tr><th>Ships</th><td>Made to order, ships within a few business days from the USA</td></tr>
</table>
<p>It makes a sweet birthday or holiday gift paired with a new Tin Can phone, and a tidy upgrade if your child already has one.</p>""",
    tc_faq, [], products=("4637943808",), related_ids=["4639472947", "4643632964", "4639020105", "4636214134"]))

# Nursery shelf
ns_faq = [
    ("Will my sound machine or monitor fit?", "The shelf top is 6.3 x 4.1 in (160 x 105 mm). That fits the Hatch Rest, Nanit and Owlet cameras and most other sound machines and baby monitors. Send us your model on Etsy if you want us to double check."),
    ("Where does the cord go?", "A slot at the back lets the power cord run straight down the wall, so it stays neat and out of reach."),
    ("How is it mounted?", "Two countersunk screw holes in the back plate. Screws and anchors are not included."),
    ("Can I get it without a name?", "Yes. Choose the plain option, or leave the personalization blank."),
    ("Is it a good baby shower gift?", "It is one of our favorite baby shower gifts: practical, personal, and made in the nursery's colors."),
]
PAGES.append(product_page(
    "personalized-nursery-shelf",
    "Personalized Nursery Shelf for Sound Machine or Baby Monitor | BottegaLayers",
    "A small wall shelf with your baby's name for a sound machine or baby monitor. Fits Hatch Rest, Nanit, Owlet and more. Cord slot, custom colors, made to order.",
    "Personalized Nursery Shelf for Sound Machines & Baby Monitors", "Personalized nursery shelf", "4639020105",
    etsy_photos("4639020105", "Personalized nursery wall shelf with a baby's name for a sound machine or baby monitor"),
    from_price("4639020105", "From $24"),
    ["Fits Hatch Rest, Nanit, Owlet and most sound machines and monitors",
     "Baby's name raised on the scalloped front, in a second color",
     "Shelf top 6.3 x 4.1 in, sticks out 4.1 in from the wall", "Cord slot at the back", "Made to order in the USA"],
    etsy("4639020105", "nursery-page"), "Order on Etsy",
    """<h2>Get the sound machine off the dresser</h2>
<p>Sound machines, night lights and baby monitor cameras work best up high, and they are safer away from little hands.
This small wall shelf gives them a dedicated spot above the crib or changing table, with a cord slot so the cable
runs neatly down the wall. The scalloped front edge carries your little one's name in the color you pick.</p>
<h2>Details</h2>
<table class="spec">
<tr><th>Shelf top</th><td>6.3 x 4.1 in (160 x 105 mm)</td></tr>
<tr><th>Overall</th><td>6.4 in wide, 4.4 in tall, 4.1 in from the wall</td></tr>
<tr><th>Fits</th><td>Hatch Rest, Nanit, Owlet and most sound machines and monitors</td></tr>
<tr><th>Name</th><td>Up to 10 letters, raised on the front edge</td></tr>
<tr><th>Mounting</th><td>2 countersunk screw holes (hardware not included)</td></tr>
<tr><th>Material</th><td>PLA, made to order in the USA</td></tr>
</table>
<p>Please check your device's size before ordering. Not sure? Message us on Etsy with the model and we will check for you.</p>""",
    ns_faq, [], products=("4639020105",), related_ids=["4637943808", "4643632964", "4636214134", "4642167445"]))

# Owala plate
ow_faq = [
    ("Which bottles does it fit?", "It is shaped for Owala FreeSip bottles, sitting under the flip cap. Check your bottle's style before ordering."),
    ("How does it attach?", "Two small tabs on the plate tuck in under the cap hinge to hold it in place."),
    ("Can I choose the font colors?", "Yes. Pick a plate color and a separate color for the name to match your bottle."),
    ("Do you make plates for other bottles?", "We also make a name plate for HydroJug bottles. Message us on Etsy about other bottles."),
    ("Is this an official Owala product?", "No. It is an original BottegaLayers accessory made to fit. We are not affiliated with or endorsed by Owala."),
]
PAGES.append(product_page(
    "owala-name-plate",
    "Custom Name Plate for Owala FreeSip Bottles | BottegaLayers",
    "Custom Owala name plate: a personalized name tag that fits the Owala FreeSip lid. Raised name in a second color, made to order. An easy gift for team, school or the office.",
    "Custom Name Plate for Owala FreeSip Bottles", "Owala bottle name plate", "4634980046",
    etsy_photos("4634980046", "Custom name plate that fits the Owala FreeSip water bottle lid"),
    from_price("4634980046", "From $5"),
    ["Fits Owala FreeSip bottles", "Name raised in a second color", "Pick plate and name colors to match your bottle",
     "Great for sports teams, classrooms and coworkers", "Made to order in the USA"],
    etsy("4634980046", "owala-page"), "Order on Etsy",
    """<h2>Never mix up water bottles again</h2>
<p>Everyone seems to carry the same bottle now, at practice, at school and at the office. Our custom name plate sits
right on the front of an Owala FreeSip bottle, so yours is easy to spot. It is a small, affordable add-on and a fun
gift for a whole team or class.</p>
<h2>Details</h2>
<table class="spec">
<tr><th>Fits</th><td>Owala FreeSip bottles</td></tr>
<tr><th>Name</th><td>Raised letters in the color of your choice</td></tr>
<tr><th>Material</th><td>PLA, printed to order</td></tr>
<tr><th>Ships</th><td>Made to order, ships within a few business days from the USA</td></tr>
</table>
<p>Ordering several for a team? Add one to your cart per name, or message us on Etsy for a group order.</p>""",
    ow_faq, [], products=("4634980046",), related_ids=["4634984733", "4636577558", "4643031677", "4643012528"]))

# Outline stands
st_faq = [
    ("Which states and countries do you have?", "We have many US states and a growing list of countries, including California, Texas, Florida, New York, Pennsylvania, Ohio, Michigan, Illinois, North Carolina, Colorado, Georgia, Massachusetts, Washington, Tennessee, Louisiana, Puerto Rico, Italy, Scotland, the Dominican Republic, Cuba, Colombia, Venezuela, El Salvador and Haiti. Don't see yours? Message us on Etsy."),
    ("What sizes are available?", "Small, medium and large. The large outline is about 9.4 in across, a real statement piece for a shelf or desk."),
    ("Can I add a heart over my hometown?", "Yes, ask us on Etsy about adding a heart to mark a city or town."),
    ("What colors can I choose?", "Choose from a wide range of filament colors, with the outline and base in matching or contrasting colors."),
    ("Is it a good gift for someone who moved?", "It is one of our most popular housewarming and going-away gifts: a simple reminder of home."),
]
PAGES.append(product_page(
    "state-outline-stand",
    "State Outline Shelf Sitter Stand & Country Shape Decor | BottegaLayers",
    "Minimal 3D printed outline stands of US states and countries. Three sizes, your colors, on a weighted base. A housewarming or going-away gift that says home.",
    "State & Country Outline Stands", "State outline stands", "4634218084",
    [(etsy_img("4634218084"), "California state outline stand on a desk"),
     (etsy_img("4634230325"), "Texas state outline stand"),
     (etsy_img("4634697794"), "Puerto Rico outline stand"),
     (etsy_img("4634698132"), "Italy outline stand")],
    "From $24 &middot; small, medium and large",
    ["US states and countries, more added often", "Thin, accurate outline on a round base",
     "Three sizes, many colors", "Optional heart to mark a hometown", "Made to order in the USA"],
    shop_link("stand-page", "outline stand"), "See all stands on Etsy",
    """<h2>Your favorite place, drawn in one line</h2>
<p>Each stand is a slim, accurate outline of a state or country standing on a round base. It reads as clean,
modern decor on a bookshelf, desk or entry table, and it means something: where you grew up, where you live now,
or where your family comes from.</p>
<div class="chips"><span>California</span><span>Texas</span><span>Florida</span><span>New York</span><span>Pennsylvania</span>
<span>Ohio</span><span>Michigan</span><span>Illinois</span><span>North Carolina</span><span>Colorado</span><span>Georgia</span>
<span>Massachusetts</span><span>Washington</span><span>Tennessee</span><span>Louisiana</span><span>Puerto Rico</span><span>Italy</span>
<span>Scotland</span><span>Dominican Republic</span><span>Cuba</span><span>Colombia</span><span>Venezuela</span><span>El Salvador</span><span>Haiti</span></div>
<h2>Gift ideas</h2>
<p>Outline stands make thoughtful housewarming gifts, going-away presents for friends who are moving, graduation gifts
for students heading out of state, and keepsakes for anyone proud of their roots.</p>
<p><a href="{ca}">See the California stand</a> or <a href="{all}">browse every state and country in our Etsy shop</a>.</p>""".format(
        ca=etsy("4634218084", "stand-page-ca"), all=shop_link("stand-page-body", "outline stand")),
    st_faq, [], related_ids=["4641495409", "4634997841", "4635002898", "4639462340"],
    extra='<section><div class="wrap"><h2>All map outline stands</h2>' + lgrid(by(lambda x: x["section"] == "Map Outline Stands"), "stand-page-grid") + '</div></section>'))


# Italian flag shirts
it_faq = [
    ("Is the flag printed or embroidered?", "It is real embroidery, stitched in red, white and kelly green thread. A slim stripe about 0.28 x 2.5 in sits on the left chest."),
    ("How do the shirts fit?", "Both are unisex with a relaxed fit. Order your usual size for a classic fit, or size up for an oversized look. The size chart is in the Etsy listing photos."),
    ("What is the difference between the sweatshirt and the tee?", "The sweatshirt is a classic crewneck in soft cotton-poly fleece. The tee is a Comfort Colors garment-dyed shirt in heavyweight 100% cotton."),
    ("How long does it take?", "Each shirt is made to order, usually within 2 to 5 business days, then shipped free within the US."),
    ("How do I wash it?", "Turn it inside out, machine wash cold and tumble dry low. Do not iron over the embroidery."),
]
PAGES.append(product_page(
    "italian-flag-embroidered-shirt",
    "Minimalist Italian Flag Embroidered Sweatshirt & T-Shirt | BottegaLayers",
    "Subtle Italy apparel: a slim embroidered Italian flag on the left chest of a cream crewneck sweatshirt or Comfort Colors tee. No text, no logos. A gift for anyone who loves Italy.",
    "Minimalist Italian Flag Embroidered Sweatshirt & Tee", "Italian flag shirts", "4641495409",
    etsy_photos("4641495409", "Cream crewneck sweatshirt with a small embroidered Italian flag", k=2)
    + etsy_photos("4641486426", "Ivory Comfort Colors t-shirt with a small embroidered Italian flag", k=2),
    f"Sweatshirt {money('4641495409', '$57.99')} &middot; T-shirt {money('4641486426', '$47.99')} &middot; free US shipping",
    ["A slim red, white and green stripe embroidered on the left chest",
     "No text, no logos: a small detail for people who know",
     "Crewneck sweatshirt or Comfort Colors heavyweight tee",
     "Unisex relaxed fit, sizes S and up", "Made to order, usually ships in 2 to 5 business days"],
    etsy("4641495409", "italian-shirt-page"), "Shop the sweatshirt",
    """<h2>A quiet nod to Italy</h2>
<p>Not every Italy shirt needs a slogan. Ours carries one small detail: a slim Italian flag, embroidered in red, white
and green thread on the left chest. It is subtle enough to wear anywhere, from a summer trip to Rome to a Sunday
dinner at nonna's, and it means something to anyone with Italian roots or a love for la dolce vita.</p>
<h2>Two ways to wear it</h2>
<table class="spec">
<tr><th>Crewneck sweatshirt</th><td>Cream, soft cotton-poly fleece, classic relaxed fit. SWEAT_PRICE</td></tr>
<tr><th>Comfort Colors tee</th><td>Ivory, garment-dyed heavyweight 100% cotton, lived-in feel. TEE_PRICE</td></tr>
<tr><th>Embroidery</th><td>About 0.28 x 2.5 in, red, white and kelly green thread, left chest</td></tr>
<tr><th>Shipping</th><td>Free within the US; made to order in 2 to 5 business days</td></tr>
</table>
<h2>Gift ideas</h2>
<p>A thoughtful gift for Italian Americans, travelers who just got back from Italy, or anyone planning a trip:
birthdays, Father's Day, Mother's Day, or a going-away present before a semester abroad.</p>""",
    it_faq, [], products=("4641495409", "4641486426"), related_ids=["4634698132", "4634997841", "4635002898", "4639462340"],
    cta2=(etsy("4641486426", "italian-shirt-page"), "Shop the T-shirt")))


# Yoto Mini
yo_faq = [
    ("Which Yoto player do these fit?", "Both are made for the Yoto Mini 4th Gen. They fit it with the silicone Adventure Jacket on; without the jacket, drop in the two thin side shims we include."),
    ("Can it stay plugged in?", "Yes. Both have cable notches in the side walls and a slot in the floor, so the player can charge while it sits in place."),
    ("Wall mount or desk dock?", "The wall mount keeps the player up on the wall, off the nightstand. The desk dock sits on a shelf or nightstand and adds a card bin behind the player that holds about 25 cards."),
    ("Can I leave off the name?", "Yes. Both come plain or with a name raised in a second color on the scalloped header."),
    ("Is this made by Yoto?", "No. These are original BottegaLayers accessories made to fit. We are not affiliated with or endorsed by Yoto."),
]
PAGES.append(product_page(
    "yoto-mini-wall-mount",
    "Personalized Stand & Wall Mount for Yoto Mini 4th Gen | BottegaLayers",
    "A personalized desk stand with card storage and a wall mount for the Yoto Mini 4th Gen. Fits with the Adventure Jacket, cable stays plugged in, kid's name on top.",
    "Personalized Yoto Mini Wall Mount & Desk Dock", "Yoto Mini wall mount & dock", "4643632964",
    etsy_photos("4643632964", "Personalized wall mount for the Yoto Mini 4th Gen with a child's name", k=2)
    + etsy_photos("4643633174", "Personalized desk stand with card storage for the Yoto Mini 4th Gen", k=2),
    f"Wall mount from {money('4643632964', '$20.99')} &middot; Desk dock from {money('4643633174', '$22.99')}",
    ["Made for the Yoto Mini 4th Gen, with or without the Adventure Jacket (shims included)",
     "Card slot, buttons, speaker and screen stay free to use", "Cable notches so it can stay plugged in",
     "Your child's name on a scalloped header, in a second color", "Desk dock adds a card bin for about 25 cards"],
    etsy("4643632964", "yoto-page"), "Shop the wall mount",
    """<h2>A home for the little audio player</h2>
<p>The Yoto Mini lives on nightstands, in car seats and in backpacks, and its cards end up everywhere. Our wall mount gives the
player a fixed spot on the wall, at a height your child can reach, with the cable tucked out of the way. The desk dock keeps it
on a nightstand or shelf and adds a bin for the cards right behind it, so bedtime stories are always in one place.</p>
<h2>Details</h2>
<table class="spec">
<tr><th>Fits</th><td>Yoto Mini 4th Gen, with Adventure Jacket or bare (shims included)</td></tr>
<tr><th>Wall mount</th><td>About 4.1 in wide x 4.6 in tall, 2 screws hidden behind the player</td></tr>
<tr><th>Desk dock</th><td>About 3.5 in wide, card bin for about 25 cards with a thumb scoop</td></tr>
<tr><th>Name</th><td>Optional, raised in a second color on the scalloped header</td></tr>
<tr><th>Material</th><td>PLA, 3D printed to order in the USA</td></tr>
</table>""",
    yo_faq, [], cta2=(etsy("4643633174", "yoto-page"), "Shop the desk dock"),
    products=("4643632964", "4643633174"), related_ids=["4636214134", "4637943808", "4639020105", "4643024763"]))

# Tin Can number cards
tcc_faq = [
    ("How do kids who can't read use the cards?", "Each card has a big raised icon: heart, star, house, sun or flower. You decide who each icon stands for, like heart for Mom and house for Grandma."),
    ("How do I add the names and numbers?", "Write the name and number on a sticker label and press it into the label pocket on the card. Swap the label anytime a number changes."),
    ("How does the holder attach?", "It comes with a removable adhesive strip, so no drilling is needed. It also has two screw holes if you prefer screws."),
    ("Does it match the Tin Can wall mount?", "Yes. The holder has the same scalloped top as our Tin Can phone wall mount, so they look like a set side by side."),
]
PAGES.append(product_page(
    "tin-can-phone-number-cards",
    "Kids Phone Number & Calling Cards for Tin Can Phone | BottegaLayers",
    "Picture contact cards for kids' Tin Can phones: big raised icons for kids who can't read yet, a label pocket for each number, and a scalloped wall holder.",
    "Kids Phone Number Cards for the Tin Can Phone", "Tin Can phone number cards", "4639472947",
    etsy_photos("4639472947", "Wall holder with picture contact cards for a kids phone"),
    from_price("4639472947", "From $12"),
    ["5 cards with big raised icons for kids who can't read yet", "Label pocket on each card for a name and number",
     "Scalloped wall holder matches our Tin Can wall mount", "Removable adhesive strip included, or use screws",
     "Cards about 3.3 x 1.9 in"],
    etsy("4639472947", "tincan-cards-page"), "Order on Etsy",
    """<h2>Help little ones call the right person</h2>
<p>A first phone is only useful if your child knows who to call. These cards turn your family's numbers into pictures: a heart for
Mom, a star for Dad, a house for Grandma. Kids match the picture, read off the number with your help, and soon dial on their own.
The holder hangs next to the phone so the cards never wander off.</p>""",
    tcc_faq, [], products=("4639472947",), related_ids=["4637943808", "4643632964", "4643024763", "4639810278"]))

# Light switch guard
sw_faq = [
    ("Does it fit my switch?", "It fits standard rocker (paddle) light switches and mounts with your wall plate's own screws."),
    ("Why a closed guard?", "Open guards can still be pressed from the bottom or sides. Ours covers the switch completely, so smart bulbs stay powered and little hands can't flip the lights."),
    ("What can I put on it?", "Up to 2 lines of text, about 10 characters each, a small icon, or nothing at all."),
    ("How far does it stick out?", "Less than 1/2 inch from the wall plate, with a flat top so it looks clean instead of bulky."),
]
PAGES.append(product_page(
    "personalized-light-switch-guard",
    "Personalized Light Switch Guard & Smart Switch Cover | BottegaLayers",
    "A smart switch cover with custom text: a fully closed rocker switch guard that keeps smart bulbs powered and little hands off the lights. Slim, flat and mounts with your wall plate screws.",
    "Personalized Light Switch Guard", "Light switch guard", "4639810278",
    etsy_photos("4639810278", "Personalized light switch guard with custom text"),
    f"{from_price('4639810278', 'From $14.99')} &middot; 2 or 4 pack",
    ["Fully closed cover for standard rocker switches", "Keeps smart bulbs on and kids off the switch",
     "Up to 2 lines of custom text or an icon, or plain", "Mounts with your wall plate's screws",
     "Sits under 1/2 in off the wall plate"],
    etsy("4639810278", "switch-guard-page"), "Order on Etsy",
    """<h2>Keep the lights on</h2>
<p>Smart bulbs stop working the moment someone flips the wall switch. Our guard covers the whole rocker switch, so it can't be
pressed from the front, bottom or sides, and the label tells everyone why: "Smart bulb, don't touch", a child's name, or anything you
like. Parents use it to keep toddlers from playing with the lights, too.</p>""",
    sw_faq, [], products=("4639810278",), related_ids=["4643012528", "4637943808", "4635709747", "4643632964"]))

# Tooth fairy box
tf_faq = [
    ("How big is it?", "About 2.4 x 2.8 inches and 1.1 inches tall: small enough to slip under a pillow."),
    ("Will the tooth fall out?", "No. The lid fits snugly with an inner lip, so the tooth stays inside until the tooth fairy arrives."),
    ("Can I choose the colors?", "Yes. Pick the box color and the name color."),
    ("Is it safe for young kids?", "It is a small item, meant for kids 3 and up with adult supervision."),
]
PAGES.append(product_page(
    "personalized-tooth-fairy-box",
    "Personalized Tooth Fairy Box with Name | BottegaLayers",
    "A tooth-shaped keepsake box with your child's name inlaid in a second color. Put the lost tooth inside and leave it under the pillow for the tooth fairy.",
    "Personalized Tooth Fairy Box", "Tooth fairy box", "4643024763",
    etsy_photos("4643024763", "Tooth-shaped tooth fairy box with a child's name on the lid", k=3)
    + etsy_photos("4643029822", "Cloud-shaped tooth fairy drop-off dish", k=1),
    from_price("4643024763", "From $16.99"),
    ["Tooth-shaped box with a snug lid", "Child's name inlaid flush in a second color",
     "About 2.4 x 2.8 in, 1.1 in tall", "A keepsake for the first lost tooth"],
    etsy("4643024763", "tooth-fairy-page"), "Order on Etsy",
    """<h2>For the big moment</h2>
<p>Losing a first tooth is a big deal. This little tooth-shaped box gives it a proper send-off: the tooth goes inside, the box goes
under the pillow, and the tooth fairy knows exactly where to look. Afterwards it becomes a keepsake. Prefer a nightstand version?
Our cloud-shaped tooth fairy drop-off dish does the same job.</p>""",
    tf_faq, [], products=("4643024763",), related_ids=["4643029822", "4637943808", "4643632964", "4639472947"]))


# /custom-golf-ball-markers/ for bottegalayers.com (block lives in tools/build.py, after the tooth fairy page).
# Primary Google phrase: "custom golf ball markers" (about 10x "personalized golf ball markers"
# on Google Trends, US, 5 years). Secondary: personalized golf ball markers, poker chip golf ball
# markers, custom golf ball markers no minimum, golf ball marker set, bachelor party golf gifts,
# golf trip gifts for the boys, golf outing / tournament favors.

GOLF_ID = "4652014003"

golf_faq = [
    ("Is there a minimum order?", "No minimum. Sets start at 4 markers, so a foursome, a bachelor party or a whole outing can order just what it needs."),
    ("Does every marker say the same thing?", "Yes. You type one line of text, like an event name, a group name or a date, and every marker in the set gets it. That makes them easy group gifts and favors."),
    ("Which shapes can I choose?", "Five: a poker chip (1.6 in across), a ball on a tee (1.4 x 2 in), a club crest (1.7 x 2 in), a pin flag (2 x 2 in) and a beer mug (1.9 x 1.9 in). All are 1/8 in thick, and every marker in a set has the same shape."),
    ("How many come in a set?", "4, 8, 12 or 16 in every shape. The poker chip, ball on a tee and crest also come in 20, and the poker chip and ball on a tee in 24."),
    ("Are they legal to use on the green?", "Yes. The Rules of Golf let you mark your ball with any small artificial object, and these stay within the 2 in size guide."),
    ("Are they magnetic or metal?", "No. They are solid 3D printed markers with the text in a second color, so they are light, quiet in a pocket and won't rust."),
    ("What can I put on them?", "Up to about 30 characters: \"Miller's 2027 Golf Open\", \"Cousins Golf Trip 2027\", \"Charity Golf Day\" or a team name. We can't print real tournament names or logos."),
    ("What colors can I choose?", "Pick one of 18 colors for the marker and one for the lettering, including metallic silver, gold, bronze, copper and rose gold."),
    ("How long does it take?", "Each set is printed to order and ships in 3 to 5 business days."),
]

if GOLF_ID not in LISTINGS:  # until the daily Etsy export picks the new listing up
    LISTINGS[GOLF_ID] = dict(listing_id=int(GOLF_ID), title="Custom Golf Ball Markers, Personalized Golf Ball Marker Set",
                             url=f"https://www.etsy.com/listing/{GOLF_ID}", price=17.99, currency="USD",
                             section="Sports & Keepsakes", w=570, h=570)
if GOLF_ID in LISTINGS:
    LANDING[GOLF_ID] = "custom-golf-ball-markers"
    PAGES.append(product_page(
        "custom-golf-ball-markers",
        "Custom Golf Ball Markers: Poker Chip & Fun Shapes, No Minimum | BottegaLayers",
        "Custom golf ball markers with your text on every marker: poker chip, ball on a tee, club crest, pin flag or beer mug. Sets of 4 to 24, no minimum. For golf trips, outings, tournaments and bachelor parties.",
        "Custom Golf Ball Markers for Your Group", "Custom golf ball markers", "4652014003",
        etsy_photos(GOLF_ID, "Custom golf ball markers in five shapes with event text: pin flag, club crest, poker chip, beer mug and ball on a tee"),
        from_price(GOLF_ID, "From $17.99"),
        ["Your text on every marker: an event, a group name or a date",
         "Five shapes: poker chip, ball on a tee, club crest, pin flag, beer mug",
         "Sets of 4 to 24, no minimum order",
         "18 colors for the marker and the lettering, metallics included",
         "Light and quiet in a pocket, no metal"],
        etsy(GOLF_ID, "golf-markers-page"), "Order on Etsy",
        f"""<h2>Custom golf ball markers, made for groups</h2>
<p>Most custom golf ball markers come in bulk orders of 50 or 100. Ours come in sets of 4 to 24, and every marker in a set carries
the same text, so the whole group walks off the 18th green with a matching keepsake. Type your event name, a group name or a date,
pick a shape and two colors, and we 3D print the set to order.</p>
<h2>Poker chip golf ball markers and fun shapes</h2>
<p>Pick the classic poker chip, with edge spots like a real casino chip, or go with a ball on a tee, a club crest, a pin flag
or a beer mug for the 19th hole. The lettering is set flush in a second color, and each marker lies flat behind your ball on the green.</p>
<p>{img_tag("golf-sizes", "Size chart: poker chip 1.6 in, ball on a tee 1.4 x 2 in, club crest 1.7 x 2 in, pin flag 2 x 2 in, beer mug 1.9 x 1.9 in, all 1/8 in thick")}</p>
<h2>Ideas for your group</h2>
<ul>
<li><strong>Golf outing and tournament favors:</strong> "Miller's 2027 Golf Open", "Pine Mountain Golf Tournament" or a company outing.</li>
<li><strong>Charity scrambles:</strong> "Charity Golf Day 2027" on every player's marker.</li>
<li><strong>Golf trip gifts for the boys:</strong> "Cousins Golf Trip 2027", one set for the whole crew.</li>
<li><strong>Bachelor party golf gifts:</strong> "Mike's Bachelor Party" for every groomsman.</li>
<li><strong>Birthdays and leagues:</strong> "Dad's 60th Birthday" or a team name for the season.</li>
</ul>
<table class="spec">
<tr><th>Shapes</th><td>Poker chip 1.6 in; ball on a tee 1.4 x 2 in; club crest 1.7 x 2 in; pin flag 2 x 2 in; beer mug 1.9 x 1.9 in; all 1/8 in thick</td></tr>
<tr><th>Text</th><td>One line, up to about 30 characters, the same on every marker</td></tr>
<tr><th>Colors</th><td>18 marker and lettering colors, including 5 metallics</td></tr>
<tr><th>Sets and prices</th><td>4 for $17.99 &middot; 8 for $25.99 &middot; 12 for $34.99 &middot; 16 for $41.99 &middot; 20 for $48.99 (chip, tee, crest) &middot; 24 for $54.99 (chip, tee)</td></tr>
<tr><th>Made</th><td>3D printed to order in the USA, ships in 3 to 5 business days</td></tr>
</table>
<p>{img_tag("golf-colors", "Color chart with 18 marker and lettering colors, including metallic silver, gold, bronze, copper and rose gold")}</p>
<p class="note">Pictures are digital renders of the designs.</p>""",
        golf_faq, [], products=(GOLF_ID,), related_ids=["4643793572", "4643012528", "4643029280", "4643011814"]))

# ---------------------------------------------------------------- collection pages
def collection_page(c):
    path = c["href"]
    ids = [i for _, g in c["groups"] for i in g]
    secs = "".join(f'<h2>{e(h)}</h2>{lgrid(g, c["slug"])}' if len(c["groups"]) > 1 else lgrid(g, c["slug"])
                   for h, g in c["groups"])
    body = f"""
<div class="wrap"><nav class="crumbs" aria-label="Breadcrumb"><a href="/">Home</a> / {e(c['label'])}</nav></div>
<section class="collection-head"><div class="wrap prose"><h1>{e(c['h1'])}</h1>{c['intro']}
<p class="note">{len(ids)} designs. Every piece is ordered and paid for securely on Etsy.</p></div></section>
<section class="alt"><div class="wrap collection">{secs}</div></section>
{reviews_section(ids, n=3)}
{videos_section(videos_for(ids, n=4), cls="alt")}
<section><div class="wrap prose"><h2>Frequently asked questions</h2>{faq_html(c['faqs'])}</div></section>
{cat_strip()}
"""
    item_list = {"@context": "https://schema.org", "@type": "ItemList", "name": c["h1"], "numberOfItems": len(ids),
                 "itemListElement": [{"@type": "ListItem", "position": n + 1, "name": short_title(LISTINGS[i]["title"]),
                                      "url": (DOMAIN + "/" + LANDING[i] + "/") if i in LANDING else LISTINGS[i]["url"].split("?")[0]}
                                     for n, i in enumerate(ids)]}
    return path, layout(path, c["title"], c["desc"], body, og=c["slug"], jsonld=(crumbs(c["label"], path), faq_ld(c["faqs"]), item_list, *[video_ld(v) for v in videos_for(ids, n=4)]))


for _c in CATS:
    PAGES.append(collection_page(_c))

PRIVACY_BODY = """<section><div class="wrap prose">
<h1>Privacy policy</h1>
<p class="note">Last updated December 29, 2026</p>
<p>This policy explains what information bottegalayers.com collects and how it is used. BottegaLayers is a small US shop that sells made-to-order products through Etsy.</p>
<h2>Orders and payments</h2>
<p>We do not take orders, payments or account sign-ups on this website. Every purchase happens on Etsy, and Etsy's own privacy policy covers the name, address and payment details you give there. We only use your order details to make, ship and support your order, as Etsy allows.</p>
<h2>Website analytics</h2>
<p>This site uses Google Analytics to count visits and see which pages are useful. Google Analytics uses cookies and collects information such as pages viewed, the site that referred you, approximate location (city or region), device and browser type. We do not collect names, email addresses or other information that directly identifies you on this site, and we do not sell any data. You can opt out with Google's <a href="https://tools.google.com/dlpage/gaoptout" rel="nofollow">Analytics opt-out browser add-on</a> or by blocking cookies in your browser.</p>
<h2>Google Search Console</h2>
<p>We use Google Search Console to see how the site appears in Google search results. This uses aggregated search data only.</p>
<h2>Videos</h2>
<p>Product videos are hosted on YouTube. A video loads from YouTube's privacy-enhanced mode (youtube-nocookie.com) only when you press play; until then, only its preview picture is loaded. Once a video plays, Google's privacy policy applies to it.</p>
<h2>Links to Etsy</h2>
<p>Links to Etsy include tags that tell us the visit came from this site. Once you are on Etsy, Etsy's privacy policy applies.</p>
<h2>Children</h2>
<p>This site is not directed at children under 13, and we do not knowingly collect information from them.</p>
<h2>Changes and contact</h2>
<p>We may update this policy and will change the date above when we do. For questions, message us through our <a href="SHOPLINK">Etsy shop</a>.</p>
</div></section>"""
PAGES.append(("/privacy/", layout("/privacy/", "Privacy Policy | BottegaLayers",
              "How bottegalayers.com uses analytics and how orders placed on Etsy are handled.",
              PRIVACY_BODY.replace("SHOPLINK", shop_link("privacy")))))


# ---------------------------------------------------------------- write
def write(rel, text):
    p = OUT / rel
    p.parent.mkdir(parents=True, exist_ok=True)
    p.write_text(text)


write("index.html", layout("/", "BottegaLayers | Personalized 3D Printed Gifts & Home Goods",
                           "Original, made-to-order 3D printed gifts: personalized Tin Can phone and Yoto Mini mounts, nursery shelves, water bottle name plates, funny office gifts and state outline stands.",
                           home_body, og="4637943808", jsonld=({"@context": "https://schema.org", "@type": "WebSite",
                                                          "name": "BottegaLayers", "url": DOMAIN + "/"}, faq_ld(HOME_FAQ), *[video_ld(v) for v in videos_for(None, n=4)])))
for path, text in PAGES:
    write(path.strip("/") + "/index.html", text)

write("404.html", layout("/404.html", "Page not found | BottegaLayers", "This page doesn't exist.",
                         f'<section><div class="wrap center"><h1>Page not found</h1><p>Try our <a href="/">home page</a> or '
                         f'<a href="{shop_link("404")}">Etsy shop</a>.</p></div></section>'))
urls = ["/"] + [p for p, _ in PAGES]
write("sitemap.xml", '<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n' +
      "".join(f"  <url><loc>{DOMAIN}{u}</loc><lastmod>{TODAY}</lastmod></url>\n" for u in urls) + "</urlset>\n")
try:
    from PIL import Image
    for name, lid in [(c["slug"], c["og"]) for c in CATS] + [(lid, lid) for lid in LISTINGS]:
        dst = OUT / "img" / f"og-{name}.jpg"
        src = OUT / "img" / "l" / f"{lid}_1.webp"
        if not src.exists():
            src = OUT / "img" / "l" / f"{lid}.webp"
        # rebuilt every time from the current Etsy photo, so share previews never go stale
        if not src.exists() or (name == lid and not any(f'og-{lid}' in t for _, t in PAGES) and lid != "4637943808"):
            continue
        im = Image.open(src).convert("RGB"); w, h = im.size; nh = int(w * 630 / 1200)
        top = max(0, (h - nh) // 2); im = im.crop((0, top, w, top + min(nh, h))).resize((1200, 630))
        im.save(dst, quality=82)
except ImportError:
    pass
write("robots.txt", f"User-agent: *\nAllow: /\nDisallow: /radar/\nDisallow: /hq/\n\nSitemap: {DOMAIN}/sitemap.xml\n")
write("CNAME", "bottegalayers.com\n")
print("built", len(urls), "pages into", OUT)
