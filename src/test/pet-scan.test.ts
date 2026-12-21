import { describe, it, expect, beforeEach } from "vitest";
import { normalizeScan, BREED_FILL_MIN, MIX_FILL_MIN } from "../../supabase/functions/scan-pet/normalize";
import { applyScanToForm, checkPhotoFile, loadScanDraft, saveScanDraft, scanDimensions, MAX_PHOTO_BYTES } from "@/lib/petScan";

const reading = (over: Record<string, unknown> = {}) => ({
  photo_status: "ok", species: "dog", other_species: "", is_mixed: false,
  breeds: [{ name: "Golden Retriever", confidence: 88, reason: "Feathered golden coat" }],
  size: "large", weight_lb_min: 55, weight_lb_max: 75, life_stage: "adult", age_estimate: "About 2-6 years",
  color_markings: "Golden", coat_length: "medium", coat_texture: "wavy", identifying_features: "Cream tail", collar_description: "",
  traits: { energy: 4, shedding: 4, grooming: 4, trainability: 5, heat_sensitivity: 3 },
  exercise_minutes_per_day: 75, grooming_every_weeks: 6, care_notes: ["Brush weekly"], ask_your_vet: ["Hip screening"],
  suggested_care: ["grooming", "walking"], summary: "A golden dog on a beach.", ...over,
});
const scanOf = (over?: Record<string, unknown>) => {
  const r = normalizeScan(reading(over));
  if (r.ok !== true) throw new Error("expected a usable scan");
  return r.scan;
};
const blank = { name: "", type: "dog" as const, breed: "", size: "", color_markings: "", age_estimate: "", identifying_features: "", collar_description: "" };

describe("pet photo scan: what counts as a usable photo", () => {
  it.each(["no_pet", "multiple_pets", "unclear", "not_a_photo"])("a %s photo fills in nothing and explains why", (status) => {
    const r = normalizeScan(reading({ photo_status: status }));
    expect(r.ok).toBe(false);
    if (r.ok === false) { expect(r.reason).toBe(status); expect(r.message.length).toBeGreaterThan(20); }
  });
  it("an answer without a pet species or with an unknown status is not used", () => {
    expect(normalizeScan(reading({ species: "none" })).ok).toBe(false);
    expect(normalizeScan(reading({ photo_status: "great" })).ok).toBe(false);
    expect(normalizeScan(null).ok).toBe(false);
  });
});

describe("pet photo scan: breed written to the profile", () => {
  it("names a single breed only when the match is strong enough", () => {
    expect(scanOf().profile.breed).toBe("Golden Retriever");
    expect(scanOf({ breeds: [{ name: "Golden Retriever", confidence: BREED_FILL_MIN - 1, reason: "" }] }).profile.breed).toBe("Mixed breed");
  });
  it("labels a mix after its leading breed, or as mixed breed when unsure", () => {
    expect(scanOf({ is_mixed: true, breeds: [{ name: "Labrador Retriever", confidence: MIX_FILL_MIN, reason: "" }] }).profile.breed).toBe("Labrador Retriever mix");
    expect(scanOf({ is_mixed: true, breeds: [{ name: "Labrador Retriever", confidence: MIX_FILL_MIN - 1, reason: "" }] }).profile.breed).toBe("Mixed breed");
    expect(scanOf({ breeds: [] }).profile.breed).toBe("Mixed breed");
  });
  it("orders candidates by confidence, keeps three, and caps confidence at 100", () => {
    const s = scanOf({ breeds: [
      { name: "A", confidence: 20, reason: "" }, { name: "B", confidence: 500, reason: "" }, { name: "a", confidence: 30, reason: "" },
      { name: "C", confidence: 40, reason: "" }, { name: "D", confidence: 35, reason: "" }, { name: "E", confidence: 2, reason: "" },
    ] });
    expect(s.breeds.map((b) => [b.name, b.confidence, b.level])).toEqual([["B", 100, "high"], ["C", 40, "low"], ["D", 35, "low"]]);
  });
  it("uses the animal's name for pets that are not dogs or cats", () => {
    const s = scanOf({ species: "other", other_species: "rabbit", breeds: [], suggested_care: ["walking", "vet"] });
    expect(s.profile).toMatchObject({ type: "other", breed: "Rabbit" });
    expect(s.suggested_care.map((c) => c.query)).toEqual(["Vet"]);
  });
});

describe("pet photo scan: values stay safe and in range", () => {
  it("clamps traits, drops impossible sizes and weights, and strips links and markup", () => {
    const s = scanOf({
      size: "gigantic", weight_lb_min: 80, weight_lb_max: 20, traits: { energy: 9, shedding: -3, grooming: "x", trainability: 5, heat_sensitivity: 1 },
      color_markings: "<b>Golden</b> see https://evil.example/x now", suggested_care: ["grooming", "casino", "grooming"],
    });
    expect(s.size).toBeNull();
    expect(s.profile.size).toBe("");
    expect(s.weight_lb).toBeNull();
    expect(s.traits).toEqual({ energy: 5, shedding: 1, grooming: 3, trainability: 5, heat_sensitivity: 1 });
    expect(s.coat.color_markings).toBe("b Golden /b see now");
    expect(s.suggested_care.map((c) => c.query)).toEqual(["Groomer"]);
  });
});

describe("pet photo scan: filling the add-a-pet form", () => {
  it("fills empty fields and never overwrites what the owner typed", () => {
    const filled = applyScanToForm({ ...blank, name: "Max", breed: "Goldendoodle" }, scanOf());
    expect(filled).toMatchObject({ name: "Max", type: "dog", breed: "Goldendoodle", size: "large", color_markings: "Golden", identifying_features: "Cream tail" });
  });
  it("a second scan replaces the first scan's values but keeps the owner's edits", () => {
    const first = scanOf();
    const afterFirst = { ...applyScanToForm(blank, first), color_markings: "Honey gold" };
    const second = scanOf({ species: "cat", breeds: [{ name: "Maine Coon", confidence: 80, reason: "" }], size: "medium", color_markings: "Brown tabby" });
    expect(applyScanToForm(afterFirst, second, first)).toMatchObject({ type: "cat", breed: "Maine Coon", size: "medium", color_markings: "Honey gold" });
  });
});

describe("pet photo scan: photo checks and the carried-over result", () => {
  beforeEach(() => localStorage.clear());
  it("accepts images up to 25 MB only", () => {
    expect(checkPhotoFile({ type: "image/jpeg", size: 1000 })).toBeNull();
    expect(checkPhotoFile({ type: "application/pdf", size: 1000 })).toMatch(/photo/i);
    expect(checkPhotoFile({ type: "image/png", size: MAX_PHOTO_BYTES + 1 })).toMatch(/too large/i);
  });
  it("shrinks large photos to 1280 on the long side and refuses tiny ones", () => {
    expect(scanDimensions(4000, 3000)).toEqual({ width: 1280, height: 960 });
    expect(scanDimensions(800, 600)).toEqual({ width: 800, height: 600 });
    expect(scanDimensions(199, 900)).toBeNull();
  });
  it("keeps a finished scan for 24 hours, then forgets it", () => {
    const s = scanOf();
    expect(saveScanDraft(s, "data:image/jpeg;base64,AAAA")).toBe(true);
    expect(loadScanDraft(Date.now() + 23 * 3_600_000)?.scan.headline).toBe("Golden Retriever");
    expect(loadScanDraft(Date.now() + 25 * 3_600_000)).toBeNull();
    expect(loadScanDraft()).toBeNull();
  });
});

describe("pet photo scan: photo kept for the profile", () => {
  it("turns the scanned photo back into an image file without a network request", async () => {
    const { photoToFile } = await import("@/lib/petScan");
    const file = await photoToFile("data:image/jpeg;base64,/9j/4AAQ");
    expect(file.type).toBe("image/jpeg");
    expect(file.size).toBe(6);
    await expect(photoToFile("https://example.com/x.jpg")).rejects.toThrow();
  });
});
