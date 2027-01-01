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

/** What a public listing's own website says. It is never presented as confirmed by PawBucks. */
export type WebsiteFacts = { source?: string; site_offer?: string | null; site_checked_at?: string | null; price_from?: number | null; open_now?: boolean | null };

export const openNowLabel = (open?: boolean | null): string | null => (open == null ? null : open ? "Open now" : "Closed now");

export const checkedLabel = (checkedAt?: string | null): string | null =>
  checkedAt ? `checked ${new Date(checkedAt).toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "America/Los_Angeles" })}` : null;

/** "On their website: Nail trim, from $15.00 (checked Jan 1)" */
export function websiteLine(p: WebsiteFacts): string | null {
  if (p.source !== "public" || !p.site_offer) return null;
  const checked = checkedLabel(p.site_checked_at);
  return `On their website: ${p.site_offer}${p.price_from != null ? `, from $${Number(p.price_from).toFixed(2)}` : ""}${checked ? ` (${checked})` : ""}`;
}
