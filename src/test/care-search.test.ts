import { describe, expect, it } from "vitest";
import { effectiveSort, openingLabel, parseRadius, parseSort } from "@/lib/careSearch";

describe("care search ordering", () => {
  it("leads with the closest results once location is shared, unless another order was picked", () => {
    expect(effectiveSort(null, true)).toBe("closest");
    expect(effectiveSort(null, false)).toBe("best");
    expect(effectiveSort("closest", false)).toBe("best");
    expect(effectiveSort("price", true)).toBe("price");
  });
  it("ignores unknown values from a shared link", () => {
    expect(parseSort("cheapest")).toBeNull();
    expect(parseRadius("999")).toBeNull();
    expect(parseRadius("10")).toBe(10);
  });
  it("shows an opening on the business's own date and time", () => {
    expect(openingLabel({ date: "2027-01-02", time: "06:00" })).toBe("Next opening: Sat, Jan 2, 6:00 AM");
    expect(openingLabel(null)).toBeNull();
  });
});
