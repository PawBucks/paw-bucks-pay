import { describe, expect, it } from "vitest";
import { isOwnerDesktopPath, isPetOwnerDesktopAccount } from "@/lib/petOwnerDesktop";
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
  it.each(["/", "/auth", "/merchant-dashboard", "/merchant/scheduling", "/merchant/123", "/vet-dashboard", "/brand-dashboard", "/admin/dashboard", "/pay/123", "/pet-id/public/token", "/community-other", "/book/slug"])("preserves the existing presentation at %s", path => {
    expect(isOwnerDesktopPath(path)).toBe(false);
  });
});