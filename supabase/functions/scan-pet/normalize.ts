// Turns the model's raw reading of a pet photo into the safe, bounded result the
// app shows and the profile fields it may fill in. Pure (no imports) so the same
// rules are covered by the app's tests.

export type ScanSpecies = "dog" | "cat" | "other";
export type ScanSize = "small" | "medium" | "large";
export type ConfidenceLevel = "high" | "medium" | "low";
export type UnusableReason = "no_pet" | "multiple_pets" | "unclear" | "not_a_photo";

export type ScanBreed = { name: string; confidence: number; level: ConfidenceLevel; reason: string };
export type ScanTraits = { energy: number; shedding: number; grooming: number; trainability: number; heat_sensitivity: number };

export type PetScan = {
  species: ScanSpecies;
  species_label: string;
  headline: string;
  is_mixed: boolean;
  breeds: ScanBreed[];
  size: ScanSize | null;
  weight_lb: { min: number; max: number } | null;
  life_stage: "baby" | "young" | "adult" | "senior" | null;
  age_estimate: string;
  coat: { color_markings: string; length: string; texture: string };
  identifying_features: string;
  collar_description: string;
  traits: ScanTraits;
  care: { exercise_minutes_per_day: number | null; grooming_every_weeks: number | null; notes: string[]; ask_your_vet: string[] };
  summary: string;
  suggested_care: { label: string; query: string }[];
  /** Values the add-a-pet form may be filled with. Empty string means "leave blank". */
  profile: {
    type: ScanSpecies; breed: string; size: string; color_markings: string;
    age_estimate: string; identifying_features: string; collar_description: string;
  };
};

export type ScanOutcome =
  | { ok: true; scan: PetScan }
  | { ok: false; reason: UnusableReason; message: string };

export const UNUSABLE_MESSAGES: Record<UnusableReason, string> = {
  no_pet: "We couldn't find a pet in that photo. Try one where your pet is the main subject.",
  multiple_pets: "We can see more than one pet. Use a photo with just one so the details are right.",
  unclear: "That photo is too dark, blurry or far away to read. Try good light with your pet's face and body visible.",
  not_a_photo: "That looks like a drawing, toy or screenshot. Use a real photo of your pet.",
};

/** A breed is written onto the profile only at or above this confidence. */
export const BREED_FILL_MIN = 60;
/** A mix is named after its leading breed only at or above this confidence. */
export const MIX_FILL_MIN = 45;

// Care needs the scan may point to; each query is one the pet-care search understands.
const CARE: Record<string, { label: string; query: string }> = {
  grooming: { label: "Grooming", query: "Groomer" },
  walking: { label: "Dog walking", query: "Dog walker" },
  training: { label: "Training", query: "Training" },
  vet: { label: "Vet care", query: "Vet" },
  daycare: { label: "Daycare & boarding", query: "Daycare" },
  food: { label: "Food & treats", query: "Pet food" },
};

const text = (v: unknown, max: number) =>
  String(v ?? "").replace(/[\u0000-\u001f<>]/g, " ").replace(/https?:\/\/\S+/gi, "").replace(/\s+/g, " ").trim().slice(0, max);
const int = (v: unknown, lo: number, hi: number): number | null => {
  const n = Math.round(Number(v));
  return Number.isFinite(n) ? Math.min(hi, Math.max(lo, n)) : null;
};
const list = (v: unknown, max: number, len: number) =>
  (Array.isArray(v) ? v : []).map((x) => text(x, len)).filter(Boolean).slice(0, max);
const pick = <T extends string>(v: unknown, allowed: readonly T[]): T | null =>
  allowed.includes(v as T) ? (v as T) : null;

export const confidenceLevel = (c: number): ConfidenceLevel => (c >= 75 ? "high" : c >= 45 ? "medium" : "low");

// deno-lint-ignore no-explicit-any
export function normalizeScan(raw: any): ScanOutcome {
  const fail = (reason: UnusableReason): ScanOutcome => ({ ok: false, reason, message: UNUSABLE_MESSAGES[reason] });
  if (!raw || typeof raw !== "object") return fail("unclear");

  const status = pick(raw.photo_status, ["ok", "no_pet", "multiple_pets", "unclear", "not_a_photo"] as const);
  if (!status) return fail("unclear");
  if (status !== "ok") return fail(status);
  const species = pick(raw.species, ["dog", "cat", "other"] as const);
  if (!species) return fail("no_pet");

  const seen = new Set<string>();
  const breeds: ScanBreed[] = (Array.isArray(raw.breeds) ? raw.breeds : [])
    // deno-lint-ignore no-explicit-any
    .map((b: any) => ({ name: text(b?.name, 60), confidence: int(b?.confidence, 0, 100) ?? 0, reason: text(b?.reason, 160) }))
    .filter((b: { name: string; confidence: number }) => {
      const key = b.name.toLowerCase();
      if (!b.name || b.confidence < 5 || seen.has(key)) return false;
      seen.add(key);
      return true;
    })
    .sort((a: { confidence: number }, b: { confidence: number }) => b.confidence - a.confidence)
    .slice(0, 3)
    .map((b: { name: string; confidence: number; reason: string }) => ({ ...b, level: confidenceLevel(b.confidence) }));

  const top = breeds[0];
  const isMixed = raw.is_mixed === true;
  const otherName = text(raw.other_species, 40);
  const speciesLabel = species === "other" ? (otherName ? otherName[0].toUpperCase() + otherName.slice(1) : "Pet") : species === "dog" ? "Dog" : "Cat";

  // What goes on the profile: a name only when the photo supports it.
  let breed = "";
  if (top && !isMixed && top.confidence >= BREED_FILL_MIN) breed = top.name;
  else if (top && isMixed && top.confidence >= MIX_FILL_MIN) breed = /\bmix\b/i.test(top.name) ? top.name : `${top.name} mix`;
  else if (species === "other") breed = otherName ? speciesLabel : "";
  else breed = "Mixed breed";
  const headline = breed || speciesLabel;

  const size = pick(raw.size, ["small", "medium", "large"] as const);
  const wMin = int(raw.weight_lb_min, 0, 400);
  const wMax = int(raw.weight_lb_max, 0, 400);
  const weight = wMin && wMax && wMax >= wMin ? { min: wMin, max: wMax } : null;
  const trait = (v: unknown) => int(v, 1, 5) ?? 3;

  const colour = text(raw.color_markings, 120);
  const features = text(raw.identifying_features, 240);
  const collar = text(raw.collar_description, 120);
  const age = text(raw.age_estimate, 60);

  const scan: PetScan = {
    species,
    species_label: speciesLabel,
    headline,
    is_mixed: isMixed,
    breeds,
    size,
    weight_lb: weight,
    life_stage: pick(raw.life_stage, ["baby", "young", "adult", "senior"] as const),
    age_estimate: age,
    coat: { color_markings: colour, length: text(raw.coat_length, 20), texture: text(raw.coat_texture, 40) },
    identifying_features: features,
    collar_description: collar,
    traits: {
      energy: trait(raw.traits?.energy), shedding: trait(raw.traits?.shedding), grooming: trait(raw.traits?.grooming),
      trainability: trait(raw.traits?.trainability), heat_sensitivity: trait(raw.traits?.heat_sensitivity),
    },
    care: {
      exercise_minutes_per_day: int(raw.exercise_minutes_per_day, 0, 240) || null,
      grooming_every_weeks: int(raw.grooming_every_weeks, 0, 52) || null,
      notes: list(raw.care_notes, 4, 180),
      ask_your_vet: list(raw.ask_your_vet, 3, 140),
    },
    summary: text(raw.summary, 280),
    suggested_care: [...new Set((Array.isArray(raw.suggested_care) ? raw.suggested_care : []) as string[])]
      .filter((k) => CARE[k] && (k !== "walking" || species === "dog")).slice(0, 3).map((k) => CARE[k]),
    profile: {
      type: species, breed, size: size ?? "", color_markings: colour, age_estimate: age,
      identifying_features: features, collar_description: collar,
    },
  };
  return { ok: true, scan };
}
