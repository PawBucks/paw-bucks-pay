import { calculateDistance } from "@/lib/geo";
import { guideFreshness } from "@/lib/community";

export type PlaceUserLocation = { latitude: number; longitude: number } | null;

export type SearchableGuidePlace = {
  id: string;
  name: string;
  area: string;
  description: string;
  section: string;
  tag_label?: string | null;
  leash_rules?: string | null;
  amenities?: string[];
  access_restrictions?: string | null;
  tip?: string | null;
  map_address?: string | null;
  latitude?: number | null;
  longitude?: number | null;
  verified_at?: string | null;
  sort_order: number;
};

export type GuidePlaceFilters = {
  query?: string;
  section?: string;
  amenity?: string;
  leash?: string;
  verifiedOnly?: boolean;
  sort?: "curated" | "name" | "distance";
};

export function normalizePlaceSearch(value: string) {
  return value
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .trim();
}

export function hasPlaceCoordinates(place: Pick<SearchableGuidePlace, "latitude" | "longitude">) {
  return (
    typeof place.latitude === "number" &&
    Number.isFinite(place.latitude) &&
    Math.abs(place.latitude) <= 90 &&
    typeof place.longitude === "number" &&
    Number.isFinite(place.longitude) &&
    Math.abs(place.longitude) <= 180
  );
}

export function placeDistanceMiles(place: SearchableGuidePlace, location: PlaceUserLocation) {
  if (!location || !hasPlaceCoordinates(place)) return null;
  return calculateDistance(location.latitude, location.longitude, place.latitude!, place.longitude!);
}

export function filterGuidePlaces<T extends SearchableGuidePlace>(
  places: T[],
  filters: GuidePlaceFilters,
  location: PlaceUserLocation = null,
): T[] {
  const query = normalizePlaceSearch(filters.query ?? "");
  const section = filters.section ?? "all";
  const amenity = filters.amenity ?? "all";
  const leash = filters.leash ?? "all";

  const matches = places.filter((place) => {
    const searchable = normalizePlaceSearch([
      place.name,
      place.area,
      place.description,
      place.map_address,
      place.tag_label,
      place.leash_rules,
      place.access_restrictions,
      place.tip,
      ...(place.amenities ?? []),
    ].filter(Boolean).join(" "));
    const leashText = normalizePlaceSearch(`${place.leash_rules ?? ""} ${place.tag_label ?? ""}`);

    return (
      (!query || searchable.includes(query)) &&
      (section === "all" || place.section === section) &&
      (amenity === "all" || place.amenities?.includes(amenity)) &&
      (leash === "all" || leashText.includes(leash)) &&
      (!filters.verifiedOnly || guideFreshness(place.verified_at ?? null) === "Recently verified")
    );
  });

  return matches.sort((a, b) => {
    if (filters.sort === "name") return a.name.localeCompare(b.name);
    if (filters.sort === "distance") {
      const aDistance = placeDistanceMiles(a, location) ?? Number.POSITIVE_INFINITY;
      const bDistance = placeDistanceMiles(b, location) ?? Number.POSITIVE_INFINITY;
      if (aDistance !== bDistance) return aDistance - bDistance;
    }
    return a.sort_order - b.sort_order || a.name.localeCompare(b.name);
  });
}

export function guidePlaceDirectionsUrl(place: Pick<SearchableGuidePlace, "name" | "area" | "map_address" | "latitude" | "longitude">) {
  if (hasPlaceCoordinates(place)) {
    const destination = `${place.latitude},${place.longitude}`;
    return `https://www.google.com/maps/dir/?api=1&destination=${encodeURIComponent(destination)}`;
  }
  const destination = place.map_address || `${place.name} ${place.area || ""}`;
  return `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(destination)}`;
}

export function guidePlaceSectionLabel(section: string) {
  if (section === "parks") return "Dog park";
  if (section === "beaches") return "Beach & trails";
  if (section === "cafes") return "Café & patio";
  return "Dog-friendly place";
}
