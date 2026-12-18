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
});
