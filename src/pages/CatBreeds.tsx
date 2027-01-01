import { Link, useSearchParams } from "react-router-dom";
import { Search } from "lucide-react";
import { SEO } from "@/components/SEO";
import { Input } from "@/components/ui/input";
import { LinkGrid, LocalPageShell } from "@/components/local/LocalPageShell";
import { CAT_BREEDS, CAT_COAT_GROUPS, catBreedPath, catCoatLabel } from "@/lib/catBreeds";
import { catHubMeta } from "@/lib/localSeo";

export default function CatBreeds() {
  const [params, setParams] = useSearchParams();
  const q = params.get("q") ?? "";
  const term = q.trim().toLowerCase();
  const groupLabel = Object.fromEntries(CAT_COAT_GROUPS);
  const matches = CAT_BREEDS.filter((b) => !term || `${b.name} ${catCoatLabel(b)} ${groupLabel[b.coat]}`.toLowerCase().includes(term));
  return (
    <LocalPageShell>
      <SEO {...catHubMeta} />
      <h1 className="font-display text-3xl font-bold sm:text-5xl">Cat breed guides</h1>
      <p className="mt-3 max-w-2xl text-muted-foreground">Coat care, grooming cost and what to ask a local pro, for {CAT_BREEDS.length} kinds of cat.</p>
      <div className="relative mt-6 max-w-md">
        <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
        <Input aria-label="Search cat breeds" placeholder="Search by breed or coat" maxLength={60} value={q} className="h-11 pl-9"
          onChange={(e) => setParams((prev) => { const next = new URLSearchParams(prev); if (e.target.value) next.set("q", e.target.value); else next.delete("q"); return next; }, { replace: true })} />
      </div>
      {matches.length === 0 && <p className="mt-8" role="status">No cat guide matches “{q}” yet.</p>}
      {CAT_COAT_GROUPS.map(([coat, label]) => {
        const items = matches.filter((b) => b.coat === coat);
        return items.length > 0 && <section key={coat} className="mt-10"><h2 className="mb-2 font-display text-2xl font-bold">{label}</h2><LinkGrid items={items.map((b) => ({ to: catBreedPath(b), label: b.name, note: b.both ? catCoatLabel(b) : b.size }))} /></section>;
      })}
      <p className="mt-10 text-sm text-muted-foreground">Not sure what breed your cat is? <Link to="/scan" className="text-primary underline underline-offset-4">Scan a photo for an estimate</Link>.</p>
    </LocalPageShell>
  );
}
