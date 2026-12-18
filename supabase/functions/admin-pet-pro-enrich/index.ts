import "../_shared/redact-console.ts";
import { createClient } from "npm:@supabase/supabase-js@2";
import { corsHeaders } from "npm:@supabase/supabase-js@2/cors";
import { z } from "npm:zod@3";
import { extractContactLinks, isDirectoryUrl } from "../_shared/pet-pro-extract.ts";

// Looks up contact, social and booking details on a business's own website.
// Admin-only, at most 10 pages per request, and each page is cached for 30 days.
const json = (b: unknown, status = 200) => new Response(JSON.stringify(b), { status, headers: { ...corsHeaders, "Content-Type": "application/json" } });
const Body = z.object({ urls: z.array(z.string().trim().url().max(500)).min(1).max(10) });
const CACHE_MS = 30 * 86400000;
const text = (v: unknown, max: number) => String(v ?? "").replace(/\s+/g, " ").trim().slice(0, max);
type Details = { url: string; error?: string; business_name?: string; address?: string; phone?: string; email?: string; instagram_url?: string; facebook_url?: string; tiktok_url?: string; booking_url?: string; latitude?: number; longitude?: number };

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  try {
    const auth = req.headers.get("Authorization"); if (!auth?.startsWith("Bearer ")) return json({ error: "Unauthorized" }, 401);
    const url = Deno.env.get("SUPABASE_URL")!; const userClient = createClient(url, Deno.env.get("SUPABASE_ANON_KEY")!, { global: { headers: { Authorization: auth } } });
    const { data: u } = await userClient.auth.getUser(auth.slice(7)); if (!u.user) return json({ error: "Unauthorized" }, 401);
    const admin = createClient(url, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
    const { data: roles } = await admin.from("user_roles").select("role").eq("user_id", u.user.id).in("role", ["admin", "superadmin"]); if (!roles?.length) return json({ error: "Not authorized" }, 403);
    const parsed = Body.safeParse(await req.json().catch(() => null)); if (!parsed.success) return json({ error: parsed.error.flatten().fieldErrors }, 400);
    const apiKey = Deno.env.get("FIRECRAWL_API_KEY"); if (!apiKey) return json({ error: "Website lookup is not configured" }, 500);
    const mapbox = Deno.env.get("MAPBOX_PUBLIC_TOKEN");
    let outOfCredits = 0;

    const lookup = async (pageUrl: string): Promise<Details> => {
      const parsedUrl = new URL(pageUrl);
      if (!/^https?:$/.test(parsedUrl.protocol) || !parsedUrl.hostname.includes(".") || isDirectoryUrl(pageUrl)) return { url: pageUrl, error: "Not a business website" };
      const key = `enrich|${parsedUrl.hostname.toLowerCase()}${parsedUrl.pathname}`.slice(0, 400);
      const { data: cached } = await admin.from("pet_pro_search_cache").select("results,created_at").eq("search_key", key).maybeSingle();
      if (cached && Date.now() - new Date(cached.created_at).getTime() < CACHE_MS) return { ...(cached.results as Details), url: pageUrl };
      const r = await fetch("https://api.firecrawl.dev/v2/scrape", {
        method: "POST", headers: { Authorization: `Bearer ${apiKey}`, "Content-Type": "application/json" },
        body: JSON.stringify({
          url: pageUrl, onlyMainContent: false,
          formats: ["links", { type: "json", prompt: "Extract only details that are written on the page. Leave a field empty when it is not shown.", schema: { type: "object", properties: { business_name: { type: "string" }, street_address: { type: "string" }, phone: { type: "string" }, email: { type: "string" } } } }],
        }),
      });
      const body = await r.text();
      if (!r.ok) { console.error(`Website lookup failed [${r.status}]: ${body.slice(0, 300)}`); if (r.status === 402 || r.status === 429) outOfCredits = r.status; return { url: pageUrl, error: `Could not read this website (${r.status})` }; }
      const data = JSON.parse(body)?.data ?? {};
      const found = extractContactLinks(Array.isArray(data.links) ? data.links : []);
      const businessName = text(data.json?.business_name, 200); const address = text(data.json?.street_address, 300); const phone = text(data.json?.phone, 40); const email = text(data.json?.email, 200).toLowerCase();
      const out: Details = { url: pageUrl, ...found };
      if (businessName.length >= 2) out.business_name = businessName;
      // An address needs a street number; a phone needs ten digits. Anything else is left blank for the reviewer.
      if (/\d/.test(address) && address.length >= 8) out.address = address;
      if (!out.phone && phone.replace(/\D/g, "").length >= 10) out.phone = phone;
      if (!out.email && /^[^\s@]+@[^\s@]+\.[a-z]{2,}$/.test(email)) out.email = email;
      if (out.address && mapbox) {
        try {
          const g = await fetch(`https://api.mapbox.com/geocoding/v5/mapbox.places/${encodeURIComponent(out.address)}.json?access_token=${mapbox}&limit=1&country=US`);
          const f = g.ok ? (await g.json())?.features?.[0] : null;
          // Only street-level matches: a city-level guess would put the pin in the wrong place.
          if (f && Array.isArray(f.center) && (f.place_type ?? []).includes("address")) { out.longitude = f.center[0]; out.latitude = f.center[1]; }
        } catch (e) { console.error("Geocoding failed", e); }
      }
      await admin.from("pet_pro_search_cache").upsert({ search_key: key, results: out, created_at: new Date().toISOString() });
      return out;
    };

    const urls = [...new Set(parsed.data.urls)]; const results: Details[] = [];
    for (let i = 0; i < urls.length; i += 3) results.push(...await Promise.all(urls.slice(i, i + 3).map((p) => lookup(p).catch((e) => { console.error("lookup", e); return { url: p, error: "Could not read this website" } as Details; }))));
    if (outOfCredits && results.every((r) => r.error)) return json({ error: outOfCredits === 402 ? "Website lookups are out of credits." : "Too many lookups right now. Try again in a minute.", status: outOfCredits }, outOfCredits);
    return json({ results });
  } catch (e) { console.error("admin-pet-pro-enrich", e); return json({ error: "Unable to look up website details" }, 500); }
});
