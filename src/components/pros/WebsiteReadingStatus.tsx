import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";

type Progress = { total: number; read: number; with_prices: number; with_hours: number; waiting: number; unreadable: number; last_read: string | null };
const n = (v?: number) => (v ?? 0).toLocaleString("en-US");

/** How much of the public directory search can describe from businesses' own websites. */
export function WebsiteReadingStatus() {
  const { data, error } = useQuery({
    queryKey: ["admin-pet-pros", "website-reading"],
    queryFn: async () => { const r = await supabase.rpc("pet_pro_site_progress"); if (r.error) throw r.error; return r.data as unknown as Progress; },
  });
  return (
    <section aria-label="Website reading" className="space-y-3">
      <h3 className="font-semibold">Website reading</h3>
      {error && <p role="alert">Unable to load website reading progress.</p>}
      {data && (
        <>
          <dl className="grid grid-cols-2 gap-4 sm:grid-cols-5">
            {([["Websites read", `${n(data.read)} of ${n(data.total)}`], ["With prices", n(data.with_prices)], ["With hours", n(data.with_hours)], ["Waiting", n(data.waiting)], ["Could not read", n(data.unreadable)]] as const).map(([k, v]) => (
              <div key={k}><dt className="text-sm text-muted-foreground">{k}</dt><dd className="text-lg font-semibold tabular-nums">{v}</dd></div>
            ))}
          </dl>
          <p className="text-sm text-muted-foreground">
            Search uses the services, products, prices and hours on each business's own website. Websites are re-read about every 30 days, and new listings are picked up by an hourly check. Sites that ask not to be read are skipped.
            {data.last_read && ` Last read ${new Date(data.last_read).toLocaleString("en-US", { timeZone: "America/New_York", dateStyle: "medium", timeStyle: "short" })} ET.`}
          </p>
        </>
      )}
    </section>
  );
}
