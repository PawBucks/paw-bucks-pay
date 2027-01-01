import { useCallback, useState, useSyncExternalStore } from "react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";

/** Persist coords on the signed-in user's profile so local alerts (e.g. lost pets) can reach them. */
async function persistLastKnownLocation(latitude: number, longitude: number) {
  try {
    const { data } = await supabase.auth.getUser();
    const uid = data?.user?.id;
    if (!uid) return;
    await supabase
      .from("profiles")
      .update({
        last_known_latitude: latitude,
        last_known_longitude: longitude,
        last_location_updated_at: new Date().toISOString(),
      })
      .eq("id", uid);
  } catch {
    // Non-critical: location personalisation still works in-session.
  }
}

export type UserLocation = { latitude: number; longitude: number } | null;

// One location for the whole visit, so sharing it in one search carries to the next screen.
// Kept in memory only: a reload asks again.
let sharedLocation: UserLocation = null;
const listeners = new Set<() => void>();
const setSharedLocation = (next: UserLocation) => {
  sharedLocation = next;
  listeners.forEach((notify) => notify());
};
const subscribe = (notify: () => void) => {
  listeners.add(notify);
  return () => { listeners.delete(notify); };
};

/**
 * Browser geolocation hook with high-accuracy → low-accuracy fallback
 * and friendly toasts. Returns the resolved coords or null.
 */
export function useUserLocation() {
  const userLocation = useSyncExternalStore(subscribe, () => sharedLocation, () => null);
  const [locationLoading, setLocationLoading] = useState(false);
  const [locationError, setLocationError] = useState<string | null>(null);

  const requestLocation = useCallback(() => {
    if (!navigator.geolocation) {
      const msg = "Geolocation is not supported by your browser";
      setLocationError(msg);
      toast.error(msg);
      return;
    }

    setLocationLoading(true);
    setLocationError(null);

    const onSuccess = (position: GeolocationPosition) => {
      setSharedLocation({
        latitude: position.coords.latitude,
        longitude: position.coords.longitude,
      });
      setLocationLoading(false);
      void persistLastKnownLocation(position.coords.latitude, position.coords.longitude);
      toast.success("Location found! Distances updated.");
    };

    const onError = (error: GeolocationPositionError) => {
      // Retry without high accuracy if position is unavailable
      if (error.code === error.POSITION_UNAVAILABLE) {
        navigator.geolocation.getCurrentPosition(
          onSuccess,
          (retryError) => {
            setLocationLoading(false);
            let msg = "Unable to get your location";
            if (retryError.code === retryError.PERMISSION_DENIED) {
              msg = "Location access denied. Enable location in your browser settings.";
            } else if (retryError.code === retryError.POSITION_UNAVAILABLE) {
              msg = "Location unavailable. Check your browser's location settings.";
            } else if (retryError.code === retryError.TIMEOUT) {
              msg = "Location request timed out. Please try again.";
            }
            setLocationError(msg);
            toast.error(msg);
          },
          { enableHighAccuracy: false, timeout: 15000, maximumAge: 600000 },
        );
        return;
      }

      setLocationLoading(false);
      let msg = "Unable to get your location";
      if (error.code === error.PERMISSION_DENIED) {
        msg = "Location access denied. Enable location in your browser settings.";
      } else if (error.code === error.TIMEOUT) {
        msg = "Location request timed out. Please try again.";
      }
      setLocationError(msg);
      toast.error(msg);
    };

    navigator.geolocation.getCurrentPosition(onSuccess, onError, {
      enableHighAccuracy: true,
      timeout: 10000,
      maximumAge: 300000,
    });
  }, []);

  return { userLocation, locationLoading, locationError, requestLocation };
}