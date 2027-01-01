import { formatDateOnly, formatMerchantTime } from "@/lib/timezone";

export type SearchSort = "best" | "closest" | "price";
export type NextOpening = { date: string; time: string } | null;

export const SORT_OPTIONS: { value: SearchSort; label: string }[] = [
  { value: "best", label: "Best match" },
  { value: "closest", label: "Closest" },
  { value: "price", label: "Lowest price" },
];
export const RADIUS_OPTIONS = [3, 5, 10, 25];

export const parseSort = (value: string | null | undefined): SearchSort | null =>
  SORT_OPTIONS.find((o) => o.value === value)?.value ?? null;
export const parseRadius = (value: string | null | undefined): number | null =>
  RADIUS_OPTIONS.find((r) => String(r) === value) ?? null;

/** Closest leads once location is shared, unless the pet owner picked another order. */
export const effectiveSort = (chosen: SearchSort | null, located: boolean): SearchSort =>
  chosen === "closest" && !located ? "best" : chosen ?? (located ? "closest" : "best");

/** The business's own local date and time, as its booking screen shows it. */
export const openingLabel = (opening?: NextOpening): string | null =>
  opening
    ? `Next opening: ${formatDateOnly(opening.date, { weekday: "short", month: "short", day: "numeric" })}, ${formatMerchantTime(opening.time)}`
    : null;
