// Cleans user/merchant-written text before it is broadcast to many people
// (notifications, push, bulk email): removes links, control chars, collapses
// whitespace and caps length so broadcasts cannot carry phishing links or spam.
export function cleanBroadcastText(value: unknown, max = 120): string {
  if (value === null || value === undefined) return "";
  return String(value)
    .replace(/[\u0000-\u001f\u007f]/g, " ")
    .replace(/\b(?:https?:\/\/|www\.)\S+/gi, "")
    .replace(/\b[a-z0-9-]+(?:\.[a-z0-9-]+)*\.(?:com|net|org|io|app|co|me|info|biz|xyz|ly|link|click|ru|cn)\b\S*/gi, "")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, max);
}
