import { readFileSync } from "fs";
import { describe, expect, it } from "vitest";
import { AREAS, addressInArea, areaPath, findArea, parseAddress, placeInArea, prosInArea, publicAddress, serviceOf } from "@/lib/areas";
import { BREEDS, breedGuide, findBreed } from "@/lib/breeds";
import { CAT_BREEDS, CAT_DATASET, catBreedGuide, findCatBreed } from "@/lib/catBreeds";
import { areaHtml, areaMeta, breedMeta, catBreedHtml, catBreedMeta, localSeoPaths, renderLocalPage } from "@/lib/localSeo";

const pro = (over: object) => ({ id: "1", name: "Bark & Co", category: "grooming", address: "1 Main St, Santa Monica, CA 90401", network: "public" as const, href: "/pros/1", ...over });

describe("area matching", () => {
  it("reads the city and ZIP from the address formats in use", () => {
    expect(parseAddress("3013 Lincoln Blvd, Santa Monica, CALIFORNIA 90405")).toEqual({ city: "santa monica", zip: "90405" });
    expect(parseAddress("Seal Beach, CA 90740")).toEqual({ city: "seal beach", zip: "90740" });
    expect(parseAddress(null)).toBeNull();
  });
  it("keeps Pasadena and South Pasadena apart", () => {
    expect(addressInArea(findArea("pasadena")!, "1 Mission St, South Pasadena, CA 91030")).toBe(false);
    expect(addressInArea(findArea("south-pasadena")!, "1 Mission St, South Pasadena, CA 91030")).toBe(true);
  });
  it("uses a neighborhood ZIP only inside its own city", () => {
    const hollywood = findArea("hollywood")!;
    expect(addressInArea(hollywood, "7357 Sunset Blvd, Los Angeles, CA 90046")).toBe(true);
    expect(addressInArea(hollywood, "7870 Santa Monica Blvd, West Hollywood, CA 90046")).toBe(false);
  });
  it("matches multi-branch places by neighborhood name", () => {
    expect(placeInArea(findArea("venice")!, { area: "Larchmont · Venice", map_address: null })).toBe(true);
    expect(placeInArea(findArea("malibu")!, { area: "Larchmont · Venice", map_address: null })).toBe(false);
  });
});

describe("what gets published", () => {
  it("never publishes test accounts, and lists members first", () => {
    const out = prosInArea(findArea("santa-monica")!, [pro({}), pro({ id: "2", name: "Test Merchant" }), pro({ id: "3", name: "Zed Pets", network: "pawbucks" })]);
    expect(out.map((p) => p.name)).toEqual(["Zed Pets", "Bark & Co"]);
  });
  it("hides street addresses of walkers and other mobile pros", () => {
    expect(publicAddress(pro({ category: "hiker", address: "12 Home St, Los Angeles, CA 90066" }))).toBe("Los Angeles, CA 90066");
    expect(publicAddress(pro({}))).toBe("1 Main St, Santa Monica, CA 90401");
  });
  it("groups stored category spellings", () => {
    expect([serviceOf("mobile_groomer"), serviceOf("pet sitting"), serviceOf("hiker"), serviceOf("pet_waste_removal")]).toEqual(["grooming", "care", "walking", "other"]);
  });
  it("escapes business names in the built page", () => {
    const html = areaHtml(findArea("santa-monica")!, [pro({ name: "<script>x</script>" })], []);
    expect(html).not.toContain("<script>");
  });
});

describe("page set", () => {
  it("has unique addresses, titles and descriptions that fit search results", () => {
    const paths = localSeoPaths();
    expect(new Set(paths).size).toBe(paths.length);
    const metas = [...AREAS.map((a) => areaMeta(a)), ...BREEDS.map(breedMeta), ...CAT_BREEDS.map(catBreedMeta)];
    expect(new Set(metas.map((m) => m.title)).size).toBe(metas.length);
    for (const m of metas) expect(m.description.length, m.canonical).toBeLessThanOrEqual(160);
  });
  it("is listed in the sitemap in full", () => {
    const sitemap = readFileSync("public/sitemap.xml", "utf-8");
    const listed = [...sitemap.matchAll(/<loc>https:\/\/pawbucks\.app(\/(?:pet-care|breeds|cat-breeds)[^<]*)<\/loc>/g)].map((m) => m[1]);
    expect(listed.sort()).toEqual(localSeoPaths().sort());
  });
  it("gives every neighborhood a real parent city", () => {
    for (const a of AREAS.filter((x) => x.parent)) expect(findArea(a.parent)?.parent, areaPath(a)).toBeUndefined();
    for (const a of AREAS.filter((x) => x.parent)) expect(findArea(a.parent), areaPath(a)).toBeDefined();
  });
  it("describes each built page by itself, not by the homepage", () => {
    const base = readFileSync("index.html", "utf-8");
    const area = findArea("santa-monica")!;
    const html = renderLocalPage(base, { meta: areaMeta(area, [pro({})]), html: areaHtml(area, [pro({})], []) });
    expect(html).toContain('<link rel="canonical" href="https://pawbucks.app/pet-care/santa-monica" />');
    expect(html.match(/<h1/g)).toHaveLength(1);
    expect(html.match(/<title>/g)).toHaveLength(1);
    expect(html).toContain("Bark &amp; Co");
  });
  it("never tells owners a doodle is an AKC breed and prices from the grooming library", () => {
    const doodle = breedGuide(findBreed("goldendoodle")!);
    expect(doodle.glance).toContainEqual(["Type", "Cross, not an AKC breed"]);
    expect(doodle.rec.priceUsd).toBe(143);
  });
  it("prices cats from local cat prices, never the dog table, and always says it is an estimate", () => {
    expect(CAT_BREEDS.length).toBeGreaterThanOrEqual(40);
    expect(CAT_BREEDS.length).toBeLessThanOrEqual(50);
    expect(catBreedGuide(findCatBreed("persian")!).rec).toEqual({ bathUsd: 100, haircutUsd: 145 });
    expect(catBreedGuide(findCatBreed("siamese")!).rec).toEqual({ bathUsd: 90, haircutUsd: 135 });
    expect(catBreedGuide(findCatBreed("sphynx")!).rec.haircutUsd).toBeNull();
    for (const b of CAT_BREEDS) expect(catBreedHtml(b), b.name).toContain("planning estimate, not a quote");
  });
  it("cites a source for every cat breed and credits the breed dataset", () => {
    for (const b of CAT_BREEDS) {
      expect(b.source?.url, b.name).toMatch(/^https:/);
      if (b.activity) expect(catBreedHtml(b), b.name).toContain(CAT_DATASET.url);
    }
  });
});
