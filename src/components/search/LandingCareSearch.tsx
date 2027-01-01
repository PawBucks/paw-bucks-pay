import { useState, type FormEvent } from "react";
import { Link, useNavigate } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import {
  ArrowRight,
  Bone,
  Dog,
  GraduationCap,
  Loader2,
  MapPin,
  Mountain,
  Navigation,
  Phone,
  Scissors,
  School,
  Search,
  ShieldCheck,
  Stethoscope,
} from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { formatDistance } from "@/lib/geo";
import { useDebounce } from "@/hooks/useDebounce";
import { useUserLocation } from "@/hooks/useUserLocation";
import { detectGuidedIntent } from "@/lib/searchQualifiers";
import { GuidedCareSearch } from "./GuidedCareSearch";
import { SearchFilters } from "./SearchFilters";
import { effectiveSort, openingLabel, openNowLabel, websiteLine, type NextOpening, type SearchSort } from "@/lib/careSearch";
import { GetQuotes } from "@/components/quotes/GetQuotes";
import { quoteCandidates } from "@/lib/careQuotes";

const quickSearches = [
  { label: "Dog Walking", query: "Dog Walker", Icon: Dog },
  { label: "Dog Hikes", query: "Dog Hikes", Icon: Mountain },
  { label: "Grooming", query: "Groomer", Icon: Scissors },
  { label: "Vet Care", query: "Vet", Icon: Stethoscope },
  { label: "Daycare", query: "Daycare", Icon: School },
  { label: "Training", query: "Training", Icon: GraduationCap },
  { label: "Food & Treats", query: "Pet Food", Icon: Bone },
];

type ServiceResult = {
  id: string;
  merchant_id: string;
  name: string;
  business_name: string;
  price?: number | null;
  duration_minutes?: number | null;
  dist?: number | null;
  next_opening?: NextOpening;
};

type ProviderResult = {
  id: string;
  source: "network" | "public";
  business_name: string;
  category?: string | null;
  matched_service?: string | null;
  price_from?: number | null;
  next_opening?: NextOpening;
  address?: string | null;
  phone?: string | null;
  dist?: number | null;
  website_url?: string | null;
  instagram_url?: string | null;
  booking_url?: string | null;
  site_offer?: string | null;
  site_checked_at?: string | null;
  open_now?: boolean | null;
};

type ProductResult = {
  id: string;
  merchant_id?: string | null;
  name: string;
  business_name?: string | null;
  category?: string | null;
  price?: number | null;
  in_stock?: boolean;
};

type PlaceResult = {
  id: string;
  name: string;
  area?: string | null;
  tag_label?: string | null;
  leash_rules?: string | null;
  dist?: number | null;
};

type SearchResults = {
  services: ServiceResult[];
  products: ProductResult[];
  providers: ProviderResult[];
  places: PlaceResult[];
};

const miles = (distance?: number | null) => formatDistance(distance ?? undefined) || null;
const usd = (amount?: number | null) => (amount == null ? null : `$${Number(amount).toFixed(2)}`);
const directions = (destination: string) =>
  `https://www.google.com/maps/dir/?api=1&destination=${encodeURIComponent(destination)}`;

export function LandingCareSearch() {
  const [text, setText] = useState("");
  const query = useDebounce(text.trim(), 300);
  const navigate = useNavigate();
  const { userLocation, locationLoading, requestLocation } = useUserLocation();
  const latitude = userLocation?.latitude ?? null;
  const longitude = userLocation?.longitude ?? null;
  const [chosenSort, setChosenSort] = useState<SearchSort | null>(null);
  const [chosenRadius, setRadius] = useState<number | null>(null);
  const sort = effectiveSort(chosenSort, !!userLocation);
  const radius = userLocation ? chosenRadius : null;

  const { data, isFetching, isError } = useQuery({
    queryKey: ["landing-pet-care-search", query, latitude, longitude, sort, radius],
    enabled: query.length >= 2,
    staleTime: 60_000,
    queryFn: async () => {
      const { data: results, error } = await supabase.rpc("search_pet_care_network" as any, {
        p_query: query,
        p_user_lat: latitude,
        p_user_lng: longitude,
        p_limit: 6,
        p_sort: sort,
        p_radius_miles: radius,
      } as any);
      if (error) throw error;
      return results as unknown as SearchResults;
    },
  });

  const resultsPath = (value: string) => {
    if (!value) return "/discover";
    const params = new URLSearchParams({ q: value });
    if (chosenSort) params.set("sort", chosenSort);
    if (radius) params.set("within", String(radius));
    return `/discover?${params}`;
  };
  const showAll = () => navigate(resultsPath(text.trim()));

  const onSubmit = (event: FormEvent) => {
    event.preventDefault();
    showAll();
  };

  const total = data
    ? data.services.length + data.products.length + data.providers.length + data.places.length
    : 0;
  const allResultsPath = resultsPath(query || text.trim());
  const guidedIntent = detectGuidedIntent(query);

  return (
    <div className="pl-discovery-card" data-testid="landing-care-search">
      <div className="pl-discovery-kicker">
        <Search className="h-3.5 w-3.5" aria-hidden="true" />
        Explore before you sign up
      </div>
      <h2 className="pl-discovery-title">What does your pet need?</h2>
      <p className="pl-discovery-sub">Search real local care, products, providers and pet-friendly places.</p>

      <form className="pl-discovery-form" role="search" onSubmit={onSubmit}>
        <Search className="pl-discovery-search-icon" aria-hidden="true" />
        <input
          value={text}
          onChange={(event) => setText(event.target.value)}
          maxLength={100}
          placeholder="Try dog walker, groomer, or pet food"
          aria-label="Search local pet care"
        />
        <button type="submit" className="pl-discovery-submit" aria-label="See all search results">
          {isFetching ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" /> : <ArrowRight className="h-4 w-4" aria-hidden="true" />}
        </button>
      </form>

      <div className="pl-quick-searches" aria-label="Popular pet care searches">
        {quickSearches.map(({ label, query: value, Icon }) => (
          <button
            key={label}
            type="button"
            className={text === value ? "active" : ""}
            aria-pressed={text === value}
            onClick={() => setText(value)}
          >
            <Icon className="h-3.5 w-3.5" aria-hidden="true" />
            {label}
          </button>
        ))}
      </div>

      <div className="pl-discovery-location">
        <button type="button" onClick={requestLocation} disabled={locationLoading}>
          <MapPin className="h-3.5 w-3.5" aria-hidden="true" />
          {locationLoading ? "Finding location…" : userLocation ? "Update my location" : "Use my location"}
        </button>
        <span><ShieldCheck className="h-3.5 w-3.5" aria-hidden="true" /> No account needed</span>
      </div>

      {guidedIntent && <GuidedCareSearch compact intent={guidedIntent} query={query} lat={latitude} lng={longitude} />}
      {data && <GetQuotes key={query} query={query} candidates={quoteCandidates(data)} lat={latitude} lng={longitude} />}

      {query.length >= 2 && isError && (
        <p className="pl-discovery-error" role="alert">Search isn't available right now. Please try again.</p>
      )}

      {query.length >= 2 && data && (
        <div className="pl-discovery-results" aria-live="polite">
          <SearchFilters sort={sort} onSort={setChosenSort} radius={radius} onRadius={setRadius}
            located={!!userLocation} locating={locationLoading} onLocate={requestLocation} />
          {total === 0 && !isFetching && radius ? (
            <div className="pl-discovery-empty">
              <strong>Nothing for “{query}” within {radius} miles</strong>
              <button type="button" className="pl-result-action self-start" onClick={() => setRadius(null)}>Show any distance</button>
            </div>
          ) : total === 0 && !isFetching ? (
            <div className="pl-discovery-empty">
              <strong>No matches for “{query}”</strong>
              <span>Try a broader term like “walker”, “groomer” or “pet store”.</span>
            </div>
          ) : (
            <div className="pl-discovery-results-scroll">
              {data.providers.length > 0 && (
                <ResultGroup title="Pet pros">
                  {data.providers.map((provider) => (
                    <div className="pl-result-row" key={`${provider.source}-${provider.id}`}>
                      <ResultCopy
                        title={provider.business_name}
                        sub={provider.matched_service ? `Offers: ${provider.matched_service}` : provider.category?.replace(/_/g, " ")}
                        note={websiteLine(provider)}
                        meta={[miles(provider.dist), provider.source === "network" && provider.price_from != null ? `From ${usd(provider.price_from)}` : null, openingLabel(provider.next_opening), openNowLabel(provider.open_now), provider.booking_url ? "Online booking" : null, provider.address]}
                      />
                      {provider.source === "network" ? (
                        <Link className="pl-result-action" to={`/merchant/${provider.id}`} aria-label={`View ${provider.business_name}`}>View</Link>
                      ) : (
                        <Link className="pl-result-action" to={`/pros/${provider.id}`} aria-label={`View ${provider.business_name}`}>View</Link>
                      )}
                    </div>
                  ))}
                </ResultGroup>
              )}

              {data.services.length > 0 && (
                <ResultGroup title="Services">
                  {data.services.map((service) => (
                    <div className="pl-result-row" key={service.id}>
                      <ResultCopy
                        title={service.name}
                        sub={`${service.business_name}${service.duration_minutes ? ` · ${service.duration_minutes} min` : ""}`}
                        meta={[usd(service.price), miles(service.dist), openingLabel(service.next_opening)]}
                      />
                      <Link className="pl-result-action" to={`/merchant/${service.merchant_id}?intent=book`} aria-label={`View ${service.name}`}>View</Link>
                    </div>
                  ))}
                </ResultGroup>
              )}

              {data.products.length > 0 && (
                <ResultGroup title="Food & products">
                  {data.products.map((product) => (
                    <div className="pl-result-row" key={product.id}>
                      <ResultCopy title={product.name} sub={product.business_name ?? "PawBucks Store"} meta={[usd(product.price), product.in_stock === false ? "Out of stock" : null, product.category]} />
                      <Link className="pl-result-action" to={product.merchant_id ? `/merchant/${product.merchant_id}` : `/pet-store/${product.id}`} aria-label={`View ${product.name}`}>View</Link>
                    </div>
                  ))}
                </ResultGroup>
              )}

              {data.places.length > 0 && (
                <ResultGroup title="Places & activities">
                  {data.places.map((place) => (
                    <div className="pl-result-row" key={place.id}>
                      <ResultCopy title={place.name} sub={place.area} meta={[miles(place.dist), place.tag_label, place.leash_rules]} />
                      <a className="pl-result-action" href={directions(`${place.name} ${place.area ?? ""}`)} target="_blank" rel="noopener noreferrer" aria-label={`Directions to ${place.name}`}>
                        <Navigation className="h-3.5 w-3.5" aria-hidden="true" /> Go
                      </a>
                    </div>
                  ))}
                </ResultGroup>
              )}
            </div>
          )}
          <Link className="pl-discovery-all" to={allResultsPath}>See all results <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" /></Link>
        </div>
      )}

      {!text && (
        <div className="pl-discovery-start">
          <strong>Start with a service above</strong>
          <span>Or tell us what you need in your own words. You can browse every match before joining.</span>
          <Link className="pl-discovery-all" to="/scan">New: scan a photo to see your pet's breed and care guide <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" /></Link>
        </div>
      )}
    </div>
  );
}

function ResultGroup({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="pl-result-group" aria-label={title}>
      <h3>{title}</h3>
      {children}
    </section>
  );
}

function ResultCopy({ title, sub, note, meta }: { title: string; sub?: string | null; note?: string | null; meta: (string | null | undefined)[] }) {
  const details = meta.filter(Boolean).join(" · ");
  return (
    <div className="pl-result-copy">
      <strong>{title}</strong>
      {sub && <span>{sub}</span>}
      {note && <span>{note}</span>}
      {details && <small>{details}</small>}
    </div>
  );
}
