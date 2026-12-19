import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { AdminPetPros } from "@/components/pros/AdminPetPros";

const { invokeMock, rpcMock, upsertMock, tables } = vi.hoisted(() => ({ invokeMock: vi.fn(), rpcMock: vi.fn(), upsertMock: vi.fn(), tables: {} as Record<string, unknown[]> }));
vi.mock("@/integrations/supabase/client", () => {
  // Every read resolves to the rows set for its table; chained filters are ignored.
  const reader = (table: string) => { const q: Record<string, unknown> = {}; for (const m of ["select", "order", "eq", "is"]) q[m] = () => q; q.then = (ok: (v: unknown) => unknown) => Promise.resolve({ data: tables[table] ?? [], error: null }).then(ok); q.upsert = (rows: unknown) => upsertMock(table, rows); return q; };
  return { supabase: { from: reader, functions: { invoke: invokeMock }, rpc: rpcMock } };
});
vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }));

const renderAdmin = () => render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}><AdminPetPros /></QueryClientProvider>);

describe("AdminPetPros batch research", () => {
  beforeEach(() => { invokeMock.mockReset(); rpcMock.mockReset(); upsertMock.mockReset(); upsertMock.mockResolvedValue({ error: null }); for (const k of Object.keys(tables)) delete tables[k]; });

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

  it("publishes Google Maps candidates directly, keeping the place reference and adding a map pin", async () => {
    invokeMock.mockImplementation((name: string, opts: { body: { addresses?: string[] } }) => Promise.resolve(name === "admin-pet-pro-google-research"
      ? { data: { results: [{ business_name: "Google Groomer", category: "grooming", address: "1 Google Way", phone: "(310) 555-0100", source_url: "https://www.google.com/maps/search/?api=1&query_place_id=abc", google_place_id: "ChIJabc123" }], cached: false, searches: 1, failures: [] }, error: null }
      : { data: { results: [], geocoded: (opts.body.addresses ?? []).map((address) => ({ address, latitude: 34.01, longitude: -118.49 })) }, error: null }));
    renderAdmin();
    fireEvent.click(screen.getByRole("button", { name: "Google Maps" }));
    fireEvent.click(screen.getByRole("button", { name: "Find candidates (1 search)" }));
    await screen.findByDisplayValue("Google Groomer");
    expect(screen.getByAltText("Powered by Google")).toBeInTheDocument();
    expect(screen.queryByText(/Publishing is locked/)).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("checkbox"));
    fireEvent.click(screen.getByRole("button", { name: "Publish reviewed listings" }));
    await waitFor(() => expect(upsertMock).toHaveBeenCalledTimes(1));
    const [table, rows] = upsertMock.mock.calls[0];
    expect(table).toBe("public_pet_pros");
    expect(rows).toEqual([expect.objectContaining({ business_name: "Google Groomer", address: "1 Google Way", phone: "(310) 555-0100", google_place_id: "ChIJabc123", latitude: 34.01, longitude: -118.49, reuse_confirmed: true })]);
  });

  it("skips a Google place that is already listed", async () => {
    tables.public_pet_pros = [{ id: "l1", business_name: "Old name", category: "grooming", source_key: "old", google_place_id: "ChIJabc123" }];
    invokeMock.mockResolvedValue({ data: { results: [{ business_name: "Google Groomer", category: "grooming", source_url: "https://www.google.com/maps/search/?api=1&query_place_id=abc", google_place_id: "ChIJabc123" }], searches: 1, failures: [] }, error: null });
    renderAdmin();
    fireEvent.click(screen.getByRole("button", { name: "Google Maps" }));
    fireEvent.click(screen.getByRole("button", { name: "Find candidates (1 search)" }));
    await screen.findByDisplayValue("Google Groomer");
    await screen.findByText("Old name");
    fireEvent.click(screen.getByRole("checkbox"));
    fireEvent.click(screen.getByRole("button", { name: "Publish reviewed listings" }));
    await waitFor(() => expect(screen.queryByDisplayValue("Google Groomer")).not.toBeInTheDocument());
    expect(upsertMock).not.toHaveBeenCalled();
  });

  it("approves an ownership request in one step, without asking for an account ID", async () => {
    tables.pet_pro_claims = [{ id: "c1", user_id: "u1", contact_name: "Pat Lee", contact_email: "pat@paws.example", evidence: "I am the owner of this shop.", public_pet_pros: { business_name: "Paws Grooming" } }];
    rpcMock.mockResolvedValue({ data: { merchant_id: "m1", created: true }, error: null });
    renderAdmin();
    fireEvent.click(await screen.findByRole("button", { name: "Approve & set up business account" }));
    await waitFor(() => expect(rpcMock).toHaveBeenCalledWith("approve_pet_pro_claim", { _claim_id: "c1" }));
    expect(screen.queryByLabelText("Verified business account ID")).not.toBeInTheDocument();
  });

  it("puts pending ownership requests ahead of the research tools", async () => {
    tables.pet_pro_claims = [{ id: "c1", user_id: "u1", contact_name: "Pat Lee", contact_email: "pat@paws.example", evidence: "I am the owner of this shop.", created_at: "2026-12-19T14:00:00Z", public_pet_pros: { business_name: "Paws Grooming" } }];
    renderAdmin();
    await screen.findByText(/it leaves Public Listings and becomes their PawBucks Network profile/);
    const requests = screen.getByRole("region", { name: "Ownership requests" });
    expect(requests).toHaveTextContent("Submitted Dec 19, 2026, 9:00 AM ET");
    expect(requests.compareDocumentPosition(screen.getByText("Find public businesses")) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });
});
