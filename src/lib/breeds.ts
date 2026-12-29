/** Dog breed guides. Read at build time too: no browser code and no "@/" imports. */
import { BREED_FACTS, type BreedFacts } from "./breedFacts";
import { BREED_LIBRARY, recommendGrooming, type BreedReference, type CoatType } from "./groomingBreedLibrary";

export type Breed = BreedReference & { slug: string; facts?: BreedFacts };
export const breedSlug = (name: string) => name.toLowerCase().replace(/[^a-z]+/g, "-").replace(/^-|-$/g, "");
// The library lists the American Cocker Spaniel twice, once under its short name.
export const BREEDS: Breed[] = BREED_LIBRARY.filter((b) => b.name !== "American Cocker Spaniel" && b.coat !== "hairless")
  .map((b) => ({ ...b, slug: breedSlug(b.name), facts: BREED_FACTS[b.name] }))
  .sort((a, b) => a.name.localeCompare(b.name));
export const breedPath = (b: Pick<Breed, "slug">) => `/breeds/${b.slug}`;
export const findBreed = (slug: string | undefined) => BREEDS.find((b) => b.slug === slug);
export const POPULAR_BREEDS = ["goldendoodle", "shih-tzu", "golden-retriever", "pomeranian", "french-bulldog", "labrador-retriever"].map((s) => findBreed(s)!);
export const similarBreeds = (b: Breed, limit = 6) => BREEDS.filter((x) => x.slug !== b.slug && x.coat === b.coat).sort((x, y) => Number(y.size === b.size) - Number(x.size === b.size)).slice(0, limit);

const VCA = { label: "VCA Animal Hospitals", url: "https://vcahospitals.com/know-your-pet/grooming-and-coat-care-for-your-dog" };
const NAILS = { label: "VCA on nail trims", url: "https://vcahospitals.com/know-your-pet/how-to-trim-a-dogs-nails" };
const KC = { label: "The Kennel Club", url: "https://thekennelclub.org.uk/health-and-dog-care/health/health-and-care/a-z-of-health-and-care-issues/dog-grooming" };
const AKC_DOUBLE = { label: "American Kennel Club on double coats", url: "https://www.akc.org/expert-advice/dog-breeds/double-coated-dog-breeds/" };
const AKC_POODLE = { label: "American Kennel Club on poodle coats", url: "https://www.akc.org/expert-advice/health/how-to-groom-a-standard-poodle/" };
type Source = { label: string; url: string };
export const COAT_LABEL: Record<CoatType, string> = { smooth: "Short and smooth", double: "Double coat", curly: "Curly", wire: "Wiry", long: "Long", hairless: "Hairless" };

const COAT_CARE: Record<CoatType, { text: string; source: Source }> = {
  smooth: { text: "Short coats need only light grooming. The Kennel Club suggests two or three times a week for short-coated breeds. Use the time to look over the skin, ears and paws.", source: KC },
  double: { text: "A double coat has a soft undercoat beneath longer outer hair. Brush at least once a week, and more often when the undercoat is shedding. Groomers generally advise against shaving a double coat, because it can interfere with how the coat works.", source: AKC_DOUBLE },
  curly: { text: "Curly coats tangle easily and need daily brushing. Pay most attention to the hair around the ears, in the armpits and along the backs of the legs, where mats start.", source: VCA },
  wire: { text: "Wiry coats can benefit from hand stripping, where dead outer hairs are pulled out so the coat stays neat. Ask a groomer whether they offer it, since many salons clip instead.", source: KC },
  long: { text: "Long, silky hair needs daily brushing to stay free of tangles. Check around the ears, in the armpits and along the backs of the legs, where mats start.", source: VCA },
  hairless: { text: "", source: VCA },
};
const ENERGY: Record<string, string> = {
  "Needs Lots of Activity": "Look for walkers who offer long outings or group hikes, and tell them how much exercise your dog is used to.",
  Energetic: "Daily walks plus active play suit this level. A regular walker, daycare day or hike can fill the gap on busy days.",
  "Regular Exercise": "Steady daily walks are a good starting point. A walker can keep the routine going when you are away.",
  Calm: "Shorter, gentle walks often suit a calmer dog. Tell walkers about your dog's pace and how they handle warm weather.",
  "Couch Potato": "Short, regular walks help a low-energy dog stay moving. Tell walkers about your dog's pace.",
};
const TRAINING: Record<string, string> = {
  "Eager to Please": "Short, reward-based sessions are a natural fit.",
  "Easy Training": "Short, reward-based sessions are a natural fit.",
  Agreeable: "Keep sessions short and consistent.",
  Independent: "Expect to be patient, and ask trainers how they keep independent dogs interested.",
  "May be Stubborn": "Expect to be patient, and ask trainers how they motivate a dog that loses interest.",
};
export const energyLabel = (b: Breed) => b.facts?.energy.toLowerCase();
export const formatMinutes = (m: number) => { const h = Math.floor(m / 60), r = m % 60; return [h && `${h} hr`, r && `${r} min`].filter(Boolean).join(" "); };
const article = (word: string) => (/^[aeiou]/i.test(word) ? "an" : "a");

export type GuideSection = { title: string; paragraphs: string[]; sources: Source[]; service?: "grooming" | "walking" | "training" };
export function breedGuide(b: Breed) {
  const rec = recommendGrooming(b.size, b.coat);
  const f = b.facts;
  const cross = !f;
  const glance: [string, string][] = [
    ["Size", b.size[0].toUpperCase() + b.size.slice(1)],
    ["Coat", COAT_LABEL[b.coat]],
    ...(f ? ([["Weight", f.weight], ["Height", f.height], ["Life expectancy", f.life], ["AKC group", f.group], ["Energy", f.energy], ["Shedding", f.shedding], ["Brushing", f.brushing.replace(/ Brushing$/, "")]] as [string, string][]) : ([["Type", "Cross, not an AKC breed"]] as [string, string][])),
  ];
  const care = COAT_CARE[b.coat];
  const salon = [`Plan on about ${formatMinutes(rec.durationMinutes)} and around $${rec.priceUsd} for one full groom. This is the PawBucks planning estimate for ${article(b.size)} ${b.size} dog with ${b.coat === "smooth" ? "a short, smooth" : article(b.coat) + " " + (b.coat === "wire" ? "wiry" : b.coat)} coat, not a quote. Matting, behavior, add-ons and location all change the price.`];
  const salonSources: Source[] = [NAILS];
  if (b.coat === "curly") { salon.push(`Curly coats keep growing, so trims are regular. The American Kennel Club suggests about every four to eight weeks for a Standard Poodle${/doodle/i.test(b.name) ? `, a useful guide for ${article(b.name)} ${b.name} with a poodle-type coat` : ""}.`); salonSources.unshift(AKC_POODLE); }
  salon.push(`Most dogs need a nail trim about once a month.${b.notes ? ` Groomer's note for this breed: ${b.notes[0].toLowerCase()}${b.notes.slice(1).replace(/ — /g, ", ")}.` : ""}`);
  const sections: GuideSection[] = [
    { title: `Brushing ${article(b.name)} ${b.name} at home`, paragraphs: [care.text], sources: [care.source] },
    { title: `${b.name} grooming time and cost`, paragraphs: salon, sources: salonSources, service: "grooming" },
  ];
  if (f) {
    const akc = { label: `AKC ${b.name} profile`, url: `https://www.akc.org/dog-breeds/${f.akc}/` };
    sections.push(
      { title: "Exercise and walks", paragraphs: [`The American Kennel Club rates this breed's energy as “${f.energy.toLowerCase()}.” ${ENERGY[f.energy] ?? ""}`], sources: [akc], service: "walking" },
      { title: "Training", paragraphs: [`On trainability, the AKC describes the breed as “${f.training.toLowerCase()}.” ${TRAINING[f.training] ?? ""} Every dog is different, so share your own dog's history.`], sources: [akc], service: "training" },
    );
  } else {
    const other = /labra/i.test(b.name) ? "Labrador Retriever" : "Golden Retriever";
    sections.push({ title: "What to expect from a cross", paragraphs: [`${article(b.name)[0].toUpperCase() + article(b.name).slice(1)} ${b.name} is a Poodle and ${other} cross. Size, coat, shedding and energy can vary even within one litter, so describe your own dog when you contact a groomer, walker or trainer.`], sources: [], service: "walking" });
  }
  const questions = [
    `How often do you groom ${b.name}s, and what do you charge for my dog's size and coat?`,
    ...(b.coat === "double" ? ["How do you remove loose undercoat without shaving?"] : b.coat === "wire" ? ["Do you hand strip, or clip only?"] : b.coat === "curly" || b.coat === "long" ? ["What happens, and what does it cost, if you find mats?"] : ["Are ears, nails and skin folds included?"]),
    "How do you handle a nervous dog, and can I stay nearby for the first visit?",
  ];
  return { rec, glance, sections, questions, cross };
}
