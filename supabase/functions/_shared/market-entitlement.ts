// Server-side check that a merchant holds an active paid Merchant Market service.
// deno-lint-ignore no-explicit-any
export async function hasActiveMarketService(admin: any, merchantId: string, serviceNames: string[]): Promise<boolean> {
  const { data } = await admin
    .from("merchant_service_purchases")
    .select("id, expires_at, merchant_market_services!inner(name)")
    .eq("merchant_id", merchantId)
    .eq("status", "active")
    .in("merchant_market_services.name", serviceNames);
  const now = Date.now();
  return (data ?? []).some((p: { expires_at: string | null }) => !p.expires_at || new Date(p.expires_at).getTime() > now);
}
