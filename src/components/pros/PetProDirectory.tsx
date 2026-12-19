import { useMemo, useState } from "react";
import { keepPreviousData, useInfiniteQuery, useQuery } from "@tanstack/react-query";
import { Link } from "react-router-dom";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/hooks/useAuth";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { Search, Map, List, MapPin, Phone, ArrowUpRight, Store, ShieldCheck } from "lucide-react";
import { DirectoryPro, filterPros, listingCategoryFilter, listingSearchFilter } from "@/lib/petPros";
import { fetchAllRows } from "@/lib/fetchAllRows";
import { useDebounce } from "@/hooks/useDebounce";
import { PetProMap } from "./PetProMap";
import { ProLinks } from "./ProLinks";
import { ClaimListingDialog, sourceLabel } from "./ClaimListingDialog";
const categories = ["all", "grooming", "veterinary", "training", "boarding", "daycare", "walker", "pet_store", "mobile_groomer"];
const PAGE_SIZE = 60;
const LISTING_FIELDS = "id,business_name,category,address,phone,website_url,latitude,longitude,source_url,instagram_url,facebook_url,tiktok_url,booking_url";
type ListingRow = { id: string; business_name: string; category: string; address: string | null; phone: string | null; website_url: string | null; latitude: number | null; longitude: number | null; source_url: string | null; instagram_url: string | null; facebook_url: string | null; tiktok_url: string | null; booking_url: string | null };
const toPublicPro = (p: ListingRow): DirectoryPro => ({ id: p.id, name: p.business_name, category: p.category, address: p.address, phone: p.phone, website: p.website_url, latitude: p.latitude, longitude: p.longitude, network: "public", href: `/pros/${p.id}`, sourceUrl: p.source_url, instagram: p.instagram_url, facebook: p.facebook_url, tiktok: p.tiktok_url, booking: p.booking_url });
const visibleListings = () => supabase.from("public_pet_pros").select(LISTING_FIELDS, { count: "exact" }).eq("is_hidden", false).eq("reuse_confirmed", true).is("linked_merchant_id", null).is("linked_vet_id", null);
/** PawBucks network businesses and clinics. */
export async function loadNetworkPros(): Promise<DirectoryPro[]> {
  const [merchants, vets] = await Promise.all([
    fetchAllRows((from, to) => supabase.from("merchants_public").select("id,business_name,business_type,business_categories,logo_url,address,phone,website_url,latitude,longitude").order("id").range(from, to)),
    fetchAllRows((from, to) => supabase.from("partner_vets_public").select("id,name,clinic_name,location,website_url").order("id").range(from, to)),
  ]);
  return [
    ...merchants.map((p) => ({ id: p.id ?? "", name: p.business_name ?? "", category: p.business_type ?? "other", categories: p.business_categories ?? [], logo: p.logo_url, address: p.address, phone: p.phone, website: p.website_url, latitude: p.latitude, longitude: p.longitude, network: "pawbucks" as const, href: `/merchant/${p.id}` })),
    ...vets.map((p) => ({ id: p.id ?? "", name: p.clinic_name || p.name || "Veterinary clinic", category: "veterinary", address: p.location, website: p.website_url, network: "pawbucks" as const })),
  ].sort((a, b) => a.name.localeCompare(b.name));
}
/** One screenful of public listings, searched and filtered in the database, with the total that match. */
export async function loadListingPage({ q, category, from }: { q: string; category: string; from: number }): Promise<{ rows: DirectoryPro[]; total: number }> {
  let query = visibleListings();
  const byCategory = listingCategoryFilter(category); if (byCategory) query = query.or(byCategory);
  const bySearch = listingSearchFilter(q); if (bySearch) query = query.or(bySearch);
  const r = await query.order("business_name").order("id").range(from, from + PAGE_SIZE - 1);
  if (r.error) throw r.error;
  return { rows: ((r.data ?? []) as ListingRow[]).map(toPublicPro), total: r.count ?? 0 };
}
/** The whole visible directory, read page by page (used for the export). */
export async function loadDirectoryPros(): Promise<DirectoryPro[]> {
  const [network, external] = await Promise.all([
    loadNetworkPros(),
    fetchAllRows<ListingRow>((from, to) => visibleListings().order("business_name").order("id").range(from, to)),
  ]);
  return [...network, ...external.map(toPublicPro)].sort((a, b) => a.name.localeCompare(b.name));
}
export function PetProDirectory({ bookingPetId, bookingIntent }: { bookingPetId?: string | null; bookingIntent?: string | null } = {}) {
  const { user } = useAuth();
  // Keep "Book for my pet" context when navigating from the directory to a PawBucks merchant profile.
  const withBooking = (href?: string) => {
    if (!href || !bookingPetId) return href;
    const sp = new URLSearchParams({ petId: bookingPetId });
    if (bookingIntent) sp.set("intent", bookingIntent);
    return `${href}?${sp.toString()}`;
  };
  const [q, setQ] = useState(""); const [category, setCategory] = useState("all"); const [network, setNetwork] = useState<"all" | "pawbucks" | "public">("all");
  const [map, setMap] = useState(false); const [claim, setClaim] = useState<DirectoryPro | null>(null); const [selected, setSelected] = useState<DirectoryPro | null>(null);
  // PawBucks network members load in full (a short list); public listings are searched and paged in the database.
  const search = useDebounce(q, 300).trim();
  const networkQuery = useQuery({ queryKey: ["public-pet-pro-directory", "network"], queryFn: loadNetworkPros });
  const listingQuery = useInfiniteQuery({
    queryKey: ["public-pet-pro-directory", "listings", search, category], enabled: network !== "pawbucks", initialPageParam: 0, placeholderData: keepPreviousData,
    queryFn: ({ pageParam }) => loadListingPage({ q: search, category, from: pageParam }),
    getNextPageParam: (last, pages) => { const loaded = pages.reduce((n, p) => n + p.rows.length, 0); return last.rows.length && loaded < last.total ? loaded : undefined; },
  });
  const members = useMemo(() => network === "public" ? [] : filterPros(networkQuery.data ?? [], search, category, "all"), [networkQuery.data, search, category, network]);
  const listings = useMemo(() => network === "pawbucks" ? [] : (listingQuery.data?.pages ?? []).flatMap((p) => p.rows), [listingQuery.data, network]);
  const filtered = useMemo(() => [...members, ...listings], [members, listings]);
  const total = members.length + (network === "pawbucks" ? 0 : listingQuery.data?.pages[0]?.total ?? 0);
  const isLoading = networkQuery.isLoading || (network !== "pawbucks" && listingQuery.isLoading);
  const error = networkQuery.error || (network !== "pawbucks" ? listingQuery.error : null);
  const refetch = () => { networkQuery.refetch(); listingQuery.refetch(); };
  const more = network !== "pawbucks" && listingQuery.hasNextPage ? <div className="flex justify-center pt-2"><Button variant="outline" disabled={listingQuery.isFetchingNextPage} onClick={() => listingQuery.fetchNextPage()}>{listingQuery.isFetchingNextPage ? "Loading…" : "Show more professionals"}</Button></div> : null;
  const card = (p: DirectoryPro) => <article key={p.id} className="border border-border rounded-md p-4 bg-card space-y-3">
    <div className="flex gap-3"><div className="bg-muted text-primary rounded-md h-11 w-11 flex shrink-0 items-center justify-center">{p.logo ? <img src={p.logo} alt="" className="h-11 w-11 object-contain rounded-md" /> : <Store className="h-5 w-5" />}</div><div className="min-w-0"><h3 className="font-semibold break-words">{p.name}</h3><p className="text-sm capitalize text-muted-foreground">{p.category.replace(/_/g, " ")}</p></div></div>
    <Badge variant="outline">{p.network === "pawbucks" ? "PawBucks network" : "Public listing · Unclaimed"}</Badge>
    {p.address && <p className="text-sm text-muted-foreground flex gap-2"><MapPin className="h-4 w-4 shrink-0 mt-0.5" />{p.address}</p>}
    <div className="flex flex-wrap gap-2">{p.phone && <Button size="sm" variant="outline" asChild><a href={`tel:${p.phone.replace(/[^+\d]/g, "")}`}><Phone className="h-3 w-3 mr-1" />Call</a></Button>}{p.address && <Button size="sm" variant="outline" asChild><a href={`https://www.google.com/maps/dir/?api=1&destination=${encodeURIComponent(p.address)}`} target="_blank" rel="noopener noreferrer"><MapPin className="h-3 w-3 mr-1" />Directions</a></Button>}<ProLinks name={p.name} links={p} />{p.href && <Button size="sm" asChild><Link to={withBooking(p.href)!}>View profile<ArrowUpRight className="h-3 w-3 ml-1" /></Link></Button>}</div>
    {p.sourceUrl && <a className="text-xs text-muted-foreground underline" href={p.sourceUrl} target="_blank" rel="noopener noreferrer">{sourceLabel(p.sourceUrl)}</a>}
    {p.network === "public" && <Button className="w-full" variant="ghost" onClick={() => setClaim(p)}><ShieldCheck className="h-4 w-4 mr-2" />Claim this listing</Button>}
  </article>;
  return <section className="max-w-7xl mx-auto px-4 py-6 space-y-5">
    <div className="flex flex-wrap justify-between items-center gap-3"><div><p className="text-sm text-primary font-semibold">LOCAL CARE NETWORK</p><h1 className="text-2xl font-bold">Pet Pro directory</h1></div><div className="flex gap-1"><Button size="icon" variant={!map ? "default" : "outline"} aria-label="List view" onClick={() => setMap(false)}><List className="h-4 w-4" /></Button><Button size="icon" variant={map ? "default" : "outline"} aria-label="Map view" onClick={() => setMap(true)}><Map className="h-4 w-4" /></Button></div></div>
    <div className="relative"><Search className="absolute left-3 top-3 h-4 w-4 text-muted-foreground" /><Input aria-label="Search pet professionals" placeholder="Business name, service, city or ZIP" value={q} onChange={(e) => setQ(e.target.value)} className="pl-9" /></div>
    <div className="flex flex-wrap gap-2">{(["all", "pawbucks", "public"] as const).map((n) => <Button key={n} size="sm" variant={network === n ? "default" : "outline"} onClick={() => setNetwork(n)}>{n === "all" ? "All pet pros" : n === "pawbucks" ? "PawBucks network" : "Public listings"}</Button>)}</div>
    <div className="flex gap-2 overflow-x-auto pb-2">{categories.map((c) => <Button key={c} size="sm" variant={c === category ? "secondary" : "ghost"} className="capitalize shrink-0" onClick={() => setCategory(c)}>{c.replace(/_/g, " ")}</Button>)}</div>
    <p className="text-sm text-muted-foreground">{total.toLocaleString("en-US")} professionals{filtered.length < total ? ` · showing ${filtered.length.toLocaleString("en-US")}` : ""}{map ? ` · ${filtered.filter((p) => p.latitude != null && p.longitude != null).length} mapped` : ""}</p>
    {isLoading ? <p>Loading professionals…</p> : error ? <div role="alert">Unable to load the directory.<Button variant="link" onClick={() => refetch()}>Try again</Button></div> : !filtered.length ? <p className="py-10 text-muted-foreground">No professionals match these filters.</p> : map ? <div className="grid lg:grid-cols-[minmax(0,1fr)_360px] gap-4"><PetProMap pros={filtered} onSelect={setSelected} /><div className="space-y-3 max-h-[640px] overflow-auto">{selected && card(selected)}{filtered.filter((p) => p.id !== selected?.id).map(card)}{more}</div></div> : <><div className="grid md:grid-cols-2 xl:grid-cols-3 gap-4">{filtered.map(card)}</div>{more}</>}
    <ClaimListingDialog listing={claim} onClose={() => setClaim(null)} />
  </section>;
}
