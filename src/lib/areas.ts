/**
 * Cities and neighborhoods that have their own public pet-care page.
 * This file is also read at build time, so it must not import anything that needs the browser or the "@/" alias.
 *
 * An area belongs here only when at least MIN_AREA_ENTRIES real businesses and places are listed in it.
 */
export type Area = {
  slug: string; name: string; county: string; lat: number; lng: number;
  /** Slug of the city this neighborhood belongs to. */
  parent?: string;
  /** Names used for this area in postal addresses; defaults to `name`. */
  cities?: string[];
  /** ZIP codes counted as this neighborhood when the address names the parent city. */
  zips?: string[];
};
export const MIN_AREA_ENTRIES = 5;

const LA = "Los Angeles County", OC = "Orange County", SD = "San Diego County", VC = "Ventura County", SB = "Santa Barbara County", RC = "Riverside County";
const city = (slug: string, name: string, county: string, lat: number, lng: number): Area => ({ slug, name, county, lat, lng });
const hood = (parent: string, county: string, slug: string, name: string, lat: number, lng: number, extra: Pick<Area, "cities" | "zips">): Area => ({ slug, name, county, lat, lng, parent, ...extra });
const la = (slug: string, name: string, lat: number, lng: number, extra: Pick<Area, "cities" | "zips">) => hood("los-angeles", LA, slug, name, lat, lng, extra);

export const AREAS: Area[] = [
  city("los-angeles", "Los Angeles", LA, 34.052, -118.244),
  city("burbank", "Burbank", LA, 34.177, -118.327),
  city("culver-city", "Culver City", LA, 34.008, -118.397),
  city("el-segundo", "El Segundo", LA, 33.919, -118.407),
  city("hawthorne", "Hawthorne", LA, 33.915, -118.358),
  city("hermosa-beach", "Hermosa Beach", LA, 33.863, -118.392),
  city("inglewood", "Inglewood", LA, 33.962, -118.367),
  city("long-beach", "Long Beach", LA, 33.794, -118.154),
  city("malibu", "Malibu", LA, 34.033, -118.714),
  city("manhattan-beach", "Manhattan Beach", LA, 33.891, -118.395),
  city("marina-del-rey", "Marina del Rey", LA, 33.984, -118.445),
  city("pasadena", "Pasadena", LA, 34.147, -118.115),
  city("redondo-beach", "Redondo Beach", LA, 33.849, -118.38),
  city("santa-monica", "Santa Monica", LA, 34.024, -118.48),
  city("south-pasadena", "South Pasadena", LA, 34.11, -118.15),
  city("torrance", "Torrance", LA, 33.847, -118.34),
  city("west-hollywood", "West Hollywood", LA, 34.089, -118.372),
  city("anaheim", "Anaheim", OC, 33.839, -117.89),
  city("costa-mesa", "Costa Mesa", OC, 33.652, -117.914),
  city("huntington-beach", "Huntington Beach", OC, 33.708, -118.011),
  city("laguna-beach", "Laguna Beach", OC, 33.541, -117.772),
  city("laguna-hills", "Laguna Hills", OC, 33.604, -117.701),
  city("laguna-niguel", "Laguna Niguel", OC, 33.538, -117.698),
  city("newport-beach", "Newport Beach", OC, 33.64, -117.881),
  city("orange", "Orange", OC, 33.808, -117.853),
  city("santa-ana", "Santa Ana", OC, 33.741, -117.871),
  city("seal-beach", "Seal Beach", OC, 33.761, -118.088),
  city("san-diego", "San Diego", SD, 32.778, -117.173),
  city("carlsbad", "Carlsbad", SD, 33.138, -117.298),
  city("encinitas", "Encinitas", SD, 33.048, -117.275),
  city("oceanside", "Oceanside", SD, 33.209, -117.321),
  city("vista", "Vista", SD, 33.212, -117.221),
  city("oxnard", "Oxnard", VC, 34.211, -119.183),
  city("port-hueneme", "Port Hueneme", VC, 34.173, -119.203),
  city("ventura", "Ventura", VC, 34.27, -119.237),
  city("goleta", "Goleta", SB, 34.441, -119.873),
  city("santa-barbara", "Santa Barbara", SB, 34.429, -119.714),
  city("riverside", "Riverside", RC, 33.932, -117.389),

  la("downtown-la", "Downtown LA", 34.044, -118.25, { cities: [], zips: ["90012", "90013", "90014", "90015", "90017", "90021"] }),
  la("encino", "Encino", 34.164, -118.51, {}),
  la("fairfax-beverly-grove", "Fairfax & Beverly Grove", 34.074, -118.36, { cities: [], zips: ["90036", "90048"] }),
  la("hollywood", "Hollywood", 34.093, -118.342, { zips: ["90028", "90038", "90046", "90068"] }),
  la("los-feliz", "Los Feliz & East Hollywood", 34.098, -118.297, { cities: ["Los Feliz"], zips: ["90027", "90029"] }),
  la("mar-vista", "Mar Vista", 33.997, -118.429, { zips: ["90066"] }),
  la("north-hollywood", "North Hollywood & Valley Village", 34.17, -118.388, { cities: ["North Hollywood", "Valley Village"] }),
  la("palms", "Palms", 34.027, -118.403, { zips: ["90034"] }),
  la("playa-del-rey", "Playa del Rey", 33.959, -118.444, { zips: ["90293"] }),
  la("sherman-oaks", "Sherman Oaks", 34.154, -118.442, {}),
  la("silver-lake-echo-park", "Silver Lake & Echo Park", 34.085, -118.262, { cities: ["Silver Lake", "Echo Park"], zips: ["90026", "90039"] }),
  la("studio-city", "Studio City", 34.146, -118.402, {}),
  la("tarzana", "Tarzana", 34.17, -118.537, {}),
  la("venice", "Venice", 33.994, -118.458, { zips: ["90291"] }),
  la("west-la", "West LA", 34.037, -118.442, { cities: ["West Los Angeles"], zips: ["90025", "90064"] }),
  la("westchester", "Westchester", 33.958, -118.4, { zips: ["90045"] }),
  la("woodland-hills", "Woodland Hills", 34.17, -118.6, {}),
  hood("long-beach", LA, "belmont-shore", "Belmont Shore & Naples", 33.759, -118.133, { cities: [], zips: ["90803"] }),
  hood("long-beach", LA, "bixby-knolls", "Bixby Knolls", 33.828, -118.181, { zips: ["90807"] }),
  hood("long-beach", LA, "downtown-long-beach", "Downtown Long Beach", 33.768, -118.19, { cities: [], zips: ["90802"] }),
  hood("long-beach", LA, "east-long-beach", "East Long Beach", 33.81, -118.115, { cities: [], zips: ["90808", "90815"] }),
  hood("pasadena", LA, "east-pasadena", "East Pasadena", 34.15, -118.09, { cities: [], zips: ["91107"] }),
  hood("pasadena", LA, "old-pasadena", "Old Pasadena & Downtown", 34.143, -118.148, { cities: [], zips: ["91101", "91105"] }),
  hood("san-diego", SD, "mission-valley", "Mission Valley", 32.772, -117.14, { zips: ["92108"] }),
  hood("san-diego", SD, "north-park", "North Park & Normal Heights", 32.752, -117.125, { cities: [], zips: ["92104", "92116"] }),
  hood("san-diego", SD, "old-town-morena", "Old Town & Morena", 32.765, -117.2, { cities: [], zips: ["92110"] }),
  hood("san-diego", SD, "pacific-beach", "Pacific Beach", 32.797, -117.24, { zips: ["92109"] }),
];

export const COUNTIES = [LA, OC, SD, VC, SB, RC];
export const areaPath = (a: Area) => (a.parent ? `/pet-care/${a.parent}/${a.slug}` : `/pet-care/${a.slug}`);
export const findArea = (slug: string | undefined) => AREAS.find((a) => a.slug === slug);
export const parentOf = (a: Area) => (a.parent ? findArea(a.parent) : undefined);
export const neighborhoodsOf = (a: Area) => AREAS.filter((x) => x.parent === a.slug);
export const fullAreaName = (a: Area) => { const p = parentOf(a); return p && !a.name.includes(p.name) ? `${a.name}, ${p.name}` : `${a.name}, CA`; };

const norm = (s: string) => s.trim().toLowerCase();
const areaNames = (a: Area) => (a.cities ?? [a.name]).map(norm);

/** City and ZIP from a US postal address ending in "City, CA 90000". */
export function parseAddress(address: string | null | undefined): { city: string; zip: string | null } | null {
  const m = /(?:^|,)\s*([^,]+?),\s*(?:CA|California)\b\.?(?:\s+(\d{5}))?/i.exec(address ?? "");
  return m ? { city: norm(m[1]), zip: m[2] ?? null } : null;
}

export function addressInArea(area: Area, address: string | null | undefined): boolean {
  const p = parseAddress(address);
  if (!p) return false;
  if (areaNames(area).includes(p.city)) return true;
  return !!p.zip && p.city === norm(parentOf(area)?.name ?? "") && !!area.zips?.includes(p.zip);
}

/** Database pre-filter (a superset); `addressInArea` makes the exact decision. */
export function areaAddressFilter(area: Area): string {
  return [...(area.cities ?? [area.name]).map((c) => `%${c}, CA%`), ...(area.zips ?? []).map((z) => `%CA ${z}%`)].map((v) => `address.ilike."${v}"`).join(",");
}

export type AreaPlace = { id: string; name: string; area: string; description?: string | null; section: string; tag_label?: string | null; map_address?: string | null };
/** A place belongs to an area by its street address or, for places with several branches, by a listed neighborhood name. */
export function placeInArea(area: Area, p: Pick<AreaPlace, "area" | "map_address">): boolean {
  if (p.map_address) return addressInArea(area, p.map_address);
  const names = [...areaNames(area), norm(area.name)];
  return p.area.split("·").some((part) => names.includes(norm(part)));
}

// ---- Services ----
export const SERVICES = [
  { key: "grooming", label: "Groomers", one: "groomer", many: "groomers", types: ["grooming", "mobile grooming", "groomer", "mobile groomer", "spa"] },
  { key: "vet", label: "Vets & animal hospitals", one: "vet", many: "vets", types: ["veterinary", "vet", "veterinarian"] },
  { key: "walking", label: "Dog walkers & hikers", one: "dog walker or hiker", many: "dog walkers and hikers", types: ["walking", "walker", "hiker", "runner"] },
  { key: "care", label: "Boarding, daycare & sitters", one: "boarding, daycare or sitting provider", many: "boarding, daycare and sitting providers", types: ["boarding", "daycare", "pet sitting", "sitter"] },
  { key: "training", label: "Trainers", one: "trainer", many: "trainers", types: ["training", "trainer", "behaviorist"] },
  { key: "store", label: "Pet stores & food", one: "pet store", many: "pet stores", types: ["pet store", "food", "retail"] },
  { key: "other", label: "More pet services", one: "other pet service", many: "other pet services", types: [] },
] as const;
export type ServiceKey = (typeof SERVICES)[number]["key"];
export const serviceOf = (category: string | null | undefined): ServiceKey => {
  const c = norm(category ?? "").replace(/_/g, " ");
  return SERVICES.find((s) => (s.types as readonly string[]).includes(c))?.key ?? "other";
};

export type AreaPro = { id: string; name: string; category: string; address?: string | null; phone?: string | null; href?: string; network: "pawbucks" | "public" };
/** Test accounts are real approved records, but must never be published on search-engine pages. */
const isTest = (name: string) => /^test\b/i.test(name.trim());
export function prosInArea<T extends AreaPro>(area: Area, pros: T[]): T[] {
  return pros.filter((p) => p.name && !isTest(p.name) && addressInArea(area, p.address))
    .sort((a, b) => (a.network === b.network ? a.name.localeCompare(b.name) : a.network === "pawbucks" ? -1 : 1));
}
/** Walkers, hikers, sitters and mobile groomers often register a home address, so only their city is shown. */
export function publicAddress(p: Pick<AreaPro, "category" | "address">): string | null {
  if (!p.address) return null;
  const c = norm(p.category).replace(/_/g, " ");
  if (!["walking", "walker", "hiker", "runner", "pet sitting", "sitter", "mobile grooming", "mobile groomer"].includes(c)) return p.address;
  const m = /([^,]+,\s*(?:CA|California)\b(?:\s+\d{5})?)/i.exec(p.address);
  return m ? m[1].trim() : null;
}
export const serviceCounts = (pros: AreaPro[]) => SERVICES.map((s) => ({ ...s, count: pros.filter((p) => serviceOf(p.category) === s.key).length })).filter((s) => s.count > 0);

/** The closest other areas, by straight-line distance. */
export function nearbyAreas(area: Area, limit = 6): Area[] {
  const d = (b: Area) => Math.hypot(b.lat - area.lat, (b.lng - area.lng) * Math.cos((area.lat * Math.PI) / 180));
  return AREAS.filter((b) => b.slug !== area.slug && b.slug !== area.parent && b.parent !== area.slug).sort((a, b) => d(a) - d(b)).slice(0, limit);
}
