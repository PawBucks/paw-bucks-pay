import { useSearchParams, Link } from "react-router-dom";
import { Search } from "lucide-react";
import { SEO } from "@/components/SEO";
import { Input } from "@/components/ui/input";
import { LinkGrid, LocalPageShell } from "@/components/local/LocalPageShell";
import { BREEDS, COAT_LABEL, breedPath } from "@/lib/breeds";
import { breedHubMeta } from "@/lib/localSeo";

const SIZES = [["small", "Small dogs"], ["medium", "Medium dogs"], ["large", "Large dogs"], ["giant", "Giant dogs"]] as const;

export default function Breeds() {
  const [params, setParams] = useSearchParams();
  const q = params.get("q") ?? "";
  const term = q.trim().toLowerCase();
  const matches = BREEDS.filter((b) => !term || `${b.name} ${COAT_LABEL[b.coat]}`.toLowerCase().includes(term));
  return (
    <LocalPageShell>
      <SEO {...breedHubMeta} />
      <h1 className="font-display text-3xl font-bold sm:text-5xl">Dog breed guides</h1>
      <p className="mt-3 max-w-2xl text-muted-foreground">Coat care, grooming time and cost, and what to ask a local pro, for {BREEDS.length} breeds.</p>
      <div className="relative mt-6 max-w-md">
        <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
        <Input aria-label="Search dog breeds" placeholder="Search by breed or coat" maxLength={60} value={q} className="h-11 pl-9"
          onChange={(e) => setParams((prev) => { const next = new URLSearchParams(prev); if (e.target.value) next.set("q", e.target.value); else next.delete("q"); return next; }, { replace: true })} />
      </div>
      {matches.length === 0 && <p className="mt-8" role="status">No breed guide matches “{q}” yet.</p>}
      {SIZES.map(([size, label]) => {
        const items = matches.filter((b) => b.size === size);
        return items.length > 0 && <section key={size} className="mt-10"><h2 className="mb-2 font-display text-2xl font-bold">{label}</h2><LinkGrid items={items.map((b) => ({ to: breedPath(b), label: b.name, note: COAT_LABEL[b.coat] }))} /></section>;
      })}
      <p className="mt-10 text-sm text-muted-foreground">Not sure what breed your dog is? <Link to="/scan" className="text-primary underline underline-offset-4">Scan a photo for an estimate</Link>.</p>
    </LocalPageShell>
  );
}
