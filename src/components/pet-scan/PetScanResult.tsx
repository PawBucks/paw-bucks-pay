import { Link } from "react-router-dom";
import { Activity, CalendarClock, Info, Ruler, Scissors, Sparkles, Stethoscope, Tag, Weight } from "lucide-react";
import { cn } from "@/lib/utils";
import { CONFIDENCE_LABEL, type PetScan } from "@/lib/petScan";

const TRAITS: { key: keyof PetScan["traits"]; label: string }[] = [
  { key: "energy", label: "Energy" },
  { key: "trainability", label: "Trainability" },
  { key: "shedding", label: "Shedding" },
  { key: "grooming", label: "Grooming needs" },
  { key: "heat_sensitivity", label: "Heat sensitivity" },
];
const STAGE_LABEL = { baby: "Puppy or kitten age", young: "Young", adult: "Adult", senior: "Senior" } as const;
const SIZE_LABEL = { small: "Small", medium: "Medium", large: "Large" } as const;

function Fact({ icon: Icon, label, value }: { icon: typeof Ruler; label: string; value: string }) {
  return (
    <div className="rounded-2xl bg-muted/60 p-3">
      <p className="flex items-center gap-1.5 text-xs text-muted-foreground"><Icon className="h-3.5 w-3.5" aria-hidden="true" />{label}</p>
      <p className="mt-0.5 text-sm font-semibold">{value}</p>
    </div>
  );
}

/** The full reading from a pet photo scan: likely breed, look, typical traits and care. */
export function PetScanResult({ scan, photo, className }: { scan: PetScan; photo?: string; className?: string }) {
  const facts = [
    scan.size && { icon: Ruler, label: "Adult size", value: SIZE_LABEL[scan.size] },
    scan.weight_lb && { icon: Weight, label: "Typical weight", value: `${scan.weight_lb.min}–${scan.weight_lb.max} lb` },
    (scan.age_estimate || scan.life_stage) && { icon: CalendarClock, label: "Age (estimate)", value: scan.age_estimate || STAGE_LABEL[scan.life_stage!] },
    scan.coat.color_markings && { icon: Tag, label: "Coat", value: scan.coat.color_markings },
  ].filter(Boolean) as { icon: typeof Ruler; label: string; value: string }[];

  return (
    <article className={cn("overflow-hidden rounded-3xl border bg-card shadow-[var(--shadow-card)]", className)} aria-label="Photo scan result">
      <div className="relative">
        {photo ? (
          <img src={photo} alt={`Scanned photo: ${scan.headline}`} className="aspect-[4/3] w-full object-cover" />
        ) : (
          <div className="aspect-[4/1] w-full bg-[image:var(--gradient-primary)]" aria-hidden="true" />
        )}
        <div className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-scrim/90 via-scrim/50 to-transparent p-5 pt-16 text-scrim-foreground">
          <p className="text-xs font-medium uppercase tracking-wider opacity-80">{scan.species_label} · photo estimate</p>
          <h2 className="text-2xl font-bold leading-tight">{scan.headline}</h2>
        </div>
      </div>

      <div className="space-y-6 p-5">
        {scan.summary && <p className="text-sm text-muted-foreground">{scan.summary}</p>}

        {scan.breeds.length > 0 && (
          <section aria-labelledby="scan-breeds">
            <h3 id="scan-breeds" className="mb-3 text-sm font-semibold">{scan.is_mixed ? "Looks most like" : "Likely breed"}</h3>
            <ul className="space-y-3">
              {scan.breeds.map((b) => (
                <li key={b.name}>
                  <div className="flex items-center justify-between gap-3 text-sm">
                    <span className="font-medium">{b.name}</span>
                    <span className="shrink-0 text-xs text-muted-foreground">{CONFIDENCE_LABEL[b.level]} · {b.confidence}%</span>
                  </div>
                  <div className="mt-1.5 h-1.5 overflow-hidden rounded-full bg-muted" role="img" aria-label={`${b.name}: ${b.confidence}% match`}>
                    <div className={cn("h-full rounded-full", b.level === "low" ? "bg-primary/40" : "bg-primary")} style={{ width: `${b.confidence}%` }} />
                  </div>
                  {b.reason && <p className="mt-1 text-xs text-muted-foreground">{b.reason}</p>}
                </li>
              ))}
            </ul>
          </section>
        )}

        {facts.length > 0 && (
          <div className="grid grid-cols-2 gap-2">
            {facts.map((f) => <Fact key={f.label} {...f} />)}
          </div>
        )}

        {scan.identifying_features && (
          <section aria-labelledby="scan-id">
            <h3 id="scan-id" className="mb-1 text-sm font-semibold">Easy to recognise by</h3>
            <p className="text-sm text-muted-foreground">{scan.identifying_features}</p>
            <p className="mt-1 text-xs text-muted-foreground">Saved to the profile, this is what helps neighbours spot your pet if they ever go missing.</p>
          </section>
        )}

        <section aria-labelledby="scan-traits">
          <h3 id="scan-traits" className="mb-3 text-sm font-semibold">Typical for this {scan.species === "other" ? "kind of pet" : "breed"}</h3>
          <ul className="space-y-2">
            {TRAITS.map(({ key, label }) => (
              <li key={key} className="flex items-center justify-between gap-3 text-sm">
                <span className="text-muted-foreground">{label}</span>
                <span className="flex gap-1" role="img" aria-label={`${label}: ${scan.traits[key]} out of 5`}>
                  {[1, 2, 3, 4, 5].map((n) => <span key={n} className={cn("h-2 w-6 rounded-full", n <= scan.traits[key] ? "bg-primary" : "bg-muted")} />)}
                </span>
              </li>
            ))}
          </ul>
        </section>

        {(scan.care.exercise_minutes_per_day || scan.care.grooming_every_weeks || scan.care.notes.length > 0) && (
          <section aria-labelledby="scan-care">
            <h3 id="scan-care" className="mb-3 flex items-center gap-1.5 text-sm font-semibold"><Sparkles className="h-4 w-4 text-primary" aria-hidden="true" />Care guide</h3>
            <div className="mb-3 grid grid-cols-2 gap-2">
              {scan.care.exercise_minutes_per_day ? <Fact icon={Activity} label="Daily exercise" value={`About ${scan.care.exercise_minutes_per_day} min`} /> : null}
              {scan.care.grooming_every_weeks ? <Fact icon={Scissors} label="Grooming" value={`Every ${scan.care.grooming_every_weeks} week${scan.care.grooming_every_weeks === 1 ? "" : "s"}`} /> : null}
            </div>
            <ul className="list-disc space-y-1.5 pl-5 text-sm text-muted-foreground">
              {scan.care.notes.map((n) => <li key={n}>{n}</li>)}
            </ul>
          </section>
        )}

        {scan.care.ask_your_vet.length > 0 && (
          <section aria-labelledby="scan-vet" className="rounded-2xl bg-info/5 p-4">
            <h3 id="scan-vet" className="mb-2 flex items-center gap-1.5 text-sm font-semibold"><Stethoscope className="h-4 w-4 text-info" aria-hidden="true" />Worth asking your vet</h3>
            <ul className="list-disc space-y-1 pl-5 text-sm text-muted-foreground">
              {scan.care.ask_your_vet.map((n) => <li key={n}>{n}</li>)}
            </ul>
          </section>
        )}

        {scan.suggested_care.length > 0 && (
          <section aria-labelledby="scan-pros">
            <h3 id="scan-pros" className="mb-2 text-sm font-semibold">Find local pros for your pet</h3>
            <div className="flex flex-wrap gap-2">
              {scan.suggested_care.map((c) => (
                <Link key={c.query} to={`/discover?q=${encodeURIComponent(c.query)}`}
                  className="rounded-full border px-3 py-1.5 text-sm font-medium transition-colors hover:border-primary/40 hover:bg-primary/10 focus:outline-none focus-visible:ring-2 focus-visible:ring-ring">
                  {c.label}
                </Link>
              ))}
            </div>
          </section>
        )}

        <p className="flex items-start gap-2 border-t pt-4 text-xs text-muted-foreground">
          <Info className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" />
          <span>This is an estimate from one photo, not a DNA test or veterinary advice. Looks can't prove ancestry, and every pet is an individual.</span>
        </p>
      </div>
    </article>
  );
}
