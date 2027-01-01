import { Link } from "react-router-dom";
import { ArrowRight } from "lucide-react";
import { Button } from "@/components/ui/button";
import { LinkGrid } from "@/components/local/LocalPageShell";
import { AREAS, areaPath } from "@/lib/areas";

// The cities with the most listed groomers and other pet pros.
const TOP_CITIES = ["los-angeles", "san-diego", "long-beach", "santa-monica", "pasadena", "burbank", "anaheim", "costa-mesa", "santa-barbara", "ventura", "riverside", "west-hollywood"].map((s) => AREAS.find((a) => a.slug === s)!);

export type GuideBlock = { title: string; paragraphs: string[]; sources: { label: string; url: string }[]; link?: { q: string; label: string } };

/** The advice sections, groomer questions and city links shared by the dog and cat breed guides. */
export function GuideSections({ sections, questions }: { sections: GuideBlock[]; questions: string[] }) {
  return (
    <>
      {sections.map((s) => (
        <section key={s.title} className="mt-10">
          <h2 className="font-display text-2xl font-bold">{s.title}</h2>
          {s.paragraphs.map((p) => <p key={p} className="mt-3 max-w-2xl leading-relaxed">{p}</p>)}
          {s.sources.length > 0 && <p className="mt-2 text-xs text-muted-foreground">Source: {s.sources.map((x, i) => <span key={x.url}>{i > 0 && ", "}<a className="underline" href={x.url} target="_blank" rel="noopener noreferrer">{x.label}</a></span>)}</p>}
          {s.link && <Button asChild variant="outline" className="mt-4"><Link to={`/discover?q=${encodeURIComponent(s.link.q)}`}>{s.link.label}<ArrowRight className="ml-2 h-4 w-4" /></Link></Button>}
        </section>
      ))}
      <section className="mt-10">
        <h2 className="font-display text-2xl font-bold">Questions to ask a groomer</h2>
        <ul className="mt-3 max-w-2xl list-disc space-y-2 pl-5">{questions.map((q) => <li key={q}>{q}</li>)}</ul>
      </section>
      <p className="mt-6 text-sm text-muted-foreground">This is general guidance. Ask your vet about skin, ear or health concerns.</p>
      <section className="mt-12"><h2 className="mb-2 font-display text-2xl font-bold">Groomers by city</h2><LinkGrid items={TOP_CITIES.map((a) => ({ to: `${areaPath(a)}?service=grooming`, label: a.name }))} /><Link to="/pet-care" className="mt-3 inline-block text-sm text-primary underline underline-offset-4">All cities and neighborhoods</Link></section>
    </>
  );
}
