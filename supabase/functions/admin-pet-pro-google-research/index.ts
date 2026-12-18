import "../_shared/redact-console.ts";
import { createClient } from "npm:@supabase/supabase-js@2";
import { corsHeaders } from "npm:@supabase/supabase-js@2/cors";
import { z } from "npm:zod@3";
import { candidateFromGooglePlace, type GooglePlace } from "../_shared/google-places.ts";

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { ...corsHeaders, "Content-Type": "application/json" } });
const CATEGORIES = ["grooming", "veterinary", "training", "boarding", "daycare", "walking", "pet store", "mobile grooming", "pet sitting"] as const;
const QUERY: Record<(typeof CATEGORIES)[number], string> = {
  grooming: "pet groomer", veterinary: "veterinarian", training: "pet trainer", boarding: "pet boarding", daycare: "dog daycare",
  walking: "dog walker", "pet store": "pet store", "mobile grooming": "mobile pet groomer", "pet sitting": "pet sitter",
};
const MAX_SEARCHES = 12;
const Location = z.string().trim().min(2).max(100);
const Body = z.object({
  locations: z.array(Location).min(1).max(6),
  categories: z.array(z.enum(CATEGORIES)).min(1).max(CATEGORIES.length),
  limit: z.number().int().min(1).max(20).default(10),
});

function gatewayError(status: number, body: string) {
  if (status !== 403) return `Google Places request failed (${status})`;
  let reason = "";
  try {
    const details = JSON.parse(body)?.error?.details;
    if (Array.isArray(details)) reason = details.find((item) => item?.reason)?.reason ?? "";
  } catch { /* The provider status is still useful when its body is not JSON. */ }
  if (reason === "API_KEY_HTTP_REFERRER_BLOCKED") return "Google Maps server key is referrer-restricted. Set its application restrictions to None or IP addresses in Google Cloud Console.";
  if (reason === "API_KEY_SERVICE_BLOCKED") return "Google Maps server key does not allow Places API (New). Add it to the server key's allowed APIs in Google Cloud Console.";
  return "Google Places request was denied (403). Check the server key's restrictions in Google Cloud Console.";
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  try {
    const auth = req.headers.get("Authorization");
    if (!auth?.startsWith("Bearer ")) return json({ error: "Unauthorized" }, 401);
    const url = Deno.env.get("SUPABASE_URL")!;
    const userClient = createClient(url, Deno.env.get("SUPABASE_ANON_KEY")!, { global: { headers: { Authorization: auth } } });
    const { data: userData } = await userClient.auth.getUser(auth.slice(7));
    if (!userData.user) return json({ error: "Unauthorized" }, 401);
    const admin = createClient(url, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
    const { data: roles } = await admin.from("user_roles").select("role").eq("user_id", userData.user.id).in("role", ["admin", "superadmin"]);
    if (!roles?.length) return json({ error: "Not authorized" }, 403);
    const parsed = Body.safeParse(await req.json().catch(() => null));
    if (!parsed.success) return json({ error: parsed.error.flatten().fieldErrors }, 400);
    const locations = [...new Set(parsed.data.locations.map((location) => location.toLowerCase()))];
    const categories = [...new Set(parsed.data.categories)];
    const combos = locations.flatMap((location) => categories.map((category) => ({ location, category })));
    if (combos.length > MAX_SEARCHES) return json({ error: `That is ${combos.length} searches. Run at most ${MAX_SEARCHES} at a time.` }, 400);
    const gatewayKey = Deno.env.get("LOVABLE_API_KEY");
    const connectionKey = Deno.env.get("GOOGLE_MAPS_API_KEY");
    if (!gatewayKey || !connectionKey) return json({ error: "Google Places search is not configured" }, 500);

    const failures: { location: string; category: string; status: number; error: string }[] = [];
    const runOne = async ({ location, category }: { location: string; category: (typeof CATEGORIES)[number] }) => {
      // Deliberately no database cache: Google's Places content may be reviewed but not retained as a directory copy.
      const response = await fetch("https://connector-gateway.lovable.dev/google_maps/places/v1/places:searchText", {
        method: "POST",
        headers: {
          Authorization: `Bearer ${gatewayKey}`,
          "X-Connection-Api-Key": connectionKey,
          "Content-Type": "application/json",
          "X-Goog-FieldMask": "places.id,places.displayName,places.formattedAddress,places.nationalPhoneNumber,places.websiteUri,places.googleMapsUri",
        },
        body: JSON.stringify({ textQuery: `${QUERY[category]} in ${location}`, pageSize: parsed.data.limit, languageCode: "en", regionCode: "US" }),
      });
      const body = await response.text();
      if (!response.ok) {
        console.error(`Google Places search failed [${response.status}]: ${body.slice(0, 500)}`);
        failures.push({ location, category, status: response.status, error: gatewayError(response.status, body) });
        return [];
      }
      const places = JSON.parse(body)?.places;
      type Candidate = NonNullable<ReturnType<typeof candidateFromGooglePlace>>;
      return (Array.isArray(places) ? places as GooglePlace[] : []).map((place) => candidateFromGooglePlace(place, category)).filter((candidate): candidate is Candidate => candidate !== null);
    };

    const all = [];
    for (let i = 0; i < combos.length; i += 3) all.push(...(await Promise.all(combos.slice(i, i + 3).map(runOne))).flat());
    if (failures.length === combos.length) {
      const first = failures[0];
      return json({ error: first.error, status: first.status, failures }, first.status === 402 || first.status === 403 || first.status === 429 ? first.status : 502);
    }
    const seen = new Set<string>();
    const results = all.filter((candidate) => {
      if (seen.has(candidate.source_url)) return false;
      seen.add(candidate.source_url);
      return true;
    });
    return json({ results, cached: false, searches: combos.length, failures });
  } catch (error) {
    console.error("admin-pet-pro-google-research", error);
    return json({ error: "Unable to search Google Places" }, 500);
  }
});
