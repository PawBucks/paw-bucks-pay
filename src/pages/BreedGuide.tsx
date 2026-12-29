import { useMemo } from "react";
import { Link, useParams } from "react-router-dom";
import { ArrowRight } from "lucide-react";
import { SEO } from "@/components/SEO";
import { Button } from "@/components/ui/button";
import { LinkGrid, LocalPageShell } from "@/components/local/LocalPageShell";
import { AREAS, areaPath } from "@/lib/areas";
import { breedGuide, breedPath, findBreed, formatMinutes, similarBreeds, type Breed } from "@/lib/breeds";
import { breedCrumbs, breedMeta } from "@/lib/localSeo";

// The cities with the most listed groomers and other pet pros.
const TOP_CITIES = ["los-angeles", "san-diego", "long-beach", "santa-monica", "pasadena", "burbank", "anaheim", "costa-mesa", "santa-barbara", "ventura", "riverside", "west-hollywood"];
const SERVICE_LINK = { grooming: ["Groomer", "Find a groomer"], walking: ["Dog Walker", "Find a dog walker"], training: ["Training", "Find a trainer"] } as const;

export default function BreedGuide() {
  const breed = findBreed(useParams().breedSlug);
  if (!breed) {
    return (
      <LocalPageShell>
        <SEO title="Breed guide not found" description="This breed guide does not exist." canonical="/breeds" noIndex />
        <h1 className="font-display text-3xl font-bold">We don't have a guide for this breed yet</h1>
        <Button asChild className="mt-5"><Link to="/breeds">See all breeds</Link></Button>
      </LocalPageShell>
    );
  }
  return <Guide breed={breed} />;
}

function Guide({ breed }: { breed: Breed }) {
  const guide = useMemo(() => breedGuide(breed), [breed]);
  const crumbs = useMemo(() => breedCrumbs(breed), [breed]);
  const cities = TOP_CITIES.map((s) => AREAS.find((a) => a.slug === s)!);
  return (
    <LocalPageShell crumbs={crumbs}>
      <SEO {...breedMeta(breed)} breadcrumbs={crumbs} />
      <h1 className="font-display text-3xl font-bold sm:text-5xl">{breed.name} grooming and care</h1>

      <div className="mt-6 grid grid-cols-2 gap-4 rounded-md bg-primary/10 p-5">
        <div><p className="text-sm text-muted-foreground">Full groom, about</p><p className="font-display text-3xl font-bold">${guide.rec.priceUsd}</p></div>
        <div><p className="text-sm text-muted-foreground">Time to plan</p><p className="font-display text-3xl font-bold">{formatMinutes(guide.rec.durationMinutes)}</p></div>
        <p className="col-span-2 text-xs text-muted-foreground">PawBucks planning estimate, not a quote.</p>
      </div>

      <dl className="mt-6 grid grid-cols-2 gap-x-6 sm:grid-cols-3">
        {guide.glance.map(([label, value]) => <div key={label} className="border-b border-border py-3"><dt className="text-sm text-muted-foreground">{label}</dt><dd className="font-semibold">{value}</dd></div>)}
      </dl>
      {breed.facts && <p className="mt-2 text-xs text-muted-foreground">Breed figures and trait ratings: <a className="underline" href={`https://www.akc.org/dog-breeds/${breed.facts.akc}/`} target="_blank" rel="noopener noreferrer">American Kennel Club</a>. Individual dogs vary.</p>}

      {guide.sections.map((s) => (
        <section key={s.title} className="mt-10">
          <h2 className="font-display text-2xl font-bold">{s.title}</h2>
          {s.paragraphs.map((p) => <p key={p} className="mt-3 max-w-2xl leading-relaxed">{p}</p>)}
          {s.sources.length > 0 && <p className="mt-2 text-xs text-muted-foreground">Source: {s.sources.map((x, i) => <span key={x.url}>{i > 0 && ", "}<a className="underline" href={x.url} target="_blank" rel="noopener noreferrer">{x.label}</a></span>)}</p>}
          {s.service && <Button asChild variant="outline" className="mt-4"><Link to={`/discover?q=${encodeURIComponent(SERVICE_LINK[s.service][0])}`}>{SERVICE_LINK[s.service][1]}<ArrowRight className="ml-2 h-4 w-4" /></Link></Button>}
        </section>
      ))}

      <section className="mt-10">
        <h2 className="font-display text-2xl font-bold">Questions to ask a groomer</h2>
        <ul className="mt-3 max-w-2xl list-disc space-y-2 pl-5">{guide.questions.map((q) => <li key={q}>{q}</li>)}</ul>
      </section>
      <p className="mt-6 text-sm text-muted-foreground">This is general guidance. Ask your vet about skin, ear or health concerns.</p>

      <section className="mt-12"><h2 className="mb-2 font-display text-2xl font-bold">Groomers by city</h2><LinkGrid items={cities.map((a) => ({ to: `${areaPath(a)}?service=grooming`, label: a.name }))} /><Link to="/pet-care" className="mt-3 inline-block text-sm text-primary underline underline-offset-4">All cities and neighborhoods</Link></section>
      <section className="mt-12"><h2 className="mb-2 font-display text-2xl font-bold">Breeds with a similar coat</h2><LinkGrid items={similarBreeds(breed).map((b) => ({ to: breedPath(b), label: b.name }))} /></section>
    </LocalPageShell>
  );
}
