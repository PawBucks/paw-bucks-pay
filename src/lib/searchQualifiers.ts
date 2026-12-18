// Guided product search: when a pet owner searches something broad like "food" or
// "treats", ask a few quick questions before recommending. Add a new entry to
// PRODUCT_INTENTS to guide another product type (supplements, toys, shampoo…).

export type ProductIntent = "food" | "treats";
export type Species = "dog" | "cat" | "other";
export type LifeStage = "young" | "adult" | "senior";

export interface QualifierQuestion {
  id: string;
  prompt: string;
  options: { value: string; label: string }[];
}

export interface KnownPet {
  name?: string | null;
  species?: Species | null;
  lifeStage?: LifeStage | null;
  size?: string | null;
  breed?: string | null;
}

const SPECIES_QUESTION: QualifierQuestion = {
  id: "species",
  prompt: "Who is it for?",
  options: [
    { value: "dog", label: "Dog" },
    { value: "cat", label: "Cat" },
    { value: "other", label: "Another pet" },
  ],
};

const lifeStageQuestion = (species?: Species | null): QualifierQuestion => ({
  id: "life_stage",
  prompt: "How old?",
  options: [
    { value: "young", label: species === "cat" ? "Kitten" : species === "dog" ? "Puppy" : "Young" },
    { value: "adult", label: "Adult" },
    { value: "senior", label: "Senior" },
  ],
});

const NEEDS_QUESTION: QualifierQuestion = {
  id: "needs",
  prompt: "Anything to keep in mind?",
  options: [
    { value: "none", label: "Nothing special" },
    { value: "sensitive_stomach", label: "Sensitive stomach" },
    { value: "skin_allergies", label: "Skin or allergies" },
    { value: "weight", label: "Weight control" },
    { value: "grain_free", label: "Grain-free" },
  ],
};

export const PRODUCT_INTENTS: Record<ProductIntent, { label: string; pattern: RegExp; questions: QualifierQuestion[] }> = {
  // Treats is checked first so "dog treats" is not read as a food search.
  treats: {
    label: "treats",
    pattern: /\b(treats?|chews?|snacks?|biscuits?|jerky)\b/i,
    questions: [
      {
        id: "purpose",
        prompt: "What are they for?",
        options: [
          { value: "training", label: "Training rewards" },
          { value: "dental", label: "Dental chews" },
          { value: "long_lasting", label: "Long-lasting chews" },
          { value: "everyday", label: "Everyday snack" },
        ],
      },
      NEEDS_QUESTION,
    ],
  },
  food: {
    label: "food",
    pattern: /\b(foods?|kibble|diet|meals?|feed|feeding)\b/i,
    questions: [
      {
        id: "diet",
        prompt: "What kind of food?",
        options: [
          { value: "dry", label: "Dry kibble" },
          { value: "wet", label: "Wet or canned" },
          { value: "raw", label: "Raw or freeze-dried" },
          { value: "fresh", label: "Fresh or cooked" },
          { value: "any", label: "No preference" },
        ],
      },
      NEEDS_QUESTION,
    ],
  },
};

export function detectProductIntent(query?: string | null): ProductIntent | null {
  const q = (query ?? "").trim();
  if (q.length < 2) return null;
  for (const intent of Object.keys(PRODUCT_INTENTS) as ProductIntent[]) {
    if (PRODUCT_INTENTS[intent].pattern.test(q)) return intent;
  }
  return null;
}

/** Life stage from a birthday: under 1 year is young; dogs are senior at 7, cats at 10. */
export function lifeStageFromBirthday(birthday?: string | null, species?: Species | null, now: Date = new Date()): LifeStage | null {
  if (!birthday) return null;
  const born = new Date(birthday);
  if (Number.isNaN(born.getTime()) || born > now) return null;
  const years = (now.getTime() - born.getTime()) / (365.25 * 24 * 60 * 60 * 1000);
  if (years < 1) return "young";
  return years >= (species === "cat" ? 10 : 7) ? "senior" : "adult";
}

export function knownFromPet(
  pet: { name?: string | null; type?: string | null; birthday?: string | null; size?: string | null; breed?: string | null },
  now: Date = new Date(),
): KnownPet {
  const species: Species = pet.type === "dog" || pet.type === "cat" ? pet.type : "other";
  return { name: pet.name, species, lifeStage: lifeStageFromBirthday(pet.birthday, species, now), size: pet.size, breed: pet.breed };
}

/** Questions still worth asking — anything the pet's profile already answers is skipped. */
export function questionsFor(intent: ProductIntent, known: KnownPet = {}): QualifierQuestion[] {
  const list: QualifierQuestion[] = [];
  if (!known.species) list.push(SPECIES_QUESTION);
  if (!known.lifeStage) list.push(lifeStageQuestion(known.species));
  return [...list, ...PRODUCT_INTENTS[intent].questions];
}
