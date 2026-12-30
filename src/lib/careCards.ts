import { z } from 'zod';
export const careFields = [
  ['feeding','Feeding & treats','Meals, portions, timing and allowed treats'],
  ['routine','Daily routine','Exercise, rest and comfort routines'],
  ['alone_time','Alone-time tolerance','How long they are comfortable alone'],
  ['behavior','Behavior & handling','Leash habits, triggers and social preferences'],
  ['allergies','Allergies & sensitivities','Owner-provided precautions, not a medical record'],
  ['emergency','Emergency instructions','What the Pet Pro should do if something is wrong'],
] as const;
export type CareNotes = Partial<Record<typeof careFields[number][0], string>>;
export const careNotesSchema = z.object(Object.fromEntries(careFields.map(([key]) => [key,z.string().max(1000).optional()]))).strict();
export const visitNotesSchema = z.object({overall_notes:z.string().trim().min(1,'Add a visit summary before sending').max(2000),behavior_notes:z.string().max(2000),skin_coat_notes:z.string().max(2000),recommendations:z.string().max(2000)});
export function validateVisitPhoto(file: Pick<File,'size'|'type'>) {
  if (!['image/jpeg','image/png','image/webp'].includes(file.type)) return 'Choose a JPG, PNG or WebP photo.';
  if (file.size > 10*1024*1024) return 'Photos must be 10 MB or smaller.';
  return null;
}
