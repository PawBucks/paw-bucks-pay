import { useMemo } from "react";
import { Link, useParams } from "react-router-dom";
import { SEO } from "@/components/SEO";
import { Button } from "@/components/ui/button";
import { GuideSections } from "@/components/local/GuideSections";
import { LinkGrid, LocalPageShell } from "@/components/local/LocalPageShell";
import { breedGuide, breedPath, findBreed, formatMinutes, similarBreeds, type Breed } from "@/lib/breeds";
import { breedCrumbs, breedMeta } from "@/lib/localSeo";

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
  const sections = guide.sections.map((s) => ({ ...s, link: s.service && { q: SERVICE_LINK[s.service][0], label: SERVICE_LINK[s.service][1] } }));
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

      <GuideSections sections={sections} questions={guide.questions} />
      <section className="mt-12"><h2 className="mb-2 font-display text-2xl font-bold">Breeds with a similar coat</h2><LinkGrid items={similarBreeds(breed).map((b) => ({ to: breedPath(b), label: b.name }))} /></section>
    </LocalPageShell>
  );
}
