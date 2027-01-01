// Shared timezone helpers for cron-driven edge functions.
// Platform rule (mem://constraints/timezone-localization-est-pst-platform-wide):
// ALL user-facing scheduled actions must fire at the right LOCAL hour for
// the recipient. pg_cron only fires in UTC, so cron entries should fire
// hourly and each function should gate on local hour using these helpers.

const DEFAULT_TZ = "America/New_York";

/** Returns 0-23 for the given IANA timezone (defaults to ET). */
export function currentHourInTz(tz?: string | null): number {
  const timeZone = tz && tz.length > 0 ? tz : DEFAULT_TZ;
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone,
    hour: "2-digit",
    hour12: false,
  }).formatToParts(new Date());
  const h = parts.find((p) => p.type === "hour")?.value ?? "0";
  const n = parseInt(h, 10);
  // Intl can return "24" for midnight in some runtimes — normalize to 0.
  return Number.isFinite(n) ? n % 24 : 0;
}

/** Returns YYYY-MM-DD in the given timezone (defaults to ET). */
export function currentDateInTz(tz?: string | null): string {
  const timeZone = tz && tz.length > 0 ? tz : DEFAULT_TZ;
  return new Intl.DateTimeFormat("en-CA", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date());
}

/** True if the caller explicitly requested an on-demand run (not the cron). */
export function isManualInvocation(body: unknown): boolean {
  if (!body || typeof body !== "object") return false;
  const b = body as Record<string, unknown>;
  return b.manual === true || b.force === true || b.on_demand === true;
}
function validTz(tz?: string | null): string {
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: tz || DEFAULT_TZ });
    return tz || DEFAULT_TZ;
  } catch {
    return DEFAULT_TZ;
  }
}

/** The moment a business's wall-clock date ("yyyy-MM-dd") and time ("HH:mm[:ss]") happens. */
export function wallClockToInstant(date: string, time: string, tz?: string | null): Date {
  const timeZone = validTz(tz);
  const [h, m] = time.split(":").map(Number);
  const [y, mo, d] = date.split("-").map(Number);
  const wanted = Date.UTC(y, mo - 1, d, h, m);
  const format = new Intl.DateTimeFormat("en-US", {
    timeZone, hourCycle: "h23", year: "numeric", month: "numeric", day: "numeric", hour: "numeric", minute: "numeric",
  });
  let guess = wanted;
  // Twice, so a daylight-saving change between the guess and the answer is corrected.
  for (let i = 0; i < 2; i++) {
    const p = Object.fromEntries(format.formatToParts(new Date(guess)).map((x) => [x.type, Number(x.value)]));
    guess += wanted - Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute);
  }
  return new Date(guess);
}

/** Short label such as "PST" for the business's zone at that moment. */
export function tzLabel(at: Date, tz?: string | null): string {
  return new Intl.DateTimeFormat("en-US", { timeZone: validTz(tz), timeZoneName: "short" })
    .formatToParts(at).find((p) => p.type === "timeZoneName")?.value ?? "";
}

/** Which reminder an unstarted appointment is due for right now, if any. */
export function dueReminder(start: Date, now: Date, tz?: string | null): "24h" | "1h" | null {
  const minutes = (start.getTime() - now.getTime()) / 60000;
  if (minutes > 30 && minutes <= 75) return "1h";
  const day = (d: Date) => new Intl.DateTimeFormat("en-CA", { timeZone: validTz(tz), year: "numeric", month: "2-digit", day: "2-digit" }).format(d);
  // The message says "tomorrow", so the appointment must be on the next local day.
  return minutes > 75 && minutes <= 24 * 60 && day(start) !== day(now) ? "24h" : null;
}
