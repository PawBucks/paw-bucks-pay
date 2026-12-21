import { useState } from "react";
import { useSearchParams } from "react-router-dom";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Check, X, MapPin } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { guidePlaceSectionLabel } from "@/lib/guidePlaces";
import { PlaceAmenityBadges } from "@/components/community/PlaceAmenities";
import { placeSuggestionSchema, type PlaceSuggestion } from "@/lib/placeSuggestions";
import { toast } from "sonner";

function SuggestionReview({ suggestion: s }: { suggestion: PlaceSuggestion }) {
  const [note, setNote] = useState("");
  const client = useQueryClient();
  const review = useMutation({
    mutationFn: async (decision: "approved" | "rejected") => {
      const { error } = await supabase.rpc("review_guide_place_suggestion", { p_suggestion_id: s.id, p_decision: decision, p_note: note.trim() });
      if (error) throw error;
    },
    onSuccess: () => { toast.success("Review saved"); client.invalidateQueries({ queryKey: ["admin-place-suggestions"] }); client.invalidateQueries({ queryKey: ["my-place-suggestions"] }); },
    onError: () => toast.error("Couldn't save the review. Refresh and try again."),
  });
  const safeWebsite = placeSuggestionSchema.shape.website_url.safeParse(s.website_url);
  return <article className="space-y-3 rounded-xl border bg-card p-4">
    <div className="flex flex-wrap justify-between gap-2"><h3 className="font-semibold">{s.name}</h3><span className="text-xs capitalize text-primary">{s.status}</span></div>
    <p className="text-xs text-muted-foreground">{guidePlaceSectionLabel(s.section)} · {s.area}</p>
    <p className="flex items-start gap-1 text-sm"><MapPin className="h-4 w-4 shrink-0" />{s.address}</p>
    <p className="whitespace-pre-wrap text-sm">{s.description}</p>
    <PlaceAmenityBadges amenities={s.amenities} />
    {s.leash_rules && <p className="text-sm">Leash rules: {s.leash_rules}</p>}
    {safeWebsite.success && s.website_url && <a className="block break-all text-sm text-primary underline" href={s.website_url} target="_blank" rel="noopener noreferrer">Submitted website</a>}
    {s.status === "pending" ? <><p className="text-xs text-muted-foreground">Check the address and dog-access rules before approving. Approval adds an unverified Places entry; use Places to edit details and record official verification.</p><Textarea aria-label={`Review note for ${s.name}`} placeholder="Review note visible to the submitter (optional)" maxLength={1000} value={note} onChange={e => setNote(e.target.value)} /><div className="flex flex-wrap gap-2"><Button disabled={review.isPending} onClick={() => review.mutate("approved")}><Check className="h-4 w-4" />Approve & publish</Button><Button variant="outline" disabled={review.isPending} onClick={() => review.mutate("rejected")}><X className="h-4 w-4" />Reject</Button></div></> : <p className="text-sm text-muted-foreground">{s.review_note || "No review note."}</p>}
  </article>;
}

export function PlaceSuggestionQueue({ guideSlug }: { guideSlug: string }) {
  const [params, setParams] = useSearchParams();
  const status = ["pending", "approved", "rejected"].includes(params.get("suggestionStatus") ?? "") ? params.get("suggestionStatus")! : "pending";
  const page = Math.max(0, Number.parseInt(params.get("suggestionPage") || "0", 10) || 0);
  const query = useQuery({ queryKey: ["admin-place-suggestions", guideSlug, status, page], queryFn: async () => {
    const { data, error, count } = await supabase.from("guide_place_suggestions").select("*", { count: "exact" }).eq("guide_slug", guideSlug).eq("status", status).order("created_at", { ascending: false }).order("id").range(page * 20, page * 20 + 19);
    if (error) throw error;
    return { rows: data, count: count ?? 0 };
  }});
  const update = (key: string, value: string) => setParams(previous => { const next = new URLSearchParams(previous); next.set(key, value); if (key === "suggestionStatus") next.delete("suggestionPage"); return next; }, { replace: true });
  return <section className="space-y-4" aria-label="Place suggestions for review"><div className="flex flex-wrap items-center justify-between gap-3"><h2 className="font-semibold">Place suggestions {query.data ? `(${query.data.count})` : ""}</h2><Select value={status} onValueChange={v => update("suggestionStatus", v)}><SelectTrigger className="w-44" aria-label="Suggestion review status"><SelectValue /></SelectTrigger><SelectContent><SelectItem value="pending">Pending review</SelectItem><SelectItem value="approved">Approved</SelectItem><SelectItem value="rejected">Rejected</SelectItem></SelectContent></Select></div>{query.isLoading ? <p>Loading suggestions…</p> : query.isError ? <div role="alert">Couldn't load suggestions. <Button variant="outline" onClick={() => query.refetch()}>Try again</Button></div> : !query.data?.rows.length ? <p className="text-sm text-muted-foreground">No {status} suggestions.</p> : query.data.rows.map(s => <SuggestionReview key={s.id} suggestion={s} />)}<div className="flex justify-between"><Button variant="outline" disabled={page === 0 || query.isFetching} onClick={() => update("suggestionPage", String(page - 1))}>Previous</Button><Button variant="outline" disabled={!query.data || (page + 1) * 20 >= query.data.count || query.isFetching} onClick={() => update("suggestionPage", String(page + 1))}>Next</Button></div></section>;
}
