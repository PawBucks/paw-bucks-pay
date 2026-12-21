import { useEffect, useRef, useState } from "react";
import { useMutation } from "@tanstack/react-query";
import { Camera, ImagePlus, RefreshCw, ScanLine, ShieldCheck, TriangleAlert } from "lucide-react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { preparePhoto, scanPetPhoto, type PetScan } from "@/lib/petScan";

const STAGES = ["Checking the photo", "Reading coat, build and features", "Comparing with known breeds", "Writing care notes"];

type Problem = { title: string; message: string; canRetry: boolean };

interface PetScannerProps {
  /** Called with the reading and the prepared photo once a scan succeeds. */
  onResult: (scan: PetScan, photo: string) => void;
  /** Smaller layout for use inside a form. */
  compact?: boolean;
  className?: string;
}

/** Lets someone take or choose one pet photo and reads it. Handles every failure in place. */
export function PetScanner({ onResult, compact = false, className }: PetScannerProps) {
  const cameraInput = useRef<HTMLInputElement>(null);
  const libraryInput = useRef<HTMLInputElement>(null);
  const [photo, setPhoto] = useState("");
  const [problem, setProblem] = useState<Problem | null>(null);
  const [stage, setStage] = useState(0);

  const scan = useMutation({
    mutationFn: async (dataUrl: string) => scanPetPhoto(dataUrl),
    onSuccess: (res, dataUrl) => {
      if (res.ok === true) { onResult(res.scan, dataUrl); return; }
      const retryable = res.reason === "error";
      setProblem({
        title: res.reason === "limit" ? "Scan limit reached" : res.reason === "error" ? "Scan didn't finish" : "Let's try another photo",
        message: res.message,
        canRetry: retryable,
      });
    },
  });
  const busy = scan.isPending;

  useEffect(() => {
    if (!busy) { setStage(0); return; }
    const t = setInterval(() => setStage((s) => Math.min(s + 1, STAGES.length - 1)), 2600);
    return () => clearInterval(t);
  }, [busy]);

  const choose = async (file?: File) => {
    if (!file || busy) return;
    setProblem(null);
    try {
      const prepared = await preparePhoto(file);
      setPhoto(prepared.dataUrl);
      scan.mutate(prepared.dataUrl);
    } catch (e) {
      setPhoto("");
      setProblem({ title: "That photo didn't work", message: e instanceof Error ? e.message : "Try a different photo.", canRetry: false });
    }
  };
  const onPick = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = ""; // picking the same photo again still fires
    void choose(file);
  };

  const pickers = (
    <div className={cn("flex gap-2", compact ? "flex-col sm:flex-row" : "flex-col sm:flex-row sm:justify-center")}>
      <Button type="button" onClick={() => cameraInput.current?.click()} disabled={busy} className="rounded-full">
        <Camera className="mr-2 h-4 w-4" aria-hidden="true" />Take a photo
      </Button>
      <Button type="button" variant="outline" onClick={() => libraryInput.current?.click()} disabled={busy} className="rounded-full">
        <ImagePlus className="mr-2 h-4 w-4" aria-hidden="true" />Choose a photo
      </Button>
    </div>
  );

  return (
    <div className={cn("space-y-4", className)}>
      <input ref={cameraInput} type="file" accept="image/*" capture="environment" className="hidden" tabIndex={-1} aria-label="Take a photo of your pet" onChange={onPick} />
      <input ref={libraryInput} type="file" accept="image/*" className="hidden" tabIndex={-1} aria-label="Choose a photo of your pet" onChange={onPick} />

      {photo ? (
        <div className={cn("relative mx-auto overflow-hidden rounded-3xl bg-scrim", compact ? "aspect-[4/3] max-w-sm" : "aspect-[4/5] max-w-sm")}>
          <img src={photo} alt="The photo being scanned" className="h-full w-full object-cover" />
          {busy && (
            <>
              <div className="absolute inset-0 bg-scrim/25" aria-hidden="true" />
              {["left-4 top-4 border-l-2 border-t-2 rounded-tl-xl", "right-4 top-4 border-r-2 border-t-2 rounded-tr-xl", "left-4 bottom-4 border-l-2 border-b-2 rounded-bl-xl", "right-4 bottom-4 border-r-2 border-b-2 rounded-br-xl"].map((c) => (
                <span key={c} className={cn("absolute h-8 w-8 border-primary", c)} aria-hidden="true" />
              ))}
              <div className="absolute inset-x-4 h-0.5 animate-scan-sweep rounded-full bg-primary shadow-[0_0_18px_4px_hsl(var(--primary)/0.55)] motion-reduce:top-1/2 motion-reduce:animate-none" aria-hidden="true" />
              <div className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-scrim/85 to-transparent p-4 pt-10">
                <p role="status" aria-live="polite" className="flex items-center gap-2 text-sm font-medium text-scrim-foreground">
                  <ScanLine className="h-4 w-4 shrink-0" aria-hidden="true" />{STAGES[stage]}…
                </p>
                <div className="mt-2 flex gap-1" aria-hidden="true">
                  {STAGES.map((s, i) => <span key={s} className={cn("h-1 flex-1 rounded-full transition-colors", i <= stage ? "bg-primary" : "bg-scrim-foreground/25")} />)}
                </div>
              </div>
            </>
          )}
        </div>
      ) : (
        <div className={cn("mx-auto flex flex-col items-center rounded-3xl border-2 border-dashed border-primary/30 bg-primary/5 text-center", compact ? "gap-3 p-5" : "max-w-sm gap-4 p-8")}>
          <span className={cn("flex items-center justify-center rounded-2xl bg-primary text-primary-foreground", compact ? "h-11 w-11" : "h-16 w-16")}>
            <ScanLine className={compact ? "h-5 w-5" : "h-8 w-8"} aria-hidden="true" />
          </span>
          <div>
            <p className="font-semibold">{compact ? "Fill this in from a photo" : "Add one photo of your pet"}</p>
            <p className="mt-1 text-sm text-muted-foreground">One pet, face and body in view, good light.</p>
          </div>
          {pickers}
        </div>
      )}

      {problem && (
        <div role="alert" className="mx-auto max-w-sm rounded-2xl border border-destructive/30 bg-destructive/5 p-4 text-sm">
          <p className="flex items-center gap-2 font-semibold"><TriangleAlert className="h-4 w-4 text-destructive" aria-hidden="true" />{problem.title}</p>
          <p className="mt-1 text-muted-foreground">{problem.message}</p>
          {problem.canRetry && photo && (
            <Button type="button" size="sm" variant="outline" className="mt-3 rounded-full" onClick={() => { setProblem(null); scan.mutate(photo); }}>
              <RefreshCw className="mr-2 h-4 w-4" aria-hidden="true" />Try again
            </Button>
          )}
        </div>
      )}

      {photo && !busy && pickers}

      <p className="mx-auto flex max-w-sm items-start gap-2 text-xs text-muted-foreground">
        <ShieldCheck className="mt-0.5 h-3.5 w-3.5 shrink-0 text-primary" aria-hidden="true" />
        <span>Your photo is sent securely to be read and isn't saved by PawBucks unless you add it to your pet's profile.</span>
      </p>
    </div>
  );
}
