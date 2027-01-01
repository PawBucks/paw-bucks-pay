import { useQuery } from "@tanstack/react-query";
import { Link } from "react-router-dom";
import { supabase } from "@/integrations/supabase/client";
import { Megaphone, ArrowUpRight } from "lucide-react";
import { PromotedBadge } from "./PromotedBadge";
import { CommunityMedia } from "@/components/community/CommunityMedia";
import { cn } from "@/lib/utils";

const fmt = (s: string) => new Date(s).toLocaleDateString("en-US", { timeZone: "America/New_York", month: "short", day: "numeric" });

/** Active updates from one business (profile) or recent updates from all businesses (feed). */
export function BusinessUpdates({ merchantId, limit = 3, title = "Latest updates" }: { merchantId?: string; limit?: number; title?: string }) {
  const { data = [] } = useQuery({
    queryKey: ["business-updates", merchantId ?? "all", limit],
    queryFn: async () => {
      let q = supabase.from("merchant_updates").select("id, title, body, link_url, created_at, merchant_id, is_promoted, merchants:merchants_public(business_name), community_posts(id, likes_count, comments_count, media_path, media_url, media_type)").eq("is_hidden", false).order("created_at", { ascending: false }).limit(limit);
      if (merchantId) q = q.eq("merchant_id", merchantId);
      const { data } = await q;
      return (data ?? []) as any[];
    },
  });
  if (!data.length) return null;
  return (
    <section className="space-y-3">
      <h2 className="font-semibold text-sm flex items-center gap-2"><Megaphone className="h-4 w-4 text-primary" />{title}</h2>
      {data.map(u => (
        <article key={u.id} className={cn("rounded-lg p-3 text-sm", u.is_promoted ? "promoted-post" : "border bg-card")}>
          {u.is_promoted && <PromotedBadge className="mb-2" />}
          {!merchantId && <Link to={`/merchant/${u.merchant_id}`} className="block text-xs text-primary font-medium">{u.merchants?.business_name}</Link>}
          {(() => { const p = Array.isArray(u.community_posts) ? u.community_posts[0] : u.community_posts; return p?.media_type === "image" ? <CommunityMedia path={p.media_path} url={p.media_url} className="mb-3 rounded-lg" /> : null; })()}
          <p className="font-medium break-words">{u.title}</p>
          <p className="text-muted-foreground whitespace-pre-line break-words mt-1">{u.body}</p>
          <div className="flex justify-between items-center mt-2 text-xs text-muted-foreground">
            <span>{fmt(u.created_at)}</span>
            {(() => { const p = Array.isArray(u.community_posts) ? u.community_posts[0] : u.community_posts; return p ? <Link to={`/community#${p.id}`} className="text-primary">{p.likes_count} likes · {p.comments_count} comments</Link> : null; })()}
            {u.link_url && <a href={u.link_url} target="_blank" rel="noopener noreferrer nofollow" className="text-primary inline-flex items-center gap-1">Learn more<ArrowUpRight className="h-3 w-3" /></a>}
          </div>
        </article>
      ))}
    </section>
  );
}
