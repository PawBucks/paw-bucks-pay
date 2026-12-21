import { useEffect, useMemo, useRef } from "react";
import { useSearchParams } from "react-router-dom";
import {
  Check,
  Coffee,
  LayoutList,
  LocateFixed,
  Map as MapIcon,
  MapPin,
  Navigation,
  Search,
  SearchX,
  Trees,
  Waves,
  X,
} from "lucide-react";
import type { GuidePlace } from "@/hooks/useGuideContent";
import { GuidePlaceCommunity } from "@/components/community/GuidePlaceCommunity";
import { PlaceAmenityBadges } from "@/components/community/PlaceAmenities";
import { GuidePlacesMap } from "@/components/discover/GuidePlacesMap";
import { SuggestPlaceDialog } from "@/components/discover/SuggestPlaceDialog";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { useUserLocation } from "@/hooks/useUserLocation";
import {
  filterGuidePlaces,
  guidePlaceDirectionsUrl,
  guidePlaceSectionLabel,
  hasPlaceCoordinates,
  placeDistanceMiles,
} from "@/lib/guidePlaces";
import { formatDistance } from "@/lib/geo";
import { trackCareAction } from "@/lib/careActions";
import { cn } from "@/lib/utils";

const FILTER_KEYS = ["placeQ", "placeSection", "placeAmenity", "placeLeash", "placeVerified", "placeSort", "pin"];
const sections = [
  { value: "all", label: "All places", Icon: MapPin },
  { value: "parks", label: "Dog parks", Icon: Trees },
  { value: "beaches", label: "Beaches & trails", Icon: Waves },
  { value: "cafes", label: "Cafés & patios", Icon: Coffee },
];

function validSection(value: string | null) {
  return sections.some((section) => section.value === value) ? value! : "all";
}

export function PlacesExplorer({ places }: { places: GuidePlace[] }) {
  const [searchParams, setSearchParams] = useSearchParams();
  const mapSectionRef = useRef<HTMLDivElement>(null);
  const { userLocation, locationLoading, requestLocation } = useUserLocation();
  const query = searchParams.get("placeQ") ?? "";
  const section = validSection(searchParams.get("placeSection"));
  const amenity = searchParams.get("placeAmenity") ?? "all";
  const leash = searchParams.get("placeLeash") ?? "all";
  const verifiedOnly = searchParams.get("placeVerified") === "1";
  const sort = searchParams.get("placeSort") === "name" || searchParams.get("placeSort") === "distance" ? searchParams.get("placeSort") as "name" | "distance" : "curated";
  const view = searchParams.get("placeView") === "map" ? "map" : "list";
  const selectedPlaceId = searchParams.get("pin");

  const updateParam = (key: string, value: string, defaultValue = "") => {
    setSearchParams((previous) => {
      const next = new URLSearchParams(previous);
      if (!value || value === defaultValue) next.delete(key);
      else next.set(key, value);
      if (key !== "pin" && key !== "placeView") next.delete("pin");
      return next;
    }, { replace: true });
  };

  const clearFilters = () => {
    setSearchParams((previous) => {
      const next = new URLSearchParams(previous);
      FILTER_KEYS.forEach((key) => next.delete(key));
      return next;
    }, { replace: true });
  };

  const amenities = useMemo(
    () => [...new Set(places.flatMap((place) => place.amenities ?? []))].sort((a, b) => a.localeCompare(b)),
    [places],
  );
  const filtered = useMemo(
    () => filterGuidePlaces(places, { query, section, amenity, leash, verifiedOnly, sort }, userLocation),
    [places, query, section, amenity, leash, verifiedOnly, sort, userLocation],
  );
  const selectedPlace = filtered.find((place) => place.id === selectedPlaceId) ?? null;
  const mappedCount = filtered.filter(hasPlaceCoordinates).length;
  const hasFilters = Boolean(query || section !== "all" || amenity !== "all" || leash !== "all" || verifiedOnly || sort !== "curated");

  useEffect(() => {
    if (view === "map") {
      mapSectionRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
      return;
    }
    if (selectedPlaceId) document.getElementById(`place-${selectedPlaceId}`)?.scrollIntoView({ behavior: "smooth", block: "center" });
  }, [view, selectedPlaceId]);

  const changeSort = (value: string) => {
    updateParam("placeSort", value, "curated");
    if (value === "distance" && !userLocation) requestLocation();
  };

  return (
    <div className="space-y-5">
      <section className="overflow-hidden rounded-2xl border border-primary/15 bg-gradient-to-br from-primary/10 via-card to-card p-5 sm:p-6">
        <div className="flex items-start justify-between gap-4">
          <div>
            <p className="mb-1 text-[10px] font-bold uppercase tracking-[0.18em] text-primary">Dog-friendly Los Angeles</p>
            <h2 className="text-2xl font-extrabold tracking-tight">Find your next favorite outing.</h2>
            <p className="mt-1 max-w-2xl text-sm leading-relaxed text-muted-foreground">
              Search verified leash rules, practical amenities, local tips, and exact directions for parks, trails, beaches, and patios.
            </p>
          </div>
          <div className="hidden h-12 w-12 shrink-0 items-center justify-center rounded-2xl bg-primary text-primary-foreground shadow-sm sm:flex">
            <MapPin className="h-6 w-6" />
          </div>
        </div>
        <div className="relative mt-5">
          <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
          <Input
            aria-label="Search dog-friendly places"
            value={query}
            onChange={(event) => updateParam("placeQ", event.target.value)}
            placeholder="Search parks, patios, neighborhoods, amenities…"
            className="h-12 rounded-xl border-primary/20 bg-card pl-10 pr-11 shadow-sm"
          />
          {query && (
            <button type="button" onClick={() => updateParam("placeQ", "")} aria-label="Clear place search" className="absolute right-2 top-1/2 flex h-8 w-8 -translate-y-1/2 items-center justify-center rounded-full text-muted-foreground hover:bg-muted hover:text-foreground">
              <X className="h-4 w-4" />
            </button>
          )}
        </div>
      </section>

      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border bg-card p-4">
        <div><h3 className="text-sm font-semibold">Know a great dog-friendly spot?</h3><p className="text-xs text-muted-foreground">Suggest it for admin review before it appears in Places.</p></div>
        <SuggestPlaceDialog />
      </div>

      <div className="flex gap-2 overflow-x-auto pb-1 scrollbar-hide" aria-label="Place categories">
        {sections.map(({ value, label, Icon }) => (
          <button
            key={value}
            type="button"
            aria-pressed={section === value}
            onClick={() => updateParam("placeSection", value, "all")}
            className={cn(
              "inline-flex shrink-0 items-center gap-1.5 rounded-full px-3.5 py-2 text-xs font-semibold transition-colors",
              section === value ? "bg-primary text-primary-foreground shadow-sm" : "border border-border bg-card text-muted-foreground hover:text-foreground",
            )}
          >
            <Icon className="h-3.5 w-3.5" />{label}
          </button>
        ))}
      </div>

      <section className="grid gap-3 rounded-2xl border border-border bg-card p-3 sm:grid-cols-2 lg:grid-cols-4" aria-label="Place filters">
        <Select value={amenity} onValueChange={(value) => updateParam("placeAmenity", value, "all")}>
          <SelectTrigger aria-label="Filter by amenity"><SelectValue placeholder="All amenities" /></SelectTrigger>
          <SelectContent>
            <SelectItem value="all">All amenities</SelectItem>
            {amenities.map((item) => <SelectItem key={item} value={item}>{item}</SelectItem>)}
          </SelectContent>
        </Select>
        <Select value={leash} onValueChange={(value) => updateParam("placeLeash", value, "all")}>
          <SelectTrigger aria-label="Filter by leash rule"><SelectValue placeholder="All leash rules" /></SelectTrigger>
          <SelectContent>
            <SelectItem value="all">All leash rules</SelectItem>
            <SelectItem value="off-leash">Off-leash areas</SelectItem>
            <SelectItem value="leash required">Leash required</SelectItem>
          </SelectContent>
        </Select>
        <Select value={sort} onValueChange={changeSort}>
          <SelectTrigger aria-label="Sort places"><SelectValue placeholder="Sort places" /></SelectTrigger>
          <SelectContent>
            <SelectItem value="curated">Curated order</SelectItem>
            <SelectItem value="name">Name A–Z</SelectItem>
            <SelectItem value="distance">Nearest first</SelectItem>
          </SelectContent>
        </Select>
        <label className="flex min-h-10 cursor-pointer items-center gap-2 rounded-md border border-input bg-background px-3 text-sm">
          <Checkbox checked={verifiedOnly} onCheckedChange={(checked) => updateParam("placeVerified", checked === true ? "1" : "")} aria-label="Recently verified only" />
          Recently verified
        </label>
      </section>

      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2 text-sm text-muted-foreground" aria-live="polite">
          <Check className="h-4 w-4 text-primary" />
          <span><strong className="text-foreground">{filtered.length}</strong> {filtered.length === 1 ? "place" : "places"}{view === "map" ? ` · ${mappedCount} mapped` : ""}</span>
          {hasFilters && <Button variant="link" size="sm" className="h-auto px-1" onClick={clearFilters}>Clear filters</Button>}
        </div>
        <div className="flex items-center gap-2">
          <Button
            variant={sort === "distance" ? "secondary" : "outline"}
            size="sm"
            disabled={locationLoading}
            onClick={() => changeSort("distance")}
            className={cn(sort === "distance" && userLocation && "border-primary/25 text-primary")}
          >
            <LocateFixed className={cn("h-4 w-4", locationLoading && "animate-pulse")} />
            {locationLoading ? "Locating…" : sort === "distance" && userLocation ? "Nearest first" : "Near me"}
          </Button>
          <div className="flex rounded-lg border border-border bg-card p-1">
            <button type="button" aria-label="Places list view" aria-pressed={view === "list"} onClick={() => updateParam("placeView", "list", "list")} className={cn("inline-flex h-8 items-center gap-1.5 rounded-md px-2.5 text-xs font-semibold", view === "list" ? "bg-primary text-primary-foreground" : "text-muted-foreground")}>
              <LayoutList className="h-3.5 w-3.5" />List
            </button>
            <button type="button" aria-label="Places map view" aria-pressed={view === "map"} onClick={() => updateParam("placeView", "map", "list")} className={cn("inline-flex h-8 items-center gap-1.5 rounded-md px-2.5 text-xs font-semibold", view === "map" ? "bg-primary text-primary-foreground" : "text-muted-foreground")}>
              <MapIcon className="h-3.5 w-3.5" />Map
            </button>
          </div>
        </div>
      </div>

      {filtered.length === 0 ? (
        <div className="rounded-2xl border border-dashed bg-card px-6 py-12 text-center">
          <SearchX className="mx-auto mb-3 h-8 w-8 text-primary" />
          <h3 className="font-bold">No places match those filters</h3>
          <p className="mx-auto mt-1 max-w-md text-sm text-muted-foreground">Try another neighborhood or amenity, or clear the filters to see every dog-friendly spot.</p>
          <Button variant="outline" className="mt-4" onClick={clearFilters}>Clear filters</Button>
        </div>
      ) : view === "list" ? (
        <div className="grid items-start gap-4 md:grid-cols-2 xl:grid-cols-3">
          {filtered.map((place) => (
            <GuidePlaceCommunity key={place.id} p={place} distanceMiles={placeDistanceMiles(place, userLocation)} highlighted={place.id === selectedPlaceId} />
          ))}
        </div>
      ) : (
        <div ref={mapSectionRef} className="grid scroll-mt-36 items-start gap-4 lg:grid-cols-[minmax(0,1fr)_340px]">
          <div className="space-y-3">
            <GuidePlacesMap places={filtered} selectedPlaceId={selectedPlaceId} onSelect={(id) => updateParam("pin", id)} userLocation={userLocation} />
            {selectedPlace && (
              <article className="rounded-2xl border border-primary/25 bg-card p-4 shadow-sm">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="min-w-0">
                    <p className="text-[10px] font-bold uppercase tracking-wider text-primary">{guidePlaceSectionLabel(selectedPlace.section)}</p>
                    <h3 className="mt-0.5 text-lg font-extrabold">{selectedPlace.name}</h3>
                    <p className="mt-1 text-xs text-muted-foreground">{selectedPlace.map_address || selectedPlace.area}</p>
                  </div>
                  {placeDistanceMiles(selectedPlace, userLocation) !== null && <span className="rounded-full bg-primary/10 px-2.5 py-1 text-xs font-semibold text-primary">{formatDistance(placeDistanceMiles(selectedPlace, userLocation)!)}</span>}
                </div>
                <PlaceAmenityBadges amenities={selectedPlace.amenities} limit={4} className="mt-3" />
                <div className="mt-4 flex flex-wrap gap-2">
                  <Button size="sm" asChild>
                    <a href={guidePlaceDirectionsUrl(selectedPlace)} target="_blank" rel="noopener noreferrer" onClick={() => trackCareAction("directions", "guide_place", selectedPlace.id, { source: "discover_places_map" })}><Navigation />Directions</a>
                  </Button>
                  <Button size="sm" variant="outline" onClick={() => updateParam("placeView", "list", "list")}>Full details & tips</Button>
                </div>
              </article>
            )}
          </div>
          <aside className="max-h-[650px] space-y-2 overflow-y-auto rounded-2xl border border-border bg-card p-2" aria-label="Mapped place results">
            {filtered.map((place) => {
              const distance = placeDistanceMiles(place, userLocation);
              const selected = selectedPlaceId === place.id;
              return (
                <button
                  key={place.id}
                  type="button"
                  aria-pressed={selected}
                  onClick={() => updateParam("pin", place.id)}
                  className={cn("w-full rounded-xl border p-3 text-left transition-colors", selected ? "border-primary bg-primary/5" : "border-transparent hover:border-border hover:bg-muted/60")}
                >
                  <span className="flex items-start justify-between gap-2">
                    <span className="min-w-0">
                      <span className="block truncate text-sm font-bold">{place.name}</span>
                      <span className="mt-0.5 block truncate text-xs text-muted-foreground">{place.area}</span>
                    </span>
                    {distance !== null && <span className="shrink-0 text-xs font-semibold text-primary">{formatDistance(distance)}</span>}
                  </span>
                  <span className="mt-2 flex items-center justify-between gap-2 text-[10px] font-semibold uppercase tracking-wide text-muted-foreground">
                    <span>{guidePlaceSectionLabel(place.section)}</span>
                    {hasPlaceCoordinates(place) ? <span className="inline-flex items-center gap-1 text-primary"><MapPin className="h-3 w-3" />Mapped</span> : <span>List only</span>}
                  </span>
                </button>
              );
            })}
          </aside>
        </div>
      )}
    </div>
  );
}
