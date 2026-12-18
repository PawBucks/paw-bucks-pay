// Pure helpers for public Pet Pro research: no Deno APIs, so the app's tests can run them.

/** Directories, marketplaces and social sites: their pages describe many businesses, not one. */
const DIRECTORY_HOSTS = [
  "yelp.com", "facebook.com", "instagram.com", "tiktok.com", "nextdoor.com", "thumbtack.com", "rover.com", "wagwalking.com",
  "angi.com", "bbb.org", "mapquest.com", "yellowpages.com", "google.com", "tripadvisor.com", "reddit.com", "groupon.com",
  "petfinder.com", "linkedin.com", "youtube.com", "pinterest.com", "x.com", "twitter.com", "expertise.com", "threebestrated.com",
  "care.com", "bringfido.com", "chamberofcommerce.com", "manta.com", "foursquare.com", "wikipedia.org", "indeed.com", "glassdoor.com",
  "petco.com", "petsmart.com", "chewy.com", "amazon.com", "timeout.com", "latimes.com", "vetstreet.com", "birdeye.com",
];
const BOOKING_HOSTS = [
  "moego.pet", "gingrapp.com", "square.site", "squareup.com", "vagaro.com", "booksy.com", "acuityscheduling.com", "as.me", "calendly.com",
  "petexec.net", "timetopet.com", "schedulicity.com", "setmore.com", "mindbodyonline.com", "propetware.com", "petlinx.com", "daysmartpet.com",
  "123pet.com", "paworks.app", "precisepetcare.com", "vetstoria.com", "petdesk.com",
];
const INSTAGRAM_RESERVED = new Set(["p", "reel", "reels", "explore", "accounts", "stories", "tv", "share", "direct"]);
const FACEBOOK_RESERVED = new Set(["sharer", "sharer.php", "share", "share.php", "tr", "dialog", "plugins", "login", "login.php", "help", "policies", "privacy", "hashtag", "watch", "events", "groups", "l.php", "v2.0"]);

const parse = (v: unknown): URL | null => { try { const u = new URL(String(v ?? "").trim()); return u.protocol === "https:" || u.protocol === "http:" ? u : null; } catch { return null; } };
const bare = (host: string) => host.toLowerCase().replace(/^(www|m|mobile|l|business)\./, "");
const onHost = (host: string, list: string[]) => { const h = bare(host); return list.some((d) => h === d || h.endsWith(`.${d}`)); };

export const isDirectoryUrl = (v: unknown) => { const u = parse(v); return !u || onHost(u.hostname, DIRECTORY_HOSTS); };

export const instagramUrl = (v: unknown) => { const u = parse(v); if (!u || bare(u.hostname) !== "instagram.com") return undefined; const h = u.pathname.split("/").filter(Boolean)[0]; return h && /^[A-Za-z0-9._]{1,30}$/.test(h) && !INSTAGRAM_RESERVED.has(h.toLowerCase()) ? `https://www.instagram.com/${h}` : undefined; };
export const tiktokUrl = (v: unknown) => { const u = parse(v); if (!u || bare(u.hostname) !== "tiktok.com") return undefined; const h = u.pathname.split("/").filter(Boolean)[0]; return h && /^@[A-Za-z0-9._]{2,24}$/.test(h) ? `https://www.tiktok.com/${h}` : undefined; };
export const facebookUrl = (v: unknown) => {
  const u = parse(v); if (!u || bare(u.hostname) !== "facebook.com") return undefined;
  const parts = u.pathname.split("/").filter(Boolean); const first = parts[0];
  if (!first) return undefined;
  if (first === "profile.php") { const id = u.searchParams.get("id"); return id && /^\d{5,20}$/.test(id) ? `https://www.facebook.com/profile.php?id=${id}` : undefined; }
  if (FACEBOOK_RESERVED.has(first.toLowerCase())) return undefined;
  if (first === "people" || first === "p" || first === "pages") return parts.length >= 2 && parts.every((p) => /^[A-Za-z0-9._%-]{1,120}$/.test(p)) ? `https://www.facebook.com/${parts.slice(0, 3).join("/")}` : undefined;
  return /^[A-Za-z0-9._-]{2,80}$/.test(first) ? `https://www.facebook.com/${first}` : undefined;
};
export const bookingUrl = (v: unknown) => { const u = parse(v); if (!u || u.protocol !== "https:" || !onHost(u.hostname, BOOKING_HOSTS)) return undefined; u.hash = ""; const s = u.toString(); return s.length <= 500 ? s : undefined; };
export const phoneFromTel = (v: unknown) => { const s = String(v ?? ""); if (!/^tel:/i.test(s)) return undefined; let d = s.replace(/\D/g, ""); if (d.length === 11 && d.startsWith("1")) d = d.slice(1); return d.length === 10 ? `(${d.slice(0, 3)}) ${d.slice(3, 6)}-${d.slice(6)}` : undefined; };
export const emailFromMailto = (v: unknown) => { const s = String(v ?? ""); if (!/^mailto:/i.test(s)) return undefined; const e = decodeURIComponent(s.slice(7).split("?")[0]).trim().toLowerCase(); return /^[^\s@]{1,64}@[^\s@]{1,180}\.[a-z]{2,}$/.test(e) ? e : undefined; };

export type ContactLinks = { instagram_url?: string; facebook_url?: string; tiktok_url?: string; booking_url?: string; phone?: string; email?: string };

/** Picks the first link of each kind from the links found on a business's own page. */
export function extractContactLinks(links: unknown[]): ContactLinks {
  const out: ContactLinks = {};
  for (const l of links) {
    out.instagram_url ??= instagramUrl(l); out.facebook_url ??= facebookUrl(l); out.tiktok_url ??= tiktokUrl(l);
    out.booking_url ??= bookingUrl(l); out.phone ??= phoneFromTel(l); out.email ??= emailFromMailto(l);
  }
  return out;
}

/** One candidate per business website; search results on directory sites are dropped. */
export function candidatesFromSearch(web: unknown[], category: string) {
  const seen = new Set<string>(); const out: { business_name: string; category: string; source_url: string; website_url: string; description: string }[] = [];
  for (const x of web as { url?: unknown; title?: unknown; description?: unknown }[]) {
    const u = parse(x?.url); if (!u || isDirectoryUrl(u.toString())) continue;
    const host = bare(u.hostname); if (seen.has(host)) continue;
    const business_name = String(x.title ?? "").split(/\s[|\-–—:]\s|\|/)[0].trim().slice(0, 200); if (business_name.length < 2) continue;
    // A deep page is often one entry on a listing site, so its home page is not the business's website: leave that for the reviewer.
    const ownSite = u.pathname.split("/").filter(Boolean).length <= 1 && !/^(app|go|book|booking|listings?|directory)\./.test(u.hostname.toLowerCase());
    seen.add(host); out.push({ business_name, category, source_url: u.toString(), website_url: ownSite ? `${u.protocol}//${u.hostname}/` : "", description: String(x.description ?? "").slice(0, 300) });
  }
  return out;
}
