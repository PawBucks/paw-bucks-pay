import { Link } from "react-router-dom";
import { SEO } from "@/components/SEO";
import { LinkGrid, LocalPageShell } from "@/components/local/LocalPageShell";
import { AREAS, COUNTIES, areaPath, parentOf } from "@/lib/areas";
import { areaHubMeta } from "@/lib/localSeo";

export default function PetCareAreas() {
  return (
    <LocalPageShell>
      <SEO {...areaHubMeta} />
      <h1 className="font-display text-3xl font-bold sm:text-5xl">Pet care by city</h1>
      <p className="mt-3 max-w-2xl text-muted-foreground">Groomers, vets, walkers, boarding, trainers and dog-friendly places across Southern California. Pick your city or neighborhood to see who is there.</p>
      {COUNTIES.map((county) => {
        const cities = AREAS.filter((a) => a.county === county && !a.parent);
        const hoods = AREAS.filter((a) => a.county === county && a.parent);
        return (
          <section key={county} className="mt-10">
            <h2 className="mb-2 font-display text-2xl font-bold">{county}</h2>
            <LinkGrid items={cities.map((a) => ({ to: areaPath(a), label: a.name }))} />
            {hoods.length > 0 && (
              <>
                <h3 className="mb-1 mt-6 font-semibold">Neighborhoods</h3>
                <LinkGrid items={hoods.map((a) => ({ to: areaPath(a), label: a.name, note: parentOf(a)?.name }))} />
              </>
            )}
          </section>
        );
      })}
      <p className="mt-10 text-sm text-muted-foreground">
        Don't see your area? <Link to="/directory" className="text-primary underline underline-offset-4">Search the full Pet Pro directory</Link> by city or ZIP.
      </p>
    </LocalPageShell>
  );
}
