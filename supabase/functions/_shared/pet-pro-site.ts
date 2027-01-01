// Turns a business's own web pages into short searchable lines, prices and hours.
// Pure helpers: no Deno APIs, so the app's tests can run them. Nothing here guesses:
// a price is kept only when it sits with the item it belongs to.
import { bookingUrl, isDirectoryUrl } from "./pet-pro-extract.ts";

/** section: the heading the line sits under, such as "Bath & Brush" above "Small dog". */
export type SiteItem = { label: string; section: string | null; price: number | null; page_url: string };
/** d: 0 = Sunday. Times are the business's local time, 24-hour. */
export type SiteHours = { d: number; o: string; c: string }[];
type Node = { tag: string; kids: (Node | string)[]; parent: Node | null };

export const MAX_ITEMS = 220;
export const SITE_BOT = "PawBucksBot";
export const SITE_BOT_UA = `${SITE_BOT}/1.0 (+https://pawbucks.app)`;
// Chains that publish a real page for each store. Other directories and social sites are never read.
const STORE_PAGE_HOSTS = /(^|\.)(petco|petsmart)\.com$/;

/** The address to read, without tracking codes, or null when it is not a public business website. */
export function sitePageUrl(v: unknown): string | null {
  let u: URL; try { u = new URL(String(v ?? "").trim()); } catch { return null; }
  const h = u.hostname.toLowerCase();
  if (!/^https?:$/.test(u.protocol) || u.port || u.username || u.password || !h.includes(".") || h.startsWith("[") || /^[\d.]+$/.test(h)) return null;
  if (/(^|\.)(localhost|local|internal|lan|test|invalid|localdomain)$/.test(h)) return null;
  if (isDirectoryUrl(u.toString()) && !STORE_PAGE_HOSTS.test(h)) return null;
  if (bookingUrl(u.toString().replace(/^http:/, "https:"))) return null;
  for (const k of [...u.searchParams.keys()]) if (/^(utm_|y_source|gclid|fbclid|gad_|ref$)/i.test(k)) u.searchParams.delete(k);
  u.hash = "";
  return u.toString();
}

/** Whether a robots.txt file allows this path. Rules naming our reader win over the general ones. */
export function robotsAllows(txt: string, path: string): boolean {
  const groups: { agents: string[]; rules: { allow: boolean; path: string }[] }[] = []; let cur: typeof groups[number] | null = null;
  for (const raw of txt.slice(0, 200_000).split(/\r?\n/)) {
    const m = raw.replace(/#.*/, "").match(/^\s*([a-z-]+)\s*:\s*(.*?)\s*$/i); if (!m) continue;
    const key = m[1].toLowerCase();
    if (key === "user-agent") { if (!cur || cur.rules.length) groups.push(cur = { agents: [], rules: [] }); cur.agents.push(m[2].toLowerCase()); }
    else if ((key === "allow" || key === "disallow") && cur) cur.rules.push({ allow: key === "allow", path: m[2] });
  }
  const own = groups.filter((g) => g.agents.includes(SITE_BOT.toLowerCase()));
  const rules = (own.length ? own : groups.filter((g) => g.agents.includes("*"))).flatMap((g) => g.rules).filter((r) => r.path);
  let best = { len: -1, allow: true };
  for (const r of rules) {
    const re = new RegExp("^" + r.path.replace(/[.+?^${}()|[\]\\]/g, "\\$&").replace(/\*+/g, ".*").replace(/\\\$$/, "$"));
    if (re.test(path) && (r.path.length > best.len || (r.path.length === best.len && r.allow))) best = { len: r.path.length, allow: r.allow };
  }
  return best.allow;
}

const ENT: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " ", ndash: "–", mdash: "—", rsquo: "’", lsquo: "‘", rdquo: "”", ldquo: "“", hellip: "…", reg: "®", trade: "™", dollar: "$", bull: "•", middot: "·", eacute: "é" };
const decode = (s: string) => s.replace(/&(#x?[0-9a-f]+|[a-z]+);/gi, (m, e: string) => {
  if (e[0] !== "#") return ENT[e.toLowerCase()] ?? m;
  const n = /^#x/i.test(e) ? parseInt(e.slice(2), 16) : Number(e.slice(1));
  return n > 31 && n < 0x10ffff && !(n >= 0xd800 && n <= 0xdfff) ? String.fromCodePoint(n) : " ";
});
const squash = (s: string) => s.replace(/[\u200b-\u200d\ufeff]/g, "").replace(/\s+/g, " ").trim();

const VOID = new Set(["area", "base", "col", "embed", "img", "input", "link", "meta", "source", "track", "wbr"]);
const INLINE = new Set(["a", "abbr", "b", "bdi", "bdt", "cite", "code", "data", "em", "font", "i", "ins", "label", "mark", "s", "small", "span", "strong", "sub", "sup", "time", "u"]);
const SELF_CLOSING = new Set(["li", "p", "td", "th", "tr", "dt", "dd", "option"]);

/** A small forgiving page reader: scripts, styles, option lists and comments are dropped first. */
function parse(html: string): Node {
  const src = html.replace(/<!--[\s\S]*?-->|<![a-z][^>]*>/gi, "").replace(/<(script|style|title|svg|noscript|template|iframe|select|textarea)\b[\s\S]*?<\/\1\s*>/gi, " ").slice(0, 1_500_000);
  const root: Node = { tag: "root", kids: [], parent: null }; let cur = root; let depth = 0;
  const re = /<(\/?)([a-zA-Z][\w:-]*)((?:"[^"]*"|'[^']*'|[^'">])*)>|([^<]+|<)/g; let m: RegExpExecArray | null;
  while ((m = re.exec(src))) {
    // Decoded twice: some sites store "&amp;amp;".
    if (m[4] !== undefined) { cur.kids.push(decode(decode(m[4]))); continue; }
    const tag = m[2].toLowerCase();
    if (m[1]) {
      let n: Node | null = cur; let up = 0; while (n && n.tag !== tag) { n = n.parent; up++; }
      if (n?.parent) { cur = n.parent; depth -= up + 1; }
      continue;
    }
    if (tag === "br" || tag === "hr") { cur.kids.push("\n"); continue; }
    if (VOID.has(tag)) continue;
    if (SELF_CLOSING.has(tag) && cur.tag === tag && cur.parent) { cur = cur.parent; depth--; }
    const node: Node = { tag, kids: [], parent: cur }; cur.kids.push(node);
    if (!m[3].endsWith("/") && depth < 400) { cur = node; depth++; }
  }
  return root;
}
const textOf = (n: Node | string): string => typeof n === "string" ? n : (INLINE.has(n.tag) ? "" : " ") + n.kids.map(textOf).join("") + (INLINE.has(n.tag) ? "" : " ");

const PRICE = /\$\s?(\d{1,3}(?:,\d{3})+|\d{1,5})(\.\d{2})?(?![\d%])/g;
// Money that is not the price of a service or product.
const NOT_A_PRICE = /\b(off|save|saving|discount|coupon|deposit|fee|fees|late|surcharges?|gift ?cards?|donat\w*|shipping|delivery|pick ?up|under|business days?|refine|member|insurance|insured|liability|orders?|spend|minimum|credit|refund|rebate|adoption|cancell?ation|no[- ]show|licen[cs]e|million|raised|tax|reward|win|afterpay|installments?)\b|\bover \$|\/\s?mo\b/i;
// Lines that say a business does not do something, or that are a customer speaking.
const NEGATED = /\b(not|no longer|don['’]t|doesn['’]t|do not|does not|won['’]t|cannot|can['’]t|unable|never|unfortunately|discontinued|sold out)\b|\bno (?!appointment|matter|stress|problem|wait|worries|contract|hidden)/i;
const PERSONAL = /\b(I|I['’](m|ve|d|ll)|[Mm]y|me)\b/;
const NOISE = /cookie|copyright|©|all rights reserved|privacy|terms (of|&|and)|javascript|newsletter|subscribe|skip to|add to cart|log ?in|save for later|\bmsrp\b|now reg\b|sign ?(in|up)|powered by|click here|read more|learn more|@|https?:|\bstars?\b|\breviews?\b|\bhiring\b|\bcareers?\b|\bblog\b/i;
// Labels that only mean something together with their heading.
const GENERIC = /^(service )?(price|cost|rate|total|amount|upgrade|sale|regular|each|daily|nightly|hourly|standard)s?( (price|rate|cost))?$/i;

const prices = (s: string) => [...s.matchAll(PRICE)].map((m) => Number(m[1].replace(/,/g, "") + (m[2] ?? ""))).filter((n) => n >= 3 && n <= 5000);
const withoutPrice = (s: string) => squash(s
  .replace(/(\d(\.\d)? out of 5|★).*$/i, "")
  .replace(/(\$\s?\d[\d,.]*)\s?[-–]\s?\$?\d[\d,.]*/g, "$1")
  .replace(PRICE, " ").replace(/\d+ US dollars|\$/gi, " ")
  .replace(/^choose\s+/i, "").replace(/^(\S.{2,40}?) \1\b/, "$1")
  .replace(/\b(starting|starts?|priced?|from|at|only|just|and up|& up)\b(?=\s*(at|from|[:\-–+./]|$))/gi, " ")
  .replace(/\/\s*(hour|hr|night|day|visit|session|walk|dog|pet|each)\b/gi, " per $1")
  .replace(/\(\s*\)/g, " ").replace(/\s[+\-–—:|/·•*.,]+(?=\s|$)/g, " ")
  .replace(/^[\s+\-–—:|/·•*.,→]+|[\s+\-–—:|/·•*,→]+$/g, ""));
const words = (s: string) => (s.match(/[A-Za-z]{3,}/g) ?? []).length;
const usable = (s: string) => !/^["“]/.test(s) && s.length >= 3 && /[a-z]{3}/i.test(s) && !NEGATED.test(s) && !PERSONAL.test(s) && !NOISE.test(s);
const clip = (s: string, max: number) => s.length <= max ? s : `${s.slice(0, max - 1).replace(/\s+\S*$/, "")}…`;

/** Short lines from one page, each with a price only when the page puts that price with that item. */
export function pageItems(html: string, pageUrl: string): SiteItem[] {
  const out: SiteItem[] = []; const claimed = new Set<Node>(); let section: string | null = null;
  const add = (text: string, price: number | null) => {
    let label = text;
    if (!usable(label) || (price != null && section && NOT_A_PRICE.test(section))) return;
    if (price != null && GENERIC.test(label)) { if (!section) return; label = section; }
    out.push({ label: clip(label, 180), section: price != null && section && section.toLowerCase() !== label.toLowerCase() ? section : null, price, page_url: pageUrl });
  };
  const fromLine = (line: string, block: Node) => {
    const t = squash(line); if (!t) return;
    const found = prices(t);
    if (!found.length) {
      if (t.length <= 90) add(t, null);
      else for (const s of t.split(/(?<=[.!?])\s+(?=[A-Z])/)) if (s.length <= 320) add(squash(s), null);
      return;
    }
    if (NOT_A_PRICE.test(t)) return;
    const own = withoutPrice(t);
    if (words(own) >= 1 && !/^(per|each|starting|from|starts|price|up|and|hour|night|day|visit|session|walk)?( (per|each|hour|night|day|visit|session|walk|dog|pet))*$/i.test(own)) {
      // A long sentence, or part of one, does not say clearly which item the price belongs to.
      if (own.length <= 180) add(own, own.length > 80 || /^(for|or|and|when|with|plus|if|the|then|but|as|is|was|are)\b/.test(own) ? null : Math.min(...found));
      return;
    }
    // A price on its own: take the nearest surrounding block that names exactly one item for it.
    for (let n = block.parent, up = 0; n && up < 4 && n.tag !== "root" && n.tag !== "body"; n = n.parent, up++) {
      const whole = squash(textOf(n)); if (whole.length > 320) return;
      const name = withoutPrice(whole); if (words(name) < 1) continue;
      if (claimed.has(n)) return;
      if ((prices(whole).length === 1 || n.tag === "tr") && !NOT_A_PRICE.test(whole)) { claimed.add(n); add(clip(name, 110), Math.min(...prices(whole))); }
      return;
    }
  };
  const hasBlock = (n: Node): boolean => n.kids.some((k) => typeof k !== "string" && (!INLINE.has(k.tag) || hasBlock(k)));
  const walk = (n: Node) => {
    if (/^h[1-4]$/.test(n.tag)) { const h = squash(textOf(n)); if (h.length >= 3 && h.length <= 70 && !prices(h).length && usable(h)) section = h; }
    let run = ""; const flush = () => { run.split("\n").forEach((l) => fromLine(l, n)); run = ""; };
    for (const k of n.kids) if (typeof k === "string") run += k; else if (INLINE.has(k.tag) && !hasBlock(k)) run += textOf(k); else { flush(); walk(k); }
    flush();
  };
  walk(parse(html));
  return out;
}

/** Same line on several pages is stored once; a priced copy wins, and priced and short lines are kept first. */
export function mergeItems(items: SiteItem[]): SiteItem[] {
  const by = new Map<string, SiteItem>();
  for (const i of items) { const k = `${i.price != null && i.section ? i.section : ""} ${i.label}`.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim(); if (!k) continue; const e = by.get(k); if (!e || (e.price == null && i.price != null)) by.set(k, i); }
  const rank = (i: SiteItem) => (i.price != null ? 0 : i.label.length <= 60 ? 1 : 2);
  return [...by.values()].map((i, n) => ({ i, n })).sort((a, b) => rank(a.i) - rank(b.i) || a.n - b.n).slice(0, MAX_ITEMS).map((x) => x.i);
}

const attrLinks = (html: string) => [...html.matchAll(/\b(?:href|src|data-url)\s*=\s*["']([^"'#\s][^"']*)["']/gi)].map((m) => decode(m[1]));
const PAGE_WORDS: [RegExp, number][] = [[/pric|rates?\b|fees|cost|menu|packages?/, 5], [/service|groom|board|daycare|day-care|train|walk|hik|sitting|spa\b|bath|dental|surger|vaccin/, 3], [/products?|shop|brands?|food|treats|supplies|collections?/, 3], [/hours|location|book|appointment/, 1]];
const SKIP_PAGES = /blog|news|post|cart|checkout|account|login|privacy|terms|career|job|event|gallery|testimonial|review|team|staff|author|tag|wp-|feed|\.(pdf|jpe?g|png|webp|gif|svg|css|js|xml|ico|mp4|woff2?)($|\?)/;

/** All absolute links on a page, and the few on the same site most likely to list services, products and prices. */
export function siteLinks(html: string, pageUrl: string, max = 3): { all: string[]; next: string[] } {
  const base = new URL(pageUrl); const host = base.hostname.replace(/^www\./, ""); const all: string[] = []; const best = new Map<string, number>();
  for (const raw of attrLinks(html)) {
    let u: URL; try { u = new URL(raw, base); } catch { continue; }
    if (all.length < 1500) all.push(u.toString());
    if (!/^https?:$/.test(u.protocol) || u.hostname.replace(/^www\./, "") !== host) continue;
    u.hash = ""; u.search = ""; const path = u.pathname.toLowerCase();
    if (path === "/" || path === base.pathname.toLowerCase() || SKIP_PAGES.test(path)) continue;
    const score = PAGE_WORDS.reduce((s, [re, w]) => s + (re.test(path) ? w : 0), 0) - path.split("/").filter(Boolean).length;
    if (score > 0) { const key = u.toString().replace(/\/$/, ""); if (!best.has(key)) best.set(key, score); }
  }
  return { all, next: [...best].sort((a, b) => b[1] - a[1]).slice(0, max).map(([k]) => k) };
}

const DAYS = ["sunday", "monday", "tuesday", "wednesday", "thursday", "friday", "saturday"];
const dayIndex = (v: unknown) => { const s = String((v as { "@id"?: string })?.["@id"] ?? (v as { name?: string })?.name ?? v ?? "").toLowerCase().split("/").pop()!.replace(/[^a-z]/g, ""); return s.length < 2 ? -1 : DAYS.findIndex((d) => d.startsWith(s) || s.startsWith(d)); };
const clock = (v: unknown) => { const m = String(v ?? "").trim().match(/^(\d{1,2}):(\d{2})(?::\d{2})?\s*(am|pm)?/i); if (!m) return null; let h = Number(m[1]); if (m[3]) h = h % 12 + (/pm/i.test(m[3]) ? 12 : 0); return h <= 24 && Number(m[2]) < 60 ? `${String(h % 24).padStart(2, "0")}:${m[2]}` : null; };

/** Opening hours from the page's own structured data. Blank when the site lists different hours for several locations. */
export function siteHours(html: string, listingAddress?: string | null): SiteHours | null {
  const found: { hours: SiteHours; zip: string }[] = []; const listZip = listingAddress?.match(/\b\d{5}\b(?!.*\b\d{5}\b)/)?.[0] ?? "";
  const visit = (n: unknown, depth = 0): void => {
    if (depth > 8 || !n || typeof n !== "object") return;
    if (Array.isArray(n)) { n.slice(0, 200).forEach((x) => visit(x, depth + 1)); return; }
    const o = n as Record<string, unknown>; const hours: SiteHours = []; let partial = false;
    for (const s of [o.openingHoursSpecification ?? []].flat() as Record<string, unknown>[]) {
      if (!s || typeof s !== "object" || s.validFrom || s.validThrough) continue; const a = clock(s.opens), b = clock(s.closes);
      // Some site builders write "closed" as 00:00 to 00:00.
      if (!a || !b || a === b) continue;
      for (const d of [s.dayOfWeek ?? []].flat()) { const i = dayIndex(d); if (i >= 0) hours.push({ d: i, o: a, c: b }); else partial = true; }
    }
    for (const s of hours.length ? [] : [o.openingHours ?? []].flat()) for (const part of String(s).split(/[,;](?=\s*[A-Z][a-z])/)) {
      const m = part.trim().match(/^([A-Za-z]{2,9})(?:\s*-\s*([A-Za-z]{2,9}))?\s+(\d{1,2}:\d{2}\s*(?:[ap]m)?)\s*-\s*(\d{1,2}:\d{2}\s*(?:[ap]m)?)$/i); if (!m) continue;
      const from = dayIndex(m[1]), to = m[2] ? dayIndex(m[2]) : from, a = clock(m[3]), b = clock(m[4]); if (from < 0 || to < 0 || !a || !b || a === b) continue;
      for (let d = from; ; d = (d + 1) % 7) { hours.push({ d, o: a, c: b }); if (d === to) break; }
    }
    // A week with days that could not be read would show an open business as closed.
    if (!partial && new Set(hours.map((h) => h.d)).size >= 4) {
      const uniq = [...new Map(hours.map((h) => [JSON.stringify(h), h])).values()].sort((a, b) => a.d - b.d || a.o.localeCompare(b.o));
      found.push({ hours: uniq, zip: String((o.address as { postalCode?: string })?.postalCode ?? "").slice(0, 5) });
    }
    for (const [k, v] of Object.entries(o)) if (k !== "openingHoursSpecification" && typeof v === "object") visit(v, depth + 1);
  };
  for (const m of html.matchAll(/<script[^>]*application\/ld\+json[^>]*>([\s\S]*?)<\/script>/gi)) { try { visit(JSON.parse(m[1].trim())); } catch { /* unreadable block */ } }
  const mine = listZip ? found.filter((f) => f.zip === listZip) : [];
  const pick = [...new Map((mine.length ? mine : found).map((f) => [JSON.stringify(f.hours), f.hours])).values()];
  // Hours that belong to a different address are never shown for this one.
  if (pick.length !== 1 || (!mine.length && listZip && found.every((f) => f.zip && f.zip !== listZip))) return null;
  return pick[0].slice(0, 28);
}
/** Readable text length, to spot pages that are blank until scripts run. */
export const readableLength = (html: string) => squash(textOf(parse(html))).length;
