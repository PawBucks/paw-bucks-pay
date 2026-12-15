import { describe, it, expect } from "vitest";
import { afterPetSetupPath, CARE_INTENTS } from "@/lib/careIntents";

describe("pet setup destination", () => {
  it("sends a new pet parent to local pros matching the chosen need", () => {
    expect(afterPetSetupPath("Dog walker")).toBe("/discover?q=Dog%20walker");
  });
  it("goes to Discover, never the quiz, when no need is chosen", () => {
    expect(afterPetSetupPath(null)).toBe("/discover");
    expect(afterPetSetupPath("  ")).toBe("/discover");
  });
  it("every need leads to a search", () => {
    for (const i of CARE_INTENTS) expect(afterPetSetupPath(i.query)).toContain("/discover?q=");
  });
});
