import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { ChevronLeft, ChevronRight, Play } from "lucide-react";
import { useAuth } from "@/hooks/useAuth";
import { useCommunityMediaUrl } from "@/components/community/CommunityMedia";
import { Dialog, DialogContent, DialogTitle, DialogDescription } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";

type Photo = { id: string; path?: string | null; url?: string | null; type: "image" | "video"; source: "Business update" | "Customer review" };

function PhotoImage({ photo, large = false }: { photo: Photo; large?: boolean }) {
  const src = useCommunityMediaUrl(photo.path, photo.url);
  const [failed, setFailed] = useState("");
  const kind = photo.type === "video" ? "video" : "photo";
  if (!src) return <span role="status" className="flex h-full items-center justify-center bg-muted p-3 text-xs text-muted-foreground">Loading {kind}…</span>;
  if (failed === src) return <span className="flex h-full items-center justify-center bg-muted p-3 text-xs text-muted-foreground">{photo.type === "video" ? "Video" : "Photo"} unavailable</span>;
  if (photo.type === "video") return <div className={large ? "bg-muted" : "relative h-full w-full bg-muted"}>
    <video src={src} aria-label={`${photo.source} video`} controls={large} playsInline muted={!large} preload="metadata" onError={() => setFailed(src)} className={large ? "max-h-[70vh] w-full object-contain" : "pointer-events-none h-full w-full object-cover"} />
    {!large && <span className="absolute inset-0 flex items-center justify-center bg-foreground/20"><span className="rounded-full bg-background/90 p-2 text-foreground"><Play className="h-5 w-5" aria-hidden="true" /></span><span className="absolute bottom-2 left-2 rounded bg-background/90 px-1.5 py-0.5 text-xs font-medium text-foreground">Video</span></span>}
  </div>;
  return <img src={src} alt={`${photo.source} photo`} loading={large ? "eager" : "lazy"} onError={() => setFailed(src)} className={large ? "max-h-[75vh] w-full object-contain" : "h-full w-full object-cover"} />;
}

export function PhotoGallery({ merchantId }: { merchantId: string }) {
  const { user } = useAuth();
  const [selected, setSelected] = useState<string | null>(null);
  const { data: photos = [], isPending, isError, refetch } = useQuery({
    queryKey: ["merchant-photos", merchantId, user?.id ?? "guest"],
    queryFn: async (): Promise<Photo[]> => {
      if (!user) return [];
      const reviewPhotos = async (): Promise<Photo[]> => {
        const { data: reviews, error } = await supabase.from("merchant_reviews").select("id").eq("merchant_id", merchantId);
        if (error) throw error;
        if (!reviews?.length) return [];
        const { data, error: photoError } = await supabase.from("review_photos").select("id, photo_url").in("review_id", reviews.map(r => r.id)).order("id").limit(20);
        if (photoError) throw photoError;
        return (data ?? []).map(p => ({ id: p.id, url: p.photo_url, type: "image", source: "Customer review" }));
      };
      const businessPhotos = async (): Promise<Photo[]> => {
        if (!user) return [];
        const { data, error } = await supabase.rpc("get_business_profile_photos", { p_merchant_id: merchantId });
        if (error) throw error;
        return (data ?? []).map(p => ({ id: p.id, path: p.media_path, url: p.media_url, type: "image", source: "Business update" }));
      };
      const businessVideos = async (): Promise<Photo[]> => {
        const { data: merchant, error: merchantError } = await supabase.from("merchants_public").select("user_id").eq("id", merchantId).maybeSingle();
        if (merchantError) throw merchantError;
        if (!merchant?.user_id) return [];
        // Same author/business scope as the image RPC; Community RLS still enforces blocks and bans.
        const { data, error } = await supabase.from("community_posts").select("id, media_path, media_url")
          .eq("author_id", merchant.user_id).eq("media_type", "video").eq("is_hidden", false)
          .or(`merchant_id.is.null,merchant_id.eq.${merchantId}`).order("created_at", { ascending: false }).order("id", { ascending: false }).limit(20);
        if (error) throw error;
        return (data ?? []).map(p => ({ id: p.id, path: p.media_path, url: p.media_url, type: "video", source: "Business update" }));
      };
      const [business, videos, reviews] = await Promise.all([businessPhotos(), businessVideos(), reviewPhotos()]);
      const seen = new Set<string>();
      return [...business, ...videos, ...reviews].filter(p => {
        const key = p.path || p.url;
        if (!key || seen.has(key)) return false;
        seen.add(key); return true;
      });
    },
    staleTime: 60 * 1000,
  });
  if (isPending) return <p role="status" className="text-sm text-muted-foreground">Loading photos/videos…</p>;
  if (isError) return <div role="alert" className="text-sm">Could not load photos/videos. <Button variant="link" onClick={() => refetch()}>Try again</Button></div>;
  const index = photos.findIndex(p => p.id === selected);
  return <>
    {!photos.length ? <p className="text-sm text-muted-foreground">No photos or videos to show yet.</p> : <div className="flex gap-3 overflow-x-auto pb-2">
      {photos.map(p => <button key={p.id} aria-label={`View ${p.source.toLowerCase()} ${p.type === "video" ? "video" : "photo"}`} onClick={() => setSelected(p.id)} className="h-32 w-32 shrink-0 overflow-hidden rounded-xl border border-border transition-colors hover:border-primary focus-visible:outline focus-visible:outline-primary"><PhotoImage photo={p} /></button>)}
    </div>}
    {!user && <p className="mt-2 text-xs text-muted-foreground">Sign in to see photos and videos shared by this business in Community.</p>}
    <Dialog open={index >= 0} onOpenChange={open => !open && setSelected(null)}>
      <DialogContent className="max-w-4xl">
        <DialogTitle>Business photos/videos</DialogTitle>
        <DialogDescription>{index >= 0 ? `${photos[index].source} · ${index + 1} of ${photos.length}` : "Photos/videos viewer"}</DialogDescription>
        {index >= 0 && <PhotoImage key={photos[index].id} photo={photos[index]} large />}
        <div className="flex justify-between">
          <Button variant="outline" aria-label="Previous photo or video" disabled={index <= 0} onClick={() => setSelected(photos[index - 1].id)}><ChevronLeft /></Button>
          <Button variant="outline" aria-label="Next photo or video" disabled={index < 0 || index >= photos.length - 1} onClick={() => setSelected(photos[index + 1].id)}><ChevronRight /></Button>
        </div>
      </DialogContent>
    </Dialog>
  </>;
}
