import { useCallback, useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { Camera, CheckCircle, Clock, ExternalLink, MapPin, Navigation, TriangleAlert } from "lucide-react";
import { toast } from "sonner";
import { trackCareAction } from "@/lib/careActions";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { useAuth } from "@/hooks/useAuth";
import { supabase } from "@/integrations/supabase/client";
import { ContentSafety } from "./ContentSafety";
import { CommunityMedia } from "./CommunityMedia";
import { PlaceAmenityBadges } from "./PlaceAmenities";
import { guideFreshness, validateCommunityMedia } from "@/lib/community";
import { guidePlaceDirectionsUrl } from "@/lib/guidePlaces";
import { formatDistance } from "@/lib/geo";
import { cn } from "@/lib/utils";
import type { GuidePlace } from "@/hooks/useGuideContent";
import type { Database } from "@/integrations/supabase/types";

export function GuidePlaceCommunity({ p, distanceMiles, highlighted = false }: { p: GuidePlace; distanceMiles?: number | null; highlighted?: boolean }) {
  const { user } = useAuth();
  const [open, setOpen] = useState(false);
  const [tips, setTips] = useState<Database["public"]["Tables"]["guide_place_tips"]["Row"][]>([]);
  const [text, setText] = useState("");
  const [file, setFile] = useState<File | null>(null);
  const [busy, setBusy] = useState(false);
  const input = useRef<HTMLInputElement>(null);

  const load = useCallback(async () => {
    const { data, error } = await supabase.from("guide_place_tips").select("*").eq("place_id", p.id).order("created_at", { ascending: false });
    if (error) toast.error("Could not load place tips");
    else setTips(data || []);
  }, [p.id]);

  useEffect(() => {
    if (open && user) void load();
  }, [open, user, load]);

  const submit = async () => {
    if (!user || !text.trim()) return;
    setBusy(true);
    let path: string | null = null;
    try {
      if (file) {
        path = `${user.id}/${crypto.randomUUID()}.${file.name.split(".").pop()}`;
        const { error } = await supabase.storage.from("community-media").upload(path, file);
        if (error) throw error;
      }
      const { error } = await supabase.from("guide_place_tips").insert({ place_id: p.id, author_id: user.id, text: text.trim(), media_path: path });
      if (error) throw error;
      setText("");
      setFile(null);
      void load();
      toast.success("Place tip shared");
    } catch (error) {
      if (path) await supabase.storage.from("community-media").remove([path]);
      toast.error(error instanceof Error ? error.message : "Could not share your tip");
    } finally {
      setBusy(false);
    }
  };

  const freshness = guideFreshness(p.verified_at || null);
  const hasCurrentAdvisory = p.access_restrictions?.startsWith("Current advisory:");

  return (
    <article id={`place-${p.id}`} className={cn("min-w-0 scroll-mt-40 space-y-3 rounded-2xl border bg-card p-4 text-card-foreground shadow-sm transition-shadow", highlighted && "border-primary ring-2 ring-primary/20")}>
      <div className="flex flex-wrap items-start justify-between gap-2">
        <h3 className="text-lg font-bold leading-tight">{p.name}</h3>
        {p.tag_label && <span className="rounded-full border border-primary/20 bg-primary/5 px-2.5 py-1 text-[11px] font-semibold text-primary">{p.tag_label}</span>}
      </div>
      <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-primary">
        <span className="inline-flex items-center gap-1"><MapPin className="h-3.5 w-3.5" />{p.area}</span>
        {distanceMiles !== null && distanceMiles !== undefined && <span className="font-semibold">· {formatDistance(distanceMiles)} away</span>}
      </div>
      {p.map_address && <p className="text-xs text-muted-foreground">{p.map_address}</p>}
      <p className="text-sm leading-relaxed text-muted-foreground">{p.description}</p>
      <PlaceAmenityBadges amenities={p.amenities} />
      <dl className="space-y-3 border-y py-3 text-sm">
        <div>
          <dt className="font-semibold">Leash rules</dt>
          <dd className="mt-0.5 leading-relaxed text-muted-foreground">{p.leash_rules || "Not yet verified"}</dd>
        </div>
        <div>
          <dt className="font-semibold">Access & restrictions</dt>
          <dd className={cn("mt-1 leading-relaxed text-muted-foreground", hasCurrentAdvisory && "rounded-lg border border-warning/30 bg-warning/5 p-2.5 text-foreground")}>
            {hasCurrentAdvisory && <TriangleAlert className="mr-1.5 inline h-4 w-4 text-warning" aria-hidden="true" />}
            {p.access_restrictions || "Not yet verified"}
          </dd>
        </div>
      </dl>
      <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
        {freshness === "Recently verified" ? <CheckCircle className="h-3.5 w-3.5 text-primary" /> : <Clock className="h-3.5 w-3.5" />}
        {freshness}{p.verified_at && ` · ${new Date(p.verified_at).toLocaleDateString("en-US", { timeZone: "America/Los_Angeles" })}`}
        {p.official_url && /^https:\/\//.test(p.official_url) && (
          <a onClick={() => trackCareAction("website", "guide_place", String(p.id), { source: "la_guide" })} href={p.official_url} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 font-medium text-primary hover:underline">
            Official information<ExternalLink className="h-3 w-3" />
          </a>
        )}
      </div>
      {p.tip && <p className="border-l-2 border-primary pl-3 text-sm">{p.tip}</p>}
      <div className="flex flex-wrap gap-2">
        <Button asChild size="sm">
          <a href={guidePlaceDirectionsUrl(p)} target="_blank" rel="noopener noreferrer" onClick={() => trackCareAction("directions", "guide_place", String(p.id), { source: "la_guide" })}><Navigation />Directions</a>
        </Button>
        <Button variant="outline" size="sm" onClick={() => setOpen(!open)} aria-expanded={open}>{open ? "Close tips" : "Photos & community tips"}</Button>
      </div>
      {open && (
        <div className="space-y-4 border-t pt-4">
          {!user ? <Button asChild><Link to="/auth">Sign in to see and share tips</Link></Button> : (
            <>
              {tips.length === 0 && <p className="text-sm text-muted-foreground">No community tips yet.</p>}
              {tips.map((tip) => (
                <div key={tip.id} className="border-b pb-3">
                  <div className="flex items-center justify-between">
                    <span className="text-sm font-semibold">{tip.author_name}</span>
                    <ContentSafety id={tip.id} authorId={tip.author_id} target="tip" onChanged={() => void load()} />
                  </div>
                  <p className="mb-2 text-xs text-muted-foreground">Community tip · {new Date(tip.created_at).toLocaleDateString("en-US", { timeZone: "America/Los_Angeles" })}</p>
                  <p className="mb-2 whitespace-pre-wrap break-words text-sm">{tip.text}</p>
                  <CommunityMedia path={tip.media_path} />
                </div>
              ))}
              <Textarea aria-label={`Tip for ${p.name}`} placeholder="What should other pet parents know?" maxLength={4000} value={text} onChange={(event) => setText(event.target.value)} />
              {file && <p className="break-all text-xs">{file.name}<Button size="sm" variant="ghost" onClick={() => setFile(null)}>Remove</Button></p>}
              <div className="flex flex-wrap justify-between gap-2">
                <input ref={input} type="file" className="hidden" accept="image/jpeg,image/png,image/webp" onChange={(event) => {
                  const selected = event.target.files?.[0];
                  if (selected) {
                    const error = validateCommunityMedia(selected);
                    if (error) toast.error(error);
                    else setFile(selected);
                  }
                  event.target.value = "";
                }} />
                <Button size="sm" variant="outline" onClick={() => input.current?.click()}><Camera />Photo</Button>
                <Button size="sm" disabled={busy || !text.trim()} onClick={submit}>{busy ? "Sharing…" : "Share tip"}</Button>
              </div>
            </>
          )}
        </div>
      )}
    </article>
  );
}

export function GuidePlaces({ places }: { places: GuidePlace[] }) {
  const [leash, setLeash] = useState("all");
  const [amenity, setAmenity] = useState("all");
  const [verified, setVerified] = useState(false);
  const amenities = [...new Set(places.flatMap((place) => place.amenities || []))];
  const filtered = places.filter((place) =>
    (leash === "all" || (place.leash_rules || place.tag_label || "").toLowerCase().includes(leash)) &&
    (amenity === "all" || place.amenities?.includes(amenity)) &&
    (!verified || guideFreshness(place.verified_at || null) === "Recently verified")
  );

  return (
    <>
      <div className="mb-4 flex flex-wrap gap-3 text-sm">
        <select aria-label="Leash rule filter" className="rounded-md border bg-background p-2" value={leash} onChange={(event) => setLeash(event.target.value)}>
          <option value="all">All leash rules</option><option value="off-leash">Off-leash</option><option value="leash required">Leash required</option>
        </select>
        <select aria-label="Amenity filter" className="rounded-md border bg-background p-2" value={amenity} onChange={(event) => setAmenity(event.target.value)}>
          <option value="all">All amenities</option>{amenities.map((item) => <option key={item}>{item}</option>)}
        </select>
        <label className="flex items-center gap-2"><input type="checkbox" checked={verified} onChange={(event) => setVerified(event.target.checked)} />Recently verified only</label>
      </div>
      <div className="mb-4 grid items-start gap-4 md:grid-cols-2">
        {filtered.map((place) => <GuidePlaceCommunity key={place.id} p={place} />)}
      </div>
      {filtered.length === 0 && <p className="py-4 text-sm text-muted-foreground">No places match these filters.</p>}
    </>
  );
}
