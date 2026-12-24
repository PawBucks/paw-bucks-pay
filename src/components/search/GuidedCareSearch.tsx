import { useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { useMutation, useQuery } from "@tanstack/react-query";
import { Loader2, Phone, Sparkles } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { useAuth } from "@/hooks/useAuth";
import { GUIDED_INTENTS, knownFromPet, profileFacts, questionsFor, type GuidedIntent, type KnownPet } from "@/lib/searchQualifiers";

type Pet = { id: string; name: string; type: string | null; breed: string | null; birthday: string | null; size: string | null; personality_type: string | null; allergies: string[] };
type Pick = {
  kind: "product" | "service" | "provider"; id: string; source?: string; title: string; sub: string | null; price: number | null;
  merchant_id: string | null; phone: string | null; dist: number | null; reason: string;
};
type Recommendation = { summary: string | null; picks: Pick[]; tips: string[]; candidate_count: number };

const pill = (active: boolean) =>
  `text-xs rounded-full border px-3 py-1.5 transition-colors ${active ? "bg-primary text-primary-foreground border-primary" : "hover:bg-primary/10 hover:border-primary/40"}`;

/** Quick qualifying questions for broad product and service searches, then picks from what the platform offers. */
export function GuidedCareSearch({ intent, query, lat, lng, compact = false }: { intent: GuidedIntent; query: string; lat: number | null; lng: number | null; compact?: boolean }) {
  const { user } = useAuth();
  const [petId, setPetId] = useState<string | null>(null);
  const [answers, setAnswers] = useState<Record<string, string>>({});

  const { data: pets, isLoading: petsLoading } = useQuery({
    queryKey: ["guided-search-pets", user?.id],
    enabled: !!user,
    staleTime: 5 * 60_000,
    queryFn: async () => {
      const { data, error } = await supabase.from("pet_profiles").select("id, name, type, breed, birthday, size, personality_type")
        .eq("user_id", user!.id).order("created_at", { ascending: true }).limit(10);
      if (error) throw error;
      const rows = data ?? [];
      // Allergies are a bonus: if they can't be read, the question is asked instead.
      const { data: allergies } = rows.length
        ? await supabase.from("pet_allergies").select("pet_id, allergy_name").eq("is_active", true).in("pet_id", rows.map((r) => r.id)).limit(100)
        : { data: [] };
      return rows.map((r) => ({ ...r, allergies: (allergies ?? []).filter((a) => a.pet_id === r.id).map((a) => a.allergy_name) })) as Pet[];
    },
  });

  // Start with the owner's first pet so its profile answers what it can.
  useEffect(() => { if (pets?.length && petId === null) setPetId(pets[0].id); }, [pets, petId]);

  const pet = pets?.find((p) => p.id === petId) ?? null;
  const known: KnownPet = useMemo(() => (pet ? knownFromPet(pet) : {}), [pet]);
  const questions = useMemo(() => questionsFor(intent, known), [intent, known]);
  // Hold the questions until the owner's pets load, so answers aren't wiped when a pet is picked for them.
  const waiting = petsLoading || (!!pets?.length && petId === null);
  const ready = !waiting && questions.every((q) => answers[q.id]);

  const recommend = useMutation({
    mutationFn: async () => {
      const species = known.species ?? answers.species;
      const body = {
        intent, query, lat, lng,
        pet: {
          name: known.name ?? undefined, species, life_stage: known.lifeStage ?? answers.life_stage,
          size: known.size ?? answers.size ?? undefined, breed: known.breed ?? undefined,
          personality: known.personality ?? undefined, allergies: known.allergies?.length ? known.allergies : undefined,
        },
        answers: Object.fromEntries(questions.filter((q) => !["species", "life_stage", "size"].includes(q.id)).map((q) => [q.id, answers[q.id]])),
      };
      const { data, error } = await supabase.functions.invoke("pet-care-recommend", { body });
      if (error) throw error;
      return data as Recommendation;
    },
  });

  // New search type or a different pet: earlier picks no longer apply.
  useEffect(() => { setAnswers({}); recommend.reset(); /* eslint-disable-next-line react-hooks/exhaustive-deps */ }, [intent, petId]);

  const { label, plural } = GUIDED_INTENTS[intent];
  // Booking links carry the chosen pet so the business page opens ready to book for them.
  const bookQs = `?intent=book${pet ? `&petId=${pet.id}` : ""}`;
  const who = known.name ?? "your pet";
  const facts = pet ? profileFacts(known) : [];

  const result = recommend.data;

  return (
    <div className="mt-4 min-w-0 max-w-full rounded-xl border border-primary/30 bg-primary/5 p-3 [overflow-wrap:anywhere]" data-testid="guided-search">
      <div className="flex items-center gap-2 text-sm font-semibold">
        <Sparkles className="h-4 w-4 text-primary" />Let's find the right {label} for {who}
      </div>

      {!user && (
        <p className="mt-1 text-xs text-muted-foreground">A few quick questions, no account needed.</p>
      )}

      {pets && pets.length > 0 && (
        <fieldset className="mt-3">
          <legend className="text-xs font-medium text-muted-foreground mb-1.5">Who is it for?</legend>
          <div className="flex flex-wrap gap-2">
            {pets.map((p) => (
              <button key={p.id} type="button" aria-pressed={petId === p.id} className={pill(petId === p.id)} onClick={() => setPetId(p.id)}>{p.name}</button>
            ))}
            <button type="button" aria-pressed={petId === ""} className={pill(petId === "")} onClick={() => setPetId("")}>Another pet</button>
          </div>
        </fieldset>
      )}

      {facts.length > 0 && (
        <p className="mt-3 text-xs text-muted-foreground" data-testid="guided-profile-facts">
          From {who}'s profile: {facts.join(" · ")}
        </p>
      )}

      {questions.map((q) => (waiting ? null : (
        <fieldset key={q.id} className="mt-3">
          <legend className="text-xs font-medium text-muted-foreground mb-1.5">{q.prompt}</legend>
          <div className="flex flex-wrap gap-2">
            {q.options.map((o) => (
              <button key={o.value} type="button" aria-pressed={answers[q.id] === o.value} className={pill(answers[q.id] === o.value)}
                onClick={() => { setAnswers((a) => ({ ...a, [q.id]: o.value })); recommend.reset(); }}>
                {o.label}
              </button>
            ))}
          </div>
        </fieldset>
      )))}

      <Button size="sm" className="mt-4 h-auto min-h-[44px] max-w-full whitespace-normal text-left" disabled={!ready || recommend.isPending} onClick={() => recommend.mutate()}>
        {recommend.isPending ? <><Loader2 className="h-4 w-4 mr-1.5 animate-spin" />Finding matches…</> : `Show picks for ${who}`}
      </Button>

      {recommend.isError && (
        <p className="mt-3 text-sm text-destructive" role="alert">Recommendations aren't available right now. Your search results are still below.</p>
      )}

      {result && (
        <div className="mt-4 space-y-3" aria-live="polite">
          {result.picks.length === 0 ? (
            <p className="text-sm text-muted-foreground">
              We don't have matching {plural} on PawBucks near you yet. {result.tips.length > 0 ? "Here's what to look for in the meantime:" : ""}
            </p>
          ) : (
            <>
              {result.summary && <p className="text-sm">{result.summary}</p>}
              <div className={`grid min-w-0 grid-cols-[minmax(0,1fr)] gap-3 ${compact ? "" : "lg:grid-cols-2"}`}>
                {result.picks.map((p) => (
                  <div key={`${p.kind}-${p.source ?? ""}-${p.id}`} className="flex min-w-0 max-w-full flex-col rounded-xl border bg-card p-3" data-testid="guided-pick">
                    <div className="font-semibold leading-snug">{p.title}</div>
                    {p.sub && <div className="mt-1 text-xs leading-relaxed text-muted-foreground">{p.sub}</div>}
                    <p className="mt-2 text-xs leading-relaxed text-foreground/80">{p.reason}</p>
                    <div className="mt-auto pt-3">
                      <div className="flex flex-wrap items-center justify-between gap-2 border-t pt-3">
                        <div className="min-w-0 text-xs font-medium text-muted-foreground">
                          {[p.price != null ? `$${Number(p.price).toFixed(2)}` : null, p.dist != null ? `${p.dist < 10 ? p.dist.toFixed(1) : Math.round(p.dist)} mi` : null].filter(Boolean).join(" · ")}
                        </div>
                      {p.kind === "service" && p.merchant_id ? (
                        <Button asChild size="sm" className="ml-auto min-h-[44px] shrink-0 px-4"><Link to={`/merchant/${p.merchant_id}${bookQs}`}>Book</Link></Button>
                      ) : p.merchant_id ? (
                        <Button asChild size="sm" variant="outline" className="ml-auto min-h-[44px] shrink-0 px-4"><Link to={`/merchant/${p.merchant_id}`}>View</Link></Button>
                      ) : p.kind === "product" ? (
                        <Button asChild size="sm" variant="outline" className="ml-auto min-h-[44px] shrink-0 px-4"><Link to={`/pet-store/${p.id}`}>View</Link></Button>
                      ) : p.phone ? (
                        <Button asChild size="sm" variant="outline" className="ml-auto min-h-[44px] shrink-0 px-4"><a href={`tel:${p.phone}`}><Phone className="h-3.5 w-3.5 mr-1" />Call</a></Button>
                      ) : null}
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            </>
          )}
          {result.tips.length > 0 && (
            <ul className="text-xs text-muted-foreground list-disc pl-5 space-y-1">
              {result.tips.map((t) => <li key={t}>{t}</li>)}
            </ul>
          )}
        </div>
      )}
    </div>
  );
}
