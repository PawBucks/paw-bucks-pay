import { useState } from "react";
import { Link, Navigate, useParams } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { ArrowLeft, MapPin, Phone, ShieldCheck, Store } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/hooks/useAuth";
import { Header } from "@/components/Header";
import { BottomNav } from "@/components/BottomNav";
import { SEO } from "@/components/SEO";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { AREAS, addressInArea, areaPath } from "@/lib/areas";
import { ProWebsiteDetails } from "@/components/pros/ProWebsiteDetails";
import { ProLinks } from "@/components/pros/ProLinks";
import { ClaimListingDialog, sourceLabel } from "@/components/pros/ClaimListingDialog";

const FIELDS = "id,business_name,category,address,phone,website_url,source_url,instagram_url,facebook_url,tiktok_url,booking_url";

/** Public page for an unclaimed business listing. A claimed listing forwards to the business's own profile. */
export default function PublicProProfile() {
  const { listingId } = useParams();
  const { user, signOut } = useAuth();
  const [claiming, setClaiming] = useState(false);
  const valid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(listingId ?? "");
  const { data, isLoading, error, refetch } = useQuery({
    queryKey: ["public-pet-pro", listingId],
    enabled: valid,
    queryFn: async () => {
      const r = await supabase.from("public_pet_pros").select(FIELDS).eq("id", listingId!).eq("is_hidden", false).eq("reuse_confirmed", true).is("linked_merchant_id", null).is("linked_vet_id", null).maybeSingle();
      if (r.error) throw r.error;
      if (r.data) return { listing: r.data, claimedBy: null as string | null };
      const c = await supabase.rpc("public_pet_pro_claimed_profile", { _listing_id: listingId! });
      if (c.error) throw c.error;
      return { listing: null, claimedBy: (c.data as string | null) ?? null };
    },
  });
  if (data?.claimedBy) return <Navigate to={`/merchant/${data.claimedBy}`} replace />;
  const p = data?.listing;
  const area = p ? AREAS.find((a) => a.parent && addressInArea(a, p.address)) ?? AREAS.find((a) => addressInArea(a, p.address)) : undefined;
  const category = p?.category.replace(/_/g, " ");
  return (
    <>
      <SEO title={p ? `${p.business_name} | PawBucks` : "Pet Pro listing | PawBucks"} description={p ? `${p.business_name}: ${category}${p.address ? ` at ${p.address}` : ""}. Contact details, booking and social links on PawBucks.` : "Local pet business listing on PawBucks."} canonical={`/pros/${listingId ?? ""}`} />
      <Header isAuthenticated={!!user} onLogout={user ? signOut : undefined} />
      <main className="owner-public-profile min-h-screen bg-background pb-24">
        <div className="max-w-4xl mx-auto px-4 py-6 space-y-5">
          <Button variant="ghost" size="sm" asChild><Link to="/directory"><ArrowLeft className="h-4 w-4 mr-1" />Pet Pro directory</Link></Button>
          {!valid || (!isLoading && !error && !p) ? (
            <div className="py-10 space-y-3"><h1 className="text-2xl font-bold">Listing not found</h1><p className="text-muted-foreground">This listing is no longer available.</p><Button asChild><Link to="/directory">Browse the directory</Link></Button></div>
          ) : isLoading ? (
            <p>Loading listing…</p>
          ) : error || !p ? (
            <div role="alert">Unable to load this listing.<Button variant="link" onClick={() => refetch()}>Try again</Button></div>
          ) : (
            <>
              <article className="border border-border rounded-md bg-card p-5 space-y-4">
                <div className="flex gap-4">
                  <div className="bg-muted text-primary rounded-md h-14 w-14 flex shrink-0 items-center justify-center"><Store className="h-6 w-6" /></div>
                  <div className="min-w-0"><h1 className="text-2xl font-bold break-words">{p.business_name}</h1><p className="capitalize text-muted-foreground">{category}</p></div>
                </div>
                <Badge variant="outline">Public listing · Unclaimed</Badge>
                {p.address && <p className="text-sm text-muted-foreground flex gap-2"><MapPin className="h-4 w-4 shrink-0 mt-0.5" />{p.address}</p>}
                <div className="flex flex-wrap gap-2">
                  {p.phone && <Button size="sm" asChild><a href={`tel:${p.phone.replace(/[^+\d]/g, "")}`}><Phone className="h-3 w-3 mr-1" />Call {p.phone}</a></Button>}
                  {p.address && <Button size="sm" variant="outline" asChild><a href={`https://www.google.com/maps/dir/?api=1&destination=${encodeURIComponent(p.address)}`} target="_blank" rel="noopener noreferrer"><MapPin className="h-3 w-3 mr-1" />Directions</a></Button>}
                  <ProLinks name={p.business_name} links={{ website: p.website_url, booking: p.booking_url, instagram: p.instagram_url, tiktok: p.tiktok_url, facebook: p.facebook_url }} />
                </div>
                <p className="text-xs text-muted-foreground">Details come from public sources and have not been confirmed by this business. <a className="underline" href={p.source_url} target="_blank" rel="noopener noreferrer">{sourceLabel(p.source_url)}</a></p>
              </article>
              <ProWebsiteDetails listingId={p.id} websiteUrl={p.website_url} />
              <section className="border border-border rounded-md bg-card p-5 space-y-3">
                <h2 className="font-semibold flex items-center gap-2"><ShieldCheck className="h-5 w-5 text-primary" />Own this business?</h2>
                <p className="text-sm text-muted-foreground">Claim your profile to update your details, post updates, take bookings and reward your customers with PawBucks. It is free.</p>
                <Button onClick={() => setClaiming(true)}>Claim your profile</Button>
              </section>
              {area && <Link to={areaPath(area)} className="inline-block text-sm text-primary underline underline-offset-4">More pet care in {area.name}</Link>}
              <ClaimListingDialog listing={claiming ? { id: p.id, name: p.business_name } : null} onClose={() => setClaiming(false)} />
            </>
          )}
        </div>
      </main>
      {user && <BottomNav />}
    </>
  );
}
