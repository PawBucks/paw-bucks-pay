import { useQuery } from "@tanstack/react-query";
import { Clock } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { Badge } from "@/components/ui/badge";
import { checkedLabel, openNowLabel } from "@/lib/careSearch";
import { formatMerchantTime } from "@/lib/timezone";

type Details = { checked_at: string; open_now: boolean | null; hours: { d: number; o: string; c: string }[] | null; prices: { label: string; price: number; page_url: string }[] };
const DAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
const span = (o: string, c: string) => (o === "00:00" && c === "23:59" ? "Open 24 hours" : `${formatMerchantTime(o)} to ${formatMerchantTime(c)}`);

/** Prices and hours read from the business's own website. Hidden until there is something to show. */
export function ProWebsiteDetails({ listingId, websiteUrl }: { listingId: string; websiteUrl?: string | null }) {
  const { data } = useQuery({
    queryKey: ["pet-pro-site", listingId],
    staleTime: 5 * 60_000,
    queryFn: async () => {
      const { data, error } = await supabase.rpc("get_pet_pro_site_details", { _listing_id: listingId });
      if (error) throw error;
      return data as unknown as Details | null;
    },
  });
  if (!data || (!data.prices?.length && !data.hours?.length)) return null;
  return (
    <section aria-label="From their website" className="border border-border rounded-md bg-card p-5 space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="font-semibold">From their website</h2>
        {data.open_now != null && <Badge variant={data.open_now ? "default" : "outline"}>{openNowLabel(data.open_now)}</Badge>}
      </div>
      {data.prices?.length > 0 && (
        <div>
          <h3 className="mb-2 text-sm font-medium">Listed prices</h3>
          <ul className="divide-y divide-border">
            {data.prices.map((x, i) => (
              <li key={i} className="flex justify-between gap-4 py-2 text-sm"><span className="min-w-0 [overflow-wrap:anywhere]">{x.label}</span><span className="shrink-0 font-medium tabular-nums">${Number(x.price).toFixed(2)}</span></li>
            ))}
          </ul>
        </div>
      )}
      {!!data.hours?.length && (
        <div>
          <h3 className="mb-2 flex items-center gap-2 text-sm font-medium"><Clock className="h-4 w-4 text-primary" aria-hidden="true" />Listed hours</h3>
          <dl className="grid max-w-sm grid-cols-[auto_1fr] gap-x-6 gap-y-1 text-sm">
            {DAYS.map((day, d) => {
              const open = data.hours!.filter((h) => h.d === d);
              return <div key={day} className="contents"><dt className="text-muted-foreground">{day}</dt><dd>{open.length ? open.map((h) => span(h.o, h.c)).join(", ") : "Closed"}</dd></div>;
            })}
          </dl>
        </div>
      )}
      <p className="text-xs text-muted-foreground">
        Read from {websiteUrl ? <a className="underline" href={websiteUrl} target="_blank" rel="noopener noreferrer">the business's website</a> : "the business's website"}, {checkedLabel(data.checked_at)}. Prices and hours can change, and holidays are not included, so confirm before you go.
      </p>
    </section>
  );
}
