import { describe, expect, it } from "vitest";
import {
  filterGuidePlaces,
  guidePlaceDirectionsUrl,
  hasPlaceCoordinates,
  normalizePlaceSearch,
  type SearchableGuidePlace,
} from "@/lib/guidePlaces";

const recent = new Date().toISOString();
const places: SearchableGuidePlace[] = [
  {
    id: "silver",
    name: "Silver Lake Dog Park",
    area: "Silver Lake",
    description: "Fenced neighborhood park",
    section: "parks",
    tag_label: "Off-Leash",
    leash_rules: "Off-leash inside the park",
    amenities: ["Fenced", "Small dog area"],
    latitude: 34.092198,
    longitude: -118.264594,
    verified_at: recent,
    sort_order: 20,
  },
  {
    id: "cafe",
    name: "Café Gratitude",
    area: "Larchmont · Venice",
    description: "Plant-based menu with a dog-friendly patio",
    section: "cafes",
    tag_label: "Dog Welcome",
    leash_rules: "Leash required on the patio",
    amenities: ["Outdoor patio"],
    sort_order: 10,
  },
  {
    id: "beach",
    name: "Rosie's Dog Beach",
    area: "Long Beach",
    description: "Off-leash beach",
    section: "beaches",
    tag_label: "Off-Leash",
    leash_rules: "Off-leash in the Dog Zone; leash required outside",
    amenities: ["Nearby restrooms"],
    latitude: 33.755441,
    longitude: -118.139697,
    sort_order: 30,
  },
];

describe("Places search and filters", () => {
  it("matches names, neighborhoods and amenities without case or accent sensitivity", () => {
    expect(normalizePlaceSearch("  CAFÉ ")).toBe("cafe");
    expect(filterGuidePlaces(places, { query: "silver lake" }).map((p) => p.id)).toEqual(["silver"]);
    expect(filterGuidePlaces(places, { query: "cafe gratitude" }).map((p) => p.id)).toEqual(["cafe"]);
    expect(filterGuidePlaces(places, { query: "small dog" }).map((p) => p.id)).toEqual(["silver"]);
    expect(filterGuidePlaces(places, { query: "long beach" }).map((p) => p.id)).toEqual(["beach"]);
  });

  it("combines category, amenity and leash filters", () => {
    expect(filterGuidePlaces(places, { section: "parks", amenity: "Fenced", leash: "off-leash" }).map((p) => p.id)).toEqual(["silver"]);
    expect(filterGuidePlaces(places, { section: "cafes", amenity: "Fenced" })).toEqual([]);
    expect(filterGuidePlaces(places, { leash: "leash required" }).map((p) => p.id)).toEqual(["cafe", "beach"]);
  });

  it("limits recently verified results to current verification", () => {
    expect(filterGuidePlaces(places, { verifiedOnly: true }).map((p) => p.id)).toEqual(["silver"]);
  });
});

describe("Places map and distance rules", () => {
  it("accepts only complete, valid coordinates", () => {
    expect(hasPlaceCoordinates(places[0])).toBe(true);
    expect(hasPlaceCoordinates(places[1])).toBe(false);
    expect(hasPlaceCoordinates({ ...places[0], latitude: 120 })).toBe(false);
  });

  it("sorts mapped places nearest first and leaves unpinned places last", () => {
    const santaMonica = { latitude: 34.0195, longitude: -118.4912 };
    expect(filterGuidePlaces(places, { sort: "distance" }, santaMonica).map((p) => p.id)).toEqual(["silver", "beach", "cafe"]);
  });

  it("uses exact coordinates for directions and a place search when no pin exists", () => {
    expect(guidePlaceDirectionsUrl(places[0])).toContain("destination=34.092198%2C-118.264594");
    expect(guidePlaceDirectionsUrl(places[1])).toContain("Caf%C3%A9%20Gratitude%20Larchmont%20%C2%B7%20Venice");
  });
});
