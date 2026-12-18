// Guided search: when a pet owner searches something broad like "food", "treats" or
// "groomer", ask a few quick questions before recommending. Add a new entry to
// GUIDED_INTENTS to guide another product or service type.

export type ProductIntent = "supplements" | "toys" | "treats" | "food";
export type ServiceIntent = "grooming" | "walking" | "boarding" | "training";
export type GuidedIntent = ProductIntent | ServiceIntent;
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
  personality?: string | null;
  /** Active allergies recorded on the pet's profile. */
  allergies?: string[];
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

const SIZE_QUESTION: QualifierQuestion = {
  id: "size",
  prompt: "What size?",
  options: [
    { value: "small", label: "Small" },
    { value: "medium", label: "Medium" },
    { value: "large", label: "Large" },
  ],
};

const allergiesQuestion = (known: KnownPet): QualifierQuestion[] =>
  known.allergies?.length ? [] : [{
    id: "sensitivities",
    prompt: "Any allergies or sensitivities?",
    options: [
      { value: "none", label: "None that I know of" },
      { value: "food_allergies", label: "Food allergies" },
      { value: "sensitive_stomach", label: "Sensitive stomach" },
      { value: "on_medication", label: "Takes medication" },
    ],
  }];

type IntentConfig = { kind: "product" | "service"; label: string; plural: string; pattern: RegExp; questions: (known: KnownPet) => QualifierQuestion[] };

// Checked in this order: "chew toy" is a toy search, "dog treats" is not a food search.
export const GUIDED_INTENTS: Record<GuidedIntent, IntentConfig> = {
  supplements: {
    kind: "product", label: "supplements", plural: "supplements",
    pattern: /\b(supplements?|vitamins?|multivitamins?|probiotics?|glucosamine|fish oil|omega[- ]?3s?)\b/i,
    questions: (known) => [
      {
        id: "goal",
        prompt: "What do you want to support?",
        options: [
          { value: "joints", label: "Joints & mobility" },
          { value: "skin_coat", label: "Skin & coat" },
          { value: "digestion", label: "Digestion" },
          { value: "calming", label: "Calming" },
          { value: "general", label: "General wellness" },
        ],
      },
      {
        id: "form",
        prompt: "Which form is easiest?",
        options: [
          { value: "chews", label: "Soft chews" },
          { value: "powder", label: "Powder on food" },
          { value: "liquid", label: "Liquid or oil" },
          { value: "any", label: "No preference" },
        ],
      },
      ...allergiesQuestion(known),
    ],
  },
  toys: {
    kind: "product", label: "toys", plural: "toys",
    pattern: /\b(toys?|balls?|frisbees?|plush(?:ies)?|squeak(?:y|ers?)|tug|puzzles?|catnip)\b/i,
    questions: (known) => [
      ...(known.size ? [] : [SIZE_QUESTION]),
      {
        id: "play",
        prompt: known.name ? `How does ${known.name} like to play?` : "How do they like to play?",
        options: known.species === "cat"
          ? [
              { value: "chase", label: "Chase & pounce" },
              { value: "puzzle", label: "Puzzles & treats" },
              { value: "catnip", label: "Catnip & kickers" },
              { value: "solo", label: "Solo play" },
            ]
          : [
              { value: "fetch", label: "Fetch" },
              { value: "tug", label: "Tug" },
              { value: "chew", label: "Chewing" },
              { value: "puzzle", label: "Puzzles & treats" },
              { value: "cuddle", label: "Cuddle toys" },
            ],
      },
      ...(known.species === "cat" ? [] : [{
        id: "chew_strength",
        prompt: "How tough on toys?",
        options: [
          { value: "gentle", label: "Gentle" },
          { value: "average", label: "Average" },
          { value: "power", label: "Destroys everything" },
        ],
      }]),
    ],
  },
  treats: {
    kind: "product", label: "treats", plural: "treats",
    pattern: /\b(treats?|chews?|snacks?|biscuits?|jerky)\b/i,
    questions: () => [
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
    kind: "product", label: "food", plural: "food",
    pattern: /\b(foods?|kibble|diet|meals?|feed|feeding)\b/i,
    questions: () => [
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

  // Services come after products so "training treats" stays a treats search.
  grooming: {
    kind: "service", label: "groomer", plural: "groomers",
    pattern: /\b(groom(?:s|er|ers|ing)?|bath(?:s|ing)?|haircuts?|nail (?:trim|clip)\w*|de-?shed\w*)\b/i,
    questions: (known) => [
      ...(known.size ? [] : [SIZE_QUESTION]),
      {
        id: "groom_type",
        prompt: "What kind of visit?",
        options: [
          { value: "full_groom", label: "Full groom & haircut" },
          { value: "bath_brush", label: "Bath & brush" },
          { value: "deshed", label: "De-shedding" },
          { value: "nails", label: "Nails or quick tidy" },
        ],
      },
      {
        id: "handling",
        prompt: known.name ? `How is ${known.name} with grooming?` : "How are they with grooming?",
        options: [
          { value: "easygoing", label: "Easygoing" },
          { value: "nervous", label: "Nervous or wiggly" },
          { value: "first_time", label: "First time" },
          { value: "sensitive", label: "Sensitive skin or joints" },
        ],
      },
    ],
  },
  walking: {
    kind: "service", label: "walker", plural: "walkers",
    pattern: /\b(walk(?:s|er|ers|ing)?|hik(?:e|es|er|ers|ing))\b/i,
    questions: (known) => [
      ...(known.size ? [] : [SIZE_QUESTION]),
      {
        id: "outing",
        prompt: "What kind of outing?",
        options: [
          { value: "solo_walk", label: "Solo walk" },
          { value: "group_walk", label: "Group walk" },
          { value: "hike", label: "Trail hike" },
          { value: "potty_break", label: "Quick potty break" },
        ],
      },
      {
        id: "frequency",
        prompt: "How often?",
        options: [
          { value: "daily", label: "Most days" },
          { value: "weekly", label: "A few times a week" },
          { value: "occasional", label: "Now and then" },
        ],
      },
      {
        id: "energy",
        prompt: "Energy level?",
        options: [
          { value: "mellow", label: "Mellow" },
          { value: "average", label: "Average" },
          { value: "high", label: "Non-stop" },
        ],
      },
    ],
  },
  boarding: {
    kind: "service", label: "boarding or daycare", plural: "boarding or daycare",
    pattern: /\b(board(?:ing)?|day ?care|(?:pet|dog|cat|house) ?sitt(?:er|ers|ing)|sitt(?:er|ers|ing)|kennels?|pet hotel|overnight)\b/i,
    questions: (known) => [
      ...(known.size ? [] : [SIZE_QUESTION]),
      {
        id: "stay",
        prompt: "What do you need?",
        options: [
          { value: "overnight", label: "Overnight boarding" },
          { value: "daycare", label: "Daycare" },
          { value: "in_home", label: "Sitter at my home" },
          { value: "drop_in", label: "Drop-in visits" },
        ],
      },
      {
        id: "social",
        prompt: known.name ? `How is ${known.name} with other pets?` : "How are they with other pets?",
        options: [
          { value: "loves_groups", label: "Loves a group" },
          { value: "selective", label: "Picky about friends" },
          { value: "prefers_quiet", label: "Prefers quiet" },
        ],
      },
      {
        id: "care_needs",
        prompt: "Anything to keep in mind?",
        options: [
          { value: "none", label: "Nothing special" },
          { value: "medication", label: "Takes medication" },
          { value: "separation_anxiety", label: "Anxious when alone" },
          { value: "mobility", label: "Older or limited mobility" },
        ],
      },
    ],
  },
  training: {
    kind: "service", label: "trainer", plural: "trainers",
    pattern: /\b(train(?:er|ers|ing)?|obedience|puppy (?:class|school)\w*|behaviou?r\w*)\b/i,
    questions: () => [
      {
        id: "focus",
        prompt: "What do you want to work on?",
        options: [
          { value: "puppy_basics", label: "Puppy basics" },
          { value: "manners", label: "Obedience & manners" },
          { value: "leash", label: "Leash pulling" },
          { value: "reactivity", label: "Reactivity or fear" },
          { value: "separation_anxiety", label: "Anxious when alone" },
        ],
      },
      {
        id: "format",
        prompt: "Which format suits you?",
        options: [
          { value: "private", label: "Private sessions" },
          { value: "group", label: "Group classes" },
          { value: "board_train", label: "Board & train" },
          { value: "any", label: "No preference" },
        ],
      },
    ],
  },
};

export function detectGuidedIntent(query?: string | null): GuidedIntent | null {
  const q = (query ?? "").trim();
  if (q.length < 2) return null;
  for (const intent of Object.keys(GUIDED_INTENTS) as GuidedIntent[]) {
    if (GUIDED_INTENTS[intent].pattern.test(q)) return intent;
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

const SIZES = ["small", "medium", "large"];

export function knownFromPet(
  pet: {
    name?: string | null; type?: string | null; birthday?: string | null; size?: string | null; breed?: string | null;
    personality_type?: string | null; allergies?: string[] | null;
  },
  now: Date = new Date(),
): KnownPet {
  const species: Species = pet.type === "dog" || pet.type === "cat" ? pet.type : "other";
  const size = (pet.size ?? "").trim().toLowerCase();
  return {
    name: pet.name, species, lifeStage: lifeStageFromBirthday(pet.birthday, species, now),
    size: SIZES.includes(size) ? size : null, breed: pet.breed,
    personality: pet.personality_type || null,
    allergies: (pet.allergies ?? []).map((a) => a.trim()).filter(Boolean).slice(0, 10),
  };
}

const words = (v: string) => { const t = v.replace(/_/g, " ").trim(); return t ? t[0].toUpperCase() + t.slice(1) : ""; };

/** What the pet's profile already tells us, shown so the owner sees why fewer questions are asked. */
export function profileFacts(known: KnownPet): string[] {
  const stage = known.lifeStage === "young" ? (known.species === "cat" ? "Kitten" : known.species === "dog" ? "Puppy" : "Young") : known.lifeStage ? words(known.lifeStage) : null;
  return [
    known.species && known.species !== "other" ? words(known.species) : null,
    stage,
    known.size ? `${words(known.size)} size` : null,
    known.breed ? known.breed.trim() : null,
    known.personality ? `${words(known.personality)} personality` : null,
    known.allergies?.length ? `Allergies: ${known.allergies.join(", ")}` : null,
  ].filter(Boolean) as string[];
}

/** Questions still worth asking — anything the pet's profile already answers is skipped. */
export function questionsFor(intent: GuidedIntent, known: KnownPet = {}): QualifierQuestion[] {
  const list: QualifierQuestion[] = [];
  if (!known.species) list.push(SPECIES_QUESTION);
  if (!known.lifeStage) list.push(lifeStageQuestion(known.species));
  return [...list, ...GUIDED_INTENTS[intent].questions(known)];
}
