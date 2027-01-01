import { describe, expect, it } from "vitest";
import { mergeItems, pageItems, robotsAllows, siteHours, siteLinks, sitePageUrl } from "../../supabase/functions/_shared/pet-pro-site";
import { websiteLine } from "@/lib/careSearch";

const URL_ = "https://pawsgrooming.com/services";
const read = (html: string) => pageItems(html, URL_).map((i) => [i.section, i.label, i.price]);

describe("reading a business's website", () => {
  it("keeps a price only with the item the page puts it with", () => {
    expect(read(`<h2>Baths</h2><div class="row"><div><p>$45+</p></div><div><p>Small breed</p></div></div><div class="row"><p>Large breed</p><p>from $65</p></div>
      <table><tr><td>Nail trim</td><td>$15</td><td>$20</td></tr></table><ul><li>Full groom starting at $85 - $120</li></ul>`)).toEqual([
      [null, "Baths", null], ["Baths", "Small breed", 45], [null, "Small breed", null], [null, "Large breed", null], ["Baths", "Large breed", 65],
      [null, "Nail trim", null], ["Baths", "Nail trim", 15], ["Baths", "Full groom", 85],
    ]);
    // Two items share one block, so the prices cannot be told apart.
    expect(read("<div><p>$20</p><p>Bath</p><p>$60</p><p>Groom</p></div>").filter((i) => i[2] != null)).toEqual([]);
  });
  it("ignores discounts, fees, services not offered and customer reviews", () => {
    expect(read("<p>$10 off your first groom</p><p>Late fee $25</p><p>We do not offer boarding</p><p>My dog loves the daycare here</p><p>Dog daycare</p>")).toEqual([[null, "Dog daycare", null]]);
  });
  it("stores a repeated line once and keeps the copy with a price", () => {
    const line = { label: "Nail Trim", section: null, page_url: URL_ };
    expect(mergeItems([{ ...line, price: null }, { ...line, label: "nail trim", price: 15 }])).toMatchObject([{ price: 15 }]);
  });
  it("shows hours only when they belong to this address", () => {
    const ld = (zip: string, closes: string) => `<script type="application/ld+json">${JSON.stringify({ "@type": "PetStore", address: { postalCode: zip }, openingHoursSpecification: [{ dayOfWeek: ["Monday", "Tuesday", "https://schema.org/Wednesday", "Thursday"], opens: "09:00", closes }] })}</script>`;
    const two = ld("90401", "17:00") + ld("90210", "20:00");
    expect(siteHours(two, "1 Main St, Santa Monica, CA 90401")).toEqual([1, 2, 3, 4].map((d) => ({ d, o: "09:00", c: "17:00" })));
    expect(siteHours(two, "Los Angeles, CA 90012")).toBeNull();
    expect(siteHours(two)).toBeNull();
  });
  it("follows robots.txt and reads only public business websites", () => {
    const txt = "User-agent: *\nDisallow: /private\nAllow: /private/menu\n\nUser-agent: BadBot\nDisallow: /";
    expect([robotsAllows(txt, "/services"), robotsAllows(txt, "/private/x"), robotsAllows(txt, "/private/menu")]).toEqual([true, false, true]);
    expect(robotsAllows("User-agent: PawBucksBot\nDisallow: /", "/")).toBe(false);
    expect(sitePageUrl("https://paws.com/la?utm_source=gmb&id=2")).toBe("https://paws.com/la?id=2");
    for (const bad of ["http://127.0.0.1/", "http://localhost/", "https://db.internal/", "https://paws.com:8443/", "https://www.facebook.com/paws", "file:///etc/passwd"]) expect(sitePageUrl(bad)).toBeNull();
  });
  it("picks price and service pages on the same site", () => {
    expect(siteLinks(`<a href="/blog/grooming-tips">b</a><a href="/grooming">g</a><a href="/pricing#top">p</a><a href="https://other.com/prices">o</a>`, "https://paws.com/").next).toEqual(["https://paws.com/pricing", "https://paws.com/grooming"]);
  });
  it("says where the information came from", () => {
    expect(websiteLine({ source: "public", site_offer: "Nail trim", price_from: 15, site_checked_at: "2027-01-01T20:00:00Z" })).toBe("On their website: Nail trim, from $15.00 (checked Jan 1)");
    expect(websiteLine({ source: "network", site_offer: "Nail trim" })).toBeNull();
  });
});
