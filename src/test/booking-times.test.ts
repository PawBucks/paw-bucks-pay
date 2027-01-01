import { describe, expect, it } from "vitest";
import { isTimeTaken } from "@/services/api/scheduling.service";
import { dueReminder, tzLabel, wallClockToInstant } from "../../supabase/functions/_shared/tz";

const LA = "America/Los_Angeles";

describe("booking times", () => {
  it("offers a group service until it is full", () => {
    const one = { start_min: 540, end_min: 600, weight: 1, capacity: 2 };
    expect(isTimeTaken(540, 600, [one])).toBe(false);
    expect(isTimeTaken(540, 600, [one, one])).toBe(true);
    expect(isTimeTaken(600, 660, [one, one])).toBe(false);
  });
  it("reads appointment times in the business's own zone, summer and winter", () => {
    expect(wallClockToInstant("2027-01-05", "14:00:00", LA).toISOString()).toBe("2027-01-05T22:00:00.000Z");
    expect(wallClockToInstant("2027-07-05", "14:00:00", LA).toISOString()).toBe("2027-07-05T21:00:00.000Z");
    expect(wallClockToInstant("2027-03-14", "09:00", LA).toISOString()).toBe("2027-03-14T16:00:00.000Z");
    expect(tzLabel(new Date("2027-01-05T22:00:00Z"), LA)).toBe("PST");
  });
  it("sends each reminder at the right local moment", () => {
    const start = wallClockToInstant("2027-01-05", "14:00", LA);
    const at = (hoursBefore: number) => new Date(start.getTime() - hoursBefore * 3600000);
    expect(dueReminder(start, at(25), LA)).toBeNull();
    expect(dueReminder(start, at(23.9), LA)).toBe("24h");
    expect(dueReminder(start, at(6), LA)).toBeNull();
    expect(dueReminder(start, at(1), LA)).toBe("1h");
    expect(dueReminder(start, at(-1), LA)).toBeNull();
  });
});
