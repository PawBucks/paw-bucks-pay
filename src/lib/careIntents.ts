// Care needs a new pet parent can pick during setup. Each one maps to a search
// that the pet-care search already understands, so setup ends on matching local pros.
export const CARE_INTENTS = [
  { label: "Dog walking", query: "Dog walker" },
  { label: "Hikes", query: "Dog hikes" },
  { label: "Grooming", query: "Groomer" },
  { label: "Vet care", query: "Vet" },
  { label: "Daycare & boarding", query: "Daycare" },
  { label: "Training", query: "Training" },
  { label: "Food & treats", query: "Pet food" },
] as const;

/** Where a pet parent lands after adding a pet: local pros matching what they need. */
export function afterPetSetupPath(query?: string | null): string {
  const q = (query ?? "").trim();
  return q ? `/discover?q=${encodeURIComponent(q)}` : "/discover";
}
