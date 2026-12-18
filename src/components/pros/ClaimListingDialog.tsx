import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/hooks/useAuth";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";

/** Label for a listing's source link: Google listings link back to their Google Maps page. */
export const sourceLabel = (sourceUrl: string) => {
  try { const host = new URL(sourceUrl).hostname.toLowerCase(); return host === "google.com" || host.endsWith(".google.com") ? "View on Google Maps" : "Public source"; } catch { return "Public source"; }
};

/** Ownership request for a public listing. An administrator reviews it before any account is connected. */
export function ClaimListingDialog({ listing, onClose }: { listing: { id: string; name: string } | null; onClose: () => void }) {
  const { user } = useAuth();
  const [name, setName] = useState(""); const [email, setEmail] = useState(""); const [evidence, setEvidence] = useState(""); const [busy, setBusy] = useState(false);
  useEffect(() => { if (listing) setEmail((cur) => cur || user?.email || ""); }, [listing, user?.email]);
  const submit = async (e: React.FormEvent) => {
    e.preventDefault(); if (!user || !listing) return;
    setBusy(true);
    const { error } = await supabase.from("pet_pro_claims").insert({ listing_id: listing.id, user_id: user.id, contact_name: name.trim(), contact_email: email.trim(), evidence: evidence.trim() });
    setBusy(false);
    if (error) toast.error(error.code === "23505" ? "You already requested this listing." : error.message);
    else { toast.success("Claim submitted for ownership review."); setEvidence(""); onClose(); }
  };
  return (
    <Dialog open={!!listing} onOpenChange={(open) => { if (!open) onClose(); }}>
      <DialogContent>
        <DialogHeader><DialogTitle>Claim {listing?.name}</DialogTitle></DialogHeader>
        {!user ? (
          <Button asChild><Link to={`/auth?redirect=${encodeURIComponent(`/pros/${listing?.id ?? ""}`)}`}>Sign in to request ownership</Link></Button>
        ) : (
          <form onSubmit={submit} className="space-y-4">
            <label className="block text-sm">Contact name<Input required minLength={2} maxLength={200} value={name} onChange={(e) => setName(e.target.value)} /></label>
            <label className="block text-sm">Business contact email<Input type="email" required value={email} onChange={(e) => setEmail(e.target.value)} /></label>
            <label className="block text-sm">Ownership evidence<Textarea required minLength={10} maxLength={2000} placeholder="Your role, business website, and evidence of ownership" value={evidence} onChange={(e) => setEvidence(e.target.value)} /></label>
            <p className="text-sm text-muted-foreground">An administrator verifies ownership first. Once approved, your business account is set up from this listing automatically.</p>
            <Button disabled={busy} type="submit">{busy ? "Submitting…" : "Submit claim"}</Button>
          </form>
        )}
      </DialogContent>
    </Dialog>
  );
}
