// Pure helpers for Trend Radar ingestion (parsing, normalization, IP checks). No I/O.
import { XMLParser } from "npm:fast-xml-parser@4.5.0";

export function isPrivateIp(ip: string): boolean {
  if (ip.includes(":")) {
    const v = ip.toLowerCase();
    if (v === "::1" || v === "::" || v.startsWith("fc") || v.startsWith("fd") || v.startsWith("fe80")) return true;
    const m = v.match(/::ffff:(\d+\.\d+\.\d+\.\d+)$/);
    return m ? isPrivateIp(m[1]) : false;
  }
  const p = ip.split(".").map(Number);
  if (p.length !== 4 || p.some((n) => isNaN(n))) return true;
  const [a, b] = p;
  return a === 10 || a === 127 || a === 0 || (a === 169 && b === 254) || (a === 172 && b >= 16 && b <= 31) ||
    (a === 192 && b === 168) || (a === 100 && b >= 64 && b <= 127) || a >= 224 || (a === 198 && (b === 18 || b === 19));
}

// ---------------------------------------------------------------------------
// Parsing and normalization
// ---------------------------------------------------------------------------
const parser = new XMLParser({
  ignoreAttributes: false, attributeNamePrefix: "@_", textNodeName: "#text",
  processEntities: true, htmlEntities: true, trimValues: true, parseTagValue: false,
  isArray: (name) => ["item", "entry", "link", "media:content", "media:thumbnail", "category", "enclosure"].includes(name),
});

const ENTITY: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " ", "#39": "'" };
export function decodeEntities(s: string) {
  return s.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (m, e) => {
    if (e[0] === "#") {
      const n = e[1].toLowerCase() === "x" ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
      return n > 0 && n < 0x10ffff ? String.fromCodePoint(n) : "";
    }
    return ENTITY[e.toLowerCase()] ?? m;
  });
}
// Plain text only: drop scripts/styles/tags, decode entities, collapse whitespace, strip control chars.
export function toText(v: unknown): string {
  let s = txt(v);
  s = s.replace(/<(script|style|iframe|noscript)[\s\S]*?<\/\1>/gi, " ").replace(/<[^>]*>/g, " ");
  s = decodeEntities(decodeEntities(s));
  s = s.replace(/<[^>]*>/g, " "); // tags that were entity-encoded
  return s.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, "").replace(/\s+/g, " ").replace(/\s+([.,!?;:])/g, "$1").trim();
}
export function txt(v: unknown): string {
  if (v == null) return "";
  if (typeof v === "string" || typeof v === "number") return String(v);
  if (Array.isArray(v)) return txt(v[0]);
  if (typeof v === "object") return txt((v as Record<string, unknown>)["#text"] ?? "");
  return "";
}
export function safeHttpUrl(v: string | undefined | null, base?: string): string | null {
  if (!v) return null;
  try {
    const u = new URL(decodeEntities(v.trim()), base);
    return u.protocol === "https:" || u.protocol === "http:" ? u.toString() : null;
  } catch { return null; }
}
const TRACKING = /^(utm_|fbclid$|gclid$|mc_cid$|mc_eid$|ref$|ref_src$|cmpid$|ocid$|taid$|smid$|guccounter$|soc_src$|soc_trk$|__twitter_impression$|sr_share$|src$|traffic_source$|ito$)/i;
export function normalizeUrl(raw: string): string {
  try {
    const u = new URL(raw);
    u.hash = "";
    u.hostname = u.hostname.toLowerCase().replace(/^www\.|^m\./, "");
    if (u.hostname === "news.google.com") {
      // Google News article links are opaque ids; the path is the identity.
      return `https://news.google.com${u.pathname}`;
    }
    const keep = [...u.searchParams.entries()].filter(([k]) => !TRACKING.test(k)).sort(([a], [b]) => a.localeCompare(b));
    u.search = keep.length ? "?" + new URLSearchParams(keep).toString() : "";
    let s = `https://${u.hostname}${u.pathname.replace(/\/+$/, "")}${u.search}`;
    s = s.replace(/\/amp$/, "");
    return s.toLowerCase();
  } catch { return raw.trim().toLowerCase(); }
}
export function normalizeTitle(t: string): string {
  return t.toLowerCase().normalize("NFKD").replace(/[\u0300-\u036f]/g, "")
    .replace(/[’'`"“”]/g, "").replace(/[^a-z0-9$%]+/g, " ").trim();
}
export async function sha256(s: string) {
  const d = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(s));
  return [...new Uint8Array(d)].map((b) => b.toString(16).padStart(2, "0")).join("");
}
export function hostOf(u: string | null) {
  try { return u ? new URL(u).hostname.toLowerCase().replace(/^www\./, "") : null; } catch { return null; }
}
export function parseDate(v: unknown): string | null {
  const s = txt(v); if (!s) return null;
  const d = new Date(s);
  return isNaN(d.getTime()) ? null : d.toISOString();
}

export type Item = {
  guid_hash: string; url: string; url_norm: string; title: string; title_norm: string; summary: string;
  image_url: string | null; publisher: string | null; publisher_domain: string | null; author: string | null;
  published_at: string | null; keywords: string[];
};

export function firstImage(it: Record<string, any>, html: string, base: string): string | null {
  const cands: (string | undefined)[] = [];
  for (const m of (it["media:content"] ?? []) as any[]) {
    const type = m?.["@_type"] ?? ""; const medium = m?.["@_medium"] ?? "";
    if (!type || type.startsWith("image") || medium === "image") cands.push(m?.["@_url"]);
    const thumb = m?.["media:thumbnail"]; if (thumb) cands.push((Array.isArray(thumb) ? thumb[0] : thumb)?.["@_url"]);
  }
  for (const m of (it["media:thumbnail"] ?? []) as any[]) cands.push(m?.["@_url"]);
  const grp = it["media:group"];
  if (grp) {
    for (const m of ([] as any[]).concat(grp["media:content"] ?? [])) cands.push(m?.["@_url"]);
    for (const m of ([] as any[]).concat(grp["media:thumbnail"] ?? [])) cands.push(m?.["@_url"]);
  }
  for (const e of (it.enclosure ?? []) as any[]) if ((e?.["@_type"] ?? "").startsWith("image")) cands.push(e?.["@_url"]);
  if (it["itunes:image"]?.["@_href"]) cands.push(it["itunes:image"]["@_href"]);
  const m = html.match(/<img[^>]+src=["']([^"']+)["']/i); if (m) cands.push(m[1]);
  for (const c of cands) {
    const u = safeHttpUrl(c, base);
    if (u && !/feedburner|pixel|tracking|1x1|gravatar|emoji/i.test(u)) return u;
  }
  return null;
}

export function linkOf(it: Record<string, any>): string {
  const l = it.link;
  if (Array.isArray(l)) {
    const alt = l.find((x) => typeof x === "object" && (x["@_rel"] ?? "alternate") === "alternate" && x["@_href"]);
    if (alt) return alt["@_href"];
    const any = l.find((x) => typeof x === "string" || x?.["@_href"] || x?.["#text"]);
    return typeof any === "string" ? any : any?.["@_href"] ?? any?.["#text"] ?? "";
  }
  return typeof l === "string" ? l : l?.["@_href"] ?? "";
}

export async function parseFeed(xml: string, feedUrl: string, feed: { title?: string; source_type?: string; site_url?: string | null },
                         signals: string[], excluded: string[]): Promise<{ kind: string; title: string; items: Item[] }> {
  if (!/<(rss|feed|rdf:RDF)[\s>]/i.test(xml.slice(0, 5000))) throw new Error("Not an RSS or Atom feed");
  const doc = parser.parse(xml);
  let raw: any[] = []; let kind = ""; let ftitle = "";
  if (doc.rss?.channel) { kind = "rss"; raw = doc.rss.channel.item ?? []; ftitle = toText(doc.rss.channel.title); }
  else if (doc.feed) { kind = "atom"; raw = doc.feed.entry ?? []; ftitle = toText(doc.feed.title); }
  else if (doc["rdf:RDF"]) { kind = "rdf"; raw = doc["rdf:RDF"].item ?? []; ftitle = toText(doc["rdf:RDF"].channel?.title); }
  else throw new Error("Unrecognized feed format");

  const isGN = feed.source_type === "google_news" || feedUrl.includes("news.google.com/rss");
  const isTrends = feed.source_type === "google_trends" || feedUrl.includes("trends.google.com");
  const out: Item[] = [];
  for (const it of raw.slice(0, 150)) {
    let title = toText(it.title);
    // Google Trends items all link to the feed itself; give each search term its own Explore link.
    const link = isTrends && title
      ? `https://trends.google.com/trends/explore?geo=US&date=now%207-d&q=${encodeURIComponent(title)}`
      : safeHttpUrl(linkOf(it), feedUrl);
    if (!link || !title) continue;
    const html = txt(it["content:encoded"]) || txt(it.content) || txt(it.description) || txt(it.summary);
    let summary = toText(html);
    let publisher: string | null = null; let pubUrl: string | null = null;
    if (isGN) {
      publisher = toText(it.source) || null;
      pubUrl = safeHttpUrl(it.source?.["@_url"]);
      if (publisher && title.endsWith(` - ${publisher}`)) title = title.slice(0, -(publisher.length + 3)).trim();
      // Google News descriptions repeat the headline and source; keep them only if they add something.
      if (summary.startsWith(title)) summary = summary.slice(title.length).replace(/^\s*[-–]?\s*/, "");
      if (publisher && summary.trim() === publisher) summary = "";
    } else if (isTrends) {
      publisher = "Google Trends";
      const traffic = toText(it["ht:approx_traffic"]);
      const news = ([] as any[]).concat(it["ht:news_item"] ?? []).map((n) => toText(n["ht:news_item_title"])).filter(Boolean);
      summary = [traffic ? `Approx. ${traffic} searches.` : "", news.slice(0, 2).join(" · ")].filter(Boolean).join(" ");
    } else {
      publisher = feed.title?.replace(/^Reddit /, "") || ftitle || null;
      pubUrl = feed.site_url ?? null;
    }
    if (summary.length > 600) summary = summary.slice(0, 597).replace(/\s+\S*$/, "") + "…";
    const hay = `${title} ${summary}`.toLowerCase();
    if (excluded.some((k) => k && hay.includes(k))) continue;
    const keywords = signals.filter((k) => k && new RegExp(`(^|[^a-z0-9])${k.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}([^a-z0-9]|$)`).test(hay)).slice(0, 8);
    const guid = isTrends ? `trend|${title.toLowerCase()}|${(parseDate(it.pubDate) ?? "").slice(0, 10)}` : txt(it.guid) || txt(it.id) || link;
    let image = isTrends ? safeHttpUrl(txt(it["ht:picture"])) : firstImage(it, html, feedUrl);
    if (isTrends) image = image ?? null;
    const author = toText(it["dc:creator"]) || toText(it.author?.name ?? it.author) || null;
    out.push({
      guid_hash: await sha256(`${isGN || isTrends ? "" : feedUrl}|${guid}`),
      url: link, url_norm: normalizeUrl(link), title: title.slice(0, 400), title_norm: normalizeTitle(title),
      summary, image_url: image, publisher: publisher?.slice(0, 120) ?? null,
      publisher_domain: isTrends ? "trends.google.com" : hostOf(pubUrl) ?? (isGN ? null : hostOf(link)),
      author: author?.slice(0, 120) ?? null,
      published_at: parseDate(it.pubDate ?? it.published ?? it.updated ?? it["dc:date"]), keywords,
    });
  }
  return { kind, title: ftitle, items: out };
}

