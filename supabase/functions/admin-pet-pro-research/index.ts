import "../_shared/redact-console.ts";
import { createClient } from "npm:@supabase/supabase-js@2";
import { corsHeaders } from "npm:@supabase/supabase-js@2/cors";
import { z } from "npm:zod@3";
import { candidatesFromSearch } from "../_shared/pet-pro-extract.ts";

const json = (b: unknown, status = 200) => new Response(JSON.stringify(b), { status, headers: { ...corsHeaders, "Content-Type": "application/json" } });
const CATEGORIES = ["grooming", "veterinary", "training", "boarding", "daycare", "walking", "pet store", "mobile grooming", "pet sitting"] as const;
const MAX_SEARCHES = 12; // hard cap per request: keeps search costs bounded
const Location = z.string().trim().min(2).max(100);
const Body = z.object({
  location: Location.optional(), category: z.enum(CATEGORIES).optional(),
  locations: z.array(Location).min(1).max(6).optional(), categories: z.array(z.enum(CATEGORIES)).min(1).max(CATEGORIES.length).optional(),
  limit: z.number().int().min(1).max(20).default(10),
});

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  try {
    const auth = req.headers.get("Authorization"); if (!auth?.startsWith("Bearer ")) return json({ error: "Unauthorized" }, 401);
    const url = Deno.env.get("SUPABASE_URL")!; const userClient = createClient(url, Deno.env.get("SUPABASE_ANON_KEY")!, { global: { headers: { Authorization: auth } } });
    const { data: u } = await userClient.auth.getUser(auth.slice(7)); if (!u.user) return json({ error: "Unauthorized" }, 401);
    const admin = createClient(url, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
    const { data: roles } = await admin.from("user_roles").select("role").eq("user_id", u.user.id).in("role", ["admin", "superadmin"]); if (!roles?.length) return json({ error: "Not authorized" }, 403);
    const parsed = Body.safeParse(await req.json().catch(() => null)); if (!parsed.success) return json({ error: parsed.error.flatten().fieldErrors }, 400);
    const { limit } = parsed.data;
    const locations = [...new Set((parsed.data.locations ?? (parsed.data.location ? [parsed.data.location] : [])).map((l) => l.toLowerCase()))];
    const categories = [...new Set(parsed.data.categories ?? (parsed.data.category ? [parsed.data.category] : []))];
    if (!locations.length || !categories.length) return json({ error: "Choose at least one area and one category." }, 400);
    const combos = locations.flatMap((location) => categories.map((category) => ({ location, category })));
    if (combos.length > MAX_SEARCHES) return json({ error: `That is ${combos.length} searches. Run at most ${MAX_SEARCHES} at a time.` }, 400);
    const apiKey = Deno.env.get("FIRECRAWL_API_KEY"); if (!apiKey) return json({ error: "Public business search is not configured" }, 500);

    let fresh = 0; const failures: { location: string; category: string; status: number }[] = [];
    const runOne = async ({ location, category }: { location: string; category: string }) => {
      const key = `v3|${location}|${category}|${limit}`;
      const { data: cached } = await admin.from("pet_pro_search_cache").select("results,created_at").eq("search_key", key).maybeSingle();
      if (cached && Date.now() - new Date(cached.created_at).getTime() < 7 * 86400000) return cached.results as ReturnType<typeof candidatesFromSearch>;
      const r = await fetch("https://api.firecrawl.dev/v2/search", { method: "POST", headers: { Authorization: `Bearer ${apiKey}`, "Content-Type": "application/json" }, body: JSON.stringify({ query: `${category} for pets in ${location}`, limit, country: "US", lang: "en" }) });
      const text = await r.text();
      if (!r.ok) { console.error(`Search failed [${r.status}]: ${text.slice(0, 500)}`); failures.push({ location, category, status: r.status }); return []; }
      const results = candidatesFromSearch(JSON.parse(text)?.data?.web ?? [], category);
      fresh++; await admin.from("pet_pro_search_cache").upsert({ search_key: key, results, created_at: new Date().toISOString() });
      return results;
    };
    const all: ReturnType<typeof candidatesFromSearch> = [];
    for (let i = 0; i < combos.length; i += 3) all.push(...(await Promise.all(combos.slice(i, i + 3).map(runOne))).flat());
    if (failures.length === combos.length) return json({ error: "Public search failed", status: failures[0].status }, failures[0].status === 402 || failures[0].status === 429 ? failures[0].status : 502);
    const seen = new Set<string>(); const results = all.filter((r) => { const k = (r.website_url || r.source_url).replace(/^https?:\/\/(www\.)?/, ""); if (seen.has(k)) return false; seen.add(k); return true; });
    return json({ results, cached: fresh === 0, searches: combos.length, fresh, failures });
  } catch (e) { console.error("admin-pet-pro-research", e); return json({ error: "Unable to search public listings" }, 500); }
});
