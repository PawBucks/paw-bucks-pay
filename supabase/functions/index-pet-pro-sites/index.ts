// Reads public Pet Pro listings' own websites in the background: what they offer, listed prices,
// opening hours and booking links. Internal only. Pages are fetched directly and robots.txt is
// followed; Firecrawl is used only for a page that is blank without scripts, within a monthly cap.
import "../_shared/redact-console.ts";
import { createClient } from "npm:@supabase/supabase-js@2";
import { corsHeaders } from "npm:@supabase/supabase-js@2/cors";
import { z } from "npm:zod@3";
import { checkInternalSecret } from "../_shared/internal-auth.ts";
import { extractContactLinks } from "../_shared/pet-pro-extract.ts";
import { mergeItems, pageItems, readableLength, robotsAllows, SITE_BOT_UA, siteHours, siteLinks, sitePageUrl } from "../_shared/pet-pro-site.ts";

const json = (b: unknown, status = 200) => new Response(JSON.stringify(b), { status, headers: { ...corsHeaders, "Content-Type": "application/json" } });
const Body = z.object({ background: z.boolean().default(false), limit: z.number().int().min(1).max(5).default(4) });
const MAX_BYTES = 4_000_000;
const RENDERS_PER_30_DAYS = 150;
const FIRECRAWL_RESERVE = 1000; // credits left for the admin's own business searches

declare const EdgeRuntime: { waitUntil(p: Promise<unknown>): void } | undefined;
// deno-lint-ignore no-explicit-any
type Db = any;
type Page = { html: string; url: string };
type Job = { listing_id: string; website_url: string; address: string | null; needs_booking: boolean };
class Refused extends Error {}

/** One page, following redirects only to other public websites. */
async function fetchText(start: string, accept: string): Promise<{ status: number; body: string; url: string; type: string }> {
  let url = start;
  for (let hop = 0; hop < 6; hop++) {
    const r = await fetch(url, { redirect: "manual", headers: { "User-Agent": SITE_BOT_UA, Accept: accept }, signal: AbortSignal.timeout(20_000) });
    if (r.status >= 300 && r.status < 400 && r.headers.get("location")) {
      await r.body?.cancel(); const next = sitePageUrl(new URL(r.headers.get("location")!, url).toString()); if (!next) throw new Refused("redirect"); url = next; continue;
    }
    const chunks: Uint8Array[] = []; let size = 0;
    if (r.body) for await (const c of r.body) { chunks.push(c); size += c.length; if (size > MAX_BYTES) break; }
    const all = new Uint8Array(size); let at = 0; for (const c of chunks) { all.set(c, at); at += c.length; }
    return { status: r.status, body: new TextDecoder().decode(all), url, type: r.headers.get("content-type") ?? "" };
  }
  throw new Error("Too many redirects");
}

async function readSite(db: Db, job: Job) {
  const result = { status: "failed", pages: 0, rendered: false, hours: null as unknown, items: [] as unknown[], booking: null as string | null };
  const start = sitePageUrl(job.website_url); if (!start) return { ...result, status: "not_a_site" };
  const robots = new Map<string, string>();
  const allowed = async (u: string) => {
    const { origin, pathname, search } = new URL(u);
    if (!robots.has(origin)) { const r = await fetchText(`${origin}/robots.txt`, "text/plain").catch(() => null); robots.set(origin, r?.status === 200 && !/^\s*</.test(r.body) ? r.body : ""); }
    return robotsAllows(robots.get(origin)!, pathname + search);
  };
  const get = async (u: string): Promise<Page> => {
    if (!await allowed(u)) throw new Refused("robots");
    const r = await fetchText(u, "text/html");
    if ([401, 403, 429, 451].includes(r.status)) throw new Refused(String(r.status));
    if (r.status !== 200 || !/html/i.test(r.type)) throw new Error(`Status ${r.status}`);
    // A redirect can land on a page the site asks readers to leave alone.
    if (r.url !== u && !await allowed(r.url)) throw new Refused("robots");
    return { html: r.body, url: r.url };
  };
  let first: Page;
  try { first = await get(start); } catch (e) {
    if (e instanceof Refused) return { ...result, status: e.message === "redirect" ? "not_a_site" : "blocked" };
    console.warn("Website not read", job.listing_id, e instanceof Error ? e.message : "unknown"); return result;
  }
  if (readableLength(first.html) < 200) { const html = await render(db, first.url); if (html) { first = { ...first, html }; result.rendered = true; } }
  const links = siteLinks(first.html, first.url); const pages = [first];
  for (const u of links.next) { const p = await get(u).catch(() => null); if (p) { pages.push(p); links.all.push(...siteLinks(p.html, p.url).all); } }
  const items = mergeItems(pages.flatMap((p) => pageItems(p.html, p.url)));
  return { status: items.length ? "read" : "empty", pages: pages.length, rendered: result.rendered, items,
    hours: pages.map((p) => siteHours(p.html, job.address)).find(Boolean) ?? null, booking: extractContactLinks(links.all).booking_url ?? null };
}

async function render(db: Db, url: string): Promise<string | null> {
  const key = Deno.env.get("FIRECRAWL_API_KEY"); if (!key) return null;
  const { count, error } = await db.from("pet_pro_sites").select("listing_id", { count: "exact", head: true }).gte("rendered_at", new Date(Date.now() - 30 * 86400000).toISOString());
  if (error || (count ?? 0) >= RENDERS_PER_30_DAYS) return null;
  try {
    const headers = { Authorization: `Bearer ${key}`, "Content-Type": "application/json" };
    const left = await fetch("https://api.firecrawl.dev/v2/team/credit-usage", { headers }); const usage = left.ok ? await left.json() : null;
    if (!(Number(usage?.data?.remainingCredits) > FIRECRAWL_RESERVE)) return null;
    const r = await fetch("https://api.firecrawl.dev/v2/scrape", { method: "POST", headers, body: JSON.stringify({ url, formats: ["rawHtml"], onlyMainContent: false }) });
    if (!r.ok) { console.error(`Page render failed [${r.status}]: ${(await r.text()).slice(0, 200)}`); return null; }
    return String((await r.json())?.data?.rawHtml ?? "") || null;
  } catch (e) { console.error("Page render failed", e); return null; }
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  const denied = await checkInternalSecret(req, corsHeaders); if (denied) return denied;
  const parsed = Body.safeParse(await req.json().catch(() => ({}))); if (!parsed.success) return json({ error: parsed.error.flatten().fieldErrors }, 400);
  const db: Db = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, { auth: { persistSession: false } });
  const run = async () => {
    const { data: jobs, error } = await db.rpc("claim_pet_pro_sites", { _limit: parsed.data.limit }); if (error) throw error;
    return await Promise.all(((jobs ?? []) as Job[]).map(async (job) => {
      const r = await readSite(db, job).catch((e) => { console.error("Website read failed", job.listing_id, e); return { status: "failed", pages: 0, rendered: false, hours: null, items: [], booking: null }; });
      const saved = await db.rpc("save_pet_pro_site", { _listing_id: job.listing_id, _website_url: job.website_url, _status: r.status, _pages: r.pages, _rendered: r.rendered, _hours: r.hours, _items: r.items, _booking_url: job.needs_booking ? r.booking : null });
      if (saved.error) console.error("Website save failed", job.listing_id, saved.error.message);
      return { id: job.listing_id, status: saved.error ? "save_failed" : r.status, items: r.items.length, rendered: r.rendered };
    }));
  };
  try {
    if (parsed.data.background && typeof EdgeRuntime !== "undefined") { EdgeRuntime.waitUntil(run().catch((e) => console.error("index-pet-pro-sites", e))); return json({ started: true }, 202); }
    return json({ results: await run() });
  } catch (e) { console.error("index-pet-pro-sites", e); return json({ error: "Unable to read websites" }, 500); }
});
