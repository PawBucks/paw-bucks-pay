import { useState } from "react";
import { keepPreviousData, useQuery, useQueryClient } from "@tanstack/react-query";
import { useSearchParams } from "react-router-dom";
import Papa from "papaparse";
import { FunctionsHttpError } from "@supabase/supabase-js";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Checkbox } from "@/components/ui/checkbox";
import { Textarea } from "@/components/ui/textarea";
import { Search, Upload, Download, Eye, EyeOff, Check, X, Sparkles, ChevronLeft, ChevronRight } from "lucide-react";
import { toast } from "sonner";
import { ImportRow, isGoogleCandidate, listingSearchFilter, mergeDetails, normalizeImportRow, sourceKey, toCsv } from "@/lib/petPros";
import { useDebounce } from "@/hooks/useDebounce";
const CATEGORIES = ["grooming", "veterinary", "training", "boarding", "daycare", "walking", "pet store", "mobile grooming", "pet sitting"];
const MAX_SEARCHES = 12; const LOOKUP_BATCH = 10; const LISTING_PAGE = 50; const DUPLICATE_CHECK_BATCH = 500;
const STATUSES = ["all", "public", "hidden", "claimed"] as const; type ListingStatus = typeof STATUSES[number];
const fnError = async (e: unknown) => e instanceof FunctionsHttpError ? await e.context.text() : e instanceof Error ? e.message : "Request failed";
const hasDetails = (r: { instagram_url?: string | null; facebook_url?: string | null; tiktok_url?: string | null; booking_url?: string | null }) => !!(r.instagram_url || r.facebook_url || r.tiktok_url || r.booking_url);
import { WebsiteReadingStatus } from "./WebsiteReadingStatus";
import { loadDirectoryPros } from "./PetProDirectory";
export function AdminPetPros() {
  const qc = useQueryClient();
  const [areas, setAreas] = useState("Los Angeles"); const [cats, setCats] = useState<string[]>(["grooming"]); const [busy, setBusy] = useState(false); const [checked, setChecked] = useState<string[]>([]);
  const [source, setSource] = useState<"web" | "google_maps">("web");
  const areaList = [...new Set(areas.split(/[\n;]/).map((a) => a.trim()).filter((a) => a.length >= 2))]; const searchCount = areaList.length * cats.length;
  const [rows, setRows] = useState<ImportRow[]>([]); const [confirmed, setConfirmed] = useState(false); const [invalid, setInvalid] = useState(0);
  const [columns, setColumns] = useState<string[]>([]); const [raw, setRaw] = useState<Record<string, string>[]>([]); const [mapping, setMapping] = useState<Record<string, string>>({});
  // The published list is searched, filtered and paged in the database; search, status and page live in the URL.
  const [params, setParams] = useSearchParams();
  const listingSearch = params.get("listing") ?? ""; const status: ListingStatus = STATUSES.find((x) => x === params.get("status")) ?? "all"; const page = Math.max(1, Math.floor(Number(params.get("page")) || 1));
  const setParam = (changes: Record<string, string | null>) => setParams((prev) => { const next = new URLSearchParams(prev); for (const [k, v] of Object.entries(changes)) { if (v) next.set(k, v); else next.delete(k); } return next; }, { replace: true });
  const listingQuery = useDebounce(listingSearch, 300).trim();
  const { data: listingPage, error: listingError, isLoading: listingsLoading } = useQuery({ queryKey: ["admin-pet-pros", "page", listingQuery, status, page], placeholderData: keepPreviousData, queryFn: async () => {
    let query = supabase.from("public_pet_pros").select("*", { count: "exact" });
    const bySearch = listingSearchFilter(listingQuery); if (bySearch) query = query.or(bySearch);
    if (status === "claimed") query = query.or("linked_merchant_id.not.is.null,linked_vet_id.not.is.null");
    else if (status !== "all") query = query.eq("is_hidden", status === "hidden").is("linked_merchant_id", null).is("linked_vet_id", null);
    const r = await query.order("created_at", { ascending: false }).order("id").range((page - 1) * LISTING_PAGE, page * LISTING_PAGE - 1); if (r.error) throw r.error; return { rows: r.data ?? [], total: r.count ?? 0 };
  } });
  const listings = listingPage?.rows ?? []; const listingTotal = listingPage?.total ?? 0; const pageCount = Math.max(1, Math.ceil(listingTotal / LISTING_PAGE));
  // Published listings that have a website but have never had their details looked up.
  const uncheckedListings = (columns: string, options?: { count: "exact"; head: boolean }) => supabase.from("public_pet_pros").select(columns, options).not("website_url", "is", null).is("details_checked_at", null).is("linked_merchant_id", null).is("linked_vet_id", null);
  const { data: toCheckCount = 0 } = useQuery({ queryKey: ["admin-pet-pros", "to-check"], queryFn: async () => { const r = await uncheckedListings("id", { count: "exact", head: true }); if (r.error) throw r.error; return r.count ?? 0; } });
  const { data: claims = [], error: claimError } = useQuery({ queryKey: ["admin-pet-pro-claims"], queryFn: async () => { const r = await supabase.from("pet_pro_claims").select("*, public_pet_pros(business_name)").eq("status", "pending").order("created_at", { ascending: true }); if (r.error) throw r.error; return r.data; } });
  const refresh = () => { qc.invalidateQueries({ queryKey: ["admin-pet-pros"] }); qc.invalidateQueries({ queryKey: ["public-pet-pro-directory"] }); qc.invalidateQueries({ queryKey: ["admin-pet-pro-claims"] }); };
  const research = async () => {
    if (!searchCount || searchCount > MAX_SEARCHES) { toast.error(searchCount ? `That is ${searchCount} searches. Run at most ${MAX_SEARCHES} at a time.` : "Enter an area and choose a category."); return; }
    setBusy(true);
    try {
      const r = await supabase.functions.invoke(source === "google_maps" ? "admin-pet-pro-google-research" : "admin-pet-pro-research", { body: { locations: areaList, categories: cats, limit: 10 } }); if (r.error) throw new Error(await fnError(r.error));
      const normalized = (r.data.results ?? []).map(normalizeImportRow).filter((x: ImportRow | null): x is ImportRow => x !== null);
      setRows(normalized); setConfirmed(false); setChecked([]);
      const failed = (r.data.failures ?? []).length;
      toast.success(`${normalized.length} candidates ready for review${r.data.cached ? " (saved results, no new searches)" : ""}${failed ? `; ${failed} of ${r.data.searches} searches failed` : ""}`);
    } catch (e) { toast.error(e instanceof Error ? e.message : "Search failed"); } finally { setBusy(false); }
  };
  // Candidates still waiting for a website lookup: they have a website and have not been looked up in this review.
  const pendingLookup = rows.filter((r) => r.website_url && !checked.includes(r.website_url));
  const lookupDetails = async (urls: string[]) => { const r = await supabase.functions.invoke("admin-pet-pro-enrich", { body: { urls } }); if (r.error) throw new Error(await fnError(r.error)); return (r.data.results ?? []) as (Record<string, unknown> & { url: string; error?: string })[]; };
  const enrichCandidates = async () => {
    const batch = pendingLookup.slice(0, LOOKUP_BATCH).map((r) => r.website_url!); if (!batch.length) return;
    setBusy(true);
    try {
      const found = await lookupDetails(batch); const ok = found.filter((f) => !f.error);
      setRows((cur) => cur.map((r) => { const f = ok.find((x) => x.url === r.website_url); return f ? mergeDetails(r, f) : r; })); setChecked((c) => [...c, ...batch]); setConfirmed(false);
      toast.success(`Looked up ${ok.length} of ${batch.length} websites. ${Math.max(pendingLookup.length - batch.length, 0)} left.`);
    } catch (e) { toast.error(e instanceof Error ? e.message : "Website lookup failed"); } finally { setBusy(false); }
  };
  const upload = (file?: File) => { if (!file) return; if (file.size > 10 * 1024 * 1024) { toast.error("Choose a CSV smaller than 10 MB."); return; } Papa.parse<Record<string, string>>(file, { header: true, skipEmptyLines: true, complete: (r) => { if (r.errors.length || r.data.length > 5000) { toast.error("CSV must be valid and contain no more than 5,000 rows."); return; } const fields = r.meta.fields ?? []; setColumns(fields); setRaw(r.data); const aliases: Record<string, string[]> = { business_name: ["business_name", "business name", "name", "company"], category: ["category", "business_type"], address: ["address", "street address"], phone: ["phone", "telephone"], email: ["email"], website_url: ["website_url", "website"], source_url: ["source_url", "source", "source url"], latitude: ["latitude", "lat"], longitude: ["longitude", "lng"], instagram_url: ["instagram_url", "instagram"], facebook_url: ["facebook_url", "facebook"], tiktok_url: ["tiktok_url", "tiktok"], booking_url: ["booking_url", "booking", "booking link"] }; setMapping(Object.fromEntries(Object.entries(aliases).map(([key, list]) => [key, fields.find((f) => list.includes(f.toLowerCase().trim())) ?? ""]))); setRows([]); } }); };
  const preview = () => { const normalized = raw.map((r) => normalizeImportRow(Object.fromEntries(Object.entries(mapping).map(([k, col]) => [k, r[col]])))); setInvalid(normalized.filter((r) => !r).length); setRows(normalized.filter((r): r is ImportRow => !!r)); setConfirmed(false); };
  const publish = async () => { if (!confirmed || !rows.length) return; const validated = rows.map((r) => normalizeImportRow(r as unknown as Record<string, unknown>)); if (validated.some((r) => !r)) { toast.error("Check all names and source URLs."); return; } setBusy(true); let added = 0; try { const candidates = validated.filter((r): r is ImportRow => r !== null);
      // Duplicates are checked in the database against every listing, business and clinic, a batch at a time.
      const listed = new Set<number>();
      for (let i = 0; i < candidates.length; i += DUPLICATE_CHECK_BATCH) { const { data, error } = await supabase.rpc("find_listed_pet_pros", { p_rows: candidates.slice(i, i + DUPLICATE_CHECK_BATCH).map((r) => ({ business_name: r.business_name, address: r.address ?? "", source_key: sourceKey(r), google_place_id: r.google_place_id ?? "" })) }); if (error) throw new Error(error.message); for (const idx of data ?? []) listed.add(i + idx); }
      // Listings with an address but no map pin are placed on the map first; a failed lookup never blocks publishing.
      const fresh = candidates.filter((_, i) => !listed.has(i));
      const pins = new Map<string, { latitude: number; longitude: number }>(); const toPin = [...new Set(fresh.filter((r) => !!r.address && r.latitude == null).map((r) => r.address!))];
      for (let i = 0; i < toPin.length; i += 50) { const g = await supabase.functions.invoke("admin-pet-pro-enrich", { body: { addresses: toPin.slice(i, i + 50) } }); if (g.error) break; for (const x of (g.data?.geocoded ?? []) as { address: string; latitude: number; longitude: number }[]) pins.set(x.address, x); }
      // The same business twice in one upload is published once.
      const seen = new Set<string>(); const places = new Set<string>(); const names = new Set<string>();
      const inserts = fresh.filter((r) => { const k = sourceKey(r); const n = `${r.business_name.toLowerCase().trim()}|${(r.address ?? "").toLowerCase().trim()}`; if (seen.has(k) || names.has(n) || (r.google_place_id && places.has(r.google_place_id))) return false; seen.add(k); names.add(n); if (r.google_place_id) places.add(r.google_place_id); return true; }).map((r) => ({ ...r, ...(r.address && r.latitude == null && pins.get(r.address) ? pins.get(r.address) : {}), source_key: sourceKey(r), reuse_confirmed: true }));
      for (let i = 0; i < inserts.length; i += 100) { const { data, error } = await supabase.from("public_pet_pros").upsert(inserts.slice(i, i + 100), { onConflict: "source_key", ignoreDuplicates: true }).select("id"); if (error) throw new Error(error.message); added += data?.length ?? 0; } toast.success(`${added} listings imported; duplicates skipped.`); setRows([]); setRaw([]); refresh(); } catch (e) { toast.error(`Imported ${added} before error: ${e instanceof Error ? e.message : "Import failed"}`); refresh(); } finally { setBusy(false); } };
  const exportAll = async () => { setBusy(true); try { const pros = await loadDirectoryPros(); const csv = toCsv(pros.map((p) => ({ business_name: p.name, category: p.category, address: p.address, phone: p.phone, website_url: p.website, source_url: p.sourceUrl, instagram_url: p.instagram, facebook_url: p.facebook, tiktok_url: p.tiktok, booking_url: p.booking, network: p.network }))); const a = document.createElement("a"); a.href = URL.createObjectURL(new Blob([csv], { type: "text/csv;charset=utf-8" })); a.download = "pawbucks-public-pet-pros.csv"; a.click(); URL.revokeObjectURL(a.href); } catch (e) { toast.error(e instanceof Error ? e.message : "Export failed"); } finally { setBusy(false); } };
  const enrichListings = async () => {
    if (!toCheckCount) return;
    setBusy(true); let updated = 0;
    let size = 0;
    try {
      const next = await uncheckedListings("*").order("created_at", { ascending: false }).order("id").limit(LOOKUP_BATCH); if (next.error) throw new Error(next.error.message);
      const batch = (next.data ?? []) as unknown as typeof listings; size = batch.length;
      const found = await lookupDetails(batch.map((p) => p.website_url!));
      for (const p of batch) {
        const f = found.find((x) => x.url === p.website_url); if (!f || f.error) continue;
        const merged = mergeDetails(p, f); const now = new Date().toISOString();
        const { error } = await supabase.from("public_pet_pros").update({ address: merged.address, phone: merged.phone, email: merged.email, latitude: merged.latitude, longitude: merged.longitude, instagram_url: merged.instagram_url, facebook_url: merged.facebook_url, tiktok_url: merged.tiktok_url, booking_url: merged.booking_url, details_checked_at: now, updated_at: now }).eq("id", p.id);
        if (error) throw error; updated++;
      }
      toast.success(`Checked ${updated} of ${size} listings. ${Math.max(toCheckCount - updated, 0)} left.`);
    } catch (e) { toast.error(`Checked ${updated} before error: ${e instanceof Error ? e.message : "Website lookup failed"}`); } finally { setBusy(false); refresh(); }
  };
  // Approving sets up the claimant's business account in one step (or connects the one they already have).
  const review = async (id: string, approve: boolean) => {
    setBusy(true);
    const { data, error } = approve ? await supabase.rpc("approve_pet_pro_claim", { _claim_id: id }) : await supabase.rpc("review_pet_pro_claim", { _claim_id: id, _approve: false });
    setBusy(false);
    if (error) { toast.error(error.message); return; }
    toast.success(!approve ? "Claim rejected." : (data as { created?: boolean } | null)?.created ? "Claim approved. A business account was created for the claimant." : "Claim approved and connected to the claimant's existing business account.");
    refresh();
  };
  // Pending requests sit at the top of the page; with none, the empty section stays at the bottom.
  const claimsSection = <section aria-label="Ownership requests" className={claims.length ? "space-y-4 rounded-lg border border-primary/40 bg-primary/5 p-4" : "space-y-4"}><h3 className="font-semibold">Ownership requests · {claims.length}</h3>{claims.length > 0 && <p className="text-sm text-muted-foreground">Approving releases the listing to its owner: it leaves Public Listings and becomes their PawBucks Network profile.</p>}{claimError && <p role="alert">Unable to load ownership requests.</p>}{claims.map((c) => <div key={c.id} className="border border-border bg-background rounded-md p-4 space-y-2"><p className="font-semibold">{c.public_pet_pros?.business_name}</p><p>{c.contact_name} · {c.contact_email}</p><p className="text-xs text-muted-foreground">Submitted {new Date(c.created_at).toLocaleString("en-US", { timeZone: "America/New_York", dateStyle: "medium", timeStyle: "short", })} ET</p><p className="text-sm break-words">{c.evidence}</p><p className="text-xs text-muted-foreground">Claimant account: {c.user_id}</p><p className="text-sm text-muted-foreground">Approving gives this person a business account for the listing, filled in from its details. If they already have one, it is connected instead.</p><div className="flex flex-wrap gap-2"><Button disabled={busy} onClick={() => review(c.id, true)}><Check className="h-4 w-4 mr-2" />Approve & set up business account</Button><Button variant="ghost" disabled={busy} onClick={() => review(c.id, false)}>Reject request</Button></div></div>)}</section>;
  return <div className="space-y-8 max-w-7xl">
    <div className="flex flex-wrap items-center justify-between gap-3"><h2 className="text-2xl font-bold">Public Pet Pros</h2><Button variant="outline" disabled={busy} onClick={exportAll}><Download className="h-4 w-4 mr-2" />Export visible directory</Button></div>
    {claims.length > 0 && claimsSection}
    <section className="border-b border-border pb-6 space-y-3">
      <h3 className="font-semibold">Find public businesses</h3>
      <div role="group" aria-label="Listing source" className="flex gap-2">{(["web", "google_maps"] as const).map((value) => <Button key={value} type="button" size="sm" variant={source === value ? "default" : "outline"} aria-pressed={source === value} onClick={() => { setSource(value); setRows([]); setConfirmed(false); setChecked([]); }}>{value === "web" ? "Web search" : "Google Maps"}</Button>)}</div>
      <label className="block text-sm max-w-md">Areas to search, one per line (city, neighborhood or ZIP)<Textarea aria-label="Areas to search" rows={3} value={areas} onChange={(e) => setAreas(e.target.value)} placeholder={"Santa Monica, CA\nWest Hollywood, CA\n90026"} /></label>
      <div role="group" aria-label="Business categories" className="flex flex-wrap gap-2">{CATEGORIES.map((c) => <Button key={c} type="button" size="sm" className="capitalize" aria-pressed={cats.includes(c)} variant={cats.includes(c) ? "default" : "outline"} onClick={() => setCats(cats.includes(c) ? cats.filter((x) => x !== c) : [...cats, c])}>{c}</Button>)}</div>
      <div className="flex flex-wrap items-center gap-3"><Button disabled={busy || !searchCount || searchCount > MAX_SEARCHES} onClick={research}><Search className="h-4 w-4 mr-2" />{busy ? "Working…" : `Find candidates (${searchCount} ${searchCount === 1 ? "search" : "searches"})`}</Button>{searchCount > MAX_SEARCHES && <p role="alert" className="text-sm text-destructive">Run at most {MAX_SEARCHES} searches at a time: fewer areas or categories.</p>}</div>
      {source === "web" ? <p className="text-sm text-muted-foreground">Each area and category pair is one search and uses Firecrawl credits; repeats within 7 days are free. Directory and review sites are left out so each candidate is a business&apos;s own website. Results are candidates, not verified facts; confirm each business and its source before publishing.</p> : <p className="text-sm text-muted-foreground">Each area and category pair is one metered Google Places request. Results are not cached. Review each candidate, then publish; looking up a business&apos;s website first adds its email, social and booking links.</p>}
    </section>
    <section className="space-y-3"><h3 className="font-semibold">Import a public business list</h3><label className="flex items-center gap-2"><Upload className="h-4 w-4" /><Input type="file" accept=".csv" aria-label="Upload public business CSV" onChange={(e) => upload(e.target.files?.[0])} /></label>{raw.length > 0 && <><div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-3">{Object.keys(mapping).map((k) => <label key={k} className="text-sm capitalize">{k.replace(/_/g, " ")}<select className="block w-full border border-input rounded-md bg-background p-2" value={mapping[k]} onChange={(e) => setMapping({ ...mapping, [k]: e.target.value })}><option value="">Not mapped</option>{columns.map((c) => <option key={c}>{c}</option>)}</select></label>)}</div><Button variant="outline" onClick={preview}>Review {raw.length} rows</Button></>}</section>
    {rows.length > 0 && <section className="space-y-3"><h3 className="font-semibold">Review {rows.length} candidates</h3>{rows.some(isGoogleCandidate) && <div className="flex flex-wrap items-center gap-3 rounded-md border border-border p-3"><img src="https://maps.gstatic.com/mapfiles/api-3/images/powered-by-google-on-white3_hdpi.png" alt="Powered by Google" className="h-5 w-auto" /><p className="text-sm text-muted-foreground">Found on Google Maps. Check each business, then publish; each listing keeps a link back to its Google Maps page.</p></div>}{invalid > 0 && <p role="alert" className="text-destructive">{invalid} rows excluded: missing name or valid source URL.</p>}<div className="flex flex-wrap items-center gap-3"><Button variant="outline" disabled={busy || !pendingLookup.length} onClick={enrichCandidates}><Sparkles className="h-4 w-4 mr-2" />{pendingLookup.length ? `Look up details for ${Math.min(pendingLookup.length, LOOKUP_BATCH)} ${pendingLookup.length === 1 ? "website" : "websites"}` : "All websites looked up"}</Button><p className="text-sm text-muted-foreground">Reads each business&apos;s own website for its name, address, phone, booking page and social links. Only empty fields are filled, {LOOKUP_BATCH} websites at a time.</p></div><div className="max-h-96 overflow-auto space-y-3">{rows.map((r, i) => <div key={i} className="border border-border rounded-md p-3"><div className="flex gap-2"><Input aria-label={`Business name ${i + 1}`} value={r.business_name} onChange={(e) => setRows(rows.map((x, j) => j === i ? { ...x, business_name: e.target.value } : x))} /><Button variant="ghost" size="icon" aria-label={`Remove candidate ${i + 1}`} onClick={() => setRows(rows.filter((_, j) => j !== i))}><X className="h-4 w-4" /></Button></div><div className="grid sm:grid-cols-2 gap-2 mt-2">{(["address", "phone", "email", "website_url", "category", "source_url", "booking_url", "instagram_url", "tiktok_url", "facebook_url"] as const).map((key) => <Input key={key} aria-label={`${key} ${i + 1}`} placeholder={key.replace(/_/g, " ")} value={r[key] ?? ""} onChange={(e) => setRows(rows.map((x, j) => j === i ? { ...x, [key]: e.target.value } : x))} />)}</div><a className="text-xs underline" href={r.source_url} target="_blank" rel="noopener noreferrer">Check source</a></div>)}</div><label className="flex items-start gap-2 text-sm"><Checkbox checked={confirmed} onCheckedChange={(v) => setConfirmed(v === true)} />I verified these businesses and have permission to store, publish and export their public business information.</label><Button disabled={!confirmed || busy || rows.some((r) => !normalizeImportRow(r as unknown as Record<string, unknown>))} onClick={publish}>Publish reviewed listings</Button></section>}
    <WebsiteReadingStatus />
    <section aria-label="Listing visibility" className="space-y-3"><h3 className="font-semibold">Listing visibility · {listingTotal.toLocaleString("en-US")}</h3>
      <div className="flex flex-wrap items-center gap-2"><div className="relative w-full sm:w-72"><Search className="absolute left-3 top-3 h-4 w-4 text-muted-foreground" /><Input aria-label="Search listings" placeholder="Name, address or category" className="pl-9" value={listingSearch} onChange={(e) => setParam({ listing: e.target.value || null, page: null })} /></div><div role="group" aria-label="Listing status" className="flex flex-wrap gap-2">{STATUSES.map((x) => <Button key={x} type="button" size="sm" className="capitalize" aria-pressed={status === x} variant={status === x ? "default" : "outline"} onClick={() => setParam({ status: x === "all" ? null : x, page: null })}>{x}</Button>)}</div></div>
      {listingError && <p role="alert">Unable to load listings.</p>}{toCheckCount > 0 && <div className="flex flex-wrap items-center gap-3"><Button variant="outline" size="sm" disabled={busy} onClick={enrichListings}><Sparkles className="h-4 w-4 mr-2" />Look up details for {Math.min(toCheckCount, LOOKUP_BATCH)} listings</Button><p className="text-sm text-muted-foreground">{toCheckCount.toLocaleString("en-US")} published listings have a website that has not been checked for contact and social links.</p></div>}
      {listingsLoading ? <p className="text-sm text-muted-foreground">Loading listings…</p> : !listingError && !listings.length && <p className="text-sm text-muted-foreground">No listings match.</p>}
      {listings.map((p) => <div key={p.id} className="flex items-center justify-between gap-3 border-b border-border py-3"><div className="min-w-0"><p className="font-medium break-words">{p.business_name}</p><p className="text-xs text-muted-foreground">{p.category} · {p.linked_merchant_id || p.linked_vet_id ? "Claimed" : p.is_hidden ? "Hidden" : "Public"}{hasDetails(p) ? " · Social or booking links" : ""}{p.latitude == null ? " · Not on map" : ""}</p></div><Button variant="outline" size="sm" disabled={busy} onClick={async () => { const { error } = await supabase.from("public_pet_pros").update({ is_hidden: !p.is_hidden, updated_at: new Date().toISOString() }).eq("id", p.id); if (error) toast.error(error.message); else refresh(); }}>{p.is_hidden ? <Eye className="h-4 w-4 mr-2" /> : <EyeOff className="h-4 w-4 mr-2" />}{p.is_hidden ? "Restore" : "Hide"}</Button></div>)}
      {listingTotal > LISTING_PAGE && <div className="flex flex-wrap items-center justify-between gap-3 pt-2"><p className="text-sm text-muted-foreground">Showing {((page - 1) * LISTING_PAGE + 1).toLocaleString("en-US")}–{Math.min(page * LISTING_PAGE, listingTotal).toLocaleString("en-US")} of {listingTotal.toLocaleString("en-US")} · Page {Math.min(page, pageCount)} of {pageCount}</p><div className="flex gap-2"><Button variant="outline" size="sm" disabled={page <= 1} onClick={() => setParam({ page: page - 1 > 1 ? String(page - 1) : null })}><ChevronLeft className="h-4 w-4 mr-1" />Previous</Button><Button variant="outline" size="sm" disabled={page >= pageCount} onClick={() => setParam({ page: String(page + 1) })}>Next<ChevronRight className="h-4 w-4 ml-1" /></Button></div></div>}
    </section>
    {!claims.length && claimsSection}
  </div>;
}
