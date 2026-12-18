import { merchantMatchesCategory, searchMatchesAnyCategory } from "./categoryMapping";
import { bookingUrl, facebookUrl, instagramUrl, tiktokUrl } from "../../supabase/functions/_shared/pet-pro-extract";
export type ProNetwork = "pawbucks" | "public";
export type DirectoryPro = { id: string; name: string; category: string; categories?: string[]; logo?: string | null; address?: string | null; phone?: string | null; website?: string | null; latitude?: number | null; longitude?: number | null; network: ProNetwork; href?: string; sourceUrl?: string | null; instagram?: string | null; facebook?: string | null; tiktok?: string | null; booking?: string | null };
export type ImportRow = { business_name: string; category: string; address?: string; phone?: string; email?: string; website_url?: string; source_url: string; latitude?: number; longitude?: number; instagram_url?: string; facebook_url?: string; tiktok_url?: string; booking_url?: string };
export const SOCIAL_FIELDS = ["instagram_url", "facebook_url", "tiktok_url", "booking_url"] as const;
/** Details a website lookup may fill in; it never overwrites what the reviewer already has. */
export const DETAIL_FIELDS = ["address", "phone", "email", "latitude", "longitude", ...SOCIAL_FIELDS] as const;
export function mergeDetails<T extends Record<string, unknown>>(row: T, found: Record<string, unknown>): T {
  const out: Record<string, unknown> = { ...row };
  for (const k of DETAIL_FIELDS) if ((out[k] == null || out[k] === "") && found[k] != null && found[k] !== "") out[k] = found[k];
  return out as T;
}

export const isGoogleCandidate = (row: Pick<ImportRow, "source_url">) => {
  try {
    const host = new URL(row.source_url).hostname.toLowerCase();
    return host === "google.com" || host.endsWith(".google.com");
  } catch {
    return false;
  }
};

const clean = (v: unknown, max = 300) => String(v ?? "").trim().slice(0, max);
const url = (v: unknown) => { const s = clean(v, 500); if (!s) return ""; try { const u = new URL(/^https?:\/\//i.test(s) ? s : `https://${s}`); return u.protocol === "https:" || u.protocol === "http:" ? u.toString() : ""; } catch { return ""; } };
const withScheme = (v: unknown) => { const s = clean(v, 500); return !s ? "" : /^https?:\/\//i.test(s) ? s : s.startsWith("@") ? s : `https://${s}`; };
const secure = (v: unknown) => { const s = url(v); return s.startsWith("https://") && !/\s/.test(s) ? s : undefined; };
const num = (v: unknown, min: number, max: number) => { if (v == null || String(v).trim() === "") return undefined; const n = Number(v); return Number.isFinite(n) && n >= min && n <= max ? n : undefined; };
export const sourceKey = (r: Pick<ImportRow, "business_name" | "address" | "phone" | "website_url">) => [r.business_name, r.address, r.phone?.replace(/\D/g, ""), r.website_url?.replace(/^https?:\/\/(www\.)?/, "")].map((x) => (x ?? "").toLowerCase().replace(/\s+/g, " ").trim()).join("|");

/** Normalizes import rows. A row is rejected unless it has a name and a source page. */
export function normalizeImportRow(raw: Record<string, unknown>): ImportRow | null {
  const business_name = clean(raw.business_name ?? raw.name, 200);
  const source_url = url(raw.source_url ?? raw.source);
  if (business_name.length < 2 || !source_url) return null;
  return { business_name, category: clean(raw.category, 60).toLowerCase() || "other", address: clean(raw.address) || undefined, phone: clean(raw.phone, 40) || undefined, email: clean(raw.email, 200) || undefined, website_url: url(raw.website_url ?? raw.website) || undefined, source_url, latitude: num(raw.latitude, -90, 90), longitude: num(raw.longitude, -180, 180),
    // A social link is kept only when it really points at that service; anything else is dropped.
    instagram_url: instagramUrl(withScheme(raw.instagram_url ?? raw.instagram)), facebook_url: facebookUrl(withScheme(raw.facebook_url ?? raw.facebook)), tiktok_url: tiktokUrl(withScheme(raw.tiktok_url ?? raw.tiktok)), booking_url: secure(raw.booking_url) };
}

/** Replaces transient Google review data with details independently found on the business's own website. */
export function confirmGoogleCandidateFromWebsite(row: ImportRow, found: Record<string, unknown>): ImportRow {
  const website = url(found.url);
  return {
    business_name: clean(found.business_name, 200),
    category: row.category,
    address: clean(found.address) || undefined,
    phone: clean(found.phone, 40) || undefined,
    email: clean(found.email, 200).toLowerCase() || undefined,
    website_url: website || undefined,
    source_url: website,
    latitude: num(found.latitude, -90, 90),
    longitude: num(found.longitude, -180, 180),
    instagram_url: instagramUrl(found.instagram_url),
    facebook_url: facebookUrl(found.facebook_url),
    tiktok_url: tiktokUrl(found.tiktok_url),
    booking_url: secure(found.booking_url),
  };
}

export function filterPros(pros: DirectoryPro[], q: string, category: string, network: "all" | ProNetwork) {
  const s = q.trim().toLowerCase();
  return pros.filter((p) => (network === "all" || p.network === network) && (category === "all" || merchantMatchesCategory(category, p.category, p.categories)) && (!s || searchMatchesAnyCategory(s, p.category, p.categories) || `${p.name} ${p.category} ${p.address ?? ""}`.toLowerCase().includes(s)));
}

const csvCell = (v: unknown) => { let s = String(v ?? ""); if (/^[=+\-@]/.test(s)) s = `'${s}`; return `"${s.replace(/"/g, '""')}"`; };
export const toCsv = (rows: Record<string, unknown>[]) => rows.length ? [Object.keys(rows[0]).map(csvCell).join(","), ...rows.map((r) => Object.values(r).map(csvCell).join(","))].join("\n") : "";
