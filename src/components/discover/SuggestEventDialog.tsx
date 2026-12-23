import { useState } from "react";
import { Link } from "react-router-dom";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Plus, CheckCircle2 } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/hooks/useAuth";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from "@/components/ui/dialog";
import { emptyEventSuggestion, eventSuggestionSchema, eventPayload, type EventSuggestionInput } from "@/lib/eventSuggestions";
import { EventSuggestionFields } from "./EventSuggestionFields";

export function SuggestEventDialog() {
  const { user } = useAuth();
  const [open, setOpen] = useState(false);
  const [form, setForm] = useState<EventSuggestionInput>({ ...emptyEventSuggestion });
  const [error, setError] = useState("");
  const [saved, setSaved] = useState(false);
  const client = useQueryClient();
  const history = useQuery({
    queryKey: ["my-event-suggestions", user?.id], enabled: open && !!user,
    queryFn: async () => {
      const { data, error } = await supabase.from("guide_event_suggestions").select("id,name,status,review_note").eq("author_id", user!.id).order("created_at", { ascending: false }).order("id").limit(10);
      if (error) throw error;
      return data;
    },
  });
  const submit = useMutation({
    mutationFn: async () => {
      const parsed = eventSuggestionSchema.safeParse(form);
      if (!parsed.success) throw new Error(parsed.error.issues[0].message);
      const { error } = await supabase.from("guide_event_suggestions").insert(eventPayload(parsed.data as EventSuggestionInput));
      if (error) throw new Error("We couldn't save your suggestion. Please try again; make sure your email is confirmed.");
    },
    onSuccess: () => { setSaved(true); setError(""); setForm({ ...emptyEventSuggestion }); client.invalidateQueries({ queryKey: ["my-event-suggestions"] }); client.invalidateQueries({ queryKey: ["admin-event-suggestions"] }); },
    onError: (e: Error) => setError(e.message),
  });
  return <>
    <Button variant="outline" onClick={() => { setOpen(true); setSaved(false); setError(""); }}><Plus className="h-4 w-4" />Suggest an event</Button>
    <Dialog open={open} onOpenChange={value => { if (!submit.isPending) setOpen(value); }}>
      <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-lg">
        <DialogHeader><DialogTitle>Suggest a pet event</DialogTitle><DialogDescription>Help other pet parents find great outings. Suggestions stay private until an administrator reviews them.</DialogDescription></DialogHeader>
        {!user ? <div className="space-y-3"><p className="text-sm">Sign in to submit a suggestion and track its review.</p><Button asChild><Link to="/auth">Sign in to suggest an event</Link></Button></div> : saved ? <div className="space-y-3" role="status"><CheckCircle2 className="h-8 w-8 text-primary" /><h3 className="font-semibold">Suggestion saved for admin review</h3><p className="text-sm text-muted-foreground">It isn't public yet. You can check its status here.</p><Button variant="outline" onClick={() => setSaved(false)}>Suggest another event</Button></div> :
        <form className="space-y-3" onSubmit={e => { e.preventDefault(); submit.mutate(); }}>
          <EventSuggestionFields form={form} onChange={v => {setForm(v);setError("");}} />
          {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
          <Button type="submit" disabled={submit.isPending} className="w-full">{submit.isPending ? "Saving suggestion…" : "Submit for review"}</Button>
        </form>}
        {user && <section className="space-y-2 border-t pt-3"><h3 className="text-sm font-semibold">Your latest suggestions</h3>{history.isLoading ? <p className="text-xs text-muted-foreground">Loading suggestions…</p> : history.isError ? <p role="alert" className="text-xs text-destructive">Couldn't load your suggestions. <button onClick={() => history.refetch()} className="underline">Try again</button></p> : history.data?.length ? history.data.map(s => <div key={s.id} className="rounded-lg bg-muted p-2 text-sm"><div className="flex justify-between gap-2"><span>{s.name}</span><span className="capitalize text-primary">{s.status === "pending" ? "Pending review" : s.status}</span></div>{s.review_note && <p className="mt-1 text-xs text-muted-foreground">{s.review_note}</p>}</div>) : <p className="text-xs text-muted-foreground">No suggestions yet.</p>}</section>}
      </DialogContent>
    </Dialog>
  </>;
}
