import { describe, expect, it } from "vitest";
import { posRewardDecision } from "../../supabase/functions/pos-submit-transaction/verification";

const now = new Date("2026-12-26T20:00:00Z");

describe("register sale rewards", () => {
  it("rewards a customer who checked in at the business within 24 hours", () => {
    expect(posRewardDecision({ customerFound: true, lastCheckinAt: "2026-12-26T19:30:00Z", now })).toBe("reward");
    expect(posRewardDecision({ customerFound: true, lastCheckinAt: "2026-12-25T20:00:00Z", now })).toBe("reward");
  });
  it("gives nothing to a member the business only named by email or phone", () => {
    expect(posRewardDecision({ customerFound: true, lastCheckinAt: null, now })).toBe("needs_checkin");
  });
  it("ignores check-ins older than 24 hours, future-dated or unreadable", () => {
    expect(posRewardDecision({ customerFound: true, lastCheckinAt: "2026-12-25T19:59:59Z", now })).toBe("needs_checkin");
    expect(posRewardDecision({ customerFound: true, lastCheckinAt: "2026-12-27T00:00:00Z", now })).toBe("needs_checkin");
    expect(posRewardDecision({ customerFound: true, lastCheckinAt: "not a date", now })).toBe("needs_checkin");
  });
  it("gives nothing when no member matches", () => {
    expect(posRewardDecision({ customerFound: false, lastCheckinAt: "2026-12-26T19:30:00Z", now })).toBe("no_customer");
  });
});
