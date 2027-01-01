import { useMemo, useState } from "react";
import { Link, Navigate, useParams, useSearchParams } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { CalendarDays, MapPin, Phone } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { SEO } from "@/components/SEO";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { LinkGrid, LocalPageShell } from "@/components/local/LocalPageShell";
import { MIN_AREA_ENTRIES, areaPath, findArea, fullAreaName, nearbyAreas, neighborhoodsOf, parentOf, placeInArea, publicAddress, serviceCounts, serviceOf, type Area, type ServiceKey } from "@/lib/areas";
import { areaCrumbs, areaJsonLd, areaMeta, areaSummary } from "@/lib/localSeo";
import { POPULAR_BREEDS, breedPath } from "@/lib/breeds";
import { POPULAR_CAT_BREEDS, catBreedPath } from "@/lib/catBreeds";
import { loadAreaPros } from "@/lib/petProListings";
import type { DirectoryPro } from "@/lib/petPros";

const PREVIEW = 6;
const directions = (to: string) => `https://www.google.com/maps/dir/?api=1&destination=${encodeURIComponent(to)}`;
const todayEastern = () => new Intl.DateTimeFormat("en-CA", { timeZone: "America/New_York" }).format(new Date());
const eventDay = (d: string) => new Date(`${d}T12:00:00`).toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric" });

export default function PetCareArea() {
  const { citySlug, areaSlug } = useParams();
  const area = findArea(areaSlug ?? citySlug);
  if (!area) {
    return (
      <LocalPageShell>
        <SEO title="Area not found" description="This area page does not exist." canonical="/pet-care" noIndex />
        <h1 className="font-display text-3xl font-bold">We don't have a page for this area yet</h1>
        <Button asChild className="mt-5"><Link to="/pet-care">See all cities</Link></Button>
      </LocalPageShell>
    );
  }
  const path = areaPath(area);
  if (path !== `/pet-care/${[citySlug, areaSlug].filter(Boolean).join("/")}`) return <Navigate to={path} replace />;
  return <AreaContent key={area.slug} area={area} />;
}

function AreaContent({ area }: { area: Area }) {
  const [params, setParams] = useSearchParams();
  const prosQuery = useQuery({ queryKey: ["area-pros", area.slug], staleTime: 300_000, queryFn: () => loadAreaPros(area) });
  const placesQuery = useQuery({
    queryKey: ["area-places"], staleTime: 300_000,
    queryFn: async () => {
      const { data, error } = await supabase.from("guide_places").select("id,name,area,description,section,tag_label,map_address,leash_rules").eq("is_active", true).order("sort_order").order("id");
      if (error) throw error;
      return data;
    },
  });
  const eventsQuery = useQuery({
    queryKey: ["area-events", area.name], staleTime: 300_000,
    queryFn: async () => {
      const { data, error } = await supabase.from("guide_events").select("id,name,event_date,schedule,address,official_url").eq("is_active", true).eq("area", area.name).gte("event_date", todayEastern()).order("event_date").order("id").limit(4);
      if (error) throw error;
      return data;
    },
  });
  const pros = useMemo(() => prosQuery.data ?? [], [prosQuery.data]);
  const places = useMemo(() => (placesQuery.data ?? []).filter((p) => placeInArea(area, p)), [placesQuery.data, area]);
  const counts = useMemo(() => serviceCounts(pros), [pros]);
  const wanted = params.get("service");
  const service = counts.find((c) => c.key === wanted)?.key ?? null;
  const pick = (key: ServiceKey | null) => setParams((prev) => { const next = new URLSearchParams(prev); if (key) next.set("service", key); else next.delete("service"); return next; }, { replace: true });

  const loaded = prosQuery.isSuccess && placesQuery.isSuccess;
  const meta = useMemo(() => areaMeta(area, prosQuery.isSuccess ? pros : undefined), [area, pros, prosQuery.isSuccess]);
  const crumbs = useMemo(() => areaCrumbs(area), [area]);
  const jsonLd = useMemo(() => (pros.length ? areaJsonLd(area, pros) : undefined), [area, pros]);
  const hoods = neighborhoodsOf(area);
  const parent = parentOf(area);

  return (
    <LocalPageShell crumbs={crumbs}>
      <SEO {...meta} breadcrumbs={crumbs} jsonLd={jsonLd} noIndex={loaded && pros.length + places.length < MIN_AREA_ENTRIES} />
      <h1 className="font-display text-3xl font-bold sm:text-5xl">Pet care in {fullAreaName(area)}</h1>
      <p className="mt-3 max-w-2xl text-muted-foreground">{areaSummary(area, pros, places)}</p>

      {counts.length > 1 && (
        <div className="mt-6 flex flex-wrap gap-2" role="group" aria-label="Filter by service">
          <Button variant={service ? "outline" : "default"} aria-pressed={!service} onClick={() => pick(null)}>All</Button>
          {counts.map((c) => <Button key={c.key} variant={service === c.key ? "default" : "outline"} aria-pressed={service === c.key} onClick={() => pick(c.key)}>{c.label} ({c.count})</Button>)}
        </div>
      )}

      {prosQuery.isLoading && <p role="status" className="mt-8 text-muted-foreground">Loading local pet pros…</p>}
      {prosQuery.isError && <div role="alert" className="mt-8">We couldn't load local pet pros. <Button variant="link" className="px-1" onClick={() => prosQuery.refetch()}>Try again</Button></div>}
      {prosQuery.isSuccess && wanted && !service && <p className="mt-6 text-sm text-muted-foreground">No match for that service here yet, so all pet pros are shown.</p>}

      {counts.filter((c) => !service || c.key === service).map((c) => (
        <ServiceSection key={c.key} title={`${c.label} in ${area.name}`} pros={pros.filter((p) => serviceOf(p.category) === c.key)} showAll={!!service} />
      ))}

      {pros.length > 0 && (
        <p className="mt-6 text-sm text-muted-foreground">
          Details for businesses without a PawBucks badge come from public sources and may be out of date, so call before you go. Own one of them? Open its profile to claim it for free.
          {(area.zips || parent) && " Neighborhoods are grouped by name and ZIP code, so edges may differ from local maps."}
        </p>
      )}

      {places.length > 0 && (
        <section className="mt-12">
          <h2 className="font-display text-2xl font-bold">Dog-friendly places in {area.name}</h2>
          <ul className="mt-3 divide-y divide-border border-y border-border">
            {places.map((p) => (
              <li key={p.id} className="flex flex-col gap-2 py-4 sm:flex-row sm:items-start sm:justify-between sm:gap-6">
                <div className="min-w-0"><h3 className="font-semibold">{p.name}</h3><p className="mt-1 text-sm text-muted-foreground">{p.description}</p>{p.leash_rules && <p className="mt-1 text-sm">{p.leash_rules}</p>}</div>
                <Button variant="outline" size="sm" className="self-start" asChild><a href={directions(p.map_address ?? `${p.name} ${area.name} CA`)} target="_blank" rel="noopener noreferrer" aria-label={`Directions to ${p.name}`}><MapPin className="mr-1 h-4 w-4" />Directions</a></Button>
              </li>
            ))}
          </ul>
          <Link to="/discover?tab=places" className="mt-3 inline-block text-sm text-primary underline underline-offset-4">See every dog-friendly place</Link>
        </section>
      )}

      {!!eventsQuery.data?.length && (
        <section className="mt-12">
          <h2 className="font-display text-2xl font-bold">Coming up in {area.name}</h2>
          <ul className="mt-3 divide-y divide-border border-y border-border">
            {eventsQuery.data.map((e) => (
              <li key={e.id} className="flex gap-3 py-4"><CalendarDays className="mt-0.5 h-5 w-5 shrink-0 text-primary" aria-hidden="true" /><div className="min-w-0"><h3 className="font-semibold">{e.official_url ? <a href={e.official_url} target="_blank" rel="noopener noreferrer" className="hover:text-primary hover:underline">{e.name}</a> : e.name}</h3><p className="text-sm text-muted-foreground">{[e.event_date && eventDay(e.event_date), e.schedule, e.address].filter(Boolean).join(" · ")}</p></div></li>
            ))}
          </ul>
        </section>
      )}

      {hoods.length > 0 && <section className="mt-12"><h2 className="mb-2 font-display text-2xl font-bold">{area.name} neighborhoods</h2><LinkGrid items={hoods.map((h) => ({ to: areaPath(h), label: h.name }))} /></section>}
      <section className="mt-12"><h2 className="mb-2 font-display text-2xl font-bold">Pet care nearby</h2><LinkGrid items={nearbyAreas(area).map((n) => ({ to: areaPath(n), label: n.name, note: parentOf(n)?.name }))} /></section>
      <section className="mt-12"><h2 className="mb-2 font-display text-2xl font-bold">Dog care guides</h2><LinkGrid items={POPULAR_BREEDS.map((b) => ({ to: breedPath(b), label: b.name }))} /><Link to="/breeds" className="mt-3 inline-block text-sm text-primary underline underline-offset-4">All dog breeds</Link></section>
      <section className="mt-12"><h2 className="mb-2 font-display text-2xl font-bold">Cat care guides</h2><LinkGrid items={POPULAR_CAT_BREEDS.map((b) => ({ to: catBreedPath(b), label: b.name }))} /><Link to="/cat-breeds" className="mt-3 inline-block text-sm text-primary underline underline-offset-4">All cat breeds</Link></section>
    </LocalPageShell>
  );
}

function ServiceSection({ title, pros, showAll }: { title: string; pros: DirectoryPro[]; showAll: boolean }) {
  const [open, setOpen] = useState(false);
  const visible = showAll || open ? pros : pros.slice(0, PREVIEW);
  return (
    <section className="mt-10">
      <h2 className="font-display text-2xl font-bold">{title}</h2>
      <ul className="mt-3 divide-y divide-border border-y border-border">
        {visible.map((p) => {
          const address = publicAddress(p);
          return (
            <li key={`${p.network}-${p.id}`} className="flex flex-col gap-3 py-4 sm:flex-row sm:items-center sm:justify-between sm:gap-6">
              <div className="min-w-0">
                <h3 className="break-words font-semibold">{p.href ? <Link to={p.href} className="hover:text-primary hover:underline">{p.name}</Link> : p.name}{p.network === "pawbucks" && <Badge className="ml-2 align-middle font-sans">PawBucks member</Badge>}</h3>
                <p className="mt-1 text-sm text-muted-foreground"><span className="capitalize">{p.category.replace(/_/g, " ")}</span>{address && ` · ${address}`}</p>
              </div>
              <div className="flex shrink-0 gap-2">
                {p.phone && <Button variant="outline" size="sm" className="min-h-[44px]" asChild><a href={`tel:${p.phone.replace(/[^+\d]/g, "")}`} aria-label={`Call ${p.name}`}><Phone className="mr-1 h-4 w-4" />Call</a></Button>}
                {p.href && <Button size="sm" className="min-h-[44px]" asChild><Link to={p.href} aria-label={`View ${p.name}`}>View profile</Link></Button>}
              </div>
            </li>
          );
        })}
      </ul>
      {visible.length < pros.length && <Button variant="outline" className="mt-4" onClick={() => setOpen(true)}>Show all {pros.length}</Button>}
    </section>
  );
}
