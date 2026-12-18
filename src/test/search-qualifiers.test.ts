import { describe, it, expect } from "vitest";
import { detectGuidedIntent, knownFromPet, lifeStageFromBirthday, profileFacts, questionsFor } from "@/lib/searchQualifiers";

const now = new Date("2026-12-17T00:00:00Z");

describe("guided product search", () => {
  it("asks qualifying questions for food and treats searches", () => {
    expect(detectGuidedIntent("food")).toBe("food");
    expect(detectGuidedIntent("Pet Food")).toBe("food");
    expect(detectGuidedIntent("treats")).toBe("treats");
    expect(detectGuidedIntent("dog treats")).toBe("treats");
  });

  it("asks qualifying questions for supplements and toys searches", () => {
    for (const q of ["supplements", "joint supplement", "Dog vitamins", "probiotics", "fish oil"]) expect(detectGuidedIntent(q)).toBe("supplements");
    for (const q of ["toys", "dog toy", "chew toy", "tennis ball", "catnip"]) expect(detectGuidedIntent(q)).toBe("toys");
    expect(detectGuidedIntent("dental chews")).toBe("treats");
  });

  it("uses pet profile details to skip supplement and toy questions", () => {
    const ids = (i: "supplements" | "toys", k = {}) => questionsFor(i, k).map((q) => q.id);
    expect(ids("toys")).toEqual(["species", "life_stage", "size", "play", "chew_strength"]);
    const fiona = knownFromPet({ name: "Fiona", type: "dog", birthday: "2023-06-01", size: "Medium", personality_type: "guard_dog", allergies: ["Chicken"] }, now);
    expect(ids("toys", fiona)).toEqual(["play", "chew_strength"]);
    expect(ids("supplements", fiona)).toEqual(["goal", "form"]);
    expect(ids("supplements", knownFromPet({ name: "Milo", type: "cat", birthday: "2023-06-01" }, now))).toEqual(["goal", "form", "sensitivities"]);
    expect(ids("toys", knownFromPet({ name: "Milo", type: "cat", birthday: "2023-06-01", size: "small" }, now))).toEqual(["play"]);
    expect(profileFacts(fiona)).toEqual(["Dog", "Adult", "Medium size", "Guard dog personality", "Allergies: Chicken"]);
  });

  it("asks qualifying questions for service searches", () => {
    for (const q of ["Groomer", "dog grooming", "bath", "nail trim"]) expect(detectGuidedIntent(q)).toBe("grooming");
    for (const q of ["Dog walker", "Walker", "Dog hikes", "Hiker"]) expect(detectGuidedIntent(q)).toBe("walking");
    for (const q of ["boarding", "dog daycare", "pet sitter", "kennel"]) expect(detectGuidedIntent(q)).toBe("boarding");
    for (const q of ["dog training", "Trainer", "obedience", "puppy classes"]) expect(detectGuidedIntent(q)).toBe("training");
    expect(detectGuidedIntent("training treats")).toBe("treats");
  });

  it("uses pet profile details to skip service questions", () => {
    const ids = (i: "grooming" | "walking" | "boarding" | "training", k = {}) => questionsFor(i, k).map((q) => q.id);
    expect(ids("grooming")).toEqual(["species", "life_stage", "size", "groom_type", "handling"]);
    const fiona = knownFromPet({ name: "Fiona", type: "dog", birthday: "2023-06-01", size: "Medium" }, now);
    expect(ids("grooming", fiona)).toEqual(["groom_type", "handling"]);
    expect(ids("walking", fiona)).toEqual(["outing", "frequency", "energy"]);
    expect(ids("boarding", fiona)).toEqual(["stay", "social", "care_needs"]);
    expect(ids("boarding", knownFromPet({ name: "Milo", type: "cat", birthday: "2023-06-01" }, now))).toEqual(["size", "stay", "social", "care_needs"]);
    expect(ids("training", fiona)).toEqual(["focus", "format"]);
  });

  it("does not interrupt other searches", () => {
    for (const q of ["Vet", "Dog park", "Rawvolution", "f", ""]) expect(detectGuidedIntent(q)).toBeNull();
  });

  it("works out life stage from the pet's birthday", () => {
    expect(lifeStageFromBirthday("2026-06-01", "dog", now)).toBe("young");
    expect(lifeStageFromBirthday("2023-06-01", "dog", now)).toBe("adult");
    expect(lifeStageFromBirthday("2018-06-01", "dog", now)).toBe("senior");
    expect(lifeStageFromBirthday("2018-06-01", "cat", now)).toBe("adult");
    expect(lifeStageFromBirthday(null, "dog", now)).toBeNull();
  });

  it("skips questions the pet profile already answers", () => {
    const ids = (k = {}) => questionsFor("food", k).map((q) => q.id);
    expect(ids()).toEqual(["species", "life_stage", "diet", "needs"]);
    expect(ids(knownFromPet({ name: "Fiona", type: "dog", birthday: "2023-06-01" }, now))).toEqual(["diet", "needs"]);
    expect(ids(knownFromPet({ name: "Milo", type: "cat" }, now))).toEqual(["life_stage", "diet", "needs"]);
    expect(questionsFor("treats", { species: "dog", lifeStage: "adult" }).map((q) => q.id)).toEqual(["purpose", "needs"]);
  });
});
