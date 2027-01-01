import { supabase } from '@/integrations/supabase/client';

export const postKinds = [{ value: 'update', label: 'Update' }, { value: 'milestone', label: 'Milestone' }, { value: 'funny', label: 'Funny moment' }, { value: 'question', label: 'Question' }] as const;
export function validateCommunityMedia(file: {type:string;size:number}, duration?:number) {
  if (!['image/jpeg','image/png','image/webp','video/mp4','video/webm','video/quicktime'].includes(file.type)) return 'Choose a JPG, PNG, WebP, MP4, MOV or WebM file.';
  if (file.size > 50 * 1024 * 1024) return 'Choose a file smaller than 50 MB.';
  if (file.type.startsWith('video/') && duration !== undefined && (!Number.isFinite(duration) || duration > 60)) return 'Videos must be 60 seconds or shorter.';
  return null;
}
export function guideFreshness(verifiedAt: string | null, now = Date.now()) {
  if (!verifiedAt) return 'Not yet verified';
  return now - new Date(verifiedAt).getTime() > 90 * 86400000 ? 'Needs rechecking' : 'Recently verified';
}

/** The parts of a post the feed, the pet tray and a pet's profile read. */
export type MomentLike = { id: string; pet_id: string | null; pet_name: string | null; text: string; media_path: string | null; media_url: string | null; media_type: string | null; likes_count: number; comments_count: number };
export type PackPet = { id: string; name: string; path: string | null; url: string | null };

/** One entry per pet, in the order given (newest first), each with that pet's most recent photo. */
export function packFromPosts(posts: MomentLike[], limit = 12): PackPet[] {
  const pets = new Map<string, PackPet>();
  for (const p of posts) {
    if (!p.pet_id || !p.pet_name) continue;
    const photo = p.media_type === 'image' && (p.media_path || p.media_url);
    const seen = pets.get(p.pet_id);
    if (!seen) pets.set(p.pet_id, { id: p.pet_id, name: p.pet_name, path: photo ? p.media_path : null, url: photo ? p.media_url : null });
    else if (photo && !seen.path && !seen.url) { seen.path = p.media_path; seen.url = p.media_url; }
  }
  return [...pets.values()].slice(0, limit);
}

/** A caption sits on the photo only when it is short enough to stay readable there. */
export function captionFitsPhoto(post: Pick<MomentLike, 'text' | 'media_type'>) {
  return post.media_type === 'image' && post.text.length <= 120 && post.text.split('\n').length <= 3;
}

export function petStats(posts: MomentLike[]) {
  return { moments: posts.length, likes: posts.reduce((n, p) => n + p.likes_count, 0), comments: posts.reduce((n, p) => n + p.comments_count, 0) };
}

export const postKindLabel = (kind: string, category?: string | null) =>
  kind === 'update' ? (!category || category === 'general' ? 'Update' : category) : kind === 'funny' ? 'Funny moment' : kind.charAt(0).toUpperCase() + kind.slice(1);

/** Own pets plus pets on a shared account; the server decides who qualifies. */
export type TaggablePet = { id: string; name: string; owner_name: string | null };
export async function fetchTaggablePets(): Promise<TaggablePet[]> {
  const { data, error } = await supabase.rpc('get_taggable_pets');
  if (error) throw error;
  return data ?? [];
}
export const petTagLabel = (pet: TaggablePet) => (pet.owner_name ? `${pet.name} (${pet.owner_name})` : pet.name);
