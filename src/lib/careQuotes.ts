import { z } from 'zod';
export type QuoteCandidate = { id: string; name: string; distance?: number | null };
export function quoteCandidates(results: { services?: any[]; providers?: any[] } | undefined): QuoteCandidate[] {
  const matches = new Map<string, QuoteCandidate>();
  for (const s of results?.services ?? []) if (s.merchant_id) matches.set(s.merchant_id, { id: s.merchant_id, name: s.business_name, distance: s.dist });
  for (const p of results?.providers ?? []) if (p.source === 'network') matches.set(p.id, { id: p.id, name: p.business_name, distance: p.dist });
  return [...matches.values()];
}
export const quoteRequestSchema = z.object({
  petName: z.string().trim().min(1, 'Enter your pet’s name.').max(80),
  species: z.enum(['dog', 'cat', 'other']),
  details: z.string().trim().min(10, 'Add at least 10 characters about the care you need.').max(2000),
  merchants: z.array(z.string().uuid()).min(1, 'Choose at least one business.').max(3, 'Choose up to three businesses.').refine(a => new Set(a).size === a.length, 'Choose different businesses.'),
});
export const quoteReplySchema = z.object({
  decline: z.boolean(), amount: z.string(), reply: z.string().trim().min(1, 'Add a reply.').max(2000),
}).superRefine((v, ctx) => {
  if (!v.decline && (!/^\d+(\.\d{1,2})?$/.test(v.amount) || Number(v.amount) <= 0 || Number(v.amount) > 100000)) ctx.addIssue({code: 'custom', path: ['amount'], message: 'Enter a positive USD estimate with no more than two decimal places.'});
});
export type QuoteRecipient = { id: string; merchant_id: string; business_name: string; status: 'pending'|'quoted'|'declined'|'selected'; amount_usd: number | null; reply: string | null; responded_at: string | null };
export type CareQuote = { id: string; search_query: string; details: string; pet_name: string; species: string; preferred_date: string | null; status: 'open'|'selected'|'cancelled'; created_at: string; recipients: QuoteRecipient[] };
