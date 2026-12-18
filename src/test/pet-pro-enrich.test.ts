import { describe, expect, it } from "vitest";
import { candidatesFromSearch, extractContactLinks, isDirectoryUrl } from "../../supabase/functions/_shared/pet-pro-extract";
import { confirmGoogleCandidateFromWebsite, isGoogleCandidate, mergeDetails, normalizeImportRow } from "@/lib/petPros";
import { candidateFromGooglePlace } from "../../supabase/functions/_shared/google-places";

describe("public pet pro research", () => {
  it("keeps a business's own website and drops directory and social pages", () => {
    const out = candidatesFromSearch([
      { url: "https://www.yelp.com/search?find_desc=dog+groomers", title: "Top 10 Best Dog Groomers" },
      { url: "https://www.instagram.com/pawsgrooming/", title: "Paws Grooming (@pawsgrooming)" },
      { url: "https://www.pawsgrooming.com/services", title: "Paws Grooming | Santa Monica Dog Groomer" },
      { url: "https://pawsgrooming.com/contact", title: "Contact - Paws Grooming" },
      { url: "https://petlistings.example/us/ca/groomers/wag-spa", title: "Wag Spa, Santa Monica, CA: Hours" },
    ], "grooming");
    // A deep page on another site stays a candidate, but its home page is not assumed to be the business's website.
    expect(out[1]).toMatchObject({ business_name: "Wag Spa, Santa Monica, CA: Hours", website_url: "" });
    expect(out).toHaveLength(2);
    expect(out[0]).toMatchObject({ business_name: "Paws Grooming", category: "grooming", website_url: "https://www.pawsgrooming.com/", source_url: "https://www.pawsgrooming.com/services" });
    expect(isDirectoryUrl("https://m.facebook.com/pawsgrooming")).toBe(true);
  });

  it("finds social, booking and contact links on a business page", () => {
    expect(extractContactLinks([
      "https://www.pawsgrooming.com/about", "https://www.instagram.com/p/Cabc123/", "https://www.instagram.com/paws.grooming/?hl=en",
      "https://www.facebook.com/sharer/sharer.php?u=x", "https://m.facebook.com/PawsGroomingLA/", "https://www.tiktok.com/@pawsgrooming?lang=en",
      "https://booking.moego.pet/ol/book?name=paws#top", "tel:+13105550123", "mailto:Hello@PawsGrooming.com?subject=Hi",
    ])).toEqual({
      instagram_url: "https://www.instagram.com/paws.grooming", facebook_url: "https://www.facebook.com/PawsGroomingLA", tiktok_url: "https://www.tiktok.com/@pawsgrooming",
      booking_url: "https://booking.moego.pet/ol/book?name=paws", phone: "(310) 555-0123", email: "hello@pawsgrooming.com",
    });
  });

  it("ignores look-alike hosts and posts that are not profiles", () => {
    expect(extractContactLinks(["https://instagram.com.evil.example/paws", "https://www.instagram.com/reel/abc/", "https://tiktok.com/discover", "http://calendly.com/paws", "tel:555"])).toEqual({});
  });

  it("drops social links that do not point at that service when importing", () => {
    const row = normalizeImportRow({ name: "Paws", source_url: "https://paws.example", instagram: "https://evil.example/paws", tiktok: "tiktok.com/@paws", facebook_url: "facebook.com/pawsla", booking_url: "http://paws.example/book" });
    expect(row).toMatchObject({ tiktok_url: "https://www.tiktok.com/@paws", facebook_url: "https://www.facebook.com/pawsla" });
    expect(row?.instagram_url).toBeUndefined(); expect(row?.booking_url).toBeUndefined();
  });

  it("fills only empty fields from a website lookup", () => {
    expect(mergeDetails({ business_name: "Paws", phone: "(310) 555-0000", address: "" }, { phone: "(310) 555-9999", address: "12 Main St, Santa Monica, CA", instagram_url: "https://www.instagram.com/paws", business_name: "Other" }))
      .toEqual({ business_name: "Paws", phone: "(310) 555-0000", address: "12 Main St, Santa Monica, CA", instagram_url: "https://www.instagram.com/paws" });
  });

  it("maps only the Google fields needed for transient review", () => {
    const place = { id: "place-123", displayName: { text: "Paws Grooming" }, formattedAddress: "1 Main St", nationalPhoneNumber: "(310) 555-0100", websiteUri: "https://paws.example/", googleMapsUri: "https://maps.google.com/?cid=123", location: { latitude: 34 }, rating: 5 };
    const row = candidateFromGooglePlace(place, "grooming");
    expect(row).toEqual({ business_name: "Paws Grooming", category: "grooming", address: "1 Main St", phone: "(310) 555-0100", website_url: "https://paws.example/", source_url: "https://maps.google.com/?cid=123" });
    expect(row).not.toHaveProperty("location");
    expect(row).not.toHaveProperty("rating");
  });

  it("replaces every Google-sourced detail with own-website confirmation", () => {
    const google = candidateFromGooglePlace({ id: "place-123", displayName: { text: "Google Name" }, formattedAddress: "1 Google Way", nationalPhoneNumber: "(310) 555-0100", websiteUri: "https://paws.example/" }, "grooming")!;
    expect(isGoogleCandidate(google)).toBe(true);
    const confirmed = confirmGoogleCandidateFromWebsite(google, { url: "https://paws.example/", business_name: "Paws From Site", address: "2 Independent Ave", phone: "(424) 555-0100", instagram_url: "https://www.instagram.com/paws" });
    expect(confirmed).toMatchObject({ business_name: "Paws From Site", address: "2 Independent Ave", phone: "(424) 555-0100", source_url: "https://paws.example/", website_url: "https://paws.example/", instagram_url: "https://www.instagram.com/paws" });
    expect(JSON.stringify(confirmed)).not.toContain("Google Name");
    expect(JSON.stringify(confirmed)).not.toContain("1 Google Way");
    expect(isGoogleCandidate(confirmed)).toBe(false);
  });
});
