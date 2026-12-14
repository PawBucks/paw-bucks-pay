// Importing this module masks personal data (email addresses, phone numbers,
// personal names in serialized objects) in every console.* call made by the
// function, so diagnostics never persist PII to server logs.
const EMAIL_RE = /[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi;
const PHONE_RE = /(\+\d[\d\s().-]{7,}\d)|(\(\d{3}\)\s?\d{3}[-.\s]\d{4})|(\b\d{3}[-.]\d{3}[-.]\d{4}\b)|(\b1?\d{10}\b)/g;
const NAME_KEY_RE = /("(?:full_name|fullName|name|first_name|last_name|customer_name|customerName|inviterName|inviteeName|client_name|clientName|phone|phone_number|email|customerEmail|to|cc|bcc)"\s*:\s*)("(?:[^"\\]|\\.)*"|\[[^\]]*\])/g;

export function redactText(s: string): string {
  return s
    .replace(NAME_KEY_RE, '$1"[redacted]"')
    .replace(EMAIL_RE, "[redacted-email]")
    .replace(PHONE_RE, "[redacted-phone]");
}

export function redactValue(v: unknown): unknown {
  if (typeof v === "string") return redactText(v);
  if (v instanceof Error) return redactText(`${v.name}: ${v.message}`);
  if (v && typeof v === "object") {
    try { return redactText(JSON.stringify(v)); } catch { return "[unserializable]"; }
  }
  return v;
}

const g = globalThis as unknown as { __pbConsoleRedacted?: boolean };
if (!g.__pbConsoleRedacted) {
  g.__pbConsoleRedacted = true;
  for (const level of ["log", "info", "warn", "error", "debug"] as const) {
    const orig = console[level].bind(console);
    console[level] = (...args: unknown[]) => orig(...args.map(redactValue));
  }
}
