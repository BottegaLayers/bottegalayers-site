#!/usr/bin/env python3
"""Builds the BottegaLayers.com static site into ../site (or argv[1]).
Edit PRODUCTS / PAGES below, then run: python3 build.py <outdir>
"""
import json, sys, html, datetime
from pathlib import Path

OUT = Path(sys.argv[1] if len(sys.argv) > 1 else "../site")
DOMAIN = "https://bottegalayers.com"
SHOP = "https://www.etsy.com/shop/BottegaLayers"
TODAY = datetime.date.today().isoformat()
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

NAV = [("Tin Can mount", "/personalized-tin-can-phone-wall-mount/"),
       ("Nursery shelf", "/personalized-nursery-shelf/"),
       ("Bottle name plates", "/owala-name-plate/"),
       ("Outline stands", "/state-outline-stand/"),
       ("Italian flag shirts", "/italian-flag-embroidered-shirt/")]

ORG = {
    "@context": "https://schema.org", "@type": "Organization", "name": "BottegaLayers",
    "url": DOMAIN + "/", "logo": DOMAIN + "/apple-touch-icon.png", "sameAs": [SHOP],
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
    return (f'<img{c} src="/img/{name}.webp" srcset="/img/{name}-sm.webp 640w, /img/{name}.webp 1200w" '
            f'sizes="{sizes}" width="{w}" height="{h}" alt="{e(alt)}"{ld}>')


def layout(path, title, desc, body, og="home", jsonld=()):
    url = DOMAIN + path
    lds = "\n".join(f'<script type="application/ld+json">{json.dumps(j, ensure_ascii=False)}</script>'
                    for j in (ORG, *jsonld))
    nav = "".join(f'<a href="{h}">{t}</a>' for t, h in NAV)
    foot_links = "".join(f'<li><a href="{h}">{t}</a></li>' for t, h in NAV)
    return f"""<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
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
<link rel="stylesheet" href="/assets/style.css">
{lds}
</head>
<body>
<a class="skip" href="#main">Skip to content</a>
<div class="awning" aria-hidden="true"></div>
<header class="site-head"><div class="wrap">
  <a class="brand" href="/"><img src="/img/wordmark.svg" width="221" height="46" alt="BottegaLayers"></a>
  <nav class="nav" aria-label="Main"><div class="nav-links">{nav}</div>
  <a class="btn small" href="{shop_link('nav')}" rel="noopener">Shop on Etsy</a></nav>
</div></header>
<main id="main">
{body}
</main>
<footer class="site-foot"><div class="wrap">
  <div class="cols">
    <div><h3>BottegaLayers</h3><p>Small-batch, personalized 3D printed gifts and home goods, designed and made to order in the USA.</p></div>
    <div><h3>Popular</h3><ul>{foot_links}</ul></div>
    <div><h3>Shop</h3><ul><li><a href="{shop_link('footer')}" rel="noopener">Our Etsy shop</a></li>
      <li><a href="/#how-it-works">How ordering works</a></li><li><a href="/#faq">FAQ</a></li></ul></div>
  </div>
  <p class="fine">&copy; {datetime.date.today().year} BottegaLayers. All orders are placed and paid securely through Etsy.
  Brand names such as Tin Can, Owala, Hatch, Nanit, Owlet, Toniebox and Kindle are used only to describe compatibility.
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
HOME_FAQ = [
    ("How do I order?", "Every product is sold through our Etsy shop, so checkout, payment and buyer protection are handled by Etsy. Pick a product here, then tap the button to open it on Etsy and add your personalization."),
    ("Can I choose the colors and the name?", "Yes. Most items let you pick the main color and a second color for the name, and type the name exactly as you want it in the personalization box on Etsy."),
    ("How fast do you ship?", "Each piece is printed to order and usually ships within 1 to 2 business days from the USA."),
    ("What are the products made of?", "We print in PLA, a plant-based plastic, using fine layer settings for a clean, smooth finish."),
    ("Will it fit my device or bottle?", "We design each accessory around the product it is made for and list the measurements on every page. If you are unsure, send us a message on Etsy with your model and we will check for you."),
]

home_body = f"""
<section class="hero"><div class="wrap">
  <div>
    <div class="kicker">Personalized 3D printed gifts</div>
    <h1>Made-to-order pieces with your name on them</h1>
    <p class="lead">BottegaLayers designs and prints personalized accessories for the things families use every day:
    a wall mount for the kids' phone, a nursery shelf for the sound machine, a name plate for your water bottle,
    outline stands of the places you love, and minimalist embroidered Italian flag apparel.</p>
    <div class="ctas"><a class="btn" href="{shop_link('home-hero')}" rel="noopener">Shop on Etsy</a>
    <a class="btn ghost" href="#products">Browse products</a></div>
  </div>
  {img_tag("tincan-room", PRODUCTS[0]["alt"], lazy=False)}
</div></section>

<section class="alt" id="products"><div class="wrap">
  <h2 class="center">Our products</h2>
  <p class="sub center">Every design is our own and made to order. Tap a product for details, then order on Etsy.</p>
  <div class="grid">{''.join(card(p) for p in PRODUCTS)}</div>
</div></section>

<section id="how-it-works"><div class="wrap">
  <h2 class="center">How it works</h2>
  <div class="features">
    <div class="feature"><div class="icon">1</div><h3>Pick a design</h3><p>Choose the product, size and colors you like.</p></div>
    <div class="feature"><div class="icon">2</div><h3>Add your name</h3><p>Type the name in the personalization box on Etsy. Leave it blank for a plain version.</p></div>
    <div class="feature"><div class="icon">3</div><h3>We print it</h3><p>Your piece is printed to order with fine layers for a smooth finish.</p></div>
    <div class="feature"><div class="icon">4</div><h3>It ships fast</h3><p>Most orders ship in 1 to 2 business days, with Etsy's buyer protection.</p></div>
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
def product_page(slug, title, desc, h1, crumb, og, gallery, price, bullets, cta_href, cta_text, body, faqs, related, cta2=None):
    path = f"/{slug}/"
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
<section class="alt"><div class="wrap prose">{body}</div></section>
<section><div class="wrap prose"><h2>Frequently asked questions</h2>{faq_html(faqs)}</div></section>
<section class="alt"><div class="wrap"><h2>You may also like</h2><div class="grid">{''.join(card(p) for p in rel)}</div></div></section>
"""
    return path, layout(path, title, desc, page, og=og, jsonld=(crumbs(crumb, path), faq_ld(faqs)))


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
    "Personalized Tin Can Phone Wall Mount with Name | BottegaLayers",
    "A wall mount for the Tin Can kids phone with your child's name on top. Hidden screws, cord opening, custom colors. Made to order, ships in 1 to 2 days.",
    "Personalized Tin Can Phone Wall Mount", "Tin Can phone wall mount", "tincan",
    [("tincan-room", PRODUCTS[0]["alt"]),
     ("tincan-jake", "Navy phone wall mount with the name Jake in orange, holding an orange kids phone in a boy's bedroom"),
     ("tincan-mint", "Mint green phone wall mount with a name plaque, angled view"),
     ("tincan-rainbow", "Pastel rainbow phone wall mount with a white name")],
    "From $25 (plain) &middot; $29 with name",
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
<tr><th>Ships</th><td>In 1 to 2 business days from the USA</td></tr>
</table>
<p>It makes a sweet birthday or holiday gift paired with a new Tin Can phone, and a tidy upgrade if your child already has one.</p>""",
    tc_faq, ["nursery", "tonie", "leash"]))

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
    "Personalized Nursery Shelf for Sound Machines & Baby Monitors", "Personalized nursery shelf", "nursery",
    [("nursery-olivia", PRODUCTS[1]["alt"]),
     ("nursery-jack", "Blue nursery shelf with the name Jack holding a baby monitor camera"),
     ("nursery-size", "Nursery shelf size chart with dimensions in inches")],
    "From $24 (plain) &middot; $28 with name",
    ["Fits Hatch Rest, Nanit, Owlet and most sound machines and monitors",
     "Baby's name raised on the scalloped front, in a second color",
     "Shelf top 6.3 x 4.1 in, sticks out 4.1 in from the wall", "Cord slot at the back", "Ships in 1 to 2 business days"],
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
    ns_faq, ["tincan", "tonie", "owala"]))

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
    "Personalized name plate that fits Owala FreeSip water bottles. Two colors, raised name, made to order. A small, easy gift for team, school or the office.",
    "Custom Name Plate for Owala FreeSip Bottles", "Owala bottle name plate", "owala",
    [("owala-bottle", PRODUCTS[2]["alt"]),
     ("owala-plates", "Three name plates reading Olivia, Mason and Ava in different colors")],
    "From $5",
    ["Fits Owala FreeSip bottles", "Name raised in a second color", "Pick plate and name colors to match your bottle",
     "Great for sports teams, classrooms and coworkers", "Ships in 1 to 2 business days"],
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
<tr><th>Ships</th><td>In 1 to 2 business days from the USA</td></tr>
</table>
<p>Ordering several for a team? Add one to your cart per name, or message us on Etsy for a group order.</p>""",
    ow_faq, ["cupholder", "tincan", "ereader"]))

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
    "State Outline Stand & Country Shape Decor | BottegaLayers",
    "Minimal 3D printed outline stands of US states and countries. Three sizes, your colors, on a weighted base. A housewarming or going-away gift that says home.",
    "State & Country Outline Stands", "State outline stands", "stand",
    [("stand-ca-desk", PRODUCTS[3]["alt"]),
     ("stand-tx", "Black Texas outline stand on a wooden sideboard with dried flowers"),
     ("stand-pr", "Puerto Rico outline stand in black on a round base"),
     ("stand-size", "Outline stand size chart showing small, medium and large")],
    "From $24 &middot; small, medium and large",
    ["US states and countries, more added often", "Thin, accurate outline on a round base",
     "Three sizes, many colors", "Optional heart to mark a hometown", "Ships in 1 to 2 business days"],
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
    st_faq, ["owala", "tincan", "propagation"]))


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
    "Minimalist Italian Flag Embroidered Sweatshirt & Tee", "Italian flag shirts", "italian-shirt",
    [("sweatshirt-flatlay", PRODUCTS[4]["alt"]),
     ("tee-flatlay", PRODUCTS[5]["alt"]),
     ("sweatshirt-front", "Front view of the cream crewneck sweatshirt with the small Italian flag embroidery"),
     ("tee-folded", "Folded ivory t-shirt showing the embroidered Italian flag stripe")],
    "Sweatshirt $57.99 &middot; T-shirt $47.99 &middot; free US shipping",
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
<tr><th>Crewneck sweatshirt</th><td>Cream, soft cotton-poly fleece, classic relaxed fit. $57.99</td></tr>
<tr><th>Comfort Colors tee</th><td>Ivory, garment-dyed heavyweight 100% cotton, lived-in feel. $47.99</td></tr>
<tr><th>Embroidery</th><td>About 0.28 x 2.5 in, red, white and kelly green thread, left chest</td></tr>
<tr><th>Shipping</th><td>Free within the US; made to order in 2 to 5 business days</td></tr>
</table>
<h2>Gift ideas</h2>
<p>A thoughtful gift for Italian Americans, travelers who just got back from Italy, or anyone planning a trip:
birthdays, Father's Day, Mother's Day, or a going-away present before a semester abroad.</p>""",
    it_faq, ["stand", "owala", "tincan"],
    cta2=(etsy("4641486426", "italian-shirt-page"), "Shop the T-shirt")))


# ---------------------------------------------------------------- write
def write(rel, text):
    p = OUT / rel
    p.parent.mkdir(parents=True, exist_ok=True)
    p.write_text(text)


write("index.html", layout("/", "BottegaLayers | Personalized 3D Printed Gifts & Home Goods",
                           "Original, made-to-order 3D printed gifts: a personalized Tin Can phone wall mount, nursery shelves, bottle name plates and state outline stands. Order on Etsy.",
                           home_body, og="home", jsonld=({"@context": "https://schema.org", "@type": "WebSite",
                                                          "name": "BottegaLayers", "url": DOMAIN + "/"}, faq_ld(HOME_FAQ))))
for path, text in PAGES:
    write(path.strip("/") + "/index.html", text)

write("404.html", layout("/404.html", "Page not found | BottegaLayers", "This page doesn't exist.",
                         f'<section><div class="wrap center"><h1>Page not found</h1><p>Try our <a href="/">home page</a> or '
                         f'<a href="{shop_link("404")}">Etsy shop</a>.</p></div></section>'))
urls = ["/"] + [p for p, _ in PAGES]
write("sitemap.xml", '<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n' +
      "".join(f"  <url><loc>{DOMAIN}{u}</loc><lastmod>{TODAY}</lastmod></url>\n" for u in urls) + "</urlset>\n")
write("robots.txt", f"User-agent: *\nAllow: /\n\nSitemap: {DOMAIN}/sitemap.xml\n")
write("CNAME", "bottegalayers.com\n")
print("built", len(urls), "pages into", OUT)
