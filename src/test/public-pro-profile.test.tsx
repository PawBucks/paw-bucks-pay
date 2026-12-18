import { fireEvent, render, screen } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";
import PublicProProfile from "@/pages/PublicProProfile";

const { state, rpcMock } = vi.hoisted(() => ({ state: { listing: null as Record<string, unknown> | null }, rpcMock: vi.fn() }));
vi.mock("@/integrations/supabase/client", () => {
  const q: Record<string, unknown> = {}; for (const m of ["select", "eq", "is"]) q[m] = () => q;
  q.maybeSingle = () => Promise.resolve({ data: state.listing, error: null });
  return { supabase: { from: () => q, rpc: rpcMock } };
});
vi.mock("@/hooks/useAuth", () => ({ useAuth: () => ({ user: null, signOut: vi.fn() }) }));
vi.mock("@/components/Header", () => ({ Header: () => null }));
vi.mock("@/components/BottomNav", () => ({ BottomNav: () => null }));
vi.mock("@/components/SEO", () => ({ SEO: () => null }));

const ID = "11111111-2222-3333-4444-555555555555";
const renderPage = (path = `/pros/${ID}`) => render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}><MemoryRouter initialEntries={[path]}><Routes><Route path="/pros/:listingId" element={<PublicProProfile />} /><Route path="/merchant/:id" element={<p>Business profile</p>} /></Routes></MemoryRouter></QueryClientProvider>);

describe("Public Pet Pro listing page", () => {
  beforeEach(() => { state.listing = null; rpcMock.mockReset(); rpcMock.mockResolvedValue({ data: null, error: null }); });

  it("shows an unclaimed listing with a claim prompt that asks guests to sign in", async () => {
    state.listing = { id: ID, business_name: "Paws Grooming", category: "grooming", address: "1 Main St, Santa Monica, CA", phone: "(310) 555-0100", website_url: "https://paws.example/", source_url: "https://www.google.com/maps/place/?q=place_id:abc" };
    renderPage();
    expect(await screen.findByRole("heading", { name: "Paws Grooming" })).toBeInTheDocument();
    expect(screen.getByText("Public listing · Unclaimed")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "View on Google Maps" })).toHaveAttribute("href", "https://www.google.com/maps/place/?q=place_id:abc");
    fireEvent.click(screen.getByRole("button", { name: "Claim your profile" }));
    expect(await screen.findByRole("link", { name: "Sign in to request ownership" })).toHaveAttribute("href", `/auth?redirect=${encodeURIComponent(`/pros/${ID}`)}`);
  });

  it("forwards a claimed listing to the business profile", async () => {
    rpcMock.mockResolvedValue({ data: "m1", error: null });
    renderPage();
    expect(await screen.findByText("Business profile")).toBeInTheDocument();
    expect(rpcMock).toHaveBeenCalledWith("public_pet_pro_claimed_profile", { _listing_id: ID });
  });

  it("shows not found for a missing or malformed listing", async () => {
    renderPage();
    expect(await screen.findByRole("heading", { name: "Listing not found" })).toBeInTheDocument();
  });
});
