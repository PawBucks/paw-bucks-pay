import { format, isThisWeek, isToday, isYesterday } from "date-fns";
import { parseDateOnly } from "@/lib/timezone";

/** Visits are calendar days; transaction timestamps remain actual instants. */
export function timelineDate(value: string): Date {
  return /^\d{4}-\d{2}-\d{2}$/.test(value)
    ? parseDateOnly(value) ?? new Date(NaN)
    : new Date(value);
}

export function formatTimelineDate(value: string, pattern = "MMM d"): string {
  const date = timelineDate(value);
  return Number.isNaN(date.getTime()) ? "Date unavailable" : format(date, pattern);
}

export function relativeTimelineDate(value: string): string {
  const date = timelineDate(value);
  if (Number.isNaN(date.getTime())) return "Date unavailable";
  if (isToday(date)) return "Today";
  if (isYesterday(date)) return "Yesterday";
  if (isThisWeek(date)) return format(date, "EEEE");
  return format(date, "MMM d");
}