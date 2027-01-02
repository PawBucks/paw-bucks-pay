import type { UserAccessInfo } from "@/lib/userAccessCache";

// An explicit consumer allowlist keeps public landing pages and every
// business workspace outside this presentation-only layout.
const ownerPaths = ["/home", "/community", "/pets", "/discover", "/care", "/care-card", "/wallet", "/pawbucks/wallet", "/pawbucks/redeem", "/profile", "/pet-store", "/lost-pets", "/my-bookings", "/bookings", "/my-quotes", "/activity", "/receipt", "/my-deals", "/my-subscriptions", "/notification-preferences", "/notifications", "/spending-breakdown", "/pet-health", "/pet-id", "/pet-timeline", "/badges", "/referrals", "/savings", "/loyalty", "/loyalty-cards"];
const additionalOwnerPaths = ["/directory", "/scan", "/pros", "/storefront", "/store", "/book", "/checkin", "/about", "/privacy", "/terms", "/guides", "/pet-care", "/breeds", "/cat-breeds", "/petfest", "/pay", "/saved", "/create-pet-profile", "/subscription-success", "/checkout-success", "/invoice", "/vet-loan/apply", "/pet-personality-quiz", "/welcome", "/settings", "/install"];

// Public browsing pages that signed-out visitors see in the same desktop frame.
const guestPaths = ["/discover", "/directory", "/pros", "/storefront", "/store", "/guides", "/breeds", "/cat-breeds", "/pet-care", "/lost-pets", "/pet-store"];

const isUnder = (path: string, roots: string[]) => roots.some(p => path === p || path.startsWith(`${p}/`));
// /merchant/:id is a consumer profile, not the merchant's /merchant/* workspace.
const isBusinessProfile = (path: string) => /^\/merchant\/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\/?$/i.test(path);

export function isGuestDesktopPath(path: string): boolean {
  return isBusinessProfile(path) || isUnder(path, guestPaths);
}

export function isOwnerDesktopPath(path: string): boolean {
  return (isBusinessProfile(path) || isUnder(path, [...ownerPaths, ...additionalOwnerPaths])) &&
    !path.startsWith("/pet-id/public/") && path !== "/petfest/passport/print";
}

export function isPetOwnerDesktopAccount(info: UserAccessInfo | undefined): boolean {
  return !!info && info.user_type === "pet_owner" && !info.is_merchant && !info.is_vet &&
    !info.system_roles.some(r => ["admin", "superadmin", "merchant", "vet", "brand"].includes(r));
}