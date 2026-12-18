import { describe, it, expect } from "vitest";
import { detectProductIntent, knownFromPet, lifeStageFromBirthday, questionsFor } from "@/lib/searchQualifiers";

const now = new Date("2026-12-17T00:00:00Z");

describe("guided product search", () => {
  it("asks qualifying questions for food and treats searches", () => {
    expect(detectProductIntent("food")).toBe("food");
    expect(detectProductIntent("Pet Food")).toBe("food");
    expect(detectProductIntent("treats")).toBe("treats");
    expect(detectProductIntent("dog treats")).toBe("treats");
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
