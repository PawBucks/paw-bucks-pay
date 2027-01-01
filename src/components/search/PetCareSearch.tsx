import { useEffect, useState } from "react";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { Search, MapPin, Package, Scissors, Store, Trees, Loader2, Navigation, Phone } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { formatDistance } from "@/lib/geo";
import { useDebounce } from "@/hooks/useDebounce";
import { useUserLocation } from "@/hooks/useUserLocation";
import { detectGuidedIntent } from "@/lib/searchQualifiers";
import { GuidedCareSearch } from "./GuidedCareSearch";
import { ProLinks } from "@/components/pros/ProLinks";
import { SearchFilters } from "./SearchFilters";
import { effectiveSort, openingLabel, openNowLabel, parseRadius, parseSort, websiteLine } from "@/lib/careSearch";
import { GetQuotes } from "@/components/quotes/GetQuotes";
import { quoteCandidates } from "@/lib/careQuotes";

type Results = { services: any[]; products: any[]; providers: any[]; places: any[] };
type Suggestion = { kind: "recent" | "book_again" | "service" | "event"; label: string; query?: string; merchant_id?: string };

const miles = (d?: number | null) => formatDistance(d ?? undefined) || null;
const usd = (n?: number | null) => (n == null ? null : `$${Number(n).toFixed(2)}`);
const dirs = (q: string) => `https://www.google.com/maps/dir/?api=1&destination=${encodeURIComponent(q)}`;

export function PetCareSearch({ bookingPetId, bookingIntent, initialQuery }: { bookingPetId?: string | null; bookingIntent?: string | null; initialQuery?: string | null }) {
  const [text, setText] = useState((initialQuery ?? "").slice(0, 100));
  // The desktop search bar can change the query while Discover stays mounted.
  useEffect(() => { setText((initialQuery ?? "").slice(0, 100)); }, [initialQuery]);
  const q = useDebounce(text.trim(), 300);
  const { userLocation: loc, locationLoading, requestLocation } = useUserLocation();
  const lat = loc?.latitude ?? null;
  const lng = loc?.longitude ?? null;
  const [params, setParams] = useSearchParams();
  const sort = effectiveSort(parseSort(params.get("sort")), !!loc);
  const radius = loc ? parseRadius(params.get("within")) : null;
  const setParam = (key: string, value: string | null) => setParams((prev) => {
    const next = new URLSearchParams(prev);
    if (value) next.set(key, value); else next.delete(key);
    return next;
  }, { replace: true });

  const { data, isFetching, isError } = useQuery({
    queryKey: ["pet-care-search", q, lat, lng, sort, radius],
    enabled: q.length >= 2,
    staleTime: 60_000,
    queryFn: async () => {
      const { data, error } = await supabase.rpc("search_pet_care_network" as any, {
        p_query: q, p_user_lat: lat, p_user_lng: lng, p_limit: 8, p_sort: sort, p_radius_miles: radius,
      } as any);
      if (error) throw error;
      return data as unknown as Results;
    },
  });

  const navigate = useNavigate();
  const { data: suggestions } = useQuery({
    queryKey: ["pet-care-suggestions"],
    staleTime: 5 * 60_000,
    queryFn: async () => {
      const { data, error } = await supabase.rpc("get_pet_care_suggestions" as any);
      if (error) throw error;
      return (data as unknown as Suggestion[]) ?? [];
    },
  });

  // Remember searches so suggestions learn from each pet owner (fire-and-forget)
  useEffect(() => {
    if (!data || q.length < 2) return;
    const n = data.services.length + data.products.length + data.providers.length + data.places.length;
    supabase.rpc("log_pet_care_search" as any, { p_query: q, p_result_count: n } as any).then(() => {}, () => {});
  }, [data, q]);

  const bookingQs = (() => {
    const p = new URLSearchParams();
    if (bookingPetId) p.set("petId", bookingPetId);
    if (bookingIntent) p.set("intent", bookingIntent);
    const s = p.toString();
    return s ? `?${s}` : "";
  })();

  const guidedIntent = detectGuidedIntent(q);
  const total = data ? data.services.length + data.products.length + data.providers.length + data.places.length : 0;

  return (
    <section className="max-w-7xl mx-auto px-4 pt-4">
      <div className="rounded-2xl border bg-card p-4 shadow-sm">
        <h2 className="text-lg font-bold mb-1">What does your pet need?</h2>
        <p className="text-sm text-muted-foreground mb-3">Search services, food, providers and pet-friendly places.</p>
        <div className="relative">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
          <Input value={text} onChange={(e) => setText(e.target.value)} maxLength={100}
            placeholder='Try "Dog walker" or "Primal pet food"' className="pl-9 h-11" aria-label="Search pet care" />
          {isFetching && <Loader2 className="absolute right-3 top-1/2 -translate-y-1/2 h-4 w-4 animate-spin text-muted-foreground" />}
        </div>
        <Button type="button" variant="ghost" size="sm" className="mt-2 h-9 px-2 text-xs text-primary" onClick={requestLocation} disabled={locationLoading}>
          <MapPin className="mr-1 h-3.5 w-3.5" aria-hidden="true" />
          {locationLoading ? "Finding location…" : loc ? "Update my location" : "Use my location for the closest results"}
        </Button>
        {!text && suggestions && suggestions.length > 0 && (
          <div className="flex flex-wrap gap-2 mt-3" aria-label="Suggestions">
            {suggestions.map((s, i) => (
              <button key={`${s.kind}-${i}`} type="button"
                onClick={() => s.kind === "book_again" && s.merchant_id ? navigate(`/merchant/${s.merchant_id}${bookingQs || "?intent=book"}`) : setText(s.query ?? s.label)}
                className={`text-xs rounded-full border px-3 py-1 hover:bg-primary/10 hover:border-primary/40 ${s.kind === "book_again" ? "border-primary/40 text-primary" : ""}`}>
                {s.kind === "recent" ? "↺ " : ""}{s.label}
              </button>
            ))}
          </div>
        )}

        {guidedIntent && <GuidedCareSearch intent={guidedIntent} query={q} lat={lat} lng={lng} />}
        {data && <GetQuotes key={q} query={q} candidates={quoteCandidates(data)} lat={lat} lng={lng} />}

        {q.length >= 2 && isError && (
          <p className="mt-4 text-sm text-destructive">Search isn't available right now. Please try again.</p>
        )}

        {q.length >= 2 && data && (
          <div className="mt-4 space-y-5">
            <SearchFilters sort={sort} onSort={(s) => setParam("sort", s)} radius={radius} onRadius={(r) => setParam("within", r ? String(r) : null)}
              located={!!loc} locating={locationLoading} onLocate={requestLocation} />
            {total === 0 && !isFetching && radius && (
              <p className="text-sm text-muted-foreground">Nothing for “{q}” within {radius} miles.{" "}
                <Button type="button" variant="link" className="h-auto p-0" onClick={() => setParam("within", null)}>Show any distance</Button>
              </p>
            )}
            {total === 0 && !isFetching && !radius && (
              <p className="text-sm text-muted-foreground">No matches for “{q}”. Try a broader term like “pet store”, “groomer” or “vet”.</p>
            )}

            {data.services.length > 0 && (
              <Group icon={<Scissors className="h-4 w-4" />} title="Services">
                {data.services.map((s) => (
                  <Card key={s.id} title={s.name} sub={`${s.business_name}${s.duration_minutes ? ` · ${s.duration_minutes} min` : ""}${s.used_before ? " · Booked before" : ""}`}
                    meta={[usd(s.price), miles(s.dist), openingLabel(s.next_opening)]}>
                    <Button asChild size="sm"><Link to={`/merchant/${s.merchant_id}${bookingQs || "?intent=book"}`}>Book</Link></Button>
                  </Card>
                ))}
              </Group>
            )}

            {data.products.length > 0 && (
              <Group icon={<Package className="h-4 w-4" />} title="Food & products">
                {data.products.map((p) => (
                  <Card key={p.id} title={p.name} sub={p.business_name ?? "PawBucks Store"} meta={[usd(p.price), p.in_stock === false ? "Out of stock" : null, p.category, miles(p.dist)]}>
                    <Button asChild size="sm" variant="outline">
                      <Link to={p.merchant_id ? `/merchant/${p.merchant_id}` : `/pet-store/${p.id}`}>View</Link>
                    </Button>
                  </Card>
                ))}
              </Group>
            )}

            {data.providers.length > 0 && (
              <Group icon={<Store className="h-4 w-4" />} title="Providers">
                {data.providers.map((p) => (
                  <Card key={`${p.source}-${p.id}`} title={p.business_name} sub={`${p.matched_service ? `Offers: ${p.matched_service}` : p.category?.replace(/_/g, " ") ?? ""}${p.used_before ? " · Booked before" : ""}`} note={websiteLine(p)} meta={[miles(p.dist), p.source === "network" && p.price_from != null ? `From ${usd(p.price_from)}` : null, openingLabel(p.next_opening), openNowLabel(p.open_now), p.address]}>
                    {p.source === "network" ? (
                      <Button asChild size="sm" variant="outline"><Link to={`/merchant/${p.id}${bookingQs}`}>View</Link></Button>
                    ) : (
                      <Button asChild size="sm" variant="outline"><Link to={`/pros/${p.id}`}>View</Link></Button>
                    )}
                    {p.source === "public" && <ProLinks compact name={p.business_name} links={{ booking: p.booking_url, website: p.website_url, instagram: p.instagram_url, tiktok: p.tiktok_url, facebook: p.facebook_url }} />}
                    {p.address && (
                      <Button asChild size="sm" variant="ghost"><a href={dirs(p.address)} target="_blank" rel="noopener noreferrer"><Navigation className="h-3.5 w-3.5" /></a></Button>
                    )}
                  </Card>
                ))}
              </Group>
            )}

            {data.places.length > 0 && (
              <Group icon={<Trees className="h-4 w-4" />} title="Places">
                {data.places.map((p) => (
                  <Card key={p.id} title={p.name} sub={p.area} meta={[miles(p.dist), p.tag_label, p.leash_rules]}>
                    <Button asChild size="sm" variant="ghost">
                      <a href={dirs(`${p.name} ${p.area ?? ""}`)} target="_blank" rel="noopener noreferrer"><MapPin className="h-3.5 w-3.5 mr-1" />Directions</a>
                    </Button>
                  </Card>
                ))}
              </Group>
            )}
          </div>
        )}
      </div>
    </section>
  );
}

function Group({ icon, title, children }: { icon: React.ReactNode; title: string; children: React.ReactNode }) {
  return (
    <div>
      <div className="flex items-center gap-2 text-sm font-semibold mb-2 text-primary">{icon}{title}</div>
      <div className="grid min-w-0 grid-cols-[minmax(0,1fr)] gap-2 lg:grid-cols-2">{children}</div>
    </div>
  );
}

function Card({ title, sub, note, meta, children }: { title: string; sub?: string | null; note?: string | null; meta: (string | null | undefined)[]; children?: React.ReactNode }) {
  const m = meta.filter(Boolean).join(" · ");
  return (
    <div className="flex min-w-0 flex-col gap-3 rounded-xl border p-3 [overflow-wrap:anywhere]">
      <div className="min-w-0">
        <div className="font-medium">{title}</div>
        {sub && <div className="text-xs leading-relaxed text-muted-foreground">{sub}</div>}
        {note && <div className="mt-1 text-sm leading-snug">{note}</div>}
        {m && <div className="mt-0.5 text-xs leading-relaxed text-muted-foreground">{m}</div>}
      </div>
      <div className="mt-auto flex flex-wrap items-center justify-end gap-1 border-t pt-2">{children}</div>
    </div>
  );
}
