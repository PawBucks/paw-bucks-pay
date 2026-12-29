import { supabase } from "@/integrations/supabase/client";
import type { DirectoryPro } from "@/lib/petPros";
import { fetchAllRows } from "@/lib/fetchAllRows";
import { areaAddressFilter, prosInArea, type Area } from "@/lib/areas";

const LISTING_FIELDS = "id,business_name,category,address,phone,website_url,latitude,longitude,source_url,instagram_url,facebook_url,tiktok_url,booking_url";
export type ListingRow = { id: string; business_name: string; category: string; address: string | null; phone: string | null; website_url: string | null; latitude: number | null; longitude: number | null; source_url: string | null; instagram_url: string | null; facebook_url: string | null; tiktok_url: string | null; booking_url: string | null };
export const toPublicPro = (p: ListingRow): DirectoryPro => ({ id: p.id, name: p.business_name, category: p.category, address: p.address, phone: p.phone, website: p.website_url, latitude: p.latitude, longitude: p.longitude, network: "public", href: `/pros/${p.id}`, sourceUrl: p.source_url, instagram: p.instagram_url, facebook: p.facebook_url, tiktok: p.tiktok_url, booking: p.booking_url });
/** Unclaimed public listings that visitors may see. */
export const visibleListings = () => supabase.from("public_pet_pros").select(LISTING_FIELDS, { count: "exact" }).eq("is_hidden", false).eq("reuse_confirmed", true).is("linked_merchant_id", null).is("linked_vet_id", null);
/** PawBucks network businesses and clinics. */
export async function loadNetworkPros(): Promise<DirectoryPro[]> {
  const [merchants, vets] = await Promise.all([
    fetchAllRows((from, to) => supabase.from("merchants_public").select("id,business_name,business_type,business_categories,logo_url,address,phone,website_url,latitude,longitude").order("id").range(from, to)),
    fetchAllRows((from, to) => supabase.from("partner_vets_public").select("id,name,clinic_name,location,website_url").order("id").range(from, to)),
  ]);
  return [
    ...merchants.map((p) => ({ id: p.id ?? "", name: p.business_name ?? "", category: p.business_type ?? "other", categories: p.business_categories ?? [], logo: p.logo_url, address: p.address, phone: p.phone, website: p.website_url, latitude: p.latitude, longitude: p.longitude, network: "pawbucks" as const, href: `/merchant/${p.id}` })),
    ...vets.map((p) => ({ id: p.id ?? "", name: p.clinic_name || p.name || "Veterinary clinic", category: "veterinary", address: p.location, website: p.website_url, network: "pawbucks" as const })),
  ].sort((a, b) => a.name.localeCompare(b.name));
}
/** Every visible business in one city or neighborhood, PawBucks members first. */
export async function loadAreaPros(area: Area): Promise<DirectoryPro[]> {
  const [network, external] = await Promise.all([
    loadNetworkPros(),
    fetchAllRows<ListingRow>((from, to) => visibleListings().or(areaAddressFilter(area)).order("business_name").order("id").range(from, to)),
  ]);
  return prosInArea(area, [...network, ...external.map(toPublicPro)]);
}
