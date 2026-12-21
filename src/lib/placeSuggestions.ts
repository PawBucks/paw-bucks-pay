import { z } from "zod";
import type { Tables } from "@/integrations/supabase/types";

export type PlaceSuggestion = Tables<"guide_place_suggestions">;
export const suggestionAmenities = ["Fenced", "Small dog area", "Water bowls", "Shade", "Outdoor patio", "Waste bags", "Nearby restrooms", "Dog treats"];
export const placeSuggestionSchema = z.object({
  name: z.string().trim().min(2, "Enter a place name (at least 2 characters).").max(120),
  section: z.enum(["parks", "beaches", "cafes"]),
  area: z.string().trim().min(2, "Enter the city or neighborhood.").max(160),
  address: z.string().trim().min(5, "Enter a street address or precise entrance location.").max(300),
  description: z.string().trim().min(10, "Tell us why this place is dog-friendly (at least 10 characters).").max(1500),
  amenities: z.array(z.string().trim().min(1).max(50)).max(12),
  leash_rules: z.string().trim().max(300),
  website_url: z.string().trim().max(500).refine(value => {
    if (!value) return true;
    try { const u = new URL(value); return u.protocol === "https:" && !u.username && !u.password; } catch { return false; }
  }, "Use a full https website address, or leave it blank."),
});
export type PlaceSuggestionInput = Required<z.infer<typeof placeSuggestionSchema>>;
export const emptyPlaceSuggestion: PlaceSuggestionInput = { name: "", section: "parks", area: "", address: "", description: "", amenities: [], leash_rules: "", website_url: "" };
