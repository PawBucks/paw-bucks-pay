import { useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { MessageSquareText } from 'lucide-react';
import { supabase } from '@/integrations/supabase/client';
import { useAuth } from '@/hooks/useAuth';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { quoteRequestSchema, type QuoteCandidate } from '@/lib/careQuotes';

export function GetQuotes({ query, candidates, lat, lng }: { query: string; candidates: QuoteCandidate[]; lat: number | null; lng: number | null }) {
  const { user } = useAuth();
  const [params, setParams] = useSearchParams();
  const [opened, setOpened] = useState(false);
  const [selected, setSelected] = useState<string[]>([]);
  const [petName, setPetName] = useState('');
  const [species, setSpecies] = useState<'dog'|'cat'|'other'>(/\b(cat|kitten)\b/i.test(query) ? 'cat' : 'dog');
  const [date, setDate] = useState('');
  const [details, setDetails] = useState('');
  const [token] = useState(() => crypto.randomUUID());
  const [validation, setValidation] = useState('');
  const client = useQueryClient();
  const open = opened || params.get('quote') === '1';
  const close = () => { setOpened(false); setParams(p => { p.delete('quote'); return p; }, { replace: true }); };
  const send = useMutation({
    mutationFn: async () => {
      const parsed = quoteRequestSchema.safeParse({ petName, species, details, merchants: selected });
      if (!parsed.success) throw new Error(parsed.error.issues[0].message);
      const { data, error } = await supabase.rpc('create_care_quote', { p_token: token, p_query: query, p_details: parsed.data.details, p_pet_name: parsed.data.petName, p_species: species, p_date: date || null, p_merchants: selected, p_lat: lat, p_lng: lng });
      if (error) throw new Error('Your request could not be sent. Check the date and refresh your search if a business is no longer available.');
      return data;
    },
    onSuccess: () => client.invalidateQueries({ queryKey: ['care-quotes'] }),
  });
  if (!candidates.length) return null;
  return <div className="mt-4 min-w-0 rounded-xl border border-primary/25 bg-primary/5 p-3 [overflow-wrap:anywhere]">
    <div className="flex flex-wrap items-center justify-between gap-3">
      <div className="min-w-0"><p className="text-sm font-semibold">Compare care before you book</p><p className="mt-1 text-xs text-muted-foreground">One request. Up to three businesses. No booking or payment required.</p></div>
      <Button variant="outline" className="min-h-[44px] max-w-full" onClick={() => setOpened(true)}><MessageSquareText className="mr-2 h-4 w-4" />Get 3 Quotes</Button>
    </div>
    {user && <Link className="mt-2 inline-block text-xs font-medium text-primary underline" to="/my-quotes">My quotes</Link>}
    <Dialog open={open} onOpenChange={value => value ? setOpened(true) : close()}>
      <DialogContent className="max-h-[90dvh] w-[calc(100%_-_2rem)] max-w-lg overflow-y-auto">
        <DialogHeader><DialogTitle>Get up to 3 quotes</DialogTitle><DialogDescription>Choose who receives your request for “{query}”. Replies are estimates, not confirmed bookings.</DialogDescription></DialogHeader>
        {!user ? <div className="space-y-4"><p className="text-sm">You can search without an account. Sign in to send a private request and keep your replies together.</p><Button asChild><Link to={`/auth?redirect=${encodeURIComponent(`/discover?q=${encodeURIComponent(query)}&quote=1`)}`}>Sign in to request quotes</Link></Button></div>
        : send.isSuccess ? <div className="space-y-3" role="status"><p className="font-semibold">Your request was sent to {selected.length} {selected.length === 1 ? 'business' : 'businesses'}.</p><p className="text-sm text-muted-foreground">They can reply in their Customer Messages inbox. Check My quotes for estimates; replies are not guaranteed.</p><Button asChild><Link to="/my-quotes">View my quotes</Link></Button></div>
        : <form className="space-y-4" onSubmit={e => { e.preventDefault(); setValidation(''); const parsed = quoteRequestSchema.safeParse({ petName, species, details, merchants: selected }); if (!parsed.success) setValidation(parsed.error.issues[0].message); else send.mutate(); }}>
          <fieldset><legend className="mb-2 text-sm font-semibold">Choose businesses ({selected.length}/3)</legend><div className="space-y-2">{candidates.map(c => <label key={c.id} className="flex min-w-0 items-start gap-3 rounded-lg border p-3 text-sm"><input className="mt-1 h-4 w-4 shrink-0 accent-primary" type="checkbox" checked={selected.includes(c.id)} disabled={!selected.includes(c.id) && selected.length >= 3} onChange={e => setSelected(s => e.target.checked ? [...s, c.id] : s.filter(id => id !== c.id))} /><span className="min-w-0 break-words">{c.name}{c.distance != null && <span className="block text-xs text-muted-foreground">{c.distance.toFixed(1)} miles away</span>}</span></label>)}</div></fieldset>
          <label className="block text-sm font-medium">Pet name<Input className="mt-1" value={petName} onChange={e => setPetName(e.target.value)} maxLength={80} required /></label>
          <fieldset><legend className="mb-2 text-sm font-medium">Pet type</legend><div className="flex flex-wrap gap-2">{(['dog','cat','other'] as const).map(s => <Button key={s} type="button" size="sm" variant={species === s ? 'default' : 'outline'} aria-pressed={species === s} onClick={() => setSpecies(s)}>{s === 'dog' ? 'Dog' : s === 'cat' ? 'Cat' : 'Other'}</Button>)}</div></fieldset>
          <label className="block text-sm font-medium">Preferred date (optional)<Input type="date" className="mt-1" value={date} onChange={e => setDate(e.target.value)} /></label>
          <label className="block text-sm font-medium">What care do you need?<Textarea className="mt-1" value={details} onChange={e => setDetails(e.target.value)} minLength={10} maxLength={2000} required placeholder="Service, frequency, timing and anything the business should know" /></label>
          <p className="text-xs text-muted-foreground">Only your chosen businesses receive these details and your pet’s name and type. Do not include sensitive medical records or payment details.</p>
          {(validation || send.isError) && <p className="text-sm text-destructive" role="alert">{validation || send.error?.message}</p>}
          <Button className="w-full min-h-[44px]" disabled={send.isPending || !selected.length} type="submit">{send.isPending ? 'Sending request…' : `Send to ${selected.length || 'selected'} ${selected.length === 1 ? 'business' : 'businesses'}`}</Button>
        </form>}
      </DialogContent>
    </Dialog>
  </div>;
}
