#!/usr/bin/env python3
"""Generates supabase/migrations/..._radar_seed.sql: categories, settings and candidate feeds.
Every feed starts DISABLED and unverified. The radar-ingest function's verify mode fetches each one
and enables it only if it returns a valid RSS/Atom feed with items.
Run: python3 tools/radar/make_seed.py > supabase/migrations/20261219000003_radar_seed.sql
"""
from urllib.parse import quote

CATS = [  # slug, name, color
 ("automotive","Automotive","#3E77A0"), ("viral-products","Viral Products","#E0457B"),
 ("kids-toys","Kids & Toys","#F2A33A"), ("consumer-electronics","Consumer Electronics","#5B6CF0"),
 ("home-kitchen","Home & Kitchen","#2E9E7A"), ("sports-fitness","Sports & Fitness","#D9534F"),
 ("running","Running & Marathons","#E8743B"), ("gaming","Gaming","#8E5BD9"),
 ("collectibles","Collectibles","#B8860B"), ("pets","Pets","#A0703E"),
 ("outdoor","Outdoor & Recreation","#4C9A2A"), ("travel","Travel","#1FA3B5"),
 ("tools-diy","Tools & DIY","#7A8794"), ("3d-printing","3D Printing","#00A88F"),
 ("etsy-ecommerce","Etsy & E-commerce","#F1641E"), ("seasonal","Seasonal & Holidays","#C0392B"),
 ("apparel","Apparel & Merchandise","#6D4C9F"), ("italian","Italian & Sicilian Culture","#2E8B57"),
]

GN = "https://news.google.com/rss/search?q={}&hl=en-US&gl=US&ceid=US:en"
GQ = {  # category slug -> queries (from the brief + the Radar Feeds sheet tab)
 "viral-products": ['("sold out" OR viral) (toy OR gadget) when:7d',
   '("TikTok viral" OR "TikTok made me buy it") product when:7d',
   '("selling out" OR "sold out everywhere") gadget when:7d',
   '("back in stock" OR "waitlist") toy when:7d',
   '("viral product" OR "internet sensation") when:7d'],
 "kids-toys": ['("new toy" OR "hottest toy" OR "viral toy") when:7d',
   '("kids phone" OR "screen free" OR "kids gadget") when:7d',
   '(Toniebox OR Yoto OR "Tin Can" OR "Nex Playground") when:7d',
   '("toy of the year" OR "must have toy") when:7d'],
 "automotive": ['("all-new" OR redesigned OR unveiled) (SUV OR truck OR car) when:7d',
   '("first deliveries" OR "orders open") (car OR SUV OR truck) when:7d',
   '("new accessories" OR "owner complaints") (Tesla OR Rivian) when:7d',
   '("center console" OR "cup holder" OR "storage issues") car when:7d',
   '("2027" OR "2028") ("first look" OR "redesign") SUV when:7d',
   '("revealed" OR "debut" OR "reservations") (SUV OR truck OR crossover) USA when:7d'],
 "consumer-electronics": ['("new gadget" OR "just launched") tech when:7d',
   '("new device" OR "new hardware") Apple when:7d',
   '("smart home" OR "wearable") launched when:7d',
   '("new release" OR launches) ("kids tech" OR "smart home" OR collectible) when:7d'],
 "home-kitchen": ['("viral kitchen" OR "kitchen gadget") when:7d',
   '("home organization" OR "storage hack") viral when:7d'],
 "running": ['("marathon" OR "half marathon") registration when:7d',
   '("running gear" OR "running accessories") new when:7d'],
 "sports-fitness": ['("viral" OR "trending") pickleball when:7d',
   '("growing popularity" OR trending) (hobby OR running OR craft OR pickleball) when:14d'],
 "collectibles": ['("collectible" OR "blind box") ("sold out" OR viral) when:7d'],
 "gaming": ['("new console" OR "gaming handheld") announced when:7d'],
 "3d-printing": ['("3D printed" OR "3D printing") viral when:7d'],
 "etsy-ecommerce": ['("Etsy trends" OR "Etsy bestseller") when:7d',
   '("personalized gifts" OR "custom gifts") trending when:7d',
   '(Etsy OR Pinterest) ("searches" OR "trends") (gifts OR decor OR apparel) when:14d'],
}

# Direct publisher feeds. URLs are candidates; verify mode confirms each one returns a real feed.
DIRECT = [  # title, url, site, category, og
 ("Jalopnik","https://jalopnik.com/rss","https://jalopnik.com","automotive",True),
 ("Motor1","https://www.motor1.com/rss/news/all/","https://www.motor1.com","automotive",True),
 ("Car and Driver","https://www.caranddriver.com/rss/all.xml/","https://www.caranddriver.com","automotive",True),
 ("The Drive","https://www.thedrive.com/feed","https://www.thedrive.com","automotive",True),
 ("Electrek","https://electrek.co/feed/","https://electrek.co","automotive",True),
 ("InsideEVs","https://insideevs.com/rss/articles/all/","https://insideevs.com","automotive",True),
 ("The Verge","https://www.theverge.com/rss/index.xml","https://www.theverge.com","consumer-electronics",True),
 ("TechCrunch","https://techcrunch.com/feed/","https://techcrunch.com","consumer-electronics",True),
 ("Engadget","https://www.engadget.com/rss.xml","https://www.engadget.com","consumer-electronics",True),
 ("Gizmodo","https://gizmodo.com/feed","https://gizmodo.com","consumer-electronics",True),
 ("Yanko Design","https://www.yankodesign.com/feed/","https://www.yankodesign.com","viral-products",True),
 ("The Toy Book","https://toybook.com/feed/","https://toybook.com","kids-toys",True),
 ("The Toy Insider","https://www.thetoyinsider.com/feed/","https://www.thetoyinsider.com","kids-toys",True),
 ("3D Printing Industry","https://3dprintingindustry.com/feed/","https://3dprintingindustry.com","3d-printing",True),
 ("All3DP","https://all3dp.com/feed/","https://all3dp.com","3d-printing",True),
 ("Tom's Hardware","https://www.tomshardware.com/feeds/all","https://www.tomshardware.com","consumer-electronics",True),
 ("Product Hunt","https://www.producthunt.com/feed","https://www.producthunt.com","viral-products",False),
 ("Kickstarter (new projects)","https://www.kickstarter.com/projects/feed.atom","https://www.kickstarter.com","viral-products",False),
 ("Slickdeals Frontpage","https://slickdeals.net/newsearch.php?mode=frontpage&searcharea=deals&searchin=first&rss=1","https://slickdeals.net","viral-products",False),
 ("Hackaday","https://hackaday.com/feed/","https://hackaday.com","3d-printing",True),
 ("Google Trends: US daily searches","https://trends.google.com/trending/rss?geo=US","https://trends.google.com","viral-products",False),
]
REDDIT = [  # subreddit, category
 ("3Dprinting","3d-printing"), ("BambuLab","3d-printing"), ("gadgets","consumer-electronics"),
 ("TeslaModelY","automotive"), ("Rivian","automotive"), ("BuyItForLife","home-kitchen"),
 ("running","running"), ("Pickleball","sports-fitness"), ("toys","kids-toys"), ("EtsySellers","etsy-ecommerce"),
]

def s(v):
    return "null" if v is None else "'" + str(v).replace("'", "''") + "'"

out = ["-- Trend Radar seed: categories, settings, candidate feeds (all disabled until verified)", ""]
out.append("insert into radar.categories (slug, name, color, sort, is_custom) values")
out.append(",\n".join(f"  ({s(a)}, {s(b)}, {s(c)}, {i*10}, false)" for i, (a, b, c) in enumerate(CATS)))
out.append("on conflict (slug) do nothing;\n")

settings = {
 "retention_days": "90",
 "default_refresh_minutes": "5",
 "signal_keywords": '["sold out","selling out","back in stock","waitlist","viral","tiktok","launch","launched","unveiled","announced","first look","redesign","redesigned","pre-order","preorder","reservations","first deliveries","recall","shortage","complaints","accessory","accessories","organizer","mount","holder","stand","dock","cup holder","center console","storage","personalized","custom","gift","kickstarter","limited edition","blind box","collectible","toy of the year","new toy"]',
 "excluded_keywords": '["obituary","shooting","lawsuit settlement","stock price target"]',
 "theme": '"auto"',
}
out.append("insert into radar.settings (key, value) values")
out.append(",\n".join(f"  ({s(k)}, {s(v)}::jsonb)" for k, v in settings.items()))
out.append("on conflict (key) do nothing;\n")

rows = []
for cat, qs in GQ.items():
    for q in qs:
        title = "Google News: " + q.replace(" when:7d", "").replace(" when:14d", "")
        rows.append((title[:120], GN.format(quote(q, safe="")), "https://news.google.com", "google_news", q, cat, 15, False))
for t, u, site, cat, og in DIRECT:
    st = "google_trends" if "trends.google.com" in u else "rss"
    rows.append((t, u, site, st, None, cat, 30 if st == "google_trends" else 5, og))
for sub, cat in REDDIT:
    rows.append((f"Reddit r/{sub}", f"https://www.reddit.com/r/{sub}/.rss", f"https://www.reddit.com/r/{sub}/", "reddit", None, cat, 30, False))

out.append("insert into radar.feeds (title, url, site_url, source_type, query, category_id, refresh_minutes, fetch_og_images, enabled)")
out.append("select v.t, v.u, v.s, v.st, v.q, c.id, v.r, v.og, false from (values")
out.append(",\n".join(f"  ({s(t)}, {s(u)}, {s(site)}, {s(st)}, {s(q)}, {s(cat)}, {r}, {str(og).lower()})"
    for t, u, site, st, q, cat, r, og in rows))
out.append(") as v(t, u, s, st, q, cat, r, og) left join radar.categories c on c.slug = v.cat")
out.append("on conflict (url) do nothing;")
print("\n".join(out))
