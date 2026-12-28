import { useState } from 'react';
import { Link } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { formatInTimeZone } from 'date-fns-tz';
import { supabase } from '@/integrations/supabase/client';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { quoteReplySchema, type CareQuote, type QuoteRecipient } from '@/lib/careQuotes';
import { formatDateOnly } from '@/lib/timezone';

export function QuoteInbox({ merchantId }: { merchantId?: string }) {
  const [page, setPage] = useState(0);
  const client = useQueryClient();
  const quotes = useQuery({ queryKey: ['care-quotes', merchantId ?? 'mine', page], queryFn: async () => {
    const { data, error } = await supabase.rpc('list_care_quotes', { p_merchant: merchantId ?? null, p_offset: page * 10 });
    if (error) throw error;
    return (data ?? []) as unknown as CareQuote[];
  } });
  const close = useMutation({ mutationFn: async ({ request, recipient }: { request: string; recipient?: string }) => {
    const { error } = await supabase.rpc('close_care_quote', { p_request: request, p_recipient: recipient ?? null });
    if (error) throw new Error('This request could not be updated. Refresh to check its current status.');
  }, onSuccess: () => client.invalidateQueries({ queryKey: ['care-quotes'] }) });
  return <section aria-label={merchantId ? 'Customer quote requests' : 'My quotes'} className="min-w-0 space-y-4">
    <div><h2 className="text-xl font-bold">{merchantId ? 'Customer quote requests' : 'My quotes'}</h2><p className="mt-1 text-sm text-muted-foreground">{merchantId ? 'Reply with a USD estimate or let the pet parent know you are unavailable. Only your own reply is visible here.' : 'Compare your replies, choose a business, then arrange the visit. Choosing a quote does not make a booking or charge you.'}</p></div>
    <Button variant="outline" size="sm" disabled={quotes.isFetching} onClick={() => quotes.refetch()}>Refresh quotes</Button>
    {quotes.isPending && <p role="status">Loading quotes…</p>}
    {quotes.isError && <p className="text-destructive" role="alert">Quotes could not be loaded. Please refresh.</p>}
    {close.isError && <p className="text-destructive" role="alert">{close.error.message}</p>}
    {quotes.data?.length === 0 && <p className="rounded-xl border bg-muted/30 p-4 text-sm text-muted-foreground">No quote requests on this page.{!merchantId && <> Start with a service in <Link className="text-primary underline" to="/discover">Search</Link>.</>}</p>}
    {quotes.data?.map(q => <article key={q.id} className="min-w-0 rounded-xl border bg-card p-4 [overflow-wrap:anywhere]">
      <div className="flex flex-wrap justify-between gap-2"><h3 className="font-semibold">{q.search_query} · {q.pet_name}</h3><span className="rounded-full bg-primary/10 px-3 py-1 text-xs font-medium capitalize">{q.status}</span></div>
      <p className="mt-1 text-xs text-muted-foreground">{q.species} · Requested {formatInTimeZone(q.created_at, 'America/New_York', 'MMM d, yyyy h:mm a zzz')}{q.preferred_date && ` · Preferred ${formatDateOnly(q.preferred_date)}`}</p>
      <p className="my-3 whitespace-pre-wrap text-sm">{q.details}</p>
      <div className="grid min-w-0 gap-3 md:grid-cols-2">{q.recipients.map(r => <div key={r.id} className="min-w-0 rounded-lg border p-3">
        <div className="flex flex-wrap justify-between gap-2"><h4 className="font-semibold">{r.business_name}</h4><span className="text-xs capitalize text-muted-foreground">{r.status === 'pending' ? 'Awaiting reply' : r.status}</span></div>
        {r.amount_usd != null && <p className="mt-2 text-lg font-bold text-primary">${Number(r.amount_usd).toFixed(2)} USD <span className="text-xs font-normal text-muted-foreground">estimate</span></p>}
        {r.reply && <p className="mt-2 whitespace-pre-wrap text-sm">{r.reply}</p>}
        {merchantId && q.status === 'open' && r.status === 'pending' && <ReplyForm recipient={r} />}
        {!merchantId && q.status === 'open' && r.status === 'quoted' && <Button className="mt-3 min-h-[44px]" disabled={close.isPending} onClick={() => close.mutate({ request: q.id, recipient: r.id })}>Choose this quote</Button>}
        {!merchantId && r.status === 'selected' && <Button asChild className="mt-3 min-h-[44px]"><Link to={`/merchant/${r.merchant_id}?intent=book`}>Arrange booking</Link></Button>}
      </div>)}</div>
      {!merchantId && q.status === 'open' && <Button variant="ghost" className="mt-3 text-muted-foreground" disabled={close.isPending} onClick={() => close.mutate({ request: q.id })}>Cancel request</Button>}
    </article>)}
    <div className="flex justify-between gap-2"><Button variant="outline" disabled={page === 0 || quotes.isFetching} onClick={() => setPage(p => p - 1)}>Previous</Button><Button variant="outline" disabled={!quotes.data || quotes.data.length < 10 || quotes.isFetching} onClick={() => setPage(p => p + 1)}>Next</Button></div>
  </section>;
}
function ReplyForm({ recipient }: { recipient: QuoteRecipient }) {
  const [amount, setAmount] = useState(''); const [reply, setReply] = useState(''); const [decline, setDecline] = useState(false);
  const client = useQueryClient();
  const send = useMutation({ mutationFn: async () => {
    const parsed = quoteReplySchema.safeParse({ amount, reply, decline });
    if (!parsed.success) throw new Error(parsed.error.issues[0].message);
    const { error } = await supabase.rpc('respond_care_quote', { p_recipient: recipient.id, p_decline: decline, p_amount: decline ? null : Number(amount), p_reply: parsed.data.reply });
    if (error) throw new Error('Reply could not be sent. Refresh to check if the request is still open.');
  }, onSuccess: () => client.invalidateQueries({ queryKey: ['care-quotes'] }) });
  return <form className="mt-3 space-y-3" onSubmit={e => { e.preventDefault(); send.mutate(); }}>
    <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={decline} onChange={e => setDecline(e.target.checked)} />Unable to provide this service</label>
    {!decline && <label className="block text-sm">Estimate (USD)<Input className="mt-1" inputMode="decimal" value={amount} onChange={e => setAmount(e.target.value)} required /></label>}
    <label className="block text-sm">Reply to pet parent<Textarea className="mt-1" value={reply} onChange={e => setReply(e.target.value)} maxLength={2000} required /></label>
    {send.isError && <p role="alert" className="text-sm text-destructive">{send.error.message}</p>}
    <Button className="min-h-[44px]" type="submit" disabled={send.isPending}>{send.isPending ? 'Sending reply…' : decline ? 'Send decline' : 'Send estimate'}</Button>
  </form>;
}
