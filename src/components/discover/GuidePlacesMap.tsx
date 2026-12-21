import { useEffect, useRef, useState } from "react";
import mapboxgl from "mapbox-gl";
import "mapbox-gl/dist/mapbox-gl.css";
import { Loader2, MapPin, Navigation } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import type { GuidePlace } from "@/hooks/useGuideContent";
import {
  guidePlaceDirectionsUrl,
  guidePlaceSectionLabel,
  hasPlaceCoordinates,
  type PlaceUserLocation,
} from "@/lib/guidePlaces";
import { trackCareAction } from "@/lib/careActions";

const EMPTY_COLLECTION: GeoJSON.FeatureCollection<GeoJSON.Point> = { type: "FeatureCollection", features: [] };

type GuidePlacesMapProps = {
  places: GuidePlace[];
  selectedPlaceId?: string | null;
  onSelect: (placeId: string) => void;
  userLocation?: PlaceUserLocation;
};

function tokenColor(name: string) {
  const value = getComputedStyle(document.documentElement).getPropertyValue(name).trim();
  return `hsl(${value.split(/\s+/).join(",")})`;
}

export function GuidePlacesMap({ places, selectedPlaceId, onSelect, userLocation = null }: GuidePlacesMapProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const mapRef = useRef<mapboxgl.Map | null>(null);
  const popupRef = useRef<mapboxgl.Popup | null>(null);
  const userMarkerRef = useRef<mapboxgl.Marker | null>(null);
  const fittedSignatureRef = useRef("");
  const placesRef = useRef(places);
  const onSelectRef = useRef(onSelect);
  const [ready, setReady] = useState(false);
  const [error, setError] = useState("");
  placesRef.current = places;
  onSelectRef.current = onSelect;

  const mappedPlaces = places.filter(hasPlaceCoordinates);
  const placeSignature = mappedPlaces.map((place) => place.id).sort().join("|");

  useEffect(() => {
    let disposed = false;

    supabase.functions.invoke("pet-pro-map-token").then(({ data, error: tokenError }) => {
      if (disposed) return;
      if (tokenError || !data?.token || !containerRef.current) {
        setError("The map is unavailable right now. Every place is still available in the list.");
        return;
      }

      try {
        const map = new mapboxgl.Map({
          container: containerRef.current,
          accessToken: data.token,
          style: "mapbox://styles/mapbox/light-v11",
          center: [-118.35, 34.06],
          zoom: 9,
          dragRotate: false,
          pitchWithRotate: false,
          touchZoomRotate: true,
          attributionControl: false,
        });
        mapRef.current = map;
        map.addControl(new mapboxgl.NavigationControl({ visualizePitch: false }), "top-right");
        map.addControl(new mapboxgl.AttributionControl({ compact: true }), "bottom-right");

        map.on("load", () => {
          if (disposed) return;
          map.addSource("guide-places", { type: "geojson", data: EMPTY_COLLECTION });
          map.addLayer({
            id: "guide-place-halo",
            type: "circle",
            source: "guide-places",
            paint: {
              "circle-radius": ["case", ["==", ["get", "id"], selectedPlaceId ?? ""], 16, 12],
              "circle-color": tokenColor("--primary"),
              "circle-opacity": 0.16,
            },
          });
          map.addLayer({
            id: "guide-place-point",
            type: "circle",
            source: "guide-places",
            paint: {
              "circle-radius": ["case", ["==", ["get", "id"], selectedPlaceId ?? ""], 10, 8],
              "circle-color": ["case", ["==", ["get", "id"], selectedPlaceId ?? ""], tokenColor("--info"), tokenColor("--primary")],
              "circle-stroke-width": 3,
              "circle-stroke-color": tokenColor("--background"),
            },
          });

          map.on("click", "guide-place-point", (event) => {
            const feature = event.features?.[0];
            const id = feature?.properties?.id;
            const place = placesRef.current.find((candidate) => candidate.id === id);
            if (!place || feature?.geometry.type !== "Point") return;

            onSelectRef.current(place.id);
            map.easeTo({ center: feature.geometry.coordinates as [number, number], zoom: Math.max(map.getZoom(), 12), duration: 300 });

            const content = document.createElement("div");
            content.className = "w-56 p-3";
            const category = document.createElement("p");
            category.className = "mb-1 text-[10px] font-semibold uppercase tracking-wider text-primary";
            category.textContent = guidePlaceSectionLabel(place.section);
            const title = document.createElement("h3");
            title.className = "text-sm font-bold text-foreground";
            title.textContent = place.name;
            const area = document.createElement("p");
            area.className = "mt-1 text-xs text-muted-foreground";
            area.textContent = place.map_address || place.area;
            const directions = document.createElement("a");
            directions.className = "mt-3 inline-flex items-center gap-1.5 text-xs font-semibold text-primary underline-offset-4 hover:underline";
            directions.href = guidePlaceDirectionsUrl(place);
            directions.target = "_blank";
            directions.rel = "noopener noreferrer";
            directions.textContent = "Get directions";
            directions.addEventListener("click", () => trackCareAction("directions", "guide_place", place.id, { source: "discover_places_map" }));
            content.append(category, title, area, directions);
            popupRef.current?.remove();
            popupRef.current = new mapboxgl.Popup({ offset: 18, closeButton: true, maxWidth: "280px" })
              .setLngLat(feature.geometry.coordinates as [number, number])
              .setDOMContent(content)
              .addTo(map);
          });
          map.on("mouseenter", "guide-place-point", () => { map.getCanvas().style.cursor = "pointer"; });
          map.on("mouseleave", "guide-place-point", () => { map.getCanvas().style.cursor = ""; });
          setReady(true);
        });

        map.on("error", (event) => {
          console.error("Places map:", event.error?.message);
          if (!disposed) setError("The map could not finish loading. Try List view to browse every place.");
        });
      } catch {
        setError("The map is unavailable right now. Every place is still available in the list.");
      }
    });

    return () => {
      disposed = true;
      popupRef.current?.remove();
      userMarkerRef.current?.remove();
      mapRef.current?.remove();
      mapRef.current = null;
    };
  }, []);

  useEffect(() => {
    const map = mapRef.current;
    if (!ready || !map) return;
    const source = map.getSource("guide-places") as mapboxgl.GeoJSONSource | undefined;
    source?.setData({
      type: "FeatureCollection",
      features: mappedPlaces.map((place) => ({
        type: "Feature",
        properties: { id: place.id, selected: place.id === selectedPlaceId },
        geometry: { type: "Point", coordinates: [place.longitude!, place.latitude!] },
      })),
    });

    for (const layerId of ["guide-place-halo", "guide-place-point"]) {
      if (map.getLayer(layerId)) {
        map.setPaintProperty(layerId, "circle-radius", ["case", ["==", ["get", "id"], selectedPlaceId ?? ""], layerId === "guide-place-halo" ? 16 : 10, layerId === "guide-place-halo" ? 12 : 8]);
      }
    }
    if (map.getLayer("guide-place-point")) {
      map.setPaintProperty("guide-place-point", "circle-color", ["case", ["==", ["get", "id"], selectedPlaceId ?? ""], tokenColor("--info"), tokenColor("--primary")]);
    }

    if (placeSignature && fittedSignatureRef.current !== placeSignature) {
      fittedSignatureRef.current = placeSignature;
      const bounds = new mapboxgl.LngLatBounds();
      mappedPlaces.forEach((place) => bounds.extend([place.longitude!, place.latitude!]));
      if (mappedPlaces.length === 1) {
        map.easeTo({ center: [mappedPlaces[0].longitude!, mappedPlaces[0].latitude!], zoom: 13, duration: 0 });
      } else {
        map.fitBounds(bounds, { padding: 58, maxZoom: 12, duration: 0 });
      }
    }
    if (!placeSignature) fittedSignatureRef.current = "";
  }, [placeSignature, selectedPlaceId, ready]);

  useEffect(() => {
    const map = mapRef.current;
    if (!ready || !map) return;
    userMarkerRef.current?.remove();
    userMarkerRef.current = null;
    if (!userLocation) return;
    const marker = document.createElement("div");
    marker.title = "Your location";
    marker.setAttribute("aria-label", "Your location");
    marker.style.width = "16px";
    marker.style.height = "16px";
    marker.style.borderRadius = "9999px";
    marker.style.background = tokenColor("--info");
    marker.style.border = `3px solid ${tokenColor("--background")}`;
    marker.style.boxShadow = `0 0 0 5px ${tokenColor("--info")}33`;
    userMarkerRef.current = new mapboxgl.Marker(marker).setLngLat([userLocation.longitude, userLocation.latitude]).addTo(map);
  }, [ready, userLocation]);

  return (
    <div className="relative h-[62vh] min-h-[440px] w-full overflow-hidden rounded-2xl border border-border bg-muted shadow-sm lg:h-[650px] lg:max-h-none">
      <div ref={containerRef} className="h-full w-full" aria-label="Map of dog-friendly places" />
      {!error && !ready && (
        <div className="absolute inset-0 flex items-center justify-center gap-2 bg-card/80 text-sm text-muted-foreground backdrop-blur-sm">
          <Loader2 className="h-4 w-4 animate-spin text-primary" /> Loading map…
        </div>
      )}
      {error && (
        <div role="alert" className="absolute inset-x-4 top-4 rounded-xl border border-border bg-card p-4 text-sm shadow-lg">
          {error}
        </div>
      )}
      {ready && !error && mappedPlaces.length === 0 && (
        <div className="absolute inset-x-4 top-4 rounded-xl border border-border bg-card p-4 text-center text-sm shadow-lg">
          <MapPin className="mx-auto mb-2 h-5 w-5 text-primary" />
          No exact map pins match these filters. Multi-location spots are available in List view.
        </div>
      )}
      {ready && !error && mappedPlaces.length > 0 && (
        <div className="pointer-events-none absolute bottom-4 left-4 inline-flex items-center gap-1.5 rounded-full border border-border bg-card/95 px-3 py-1.5 text-xs font-medium text-muted-foreground shadow-sm backdrop-blur">
          <Navigation className="h-3.5 w-3.5 text-primary" /> Tap a pin for details
        </div>
      )}
    </div>
  );
}
