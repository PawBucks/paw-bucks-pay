import { describe, expect, it } from "vitest";
import { depositNotice, merchantAcceptsCards } from "@/lib/bookingPayment";

const active = { stripe_account_status: "active", is_paused: false };

describe("booking card-on-file notice", () => {
  it("shows nothing for services without a card requirement", () => {
    expect(depositNotice({ requireDeposit: false, isLoading: false, isError: false, info: null })).toBe("none");
  });
  it("never blames the business while the lookup is loading", () => {
    expect(depositNotice({ requireDeposit: true, isLoading: true, isError: false, info: undefined })).toBe("checking");
  });
  it("offers a retry when the lookup fails", () => {
    expect(depositNotice({ requireDeposit: true, isLoading: false, isError: true, info: undefined })).toBe("retry");
  });
  it("allows booking when the business is active for payments", () => {
    expect(depositNotice({ requireDeposit: true, isLoading: false, isError: false, info: active })).toBe("card");
  });
  it("blocks only when the business is confirmed not ready", () => {
    expect(depositNotice({ requireDeposit: true, isLoading: false, isError: false, info: { stripe_account_status: "pending" } })).toBe("unavailable");
    expect(depositNotice({ requireDeposit: true, isLoading: false, isError: false, info: null })).toBe("unavailable");
    expect(merchantAcceptsCards({ stripe_account_status: "active", is_paused: true })).toBe(false);
  });
});
