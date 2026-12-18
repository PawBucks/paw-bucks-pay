// Pure Google Places response mapping. Search results are not cached; a published listing keeps the place ID so it is never imported twice.
export type GooglePlace = {
  id?: unknown;
  displayName?: { text?: unknown };
  formattedAddress?: unknown;
  nationalPhoneNumber?: unknown;
  websiteUri?: unknown;
  googleMapsUri?: unknown;
};

const text = (value: unknown, max: number) => String(value ?? "").replace(/\s+/g, " ").trim().slice(0, max);
const webUrl = (value: unknown) => {
  try {
    const url = new URL(String(value ?? ""));
    return url.protocol === "https:" || url.protocol === "http:" ? url.toString() : "";
  } catch {
    return "";
  }
};

/** Only fields needed for an admin review are returned; coordinates, ratings and reviews are not requested. */
export function candidateFromGooglePlace(place: GooglePlace, category: string) {
  const id = text(place.id, 200);
  const business_name = text(place.displayName?.text, 200);
  if (!id || business_name.length < 2) return null;
  const source_url = webUrl(place.googleMapsUri) || `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(business_name)}&query_place_id=${encodeURIComponent(id)}`;
  return {
    business_name,
    category,
    address: text(place.formattedAddress, 300),
    phone: text(place.nationalPhoneNumber, 40),
    website_url: webUrl(place.websiteUri),
    source_url,
    google_place_id: /^[A-Za-z0-9_-]{5,200}$/.test(id) ? id : undefined,
  };
}
