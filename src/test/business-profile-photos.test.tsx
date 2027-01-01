import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { PhotoGallery } from "@/components/merchant/PhotoGallery";

const h = vi.hoisted(() => ({ signed: true, reviews: [] as any[], photos: [] as any[], business: [] as any[], rpc: vi.fn(), sign: vi.fn() }));
vi.mock("@/hooks/useAuth", () => ({ useAuth: () => ({ user: h.signed ? { id: "viewer" } : null }) }));
vi.mock("@/integrations/supabase/client", () => ({ supabase: {
  rpc: h.rpc,
  storage: { from: () => ({ createSignedUrl: h.sign }) },
  from: (table: string) => ({ select: () => table === "merchant_reviews" ? { eq: () => Promise.resolve({ data: h.reviews }) } : { in: () => ({ order: () => ({ limit: () => Promise.resolve({ data: h.photos }) }) }) } }),
} }));
const view = () => render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}><PhotoGallery merchantId="business" /></QueryClientProvider>);

describe("Business profile Photos", () => {
  beforeEach(() => {
    h.signed = true; h.reviews = []; h.photos = []; h.business = [{ id: "post", media_path: "owner/photo.jpg", media_url: null }];
    h.rpc.mockReset().mockImplementation(() => Promise.resolve({ data: h.business }));
    h.sign.mockReset().mockResolvedValue({ data: { signedUrl: "https://example.invalid/signed-photo" } });
  });
  it("shows business photos even when there are no reviews", async () => {
    view();
    const button = await screen.findByRole("button", { name: "View business update photo" });
    expect(await screen.findByAltText("Business update photo")).toHaveAttribute("src", "https://example.invalid/signed-photo");
    expect(h.rpc).toHaveBeenCalledWith("get_business_profile_photos", { p_merchant_id: "business" });
    fireEvent.click(button);
    expect(await screen.findByRole("dialog")).toHaveTextContent("Business update · 1 of 1");
  });
  it("keeps review photos and navigates between both sources", async () => {
    h.reviews = [{ id: "review" }]; h.photos = [{ id: "review-photo", photo_url: "https://example.invalid/review-photo" }];
    view(); fireEvent.click(await screen.findByRole("button", { name: "View business update photo" }));
    fireEvent.click(screen.getByRole("button", { name: "Next photo" }));
    expect(screen.getByRole("dialog")).toHaveTextContent("Customer review · 2 of 2");
    expect(screen.getByRole("button", { name: "Next photo" })).toBeDisabled();
  });
  it("never requests Community photos for a guest", async () => {
    h.signed = false; view();
    await screen.findByText("No photos to show yet.");
    expect(h.rpc).not.toHaveBeenCalled(); expect(h.sign).not.toHaveBeenCalled();
  });
  it("shows a retry when the photo list fails", async () => {
    h.rpc.mockResolvedValue({ error: new Error("denied") }); view();
    expect(await screen.findByRole("alert")).toHaveTextContent("Could not load photos.");
    h.rpc.mockResolvedValue({ data: h.business });
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    await screen.findByRole("button", { name: "View business update photo" });
  });
  it("does not show the same image twice", async () => {
    h.business.push({ id: "duplicate", media_path: "owner/photo.jpg", media_url: null }); view();
    await waitFor(() => expect(screen.getAllByRole("button", { name: "View business update photo" })).toHaveLength(1));
  });
});
