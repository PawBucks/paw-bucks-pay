import { useState } from "react";
import { Link } from "react-router-dom";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Plus, CheckCircle2 } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/hooks/useAuth";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Checkbox } from "@/components/ui/checkbox";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from "@/components/ui/dialog";
import { Select, SelectTrigger, SelectValue, SelectContent, SelectItem } from "@/components/ui/select";
import { emptyPlaceSuggestion, placeSuggestionSchema, suggestionAmenities, type PlaceSuggestionInput } from "@/lib/placeSuggestions";

export function SuggestPlaceDialog() {
  const { user } = useAuth();
  const [open, setOpen] = useState(false);
  const [form, setForm] = useState<PlaceSuggestionInput>({ ...emptyPlaceSuggestion });
  const [error, setError] = useState("");
  const [saved, setSaved] = useState(false);
  const client = useQueryClient();
  const history = useQuery({
    queryKey: ["my-place-suggestions", user?.id], enabled: open && !!user,
    queryFn: async () => {
      const { data, error } = await supabase.from("guide_place_suggestions").select("id,name,status,review_note").eq("author_id", user!.id).order("created_at", { ascending: false }).order("id").limit(10);
      if (error) throw error;
      return data;
    },
  });
  const submit = useMutation({
    mutationFn: async () => {
      const parsed = placeSuggestionSchema.safeParse(form);
      if (!parsed.success) throw new Error(parsed.error.issues[0].message);
      const { error } = await supabase.from("guide_place_suggestions").insert(parsed.data as PlaceSuggestionInput);
      if (error) throw new Error("We couldn't save your suggestion. Please try again; make sure your email is confirmed.");
    },
    onSuccess: () => { setSaved(true); setError(""); setForm({ ...emptyPlaceSuggestion }); client.invalidateQueries({ queryKey: ["my-place-suggestions"] }); client.invalidateQueries({ queryKey: ["admin-place-suggestions"] }); },
    onError: (e: Error) => setError(e.message),
  });
  const field = (key: keyof PlaceSuggestionInput, value: string) => { setForm(f => ({ ...f, [key]: value })); setError(""); };
  return <>
    <Button variant="outline" onClick={() => { setOpen(true); setSaved(false); setError(""); }}><Plus className="h-4 w-4" />Suggest a place</Button>
    <Dialog open={open} onOpenChange={value => { if (!submit.isPending) setOpen(value); }}>
      <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-lg">
        <DialogHeader><DialogTitle>Suggest a dog-friendly place</DialogTitle><DialogDescription>Help other pet parents find great outings. Suggestions stay private until an administrator reviews them.</DialogDescription></DialogHeader>
        {!user ? <div className="space-y-3"><p className="text-sm">Sign in to submit a suggestion and track its review.</p><Button asChild><Link to="/auth">Sign in to suggest a place</Link></Button></div> : saved ? <div className="space-y-3" role="status"><CheckCircle2 className="h-8 w-8 text-primary" /><h3 className="font-semibold">Suggestion saved for admin review</h3><p className="text-sm text-muted-foreground">It isn't public yet. You can check its status here.</p><Button variant="outline" onClick={() => setSaved(false)}>Suggest another place</Button></div> :
        <form className="space-y-3" onSubmit={e => { e.preventDefault(); submit.mutate(); }}>
          <div><Label htmlFor="suggest-name">Place name</Label><Input id="suggest-name" required maxLength={120} value={form.name} onChange={e => field("name", e.target.value)} /></div>
          <div><Label>Category</Label><Select value={form.section} onValueChange={v => field("section", v)}><SelectTrigger aria-label="Suggested place category"><SelectValue /></SelectTrigger><SelectContent><SelectItem value="parks">Dog park</SelectItem><SelectItem value="beaches">Beach or trail</SelectItem><SelectItem value="cafes">Café or patio</SelectItem></SelectContent></Select></div>
          <div><Label htmlFor="suggest-area">City / neighborhood</Label><Input id="suggest-area" required maxLength={160} value={form.area} onChange={e => field("area", e.target.value)} /></div>
          <div><Label htmlFor="suggest-address">Street address / entrance</Label><Input id="suggest-address" required maxLength={300} value={form.address} onChange={e => field("address", e.target.value)} /></div>
          <div><Label htmlFor="suggest-description">Why is it dog-friendly?</Label><Textarea id="suggest-description" required maxLength={1500} value={form.description} onChange={e => field("description", e.target.value)} placeholder="Where are dogs welcome? What should pet parents know?" /></div>
          <fieldset><legend className="mb-2 text-sm font-medium">Amenities you've seen (optional)</legend><div className="grid grid-cols-2 gap-2">{suggestionAmenities.map(a => <label key={a} className="flex items-center gap-2 text-xs"><Checkbox checked={form.amenities.includes(a)} onCheckedChange={checked => setForm(f => ({ ...f, amenities: checked === true ? [...f.amenities, a] : f.amenities.filter(v => v !== a) }))} />{a}</label>)}</div></fieldset>
          <div><Label htmlFor="suggest-leash">Leash rules (optional)</Label><Input id="suggest-leash" maxLength={300} value={form.leash_rules} onChange={e => field("leash_rules", e.target.value)} /></div>
          <div><Label htmlFor="suggest-website">Website (optional)</Label><Input id="suggest-website" type="url" placeholder="https://" maxLength={500} value={form.website_url} onChange={e => field("website_url", e.target.value)} /></div>
          {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
          <Button type="submit" disabled={submit.isPending} className="w-full">{submit.isPending ? "Saving suggestion…" : "Submit for review"}</Button>
        </form>}
        {user && <section className="space-y-2 border-t pt-3"><h3 className="text-sm font-semibold">Your latest suggestions</h3>{history.isLoading ? <p className="text-xs text-muted-foreground">Loading suggestions…</p> : history.isError ? <p role="alert" className="text-xs text-destructive">Couldn't load your suggestions. <button onClick={() => history.refetch()} className="underline">Try again</button></p> : history.data?.length ? history.data.map(s => <div key={s.id} className="rounded-lg bg-muted p-2 text-sm"><div className="flex justify-between gap-2"><span>{s.name}</span><span className="capitalize text-primary">{s.status === "pending" ? "Pending review" : s.status}</span></div>{s.review_note && <p className="mt-1 text-xs text-muted-foreground">{s.review_note}</p>}</div>) : <p className="text-xs text-muted-foreground">No suggestions yet.</p>}</section>}
      </DialogContent>
    </Dialog>
  </>;
}
