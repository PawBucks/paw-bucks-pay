/** Cat breed guides. Read at build time too: no browser code and no "@/" imports. */
import { breedSlug, type GuideSection } from "./breeds";

export type CatCoat = "short" | "long" | "curly" | "hairless";
type Source = { label: string; url: string };
type Activity = "Low" | "Moderate" | "High";
export type CatBreed = {
  name: string; slug: string; coat: CatCoat;
  /** Shorthair and longhair varieties are both recognized. */
  both?: boolean;
  size: string; life: string; temperament?: string; activity?: Activity;
  weight?: string; brushing?: string; shedding?: string;
  /** Coat advice specific to this breed, in our words, from `source`. */
  care?: string; source?: Source;
};

const VCA = { label: "VCA Animal Hospitals", url: "https://vcahospitals.com/know-your-pet/grooming-and-coat-care-for-your-cat" };
const VCA_NAILS = { label: "VCA on cat nail trims", url: "https://vcahospitals.com/know-your-pet/how-to-trim-a-cats-nails" };
const VCA_MATS = { label: "VCA on long-haired cats", url: "https://vcahospitals.com/pediatric/kitten/health-wellness/how-to-groom-a-long-haired-cat" };
const ASPCA = { label: "ASPCA cat grooming tips", url: "https://www.aspca.org/pet-care/cat-care/cat-grooming-tips" };
/** CC BY 4.0: attribution is required wherever its figures appear. */
export const CAT_DATASET = { label: "Caceres Rossi, Cat Breeds dataset based on TICA (CC BY 4.0)", url: "https://doi.org/10.5281/zenodo.24538646" };
const petmd = (slug: string, name: string): Source => ({ label: `PetMD ${name} guide`, url: `https://www.petmd.com/cat/breeds/${slug}` });

type Row = Omit<CatBreed, "slug" | "source"> & { petmd?: string; source?: Source };
// Size, lifespan, temperament and activity: CAT_DATASET. Weight, shedding and coat care: the PetMD page named on each row.
const ROWS: Row[] = [
  { name: "Abyssinian", coat: "short", size: "Medium", life: "14–17 years", temperament: "Playful", activity: "High", weight: "8–12 lb", brushing: "Weekly", shedding: "Low", petmd: "abyssinian", care: "Abyssinians shed little, and one brushing session a week is enough to keep the coat in shape." },
  { name: "American Bobtail", coat: "short", both: true, size: "Medium to large", life: "11–15 years", temperament: "Affectionate", activity: "Moderate", petmd: "c_ct_american_bobtail", care: "This breed has an all-weather double coat, so expect loose undercoat as well as the longer outer hair when you brush." },
  { name: "American Curl", coat: "short", both: true, size: "Small to medium", life: "10–20 years", temperament: "Playful", activity: "Moderate", weight: "5–10 lb", brushing: "Weekly", petmd: "american-curl", care: "A weekly brush or comb keeps the coat sleek. The curled ears are what need the extra attention, so ask a groomer to handle them gently." },
  { name: "American Shorthair", coat: "short", size: "Medium", life: "15–20 years", temperament: "Gentle", activity: "Moderate", weight: "6–15 lb", brushing: "Weekly", shedding: "Low", petmd: "american-shorthair", care: "American Shorthairs do not shed much. A weekly session at home collects loose hair and keeps mats away." },
  { name: "American Wirehair", coat: "curly", size: "Medium", life: "14–18 years", temperament: "Gentle", activity: "Moderate", petmd: "c_ct_american_wirehair", care: "The springy, crimped hair needs a different approach. Many breeders suggest a gentle bath with mild shampoo instead of brushing, then a towel or air dry. Do not brush or comb the coat while it is wet." },
  { name: "Balinese", coat: "long", size: "Medium", life: "10–20 years", temperament: "Playful", activity: "High", weight: "5–8 lb", brushing: "Weekly", petmd: "balinese", care: "Despite the length, the Balinese coat is easy to manage. A weekly combing lifts out loose hair." },
  { name: "Bengal", coat: "short", size: "Medium to large", life: "12–20 years", temperament: "Playful", activity: "High", weight: "8–15 lb", brushing: "Weekly", shedding: "Low", petmd: "bengal", care: "The short, single-layered coat needs only a weekly brush. Regular baths are not necessary, although many Bengals enjoy water." },
  { name: "Birman", coat: "long", size: "Medium to large", life: "9–15 years", temperament: "Playful", activity: "Moderate", weight: "About 12 lb", brushing: "A few times a week", petmd: "birman", care: "Birman hair tangles less than most long coats. A slicker brush a few times a week cuts down on shedding, hairballs and mats." },
  { name: "Bombay", coat: "short", size: "Medium to large", life: "12–16 years", temperament: "Affectionate", activity: "Moderate", weight: "7–12 lb", brushing: "Occasional", petmd: "bombay", care: "Bombays usually keep their short coats clean without help. A soft brush is welcome but not essential." },
  { name: "British Shorthair", coat: "short", size: "Medium to large", life: "12–20 years", temperament: "Gentle", activity: "Low", weight: "Up to 17 lb", brushing: "Regular", petmd: "british-shorthair", care: "Regular brushing keeps shedding down and stops this dense coat from matting." },
  { name: "Burmese", coat: "short", size: "Medium to large", life: "12–16 years", temperament: "Affectionate", activity: "Moderate", weight: "8–15 lb", brushing: "Weekly", shedding: "Low", petmd: "burmese", care: "The fine, short coat sheds less than most. Brush once a week, and start young so handling stays easy as your cat ages." },
  { name: "Burmilla", coat: "short", both: true, size: "Medium", life: "15–18 years", temperament: "Playful", activity: "Moderate", brushing: "Weekly or more", shedding: "High", petmd: "c_ct_burmilla_cat", care: "Burmillas have an undercoat and shed a lot. Brush thoroughly at least once a week to clear dead hair." },
  { name: "Chartreux", coat: "short", size: "Medium", life: "8–15 years", temperament: "Gentle", activity: "Moderate", weight: "6–12 lb", petmd: "chartreux", care: "Chartreux cats need little hair care. Regular nail trims and tooth brushing are the main jobs." },
  { name: "Cornish Rex", coat: "curly", size: "Small", life: "9–13 years", temperament: "Playful", activity: "High", weight: "6–10 lb", shedding: "Low", petmd: "cornish-rex", care: "A Cornish Rex has only the soft down layer of fur. Cats with very thin coats can turn greasy and may need a bath every week or two, while others rarely need one. Use a cat-safe shampoo." },
  { name: "Cymric", coat: "long", size: "Medium", life: "10–16 years", temperament: "Affectionate", activity: "Moderate", petmd: "c_ct_cymric", care: "The Cymric is the long-haired Manx. Its silky coat sits over a thick, woolly undercoat, so comb down to the base rather than skimming the surface." },
  { name: "Devon Rex", coat: "curly", size: "Medium", life: "14–17 years", temperament: "Playful", activity: "Moderate", weight: "6–9 lb", shedding: "Low", petmd: "devon-rex", care: "Devon Rex cats shed less than most, but they still shed. Keep brushing gentle on the short, fuzzy curls." },
  { name: "Egyptian Mau", coat: "short", size: "Medium", life: "10–15 years", temperament: "Playful", activity: "High", weight: "8–14 lb", brushing: "1–2 times a week", shedding: "Average", petmd: "egyptian-mau", care: "One or two brushing sessions a week suit the Mau's coat. Baths are not necessary." },
  { name: "Exotic Shorthair", coat: "short", size: "Medium", life: "8–11 years", temperament: "Gentle", activity: "Low", weight: "10–12 lb", brushing: "Weekly", petmd: "exotic-shorthair", care: "Brush the dense, plush coat weekly, and more often in spring when shedding picks up. The flat face can leave tear stains, so wipe around the eyes gently." },
  { name: "Havana Brown", coat: "short", size: "Medium", life: "8–13 years", temperament: "Playful", activity: "High", weight: "About 10 lb", brushing: "Weekly", shedding: "Very low", petmd: "havana-brown", care: "The glossy coat sheds very little. A weekly brush removes loose hair and spreads natural oils." },
  { name: "Himalayan", coat: "long", size: "Medium", life: "8–11 years", temperament: "Gentle", activity: "Low", weight: "7–12 lb", brushing: "Daily", petmd: "himalayan", care: "Comb every day with a tool that reaches the thick undercoat. Skipped days can lead to large, painful mats that need a professional. Some Himalayans also need regular baths." },
  { name: "Japanese Bobtail", coat: "short", both: true, size: "Medium", life: "9–13 years", temperament: "Playful", activity: "High", petmd: "c_ct_japanese_bobtail", care: "The coat is soft and silky. Be gentle around the short, curled tail, and tell your groomer about it before the first visit." },
  { name: "Korat", coat: "short", size: "Small to medium", life: "15–20 years", temperament: "Playful", activity: "High", weight: "Up to 10 lb", brushing: "Weekly", shedding: "Low", petmd: "korat", care: "The single coat sheds lightly and is not prone to mats. A weekly brush is likely all it needs." },
  { name: "LaPerm", coat: "curly", both: true, size: "Small to medium", life: "12–15 years", temperament: "Gentle", activity: "High", weight: "6–12 lb", shedding: "Low", petmd: "c_ct_laperm", care: "LaPerm curls range from soft waves to tight ringlets and shed lightly. The length can change with the season, so adjust how often you comb." },
  { name: "Lykoi", coat: "hairless", size: "Small to medium", life: "12–15 years", temperament: "Affectionate", activity: "High", weight: "6–12 lb", shedding: "Molts", petmd: "lykoi", care: "Lykoi cats have a thin, patchy coat with no undercoat. They can molt until almost bald, and they need occasional baths to prevent oily skin." },
  { name: "Maine Coon", coat: "long", size: "Large", life: "12–15 years", temperament: "Gentle", activity: "Moderate", weight: "10–25 lb", brushing: "2–3 times a week", shedding: "High", petmd: "maine-coon", care: "The thick double coat sheds heavily and can turn oily or matted. Brush two to three times a week." },
  { name: "Manx", coat: "short", size: "Medium", life: "10–16 years", temperament: "Affectionate", activity: "High", weight: "8–12 lb", brushing: "Daily", petmd: "manx", care: "Daily brushing is recommended to control shedding and stop mats." },
  { name: "Munchkin", coat: "short", both: true, size: "Medium", life: "15–18 years", temperament: "Playful", activity: "High", weight: "6–9 lb", brushing: "Weekly", shedding: "Average", petmd: "munchkin", care: "Brush weekly. Short legs and limited movement can make it hard for a Munchkin to groom itself fully, so check the spots it cannot reach." },
  { name: "Nebelung", coat: "long", size: "Medium", life: "11–16 years", temperament: "Playful", activity: "Moderate", weight: "7–15 lb", brushing: "Weekly", petmd: "nebelung", care: "The double coat is silky and does not mat easily. A weekly brush clears loose fur." },
  { name: "Norwegian Forest Cat", coat: "long", size: "Large", life: "12–16 years", temperament: "Playful", activity: "Moderate", weight: "8–19 lb", brushing: "Weekly or more", shedding: "Seasonal", petmd: "norwegian-forest-cat", care: "A water-repellent coat covers a dense undercoat. Comb at least once a week, and several times a week during the heavy spring and fall sheds." },
  { name: "Ocicat", coat: "short", size: "Medium to large", life: "12–18 years", temperament: "Playful", activity: "High", weight: "6–15 lb", brushing: "Weekly", shedding: "Low", petmd: "ocicat", care: "Ocicats do not shed a lot and do well with one brushing a week." },
  { name: "Oriental Shorthair", coat: "short", size: "Medium", life: "10–20 years", temperament: "Playful", activity: "High", brushing: "Weekly", petmd: "oriental-shorthair", care: "The short, sleek coat needs minimal grooming. Brush weekly to keep shedding low." },
  { name: "Persian", coat: "long", size: "Medium", life: "8–11 years", temperament: "Gentle", activity: "Low", weight: "7–13 lb", brushing: "Daily", petmd: "persian", care: "Comb and brush every day, reaching down to the thick undercoat. Persian coats are oily and mat easily, and large mats may have to be shaved by a professional. The flat face also produces extra tears that need wiping." },
  { name: "Pixiebob", coat: "short", both: true, size: "Medium to large", life: "13–15 years", temperament: "Playful", activity: "High", weight: "9–17 lb", brushing: "Weekly or more", shedding: "Moderate", petmd: "pixiebob", care: "The double coat is thick and woolly. Brush shorthaired Pixiebobs weekly and longhaired ones a few times a week." },
  { name: "Ragdoll", coat: "long", size: "Large", life: "12–17 years", temperament: "Affectionate", activity: "Low", weight: "Up to 20 lb", brushing: "1–2 times a week", petmd: "ragdoll", care: "Use two metal combs, one wide and one fine, once or twice a week. Step up to every couple of days during the spring shed." },
  { name: "Russian Blue", coat: "short", size: "Medium", life: "10–20 years", temperament: "Playful", activity: "Moderate", weight: "7–12 lb", shedding: "Very low", petmd: "russian-blue", care: "The dense double coat is low maintenance. During the spring and fall shed, wipe it with a damp cloth to pick up loose hair." },
  { name: "Savannah", coat: "short", size: "Medium to large", life: "12–15 years", temperament: "Playful", activity: "High", weight: "11–20 lb", petmd: "savannah", care: "Savannahs need little grooming beyond normal cat care, and many enjoy a bath." },
  { name: "Scottish Fold", coat: "short", both: true, size: "Medium", life: "11–14 years", temperament: "Playful", activity: "Low", weight: "Up to 13 lb", brushing: "Daily if possible", petmd: "scottish-fold", care: "Brush daily if you can, and at least a couple of times a week. This breed is prone to painful joint disease that can make self-grooming hard. Ask for gentle handling, and see your vet if your cat seems stiff or stops grooming." },
  { name: "Selkirk Rex", coat: "curly", both: true, size: "Medium", life: "10–15 years", temperament: "Gentle", activity: "High", brushing: "Twice a week", shedding: "Moderate", petmd: "selkirk-rex", care: "Brush about twice a week to prevent knots. Curls that loosen or frizz are a sign you are brushing too much." },
  { name: "Siamese", coat: "short", size: "Medium", life: "12–20 years", temperament: "Playful", activity: "High", brushing: "Weekly", petmd: "siamese", care: "Siamese cats do not shed excessively. A weekly brush is enough, and no special bathing is needed." },
  { name: "Siberian", coat: "long", size: "Medium to large", life: "11–18 years", temperament: "Playful", activity: "Moderate", weight: "12–15 lb or more", brushing: "Weekly", shedding: "Seasonal", petmd: "siberian", care: "The coat has three types of hair, yet a weekly combing usually does the job. Add sessions during the spring and fall sheds." },
  { name: "Singapura", coat: "short", size: "Small to medium", life: "11–18 years", temperament: "Playful", activity: "High", weight: "4–8 lb", brushing: "Weekly", petmd: "singapura", care: "Brush once a week to catch loose hair. If the coat feels oily, pet wipes can stand in for a bath." },
  { name: "Snowshoe", coat: "short", size: "Medium", life: "15–20 years", temperament: "Playful", activity: "High", weight: "7–14 lb", brushing: "Weekly", petmd: "snowshoe-cat", care: "The short, single-layer coat does not shed excessively. A weekly brush is still a good habit." },
  { name: "Somali", coat: "long", size: "Small to medium", life: "10–19 years", temperament: "Playful", activity: "High", weight: "6–10 lb", brushing: "Weekly", petmd: "somali", care: "The silky coat and bushy tail are not especially prone to tangles. Brush once a week, with more attention in summer when shedding rises." },
  { name: "Sphynx", coat: "hairless", size: "Medium", life: "7–15 years", temperament: "Affectionate", activity: "High", weight: "6–14 lb", brushing: "None", shedding: "Very low", petmd: "sphynx", care: "A Sphynx swaps brushing for routine baths, which keep skin oil under control and help prevent infections. Too many baths can dry the skin, so ask your vet how often is right." },
  { name: "Tonkinese", coat: "short", size: "Medium", life: "12–16 years", temperament: "Playful", activity: "Moderate", weight: "7–12 lb", brushing: "Weekly", shedding: "Low", petmd: "tonkinese", care: "This low-shedding coat stays in check with one brushing a week." },
  { name: "Toyger", coat: "short", size: "Medium", life: "10–15 years", temperament: "Affectionate", activity: "Moderate", weight: "7–15 lb", brushing: "Weekly", petmd: "toyger", care: "Brush weekly to control shedding and keep the coat shiny. Special baths are not required." },
  { name: "Turkish Angora", coat: "long", size: "Medium", life: "12–18 years", temperament: "Playful", activity: "High", weight: "8–15 lb", brushing: "A few times a week", petmd: "turkish-angora", care: "Brush a few times a week to keep the coat and skin in good condition. Baths are optional." },
  { name: "Turkish Van", coat: "long", size: "Large", life: "13–17 years", temperament: "Playful", activity: "High", weight: "Up to 20 lb", brushing: "Weekly or more", shedding: "Seasonal", petmd: "turkish-van", care: "The single, cashmere-like coat rarely mats. Brush weekly for most of the year and a few times a week when the winter coat drops." },
  { name: "Domestic Shorthair", coat: "short", size: "Medium", life: "10–17 years", weight: "6–16 lb", source: { label: "Petfinder Domestic Shorthair profile", url: "https://www.petfinder.com/cats-and-kittens/breeds/domestic-shorthair/" }, care: "A Domestic Shorthair is a cat of mixed ancestry, not a single breed, so coats vary from sleek to dense. Most do well with regular brushing to lift loose hair." },
  { name: "Domestic Longhair", coat: "long", size: "Medium", life: "", brushing: "Daily", source: { label: "VCA Domestic Long Hair profile", url: "https://vcahospitals.com/know-your-pet/cat-breeds/domestic-long-hair" }, care: "A Domestic Longhair is a cat of mixed ancestry, not a single breed. The coat mats easily and needs daily brushing. Leave heavy mats to a professional rather than cutting them out." },
];

export const CAT_BREEDS: CatBreed[] = ROWS
  .map(({ petmd: page, source, ...r }) => ({ ...r, slug: breedSlug(r.name), source: source ?? (page ? petmd(page, r.name) : undefined) }))
  .sort((a, b) => a.name.localeCompare(b.name));
export const catBreedPath = (b: Pick<CatBreed, "slug">) => `/cat-breeds/${b.slug}`;
export const findCatBreed = (slug: string | undefined) => CAT_BREEDS.find((b) => b.slug === slug);
export const POPULAR_CAT_BREEDS = ["maine-coon", "ragdoll", "persian", "siamese", "bengal", "domestic-shorthair"].map((s) => findCatBreed(s)!);
export const similarCatBreeds = (b: CatBreed, limit = 6) => CAT_BREEDS.filter((x) => x.slug !== b.slug && x.coat === b.coat).sort((x, y) => Number(y.size === b.size) - Number(x.size === b.size)).slice(0, limit);
export const CAT_COAT_GROUPS: [CatCoat, string][] = [["short", "Short hair"], ["long", "Long hair"], ["curly", "Curly and wiry"], ["hairless", "Hairless and sparse"]];
export const catCoatLabel = (b: Pick<CatBreed, "coat" | "both">) => {
  const base = { short: "Short", long: "Long", curly: "Curly or wiry", hairless: "Hairless or sparse" }[b.coat];
  return b.both ? (b.coat === "curly" ? "Curly, short or long" : "Short or long") : base;
};
/** "Persian cat", but not "Norwegian Forest Cat cat". */
export const catName = (b: Pick<CatBreed, "name">) => (/ cat$/i.test(b.name) ? b.name : `${b.name} cat`);

/**
 * Planning prices from the cat-only price lines on 13 Southern California groomers' websites, read January 2027.
 * Medians were $95 for a bath and brush ($65–$120) and $140 with a haircut ($100–$200). Groomers who price coats
 * separately charge $10–$15 more for long hair, so short and long sit $5 either side of the median.
 * No site listed a rex or hairless price, so those use the short-hair figure.
 */
export const CAT_PRICE_RANGE = { businesses: 13, bath: [65, 120], haircut: [100, 200] } as const;
export const recommendCatGrooming = (coat: CatCoat) => ({
  bathUsd: coat === "long" ? 100 : 90,
  haircutUsd: coat === "long" ? 145 : coat === "short" ? 135 : null,
});

const COAT_CARE: Record<CatCoat, string> = {
  short: "Short-haired cats may need less brushing than others, but all cats benefit from it. It removes loose hair and dead skin and cuts down on hairballs.",
  long: "As a general rule, long and silky coats tangle around the ears, in the armpits and along the backs of the legs, so check those spots often.",
  curly: "As a general rule, curly coats can tangle around the ears, in the armpits and along the backs of the legs, so check those spots often.",
  hairless: "Look over the skin each time you handle your cat, and ask your vet about any redness, flaking or sores.",
};
const PLAY: Record<Activity, string> = {
  High: "Plan for plenty of daily play, with climbing spots and puzzle toys in between. Tell a sitter how much play your cat expects.",
  Moderate: "Daily play plus places to climb and scratch suit this level. Ask a sitter to include play time, not only feeding.",
  Low: "Short, gentle play sessions still matter for a calmer cat. Tell a sitter about favorite toys and quiet spots.",
};

export function catBreedGuide(b: CatBreed) {
  const rec = recommendCatGrooming(b.coat);
  const glance = ([
    ["Size", b.size], ["Coat", catCoatLabel(b)], ["Weight", b.weight], ["Life expectancy", b.life],
    ["Temperament", b.temperament], ["Activity", b.activity], ["Brushing", b.brushing], ["Shedding", b.shedding],
  ] as [string, string | undefined][]).filter((x): x is [string, string] => !!x[1]);
  const cost = [
    `Plan on about $${rec.bathUsd} for a bath and brush${rec.haircutUsd ? `, or about $${rec.haircutUsd} with a haircut` : ""}. ${b.coat === "hairless" ? "We found no separate prices for hairless cats, so this uses the short-hair figure. " : b.coat === "curly" ? "We found no separate prices for curly coats, so this uses the short-hair figure. " : ""}This is a PawBucks planning estimate, not a quote.${b.both ? " Expect about $10 more for a long-haired cat." : ""}`,
    `It is based on cat prices published by ${CAT_PRICE_RANGE.businesses} Southern California groomers, which ran from $${CAT_PRICE_RANGE.bath[0]} to $${CAT_PRICE_RANGE.bath[1]} for a bath and $${CAT_PRICE_RANGE.haircut[0]} to $${CAT_PRICE_RANGE.haircut[1]} with a haircut. Matting, behavior and mobile service can raise the price.`,
    "Allow one to two hours. Not every groomer takes cats, so confirm before you book.",
  ];
  const sections: (GuideSection & { link?: { q: string; label: string } })[] = [
    { title: `Coat care for a ${catName(b)}`.replace(/for a (?=[AEIO])/, "for an "), paragraphs: [b.care, COAT_CARE[b.coat]].filter((p): p is string => !!p), sources: [b.source, ...(b.coat === "hairless" ? [] : [VCA])].filter((s): s is Source => !!s) },
    { title: `${catName(b)} grooming cost`, paragraphs: cost, sources: [], link: { q: "Cat grooming", label: "Find a groomer" } },
    {
      title: "Nails, mats and baths",
      paragraphs: [
        "Trim an indoor cat's nails every two to four weeks.",
        ...(b.coat === "long" || b.both ? ["Never cut a mat out with scissors, because cat skin is easy to nick. If a mat will not comb out, see a groomer or vet."] : []),
        b.coat === "hairless" ? "If your cat resists bath time, ask a groomer or vet to help." : "Most cats keep themselves clean and only need a bath when they are very dirty or sticky. If your cat fights grooming, ask a professional instead of forcing it.",
        "A sudden drop in self-grooming can be a sign of pain or illness, so call your vet.",
      ],
      sources: [VCA_NAILS, ...(b.coat === "long" || b.both ? [VCA_MATS] : []), ASPCA], link: { q: "Veterinarian", label: "Find a vet" },
    },
    b.activity
      ? { title: "Play and time alone", paragraphs: [`Breed data based on TICA profiles rates this breed's activity as ${b.activity.toLowerCase()} and its temperament as ${b.temperament!.toLowerCase()}. ${PLAY[b.activity]} Every cat is different.`], sources: [CAT_DATASET], link: { q: "Pet sitter", label: "Find a sitter" } }
      : { title: "Play and time alone", paragraphs: ["Mixed-ancestry cats can be calm, lively or anything in between. Watch what your own cat enjoys, and share it with a sitter."], sources: [], link: { q: "Pet sitter", label: "Find a sitter" } },
  ];
  const questions = [
    "Do you groom cats, and how often?",
    b.coat === "long" ? "What happens, and what does it cost, if you find mats?" : b.coat === "hairless" ? "Which shampoo do you use on hairless skin?" : b.coat === "curly" ? "How do you dry and finish a curly coat without frizz?" : "Are nails and ears included in the price?",
    "Are cats kept away from dogs, and can my cat go home as soon as it is done?",
    "What do you do if a cat gets stressed?",
  ];
  return { rec, glance, sections, questions };
}
