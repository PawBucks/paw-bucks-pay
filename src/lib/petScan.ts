// Pet photo scan: prepares a photo in the browser, asks the scan service to read it,
// and carries the result into the add-a-pet form (including across sign-up).
import { supabase } from "@/integrations/supabase/client";
import type { PetScan, ScanOutcome } from "../../supabase/functions/scan-pet/normalize";

export type { PetScan, ScanBreed, ScanOutcome } from "../../supabase/functions/scan-pet/normalize";

export const MAX_PHOTO_BYTES = 25 * 1024 * 1024;
const LONG_SIDE = 1280;
const MIN_SIDE = 200;
const DRAFT_KEY = "pawbucks:pet-scan-draft";
const DRAFT_TTL_MS = 24 * 60 * 60 * 1000;

export type PreparedPhoto = { dataUrl: string; width: number; height: number };
export type ScanDraft = { scan: PetScan; photo: string; savedAt: number };
export type ScanResponse = ScanOutcome | { ok: false; reason: "error" | "limit"; message: string };

/** Returns a message when the chosen file can't be used, otherwise null. */
export function checkPhotoFile(file: { type: string; size: number }): string | null {
  if (!file.type.startsWith("image/")) return "Please choose a photo.";
  if (file.size > MAX_PHOTO_BYTES) return "That photo is too large. Choose one under 25 MB.";
  if (file.size === 0) return "That photo is empty. Choose a different one.";
  return null;
}

/** Size to draw at so the long side is at most LONG_SIDE; null when the photo is too small to read. */
export function scanDimensions(width: number, height: number): { width: number; height: number } | null {
  if (!width || !height || Math.min(width, height) < MIN_SIDE) return null;
  const scale = Math.min(1, LONG_SIDE / Math.max(width, height));
  return { width: Math.round(width * scale), height: Math.round(height * scale) };
}

async function decode(file: File): Promise<{ source: CanvasImageSource; width: number; height: number; done: () => void }> {
  if (typeof createImageBitmap === "function") {
    try {
      const bmp = await createImageBitmap(file, { imageOrientation: "from-image" });
      return { source: bmp, width: bmp.width, height: bmp.height, done: () => bmp.close() };
    } catch { /* fall through to <img>, which reads more formats on some phones */ }
  }
  const url = URL.createObjectURL(file);
  try {
    const img = new Image();
    img.decoding = "async";
    await new Promise<void>((resolve, reject) => { img.onload = () => resolve(); img.onerror = () => reject(new Error("decode")); img.src = url; });
    return { source: img, width: img.naturalWidth, height: img.naturalHeight, done: () => URL.revokeObjectURL(url) };
  } catch (e) {
    URL.revokeObjectURL(url);
    throw e;
  }
}

/** Shrinks and re-encodes the photo so it uploads fast on mobile data and carries no location data. */
export async function preparePhoto(file: File): Promise<PreparedPhoto> {
  const problem = checkPhotoFile(file);
  if (problem) throw new Error(problem);
  let img: Awaited<ReturnType<typeof decode>>;
  try { img = await decode(file); } catch {
    throw new Error("This photo format can't be read here. Try a JPG or PNG, or take a new photo.");
  }
  try {
    const size = scanDimensions(img.width, img.height);
    if (!size) throw new Error("That photo is too small. Use one at least 200 pixels on each side.");
    const canvas = document.createElement("canvas");
    canvas.width = size.width;
    canvas.height = size.height;
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new Error("Your browser couldn't prepare the photo. Try a different one.");
    ctx.fillStyle = "#fff"; // transparent PNGs get a plain background
    ctx.fillRect(0, 0, size.width, size.height);
    ctx.drawImage(img.source, 0, 0, size.width, size.height);
    const dataUrl = canvas.toDataURL("image/jpeg", 0.85);
    if (!dataUrl.startsWith("data:image/jpeg")) throw new Error("Your browser couldn't prepare the photo. Try a different one.");
    return { dataUrl, ...size };
  } finally {
    img.done();
  }
}

/** Sends a prepared photo to the scan service. Never throws: problems come back as a message. */
export async function scanPetPhoto(dataUrl: string): Promise<ScanResponse> {
  const fallback = "The photo scan isn't available right now. You can fill in the details yourself.";
  try {
    const { data, error } = await supabase.functions.invoke("scan-pet", { body: { image: dataUrl } });
    if (error) {
      let message = fallback;
      let code = "";
      try {
        const body = await (error as { context?: Response }).context?.json();
        if (body?.error && typeof body.error === "string") message = body.error;
        code = body?.code ?? "";
      } catch { /* keep the fallback */ }
      return { ok: false, reason: code === "limit" || code === "busy" ? "limit" : "error", message };
    }
    if (data?.ok === true && data.scan) return data as ScanOutcome;
    if (data?.ok === false && data.message) return data as ScanOutcome;
    return { ok: false, reason: "error", message: fallback };
  } catch {
    return { ok: false, reason: "error", message: "We couldn't reach the photo scan. Check your connection and try again." };
  }
}

/** Turns the prepared photo back into a file for upload (decoded here; the app's security rules block fetching data links). */
export async function photoToFile(dataUrl: string, name = "pet-photo.jpg"): Promise<File> {
  const [head, body] = dataUrl.split(",");
  if (!head?.startsWith("data:image/") || !body) throw new Error("Not a photo");
  const bin = atob(body);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return new File([bytes], name, { type: head.slice(5, head.indexOf(";")) || "image/jpeg" });
}

/** Keeps a finished scan on this device so it survives sign-up and lands in the add-a-pet form. */
export function saveScanDraft(scan: PetScan, photo: string): boolean {
  try {
    localStorage.setItem(DRAFT_KEY, JSON.stringify({ scan, photo, savedAt: Date.now() } satisfies ScanDraft));
    return true;
  } catch {
    try { // storage full: keep the details, drop the photo
      localStorage.setItem(DRAFT_KEY, JSON.stringify({ scan, photo: "", savedAt: Date.now() } satisfies ScanDraft));
      return true;
    } catch { return false; }
  }
}

export function loadScanDraft(now = Date.now()): ScanDraft | null {
  try {
    const raw = localStorage.getItem(DRAFT_KEY);
    if (!raw) return null;
    const draft = JSON.parse(raw) as ScanDraft;
    if (!draft?.scan?.profile || typeof draft.savedAt !== "number" || now - draft.savedAt > DRAFT_TTL_MS) {
      localStorage.removeItem(DRAFT_KEY);
      return null;
    }
    return draft;
  } catch { return null; }
}

export function clearScanDraft() {
  try { localStorage.removeItem(DRAFT_KEY); } catch { /* nothing to clear */ }
}

type PetForm = { type: "dog" | "cat" | "other"; breed: string; size: string; color_markings: string; age_estimate: string; identifying_features: string; collar_description: string };

const SCAN_FIELDS = ["breed", "size", "color_markings", "age_estimate", "identifying_features", "collar_description"] as const;

/**
 * Fills the add-a-pet fields from a scan. What the owner typed is never overwritten;
 * values left by an earlier scan (`previous`) are replaced by the new one.
 */
export function applyScanToForm<T extends PetForm>(form: T, scan: PetScan, previous?: PetScan | null): T {
  const next = { ...form, type: scan.profile.type };
  for (const key of SCAN_FIELDS) {
    const current = form[key].trim();
    const fromEarlierScan = !!previous && current === previous.profile[key];
    if (!current || fromEarlierScan) (next as PetForm)[key] = scan.profile[key];
  }
  return next;
}

export const CONFIDENCE_LABEL = { high: "Strong match", medium: "Likely", low: "Possible" } as const;
