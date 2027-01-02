import { describe, expect, it } from "vitest";
import { isGuestDesktopPath, isOwnerDesktopPath, isPetOwnerDesktopAccount } from "@/lib/petOwnerDesktop";
import type { UserAccessInfo } from "@/lib/userAccessCache";

const owner: UserAccessInfo = { user_type: "pet_owner", system_roles: ["user"], is_merchant: false, is_vet: false, has_pets: true, has_shared_pets: false };

describe("pet owner desktop scope", () => {
  it("applies to confirmed pet owners, including shared-pet members", () => {
    expect(isPetOwnerDesktopAccount(owner)).toBe(true);
    expect(isPetOwnerDesktopAccount({ ...owner, has_pets: false, has_shared_pets: true })).toBe(true);
  });
  it.each(["merchant", "vet", "brand", "admin", "superadmin"])("leaves %s accounts untouched", role => {
    expect(isPetOwnerDesktopAccount({ ...owner, user_type: role })).toBe(false);
    expect(isPetOwnerDesktopAccount({ ...owner, system_roles: [role] })).toBe(false);
  });
  it("does not guess owner status when access is missing or belongs to a business", () => {
    expect(isPetOwnerDesktopAccount(undefined)).toBe(false);
    expect(isPetOwnerDesktopAccount({ ...owner, user_type: null })).toBe(false);
    expect(isPetOwnerDesktopAccount({ ...owner, is_merchant: true })).toBe(false);
    expect(isPetOwnerDesktopAccount({ ...owner, is_vet: true })).toBe(false);
  });
  it.each(["/home", "/community", "/pets/pet-id", "/discover", "/care", "/care-card/pet-id", "/wallet", "/pet-store/item", "/my-bookings", "/profile"])("includes the consumer screen %s", path => {
    expect(isOwnerDesktopPath(path)).toBe(true);
  });
  it.each(["/directory", "/scan", "/pros/listing", "/merchant/00000000-0000-4000-8000-000000000123", "/storefront/account", "/store/account", "/book/slug", "/pay/123", "/invoice/id/pay", "/cat-breeds/siamese", "/breeds/poodle", "/pet-care/los-angeles", "/guides/pet-friendly-los-angeles", "/petfest/rsvp", "/create-pet-profile", "/vet-loan/apply", "/welcome", "/about", "/privacy", "/terms", "/saved", "/checkin"])("keeps the owner desktop experience at %s", path => {
    expect(isOwnerDesktopPath(path)).toBe(true);
  });
  it.each(["/", "/auth", "/merchant-dashboard", "/merchant/scheduling", "/merchant/workspace", "/merchant/business-profile", "/merchant/123", "/merchant/market", "/merchant-onboarding", "/merchant-analytics", "/vet-dashboard", "/brand-dashboard", "/admin/dashboard", "/admin-invoice/id/pay", "/pet-id/public/token", "/petfest/passport/print", "/community-other"])("preserves the existing presentation at %s", path => {
    expect(isOwnerDesktopPath(path)).toBe(false);
  });
  it.each(["/discover", "/merchant/00000000-0000-4000-8000-000000000123", "/pros/listing", "/directory", "/storefront/account", "/store/account", "/guides/wellness-plans-comparison", "/breeds/poodle", "/cat-breeds", "/pet-care/los-angeles", "/lost-pets/post", "/pet-store/item"])("shows signed-out visitors the desktop frame at %s", path => {
    expect(isGuestDesktopPath(path)).toBe(true);
  });
  it.each(["/", "/auth", "/merchants", "/merchant/workspace", "/merchant-dashboard", "/vet-dashboard", "/admin", "/home", "/wallet", "/invoice/id/pay", "/pay/123", "/pet-id/public/token"])("keeps the existing signed-out presentation at %s", path => {
    expect(isGuestDesktopPath(path)).toBe(false);
  });
});
