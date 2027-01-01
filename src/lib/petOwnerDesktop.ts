import type { UserAccessInfo } from "@/lib/userAccessCache";

// An explicit consumer allowlist keeps public landing pages, checkout and every
// business workspace outside this presentation-only layout.
const ownerPaths = ["/home", "/community", "/pets", "/discover", "/care", "/care-card", "/wallet", "/pawbucks/wallet", "/pawbucks/redeem", "/profile", "/pet-store", "/lost-pets", "/my-bookings", "/bookings", "/my-quotes", "/activity", "/receipt", "/my-deals", "/my-subscriptions", "/notification-preferences", "/notifications", "/spending-breakdown", "/pet-health", "/pet-id", "/pet-timeline", "/badges", "/referrals", "/savings", "/loyalty", "/loyalty-cards"];

export function isOwnerDesktopPath(path: string): boolean {
  return ownerPaths.some(p => path === p || path.startsWith(`${p}/`)) && !path.startsWith("/pet-id/public/");
}

export function isPetOwnerDesktopAccount(info: UserAccessInfo | undefined): boolean {
  return !!info && info.user_type === "pet_owner" && !info.is_merchant && !info.is_vet &&
    !info.system_roles.some(r => ["admin", "superadmin", "merchant", "vet", "brand"].includes(r));
}