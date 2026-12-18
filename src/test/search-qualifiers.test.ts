import { describe, it, expect } from "vitest";
import { detectProductIntent, knownFromPet, lifeStageFromBirthday, profileFacts, questionsFor } from "@/lib/searchQualifiers";

const now = new Date("2026-12-17T00:00:00Z");

describe("guided product search", () => {
  it("asks qualifying questions for food and treats searches", () => {
    expect(detectProductIntent("food")).toBe("food");
    expect(detectProductIntent("Pet Food")).toBe("food");
    expect(detectProductIntent("treats")).toBe("treats");
    expect(detectProductIntent("dog treats")).toBe("treats");
  });

  it("asks qualifying questions for supplements and toys searches", () => {
    for (const q of ["supplements", "joint supplement", "Dog vitamins", "probiotics", "fish oil"]) expect(detectProductIntent(q)).toBe("supplements");
    for (const q of ["toys", "dog toy", "chew toy", "tennis ball", "catnip"]) expect(detectProductIntent(q)).toBe("toys");
    expect(detectProductIntent("dental chews")).toBe("treats");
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

  it("does not interrupt service searches", () => {
    for (const q of ["Dog walker", "Groomer", "Dog hikes", "Vet", "f", ""]) expect(detectProductIntent(q)).toBeNull();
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
