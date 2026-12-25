/** Preserve the printed US visit/service calendar day, never convert via UTC. */
export function normalizeVisitDate(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const text = value.trim();
  let year: number, month: number, day: number;
  const iso = /^(\d{4})-(\d{2})-(\d{2})(?:$|T\d{2}:\d{2})/.exec(text);
  const us = /^(\d{1,2})\/(\d{1,2})\/(\d{4}|\d{2})$/.exec(text);
  if (iso) {
    [, year, month, day] = iso.map(Number);
  } else if (us) {
    month = Number(us[1]); day = Number(us[2]); year = Number(us[3]);
    if (us[3].length === 2) year += 2000;
  } else {
    return null;
  }
  if (year < 1900 || year > 2100 || month < 1 || month > 12 || day < 1) return null;
  const leap = year % 4 === 0 && (year % 100 !== 0 || year % 400 === 0);
  const days = [31, leap ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
  if (day > days[month - 1]) return null;
  return `${year}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
}