import { describe, expect, it, vi, afterEach } from "vitest";
import { formatTimelineDate, relativeTimelineDate, timelineDate } from "@/lib/timelineDate";
import { normalizeVisitDate } from "../../supabase/functions/scan-vet-paperwork/date";

afterEach(() => vi.useRealTimers());

describe("Care visit calendar dates", () => {
  it("keeps the owner's corrected 12/23/26 on Wednesday in every timeline format", () => {
    expect(formatTimelineDate("2026-12-23", "EEEE, MMMM d, yyyy")).toBe("Wednesday, December 23, 2026");
    expect(formatTimelineDate("2026-12-23")).toBe("Dec 23");
    vi.useFakeTimers();
    vi.setSystemTime(new Date(2026, 11, 24, 16));
    expect(relativeTimelineDate("2026-12-23")).toBe("Yesterday");
  });
  it("sorts a visit on its local day while retaining transaction instants", () => {
    const visit = timelineDate("2026-12-23");
    expect(visit.getDate()).toBe(23);
    const timestamp = "2026-12-23T00:30:00Z";
    expect(timelineDate(timestamp).getTime()).toBe(Date.parse(timestamp));
    expect(visit.getTime()).toBeGreaterThan(timelineDate("2026-12-22").getTime());
  });
  it.each(["12/23/26", "12/23/2026", "2026-12-23", "2026-12-23T23:30:00-08:00"])(
    "preserves the printed visit day %s without UTC shifting", (value) => {
      expect(normalizeVisitDate(value)).toBe("2026-12-23");
    },
  );
  it.each([null, "", "unknown", "2026-02-29", "2026-13-01", "02/30/26"])(
    "does not invent a visit date from %s", (value) => {
      expect(normalizeVisitDate(value)).toBeNull();
    },
  );
  it("accepts a real leap day", () => {
    expect(normalizeVisitDate("02/29/24")).toBe("2024-02-29");
  });
});