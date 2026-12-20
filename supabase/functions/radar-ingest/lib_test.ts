// deno test supabase/functions/radar-ingest/lib_test.ts
import { assertEquals, assert } from "jsr:@std/assert@1";
import { isPrivateIp, normalizeTitle, normalizeUrl, parseFeed } from "./lib.ts";

const GN = `<?xml version="1.0" encoding="UTF-8"?><rss version="2.0" xmlns:media="http://search.yahoo.com/mrss/"><channel><title>"viral toy" - Google News</title>
<item><title>Tin Can phone sells out again - The Verge</title><link>https://news.google.com/rss/articles/CBMiAAA?oc=5</link>
<guid isPermaLink="false">CBMiAAA</guid><pubDate>Fri, 19 Dec 2026 15:00:00 GMT</pubDate>
<description>&lt;a href="https://news.google.com/rss/articles/CBMiAAA?oc=5" target="_blank"&gt;Tin Can phone sells out again&lt;/a&gt;&amp;nbsp;&amp;nbsp;&lt;font color="#6f6f6f"&gt;The Verge&lt;/font&gt;</description>
<source url="https://www.theverge.com">The Verge</source></item></channel></rss>`;

const RSS = `<?xml version="1.0"?><rss version="2.0" xmlns:content="http://purl.org/rss/1.0/modules/content/" xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:media="http://search.yahoo.com/mrss/"><channel><title>Electrek</title>
<item><title><![CDATA[Rivian R2 first deliveries &amp; new accessories]]></title><link>https://electrek.co/2026/12/19/rivian-r2/?utm_source=rss&amp;utm_medium=rss</link>
<dc:creator>Jane Doe</dc:creator><pubDate>Fri, 19 Dec 2026 14:00:00 +0000</pubDate><guid>https://electrek.co/?p=1</guid>
<description><![CDATA[<p>Rivian started <b>first deliveries</b>.</p><script>alert(1)</script><img src="https://cdn.e.co/a.jpg" onerror="x()">]]></description>
<media:content url="https://cdn.e.co/hero.jpg" medium="image"/></item>
<item><title>Obituary: someone</title><link>https://electrek.co/x</link></item>
<item><title>No link</title></item></channel></rss>`;

const ATOM = `<?xml version="1.0" encoding="UTF-8"?><feed xmlns="http://www.w3.org/2005/Atom" xmlns:media="http://search.yahoo.com/mrss/"><title>newest submissions : 3Dprinting</title>
<entry><author><name>/u/maker</name></author><id>t3_abc</id><link href="https://www.reddit.com/r/3Dprinting/comments/abc/x/"/>
<updated>2026-12-19T12:00:00+00:00</updated><title>I printed a wall mount for my kid's Tin Can phone</title>
<content type="html">&lt;table&gt;&lt;tr&gt;&lt;td&gt;&lt;img src="https://preview.redd.it/abc.jpg?width=640" alt="x"/&gt;&lt;/td&gt;&lt;/tr&gt;&lt;/table&gt;</content>
<media:thumbnail url="https://b.thumbs.redditmedia.com/t.jpg"/></entry></feed>`;

Deno.test("google news: strips publisher suffix, keeps source", async () => {
  const p = await parseFeed(GN, "https://news.google.com/rss/search?q=x", { source_type: "google_news" }, ["sold out", "sells out"], []);
  assertEquals(p.items.length, 1);
  const i = p.items[0];
  assertEquals(i.title, "Tin Can phone sells out again");
  assertEquals(i.publisher, "The Verge");
  assertEquals(i.publisher_domain, "theverge.com");
  assertEquals(i.url_norm, "https://news.google.com/rss/articles/CBMiAAA");
  assertEquals(i.summary, "");
  assertEquals(i.keywords, ["sells out"]);
  assertEquals(i.published_at, "2026-12-19T15:00:00.000Z");
});

Deno.test("rss: sanitizes html, picks media image, excludes keywords, skips linkless", async () => {
  const p = await parseFeed(RSS, "https://electrek.co/feed/", { title: "Electrek", source_type: "rss", site_url: "https://electrek.co" },
    ["first deliveries", "accessories"], ["obituary"]);
  assertEquals(p.kind, "rss");
  assertEquals(p.items.length, 1);
  const i = p.items[0];
  assertEquals(i.title, "Rivian R2 first deliveries & new accessories");
  assertEquals(i.summary, "Rivian started first deliveries.");
  assert(!i.summary.includes("alert"));
  assertEquals(i.image_url, "https://cdn.e.co/hero.jpg");
  assertEquals(i.url_norm, "https://electrek.co/2026/12/19/rivian-r2");
  assertEquals(i.author, "Jane Doe");
  assertEquals(i.publisher_domain, "electrek.co");
  assertEquals(i.keywords.sort(), ["accessories", "first deliveries"]);
});

Deno.test("atom (reddit): link href, thumbnail, date", async () => {
  const p = await parseFeed(ATOM, "https://www.reddit.com/r/3Dprinting/.rss", { title: "Reddit r/3Dprinting", source_type: "reddit" }, ["mount"], []);
  assertEquals(p.kind, "atom");
  const i = p.items[0];
  assertEquals(i.url, "https://www.reddit.com/r/3Dprinting/comments/abc/x/");
  assertEquals(i.image_url, "https://b.thumbs.redditmedia.com/t.jpg");
  assertEquals(i.publisher, "r/3Dprinting");
  assertEquals(i.keywords, ["mount"]);
  assertEquals(i.author, "/u/maker");
});

Deno.test("rejects non-feeds", async () => {
  let err = "";
  try { await parseFeed("<html><body>hi</body></html>", "https://x.com", {}, [], []); } catch (e) { err = (e as Error).message; }
  assertEquals(err, "Not an RSS or Atom feed");
});

Deno.test("normalization", () => {
  assertEquals(normalizeUrl("https://WWW.Example.com/a/b/?utm_source=x&id=2&fbclid=1#top"), "https://example.com/a/b?id=2");
  assertEquals(normalizeTitle("Tin Can’s “Phone” — SOLD OUT!"), "tin cans phone sold out");
});

Deno.test("private IPs (SSRF guard)", () => {
  for (const ip of ["10.0.0.1", "127.0.0.1", "169.254.169.254", "192.168.1.1", "172.16.0.1", "100.64.0.1", "::1", "fd00::1", "::ffff:10.0.0.1", "0.0.0.0"]) assert(isPrivateIp(ip), ip);
  for (const ip of ["8.8.8.8", "151.101.1.1", "2606:4700::1"]) assert(!isPrivateIp(ip), ip);
});

Deno.test("google trends: one explore link per term", async () => {
  const x = `<?xml version="1.0"?><rss version="2.0" xmlns:ht="https://trends.google.com/trending/rss"><channel><title>Daily Search Trends</title>
<item><title>tin can phone</title><ht:approx_traffic>2000+</ht:approx_traffic><link>https://trends.google.com/trending/rss?geo=US</link>
<pubDate>Fri, 19 Dec 2026 10:00:00 -0800</pubDate><ht:picture>https://t0.gstatic.com/images?q=x</ht:picture>
<ht:news_item><ht:news_item_title>Tin Can phone sells out</ht:news_item_title></ht:news_item></item>
<item><title>yoto mini</title><link>https://trends.google.com/trending/rss?geo=US</link><pubDate>Fri, 19 Dec 2026 10:00:00 -0800</pubDate></item></channel></rss>`;
  const p = await parseFeed(x, "https://trends.google.com/trending/rss?geo=US", { source_type: "google_trends" }, [], []);
  assertEquals(p.items.length, 2);
  assert(p.items[0].url_norm !== p.items[1].url_norm);
  assert(p.items[0].guid_hash !== p.items[1].guid_hash);
  assertEquals(p.items[0].summary, "Approx. 2000+ searches. Tin Can phone sells out");
  assertEquals(p.items[0].image_url, "https://t0.gstatic.com/images?q=x");
});
