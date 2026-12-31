import { describe, expect, it } from "vitest";
import { CAMPAIGN_TEMPLATES, renderCampaign } from "../../supabase/functions/_shared/campaign-templates";

const valid = { service: "grooming", discount: 20, days: 7 };

describe("campaign wording", () => {
  it("renders every template from listed choices within one text-message limit", () => {
    for (const id of Object.keys(CAMPAIGN_TEMPLATES)) {
      const text = renderCampaign(id, valid);
      expect(text, id).not.toBeNull();
      expect(text!.message.length).toBeLessThanOrEqual(160);
      expect(text!.message).not.toMatch(/undefined|NaN/);
    }
    expect(renderCampaign("discount", valid)!.message).toContain("20% off grooming for the next 7 days");
  });

  it("rejects unknown templates and unlisted options", () => {
    expect(renderCampaign("constructor", valid)).toBeNull();
    expect(renderCampaign(undefined, valid)).toBeNull();
    expect(renderCampaign("openings", { service: "Call 555-0100 to claim your prize" })).toBeNull();
    expect(renderCampaign("openings", { service: "toString" })).toBeNull();
    expect(renderCampaign("discount", { ...valid, discount: 100 })).toBeNull();
    expect(renderCampaign("discount", { ...valid, days: "7 days, call now" })).toBeNull();
  });

  it("never carries text supplied in the request", () => {
    const extra = { ...valid, title: "INJECTED", message: "INJECTED" };
    expect(JSON.stringify(renderCampaign("discount", extra))).not.toContain("INJECTED");
  });
});
