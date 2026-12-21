import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter } from "react-router-dom";
import { placeSuggestionSchema, emptyPlaceSuggestion } from "@/lib/placeSuggestions";
import { SuggestPlaceDialog } from "@/components/discover/SuggestPlaceDialog";
import { PlaceSuggestionQueue } from "@/components/admin/PlaceSuggestionQueue";
const mocks = vi.hoisted(() => ({ insert: vi.fn(), rpc: vi.fn(), rows: [] as any[] }));
vi.mock("@/hooks/useAuth", () => ({ useAuth: () => ({ user: { id: "member" } }) }));
vi.mock("@/integrations/supabase/client", () => ({ supabase: { rpc: mocks.rpc, from: () => {
  const chain: any = { select: () => chain, eq: () => chain, order: () => chain, limit: () => Promise.resolve({ data: [], error: null }), range: () => Promise.resolve({ data: mocks.rows, count: mocks.rows.length, error: null }), insert: mocks.insert }; return chain;
} } }));
const valid = { ...emptyPlaceSuggestion, name: "  Patio Park  ", area: "Venice", address: "123 Sample Street", description: "Dogs welcome on the outdoor patio." };
function wrap(element: React.ReactNode) { return render(<MemoryRouter><QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } })}>{element}</QueryClientProvider></MemoryRouter>); }
beforeEach(() => { vi.stubGlobal("ResizeObserver", class { observe() {} unobserve() {} disconnect() {} }); vi.clearAllMocks(); mocks.rows = []; mocks.insert.mockResolvedValue({ error: null }); mocks.rpc.mockResolvedValue({ error: null }); });
describe("Place suggestion rules", () => {
  it("requires a name, location and dog-friendly description", () => {
    expect(placeSuggestionSchema.safeParse(emptyPlaceSuggestion).success).toBe(false);
    expect(placeSuggestionSchema.parse(valid).name).toBe("Patio Park");
    expect(placeSuggestionSchema.safeParse({ ...valid, description: "Nice" }).success).toBe(false);
  });
  it("accepts only safe optional https websites and supported categories", () => {
    for (const url of ["javascript:alert(1)", "http://example.com", "https://user:pass@example.com"]) expect(placeSuggestionSchema.safeParse({ ...valid, website_url: url }).success).toBe(false);
    expect(placeSuggestionSchema.safeParse({ ...valid, website_url: "https://example.com" }).success).toBe(true);
    expect(placeSuggestionSchema.safeParse({ ...valid, section: "other" }).success).toBe(false);
  });
  it("saves only submission fields, never a client-selected review status", async () => {
    wrap(<SuggestPlaceDialog />);
    fireEvent.click(screen.getByRole("button", { name: "Suggest a place" }));
    fireEvent.change(screen.getByLabelText("Place name"), { target: { value: valid.name } });
    fireEvent.change(screen.getByLabelText("City / neighborhood"), { target: { value: valid.area } });
    fireEvent.change(screen.getByLabelText("Street address / entrance"), { target: { value: valid.address } });
    fireEvent.change(screen.getByLabelText("Why is it dog-friendly?"), { target: { value: valid.description } });
    fireEvent.click(screen.getByRole("button", { name: "Submit for review" }));
    await screen.findByText("Suggestion saved for admin review");
    expect(mocks.insert).toHaveBeenCalledWith(placeSuggestionSchema.parse(valid));
    expect(mocks.insert.mock.calls[0][0]).not.toHaveProperty("status");
    expect(mocks.insert.mock.calls[0][0]).not.toHaveProperty("author_id");
  });
  it("keeps a failed save retryable and does not announce success", async () => {
    mocks.insert.mockResolvedValue({ error: { message: "failure" } });
    wrap(<SuggestPlaceDialog />); fireEvent.click(screen.getByRole("button", { name: "Suggest a place" }));
    for (const [label, value] of [["Place name", valid.name], ["City / neighborhood", valid.area], ["Street address / entrance", valid.address], ["Why is it dog-friendly?", valid.description]]) fireEvent.change(screen.getByLabelText(label), { target: { value } });
    fireEvent.click(screen.getByRole("button", { name: "Submit for review" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("couldn't save");
    expect(screen.queryByText("Suggestion saved for admin review")).not.toBeInTheDocument();
  });
  it.each([ ["Approve & publish", "approved"], ["Reject", "rejected"] ])("%s uses the protected review operation", async (button, decision) => {
    mocks.rows = [{ ...placeSuggestionSchema.parse(valid), id: "suggestion-1", status: "pending", amenities: [], website_url: "", leash_rules: "" }];
    wrap(<PlaceSuggestionQueue guideSlug="pet-friendly-los-angeles" />);
    fireEvent.change(await screen.findByLabelText("Review note for Patio Park"), { target: { value: "Checked access" } });
    fireEvent.click(screen.getByRole("button", { name: button }));
    await waitFor(() => expect(mocks.rpc).toHaveBeenCalledWith("review_guide_place_suggestion", { p_suggestion_id: "suggestion-1", p_decision: decision, p_note: "Checked access" }));
  });
});
