import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { AdminPetPros } from "@/components/pros/AdminPetPros";

const { invokeMock } = vi.hoisted(() => ({ invokeMock: vi.fn() }));
vi.mock("@/integrations/supabase/client", () => {
  const list = { select: () => ({ order: () => Promise.resolve({ data: [], error: null }), eq: () => Promise.resolve({ data: [], error: null }) }) };
  return { supabase: { from: () => list, functions: { invoke: invokeMock }, rpc: vi.fn() } };
});
vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }));

const renderAdmin = () => render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}><AdminPetPros /></QueryClientProvider>);

describe("AdminPetPros batch research", () => {
  beforeEach(() => invokeMock.mockReset());

  it("searches every chosen area and category, then fills empty details from each website", async () => {
    invokeMock.mockImplementation((name: string) => Promise.resolve(name === "admin-pet-pro-research"
      ? { data: { results: [{ business_name: "Paws Grooming", category: "grooming", source_url: "https://paws.example/", website_url: "https://paws.example/" }], cached: false, searches: 4, failures: [] }, error: null }
      : { data: { results: [{ url: "https://paws.example/", phone: "(310) 555-0123", instagram_url: "https://www.instagram.com/paws" }] }, error: null }));
    renderAdmin();
    fireEvent.change(screen.getByLabelText("Areas to search"), { target: { value: "Santa Monica, CA\nVenice, CA" } });
    fireEvent.click(screen.getByRole("button", { name: "walking" }));
    fireEvent.click(screen.getByRole("button", { name: "Find candidates (4 searches)" }));
    await screen.findByDisplayValue("Paws Grooming");
    expect(invokeMock).toHaveBeenCalledWith("admin-pet-pro-research", { body: { locations: ["Santa Monica, CA", "Venice, CA"], categories: ["grooming", "walking"], limit: 10 } });

    fireEvent.click(screen.getByRole("button", { name: "Look up details for 1 website" }));
    await screen.findByDisplayValue("https://www.instagram.com/paws");
    expect(screen.getByDisplayValue("(310) 555-0123")).toBeInTheDocument();
    expect(invokeMock).toHaveBeenCalledWith("admin-pet-pro-enrich", { body: { urls: ["https://paws.example/"] } });
    await waitFor(() => expect(screen.getByRole("button", { name: "All websites looked up" })).toBeDisabled());
  });

  it("refuses more than 12 searches at once", () => {
    renderAdmin();
    fireEvent.change(screen.getByLabelText("Areas to search"), { target: { value: "A1\nB2\nC3\nD4\nE5" } });
    for (const c of ["walking", "training"]) fireEvent.click(screen.getByRole("button", { name: c }));
    expect(screen.getByRole("button", { name: "Find candidates (15 searches)" })).toBeDisabled();
    expect(screen.getByRole("alert")).toHaveTextContent("Run at most 12 searches at a time");
    expect(invokeMock).not.toHaveBeenCalled();
  });

  it("locks Google candidates until their own website replaces the Google details", async () => {
    invokeMock.mockImplementation((name: string) => Promise.resolve(name === "admin-pet-pro-google-research"
      ? { data: { results: [{ business_name: "Google Groomer", category: "grooming", address: "1 Google Way", phone: "(310) 555-0100", source_url: "https://www.google.com/maps/search/?api=1&query_place_id=abc", website_url: "https://paws.example/" }], cached: false, searches: 1, failures: [] }, error: null }
      : { data: { results: [{ url: "https://paws.example/", business_name: "Confirmed Groomer", address: "2 Independent Ave", phone: "(424) 555-0100" }] }, error: null }));
    renderAdmin();
    fireEvent.click(screen.getByRole("button", { name: "Google Maps" }));
    fireEvent.click(screen.getByRole("button", { name: "Find candidates (1 search)" }));
    await screen.findByDisplayValue("Google Groomer");
    expect(screen.getByAltText("Powered by Google")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Publish reviewed listings" })).toBeDisabled();

    fireEvent.click(screen.getByRole("button", { name: "Look up details for 1 website" }));
    await screen.findByDisplayValue("Confirmed Groomer");
    expect(screen.getByDisplayValue("2 Independent Ave")).toBeInTheDocument();
    expect(screen.queryByDisplayValue("1 Google Way")).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("checkbox"));
    expect(screen.getByRole("button", { name: "Publish reviewed listings" })).toBeEnabled();
  });
});
