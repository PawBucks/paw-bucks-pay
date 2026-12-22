import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";
import MerchantOnboarding from "@/pages/MerchantOnboarding";
import { completeMerchantOnboarding } from "../../supabase/functions/complete-merchant-onboarding/complete";

const mocks = vi.hoisted(() => ({ from: vi.fn(), invoke: vi.fn(), rpc: vi.fn(), navigate: vi.fn(), error: vi.fn(), clear: vi.fn(), user: { id: "caller", user_metadata: {} } }));
vi.mock("@/hooks/useAuth", () => ({ useAuth: () => ({ user: mocks.user, loading: false }) }));
vi.mock("@/hooks/useGeocoding", () => ({ useGeocoding: () => ({ geocodeAddress: vi.fn().mockResolvedValue(null) }) }));
vi.mock("@/lib/userAccessCache", () => ({ clearUserAccessCache: mocks.clear }));
vi.mock("@/components/SEO", () => ({ SEO: () => null }));
vi.mock("@/components/shared/MerchantTermsOfService", () => ({ MerchantTermsOfService: ({ onAgreeChange }: any) => <button type="button" onClick={() => onAgreeChange(true)}>Agree to terms</button> }));
vi.mock("react-router-dom", async (original) => ({ ...await original<any>(), useNavigate: () => mocks.navigate }));
vi.mock("@/integrations/supabase/client", () => ({ supabase: { from: mocks.from, rpc: mocks.rpc, functions: { invoke: mocks.invoke } } }));
vi.mock("sonner", () => ({ toast: { error: mocks.error, info: vi.fn(), success: vi.fn() } }));

function builder(data: any, error: any = null) {
  const b: any = { select: vi.fn(), eq: vi.fn(), update: vi.fn(), insert: vi.fn(), single: vi.fn(), maybeSingle: vi.fn(), then: (resolve: any) => Promise.resolve({ data, error }).then(resolve) };
  for (const key of ["select", "eq", "update", "insert"]) b[key].mockReturnValue(b);
  b.single.mockResolvedValue({ data, error }); b.maybeSingle.mockResolvedValue({ data, error });
  return b;
}

describe("secure merchant account completion", () => {
  it("changes only the verified caller after an owned merchant exists", async () => {
    const merchant = builder({ id: "business" }), vet = builder(null), profile = builder({ user_type: "pet_owner" });
    const from = vi.fn((table) => ({ merchants: merchant, partner_vets: vet, profiles: profile }[table]));
    expect(await completeMerchantOnboarding({ from }, "caller")).toEqual({ status: 200, success: true });
    expect(merchant.eq).toHaveBeenCalledWith("user_id", "caller");
    expect(profile.update).toHaveBeenCalledWith({ user_type: "merchant" });
    expect(profile.eq).toHaveBeenCalledWith("id", "caller");
    expect(profile.eq).toHaveBeenCalledWith("user_type", "pet_owner");
  });
  it("denies account conversion without an owned business", async () => {
    const from = vi.fn(() => builder(null));
    expect((await completeMerchantOnboarding({ from }, "caller")).status).toBe(403);
    expect(from).toHaveBeenCalledTimes(1);
  });
  it.each(["merchant", "admin", "brand"])("preserves %s accounts on retries", async (user_type) => {
    const profile = builder({ user_type });
    const from = (table: string) => table === "profiles" ? profile : builder(table === "merchants" ? { id: "business" } : null);
    expect((await completeMerchantOnboarding({ from }, "caller")).success).toBe(true);
    expect(profile.update).not.toHaveBeenCalled();
  });
  it("keeps veterinary accounts on veterinary onboarding", async () => {
    const from = vi.fn(() => builder({ id: "record" }));
    expect((await completeMerchantOnboarding({ from }, "caller")).status).toBe(409);
    expect(from).not.toHaveBeenCalledWith("profiles");
  });
  it("does not claim completion when the protected update fails", async () => {
    const from = (table: string) => builder(table === "merchants" ? { id: "business" } : null);
    const profile = builder({ user_type: "pet_owner" });
    profile.update.mockReturnValue(builder(null, { message: "failure" }));
    await expect(completeMerchantOnboarding({ from: (table: string) => table === "profiles" ? profile : from(table) }, "caller")).rejects.toThrow("Unable to finish");
  });
});

describe("merchant signup form", () => {
  let merchant: any;
  beforeEach(() => {
    vi.clearAllMocks();
    merchant = builder(null);
    merchant.insert.mockReturnValue(builder({ id: "new-business" }));
    mocks.from.mockImplementation((table) => table === "merchants" ? merchant : builder(table === "profiles" ? { user_type: "pet_owner" } : null));
    mocks.rpc.mockResolvedValue({ data: "test-business", error: null });
    mocks.invoke.mockResolvedValue({ data: { success: true }, error: null });
  });
  async function submit() {
    render(<MemoryRouter><MerchantOnboarding /></MemoryRouter>);
    fireEvent.change(screen.getByLabelText("Business Name *"), { target: { value: "Test Groomer" } });
    for (const [label, value] of [["Contact Person *", "Test Owner"], ["Phone Number *", "3105550100"], ["Street Address *", "123 Test Street"], ["City *", "Los Angeles"], ["State *", "CA"], ["ZIP Code *", "90012"]]) fireEvent.change(screen.getByLabelText(label), { target: { value } });
    fireEvent.click(screen.getByRole("button", { name: "Grooming Salon" }));
    fireEvent.click(screen.getByRole("button", { name: "Agree to terms" }));
    fireEvent.click(screen.getByRole("button", { name: "Create Business Profile" }));
    await waitFor(() => expect(mocks.invoke).toHaveBeenCalled());
  }
  it("saves first, completes on the server, and refreshes dashboard access", async () => {
    await submit();
    await waitFor(() => expect(mocks.navigate).toHaveBeenCalledWith("/merchant-dashboard"));
    expect(merchant.insert.mock.invocationCallOrder[0]).toBeLessThan(mocks.invoke.mock.invocationCallOrder[0]);
    expect(mocks.invoke).toHaveBeenCalledWith("complete-merchant-onboarding", { body: {} });
    expect(mocks.clear).toHaveBeenCalledWith("caller");
    expect(mocks.from.mock.calls.filter(([table]) => table === "profiles")).toHaveLength(1);
  });
  it("retries a saved business without inserting a duplicate", async () => {
    merchant.maybeSingle.mockResolvedValue({ data: { id: "saved-business" }, error: null });
    await submit();
    await waitFor(() => expect(mocks.navigate).toHaveBeenCalledWith("/merchant-dashboard"));
    expect(merchant.insert).not.toHaveBeenCalled();
  });
  it("keeps setup retryable if server completion fails", async () => {
    mocks.invoke.mockResolvedValue({ data: null, error: new Error("failure") });
    await submit();
    await waitFor(() => expect(mocks.error).toHaveBeenCalledWith(expect.stringContaining("submit again to retry")));
    expect(mocks.navigate).not.toHaveBeenCalledWith("/merchant-dashboard");
    expect(screen.getByRole("button", { name: "Create Business Profile" })).toBeEnabled();
  });
});