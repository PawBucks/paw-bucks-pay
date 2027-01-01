import { useMemo } from "react";
import { Link, useParams } from "react-router-dom";
import { SEO } from "@/components/SEO";
import { Button } from "@/components/ui/button";
import { GuideSections } from "@/components/local/GuideSections";
import { LinkGrid, LocalPageShell } from "@/components/local/LocalPageShell";
import { CAT_DATASET, catBreedGuide, catBreedPath, catName, findCatBreed, similarCatBreeds, type CatBreed } from "@/lib/catBreeds";
import { catBreedCrumbs, catBreedMeta } from "@/lib/localSeo";

export default function CatBreedGuide() {
  const breed = findCatBreed(useParams().breedSlug);
  if (!breed) {
    return (
      <LocalPageShell>
        <SEO title="Cat breed guide not found" description="This cat breed guide does not exist." canonical="/cat-breeds" noIndex />
        <h1 className="font-display text-3xl font-bold">We don't have a guide for this cat breed yet</h1>
        <Button asChild className="mt-5"><Link to="/cat-breeds">See all cat breeds</Link></Button>
      </LocalPageShell>
    );
  }
  return <Guide breed={breed} />;
}

function Guide({ breed }: { breed: CatBreed }) {
  const guide = useMemo(() => catBreedGuide(breed), [breed]);
  const crumbs = useMemo(() => catBreedCrumbs(breed), [breed]);
  const figures = [breed.activity && CAT_DATASET, breed.source].filter((s): s is { label: string; url: string } => !!s);
  return (
    <LocalPageShell crumbs={crumbs}>
      <SEO {...catBreedMeta(breed)} breadcrumbs={crumbs} />
      <h1 className="font-display text-3xl font-bold sm:text-5xl">{catName(breed)} grooming and care</h1>

      <div className="mt-6 grid grid-cols-2 gap-4 rounded-md bg-primary/10 p-5">
        <div><p className="text-sm text-muted-foreground">Bath and brush, about</p><p className="font-display text-3xl font-bold">${guide.rec.bathUsd}</p></div>
        {guide.rec.haircutUsd
          ? <div><p className="text-sm text-muted-foreground">With a haircut, about</p><p className="font-display text-3xl font-bold">${guide.rec.haircutUsd}</p></div>
          : <div><p className="text-sm text-muted-foreground">Time to plan</p><p className="font-display text-3xl font-bold">1–2 hr</p></div>}
        <p className="col-span-2 text-xs text-muted-foreground">PawBucks planning estimate, not a quote.</p>
      </div>

      <dl className="mt-6 grid grid-cols-2 gap-x-6 sm:grid-cols-3">
        {guide.glance.map(([label, value]) => <div key={label} className="border-b border-border py-3"><dt className="text-sm text-muted-foreground">{label}</dt><dd className="font-semibold">{value}</dd></div>)}
      </dl>
      {figures.length > 0 && <p className="mt-2 text-xs text-muted-foreground">Breed figures: {figures.map((s, i) => <span key={s.url}>{i > 0 && ", "}<a className="underline" href={s.url} target="_blank" rel="noopener noreferrer">{s.label}</a></span>)}. Individual cats vary.</p>}

      <GuideSections sections={guide.sections} questions={guide.questions} />
      <section className="mt-12"><h2 className="mb-2 font-display text-2xl font-bold">Cats with a similar coat</h2><LinkGrid items={similarCatBreeds(breed).map((b) => ({ to: catBreedPath(b), label: b.name }))} /></section>
    </LocalPageShell>
  );
}
