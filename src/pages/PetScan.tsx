import { useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { Camera, ClipboardCheck, MapPin, RotateCcw } from "lucide-react";
import { Header } from "@/components/Header";
import { BottomNav } from "@/components/BottomNav";
import { SEO } from "@/components/SEO";
import { Button } from "@/components/ui/button";
import { useAuth } from "@/hooks/useAuth";
import { PetScanner } from "@/components/pet-scan/PetScanner";
import { PetScanResult } from "@/components/pet-scan/PetScanResult";
import { saveScanDraft, type PetScan as Scan } from "@/lib/petScan";
import { toast } from "sonner";

const STEPS = [
  { icon: Camera, title: "Add one photo", text: "Take a new one or pick a favourite. One pet, good light." },
  { icon: ClipboardCheck, title: "See what it shows", text: "Likely breed, size, coat, typical traits and a care guide." },
  { icon: MapPin, title: "Save the profile", text: "The details fill in for you, ready for local groomers, vets and walkers." },
];

/** Public page: scan a pet photo, see the reading, and carry it into a new pet profile. */
const PetScan = () => {
  const navigate = useNavigate();
  const { user, signOut } = useAuth();
  const [result, setResult] = useState<{ scan: Scan; photo: string } | null>(null);
  const [round, setRound] = useState(0);

  const save = () => {
    if (!result) return;
    if (!saveScanDraft(result.scan, result.photo)) {
      toast.error("We couldn't hold these details on this device. You can still add your pet and fill them in.");
    }
    navigate(user ? "/create-pet-profile" : "/auth?mode=signup&role=pet_owner");
  };

  return (
    <div className="min-h-screen bg-[image:var(--gradient-hero)] pb-28">
      <SEO
        title="Scan Your Pet: Breed, Traits and Care From One Photo | PawBucks"
        description="Add one photo of your dog or cat to see their likely breed, size, coat, typical traits and a care guide, then save it as a free PawBucks pet profile."
        keywords={["dog breed scanner", "what breed is my dog", "pet photo scan", "cat breed identifier", "pet profile"]}
        canonical="/scan"
      />
      <Header isAuthenticated={!!user} onLogout={user ? signOut : undefined} />

      <main className="mx-auto max-w-4xl px-4 py-8">
        <div className="mx-auto max-w-xl text-center">
          <p className="text-xs font-semibold uppercase tracking-wider text-primary">Photo scan</p>
          <h1 className="mt-2 text-3xl font-bold tracking-tight sm:text-4xl">Scan your pet</h1>
          <p className="mt-3 text-muted-foreground">
            One photo shows their likely breed, size, coat and what care suits them, and fills in their profile for you. Free, for dogs, cats and other pets.
          </p>
        </div>

        <div className="mx-auto mt-8 max-w-md">
          {result ? (
            <div className="space-y-4">
              <PetScanResult scan={result.scan} photo={result.photo} />
              <div className={`sticky z-10 flex items-center gap-2 rounded-full border bg-card/95 p-2 shadow-[var(--shadow-large)] backdrop-blur ${user ? "bottom-24" : "bottom-4"}`}>
                <Button variant="outline" size="icon" className="h-11 w-11 shrink-0 rounded-full" aria-label="Scan another photo" onClick={() => { setResult(null); setRound((r) => r + 1); }}>
                  <RotateCcw className="h-4 w-4" aria-hidden="true" />
                </Button>
                <Button className="h-11 flex-1 rounded-full" onClick={save}>
                  {user ? "Add this pet to my profile" : "Save this profile, it's free"}
                </Button>
              </div>
            </div>
          ) : (
            <PetScanner key={round} onResult={(scan, photo) => { setResult({ scan, photo }); window.scrollTo({ top: 0, behavior: "smooth" }); }} />
          )}
        </div>

        {!result && (
          <section aria-labelledby="scan-how" className="mx-auto mt-12 max-w-3xl">
            <h2 id="scan-how" className="text-center text-lg font-semibold">How it works</h2>
            <ol className="mt-5 grid gap-3 sm:grid-cols-3">
              {STEPS.map(({ icon: Icon, title, text }, i) => (
                <li key={title} className="rounded-3xl border bg-card p-5 shadow-[var(--shadow-card)]">
                  <span className="flex h-10 w-10 items-center justify-center rounded-2xl bg-primary/10 text-primary"><Icon className="h-5 w-5" aria-hidden="true" /></span>
                  <p className="mt-3 text-sm font-semibold">{i + 1}. {title}</p>
                  <p className="mt-1 text-sm text-muted-foreground">{text}</p>
                </li>
              ))}
            </ol>
            <p className="mt-6 text-center text-xs text-muted-foreground">
              Results are an estimate from a photo, not a DNA test or veterinary advice. See our <Link to="/privacy" className="underline underline-offset-2">Privacy Policy</Link>.
            </p>
          </section>
        )}
      </main>
      {user && <BottomNav />}
    </div>
  );
};

export default PetScan;
