import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { BusinessUpdateComposer } from "@/components/business/BusinessUpdateComposer";

const h = vi.hoisted(() => ({ status: {} as Record<string, unknown>, rpc: vi.fn(), insert: vi.fn(), upload: vi.fn(), remove: vi.fn() }));
vi.mock("@/hooks/useAuth", () => ({ useAuth: () => ({ user: { id: "owner" } }) }));
vi.mock("@/components/merchant/ServicePurchaseDialog", () => ({
  ServicePurchaseDialog: ({ open, service }: { open: boolean; service: { name: string } | null }) => open ? <div role="dialog">{service?.name}</div> : null,
}));
vi.mock("@/integrations/supabase/client", () => ({
  supabase: {
    rpc: h.rpc,
    storage: { from: () => ({ upload: h.upload, remove: h.remove }) },
    from: (table: string) => table === "merchant_updates" ? { insert: h.insert } : {
      select: () => ({ not: () => ({ eq: () => Promise.resolve({ error: null, data: [
        { id: "a", name: "One post", price_usd: 10, price_pawbucks: 5000, billing_type: "one_time", entitlement_key: "business_update_credit", features: [] },
        { id: "b", name: "Unlimited", price_usd: 50, price_pawbucks: 25000, billing_type: "monthly", entitlement_key: "business_update_unlimited", features: [] },
      ] }) }) }),
    },
  },
}));

const base = { can_post: true, free_available: false, next_free_at: "2027-01-22T06:18:12Z", credits: 0, plan: null };
const view = (status: object) => {
  h.status = { ...base, ...status };
  render(<MemoryRouter><QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}><BusinessUpdateComposer merchantId="m" updates={[]} onRemove={() => {}} /></QueryClientProvider></MemoryRouter>);
};
const fill = () => {
  fireEvent.change(screen.getByLabelText("Update title"), { target: { value: "Openings" } });
  fireEvent.change(screen.getByLabelText("Update message"), { target: { value: "Saturday" } });
};

describe("Business Update allowance", () => {
  beforeEach(() => {
    h.rpc.mockReset().mockImplementation(() => Promise.resolve({ data: h.status, error: null }));
    h.insert.mockReset().mockResolvedValue({ error: null });
    h.upload.mockReset().mockResolvedValue({ error: null });
    h.remove.mockReset().mockResolvedValue({ error: null });
    vi.stubGlobal("URL", Object.assign(URL, { createObjectURL: vi.fn(() => "blob:photo-preview"), revokeObjectURL: vi.fn() }));
  });

  it("posts the free update without the Promoted request", async () => {
    view({ free_available: true });
    const button = await screen.findByRole("button", { name: "Post free update" });
    fill(); fireEvent.click(button);
    await waitFor(() => expect(h.insert).toHaveBeenCalledWith(expect.objectContaining({ merchant_id: "m", is_promoted: false })));
  });

  it("offers $10 and $50 options and no free post once the allowance is used", async () => {
    view({});
    fireEvent.click(await screen.findByRole("button", { name: "Promote 1 post · $10" }));
    expect(screen.getByRole("dialog")).toHaveTextContent("One post");
    expect(screen.getByRole("button", { name: "Go unlimited · $50/month" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /^Post / })).toBeNull();
  });

  it("lets a business choose its paid credit while the free post is available", async () => {
    view({ free_available: true, credits: 1 });
    const button = await screen.findByRole("button", { name: "Post promoted update" });
    fill(); fireEvent.click(button);
    await waitFor(() => expect(h.insert).toHaveBeenCalledWith(expect.objectContaining({ is_promoted: true })));
  });

  it("cancels an active plan's renewal", async () => {
    view({ plan: { expires_at: "2027-01-30T18:00:00Z", auto_renew: true, can_renew: true, price_usd: 50 } });
    fireEvent.click(await screen.findByRole("button", { name: "Cancel plan" }));
    await waitFor(() => expect(h.rpc).toHaveBeenCalledWith("set_business_update_auto_renew", { p_enabled: false }));
  });
  it("uploads an attached photo and saves its path with the update", async () => {
    view({ free_available: true });
    const button = await screen.findByRole("button", { name: "Post free update" });
    fill();
    const photo = new File(["photo"], "cat.jpg", { type: "image/jpeg" });
    fireEvent.change(screen.getByLabelText("Photo (optional)"), { target: { files: [photo] } });
    expect(await screen.findByAltText("Update photo preview")).toBeInTheDocument();
    fireEvent.click(button);
    await waitFor(() => expect(h.insert).toHaveBeenCalledWith(expect.objectContaining({ photo_path: expect.stringMatching(/^owner\/.+\.jpg$/) })));
    expect(h.upload).toHaveBeenCalledWith(expect.stringMatching(/^owner\//), photo);
  });

  it("removes an orphan upload and keeps the draft when posting fails", async () => {
    h.insert.mockResolvedValue({ error: { message: "BUSINESS_UPDATE_PAYMENT_REQUIRED" } });
    view({ free_available: true });
    const button = await screen.findByRole("button", { name: "Post free update" });
    fill();
    fireEvent.change(screen.getByLabelText("Photo (optional)"), { target: { files: [new File(["photo"], "cat.png", { type: "image/png" })] } });
    fireEvent.click(button);
    await waitFor(() => expect(h.remove).toHaveBeenCalledWith([expect.stringMatching(/^owner\/.+\.png$/)]));
    expect(screen.getByLabelText("Update title")).toHaveValue("Openings");
    expect(screen.getByAltText("Update photo preview")).toBeInTheDocument();
  });

  it("does not publish when upload fails", async () => {
    h.upload.mockResolvedValue({ error: { message: "Upload failed" } });
    view({ free_available: true });
    const button = await screen.findByRole("button", { name: "Post free update" });
    fill();
    fireEvent.change(screen.getByLabelText("Photo (optional)"), { target: { files: [new File(["photo"], "cat.png", { type: "image/png" })] } });
    fireEvent.click(button);
    await waitFor(() => expect(h.remove).toHaveBeenCalled());
    expect(h.insert).not.toHaveBeenCalled();
  });

  it("rejects video attachments", async () => {
    view({ free_available: true });
    await screen.findByRole("button", { name: "Post free update" });
    fireEvent.change(screen.getByLabelText("Photo (optional)"), { target: { files: [new File(["video"], "cat.mp4", { type: "video/mp4" })] } });
    expect(screen.queryByAltText("Update photo preview")).toBeNull();
    expect(h.upload).not.toHaveBeenCalled();
  });

});
