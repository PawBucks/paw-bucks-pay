import { supabase } from "@/integrations/supabase/client";

export const PET_EMAIL_FILE_PREFIX = "pet-email-attachments:";

/**
 * Pet-email attachments are stored as a storage reference, not a long-lived link.
 * Resolve to a short-lived signed URL at the moment the user opens the file, so
 * access is re-checked every time (e.g. a removed shared member loses access).
 */
export async function resolveFileUrl(fileUrl: string): Promise<string | null> {
  if (!fileUrl.startsWith(PET_EMAIL_FILE_PREFIX)) return fileUrl;
  const path = fileUrl.slice(PET_EMAIL_FILE_PREFIX.length);
  const { data, error } = await supabase.storage
    .from("pet-email-attachments")
    .createSignedUrl(path, 300);
  if (error || !data?.signedUrl) return null;
  return data.signedUrl;
}

export async function openFileUrl(fileUrl: string) {
  const win = window.open("", "_blank");
  const url = await resolveFileUrl(fileUrl);
  if (!url) {
    win?.close();
    return false;
  }
  if (win) win.location.href = url;
  else window.location.href = url;
  return true;
}
