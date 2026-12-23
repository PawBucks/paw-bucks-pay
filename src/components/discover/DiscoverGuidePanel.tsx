import { useState } from "react";
import { useGuideContent } from "@/hooks/useGuideContent";
import { PlacesExplorer } from "@/components/discover/PlacesExplorer";
import { trackCareAction } from "@/lib/careActions";
import { toast } from "sonner";
import { EventsExplorer } from "./EventsExplorer";

const GUIDE_SLUG = "pet-friendly-los-angeles";
const INTERESTED_KEY = "pb:interested-events";
const getInterested = (): string[] => { try { return JSON.parse(localStorage.getItem(INTERESTED_KEY) || "[]"); } catch { return []; } };

export type DiscoverTab = "providers" | "places" | "events";

export function DiscoverTabs({ tab, onChange }: { tab: DiscoverTab; onChange: (t: DiscoverTab) => void }) {
  const tabs: { v: DiscoverTab; l: string }[] = [{ v: "providers", l: "Care providers" }, { v: "places", l: "Places" }, { v: "events", l: "Events" }];
  return (
    <div role="tablist" aria-label="What to discover" className="mb-3 grid grid-cols-3 gap-1 rounded-lg bg-muted p-1">
      {tabs.map((t) => (
        <button key={t.v} role="tab" aria-selected={tab === t.v} onClick={() => onChange(t.v)}
          className={`rounded-md px-2 py-1.5 text-xs font-semibold transition ${tab === t.v ? "bg-card text-primary shadow-sm" : "text-muted-foreground"}`}>
          {t.l}
        </button>
      ))}
    </div>
  );
}

export function DiscoverGuidePanel({ tab }: { tab: "places" | "events" }) {
  const { places, loading } = useGuideContent(GUIDE_SLUG);
  const [interested, setInterested] = useState<string[]>(getInterested);
  const toggle = (id: string) => {
    const on = !interested.includes(id);
    const next = on ? [...interested, id] : interested.filter((x) => x !== id);
    setInterested(next);
    localStorage.setItem(INTERESTED_KEY, JSON.stringify(next));
    if (on) { trackCareAction("rsvp", "event", id, { source: "discover" }); toast.success("Added to your plans"); }
  };
  if (loading) return <p className="p-6 text-sm text-muted-foreground">Loading…</p>;
  if (tab === "places") {
    return (
      <div className="mx-auto max-w-7xl px-4 py-4 sm:py-6">
        <PlacesExplorer places={places} />
      </div>
    );
  }
  return (
    <div className="mx-auto max-w-4xl space-y-4 px-4 py-4">
      <EventsExplorer interested={interested} onToggle={toggle} />
    </div>
  );
}
