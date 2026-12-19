import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { fetchAllRows } from "@/lib/fetchAllRows";
import { listingCategoryFilter, listingSearchFilter } from "@/lib/petPros";
import { PetProDirectory } from "@/components/pros/PetProDirectory";

const { state } = vi.hoisted(() => ({ state: { total: 0, ranges: [] as [number, number][], filters: [] as string[] } }));
vi.mock("@/hooks/useAuth", () => ({ useAuth: () => ({ user: null }) }));
vi.mock("@/components/pros/PetProMap", () => ({ PetProMap: () => null }));
vi.mock("@/integrations/supabase/client", () => {
  // Public listings answer with the requested slice of `state.total` rows; network tables are empty.
  const reader = (table: string) => {
    let from = 0, to = 0; const q: Record<string, unknown> = {};
    for (const m of ["select", "order", "eq", "is"]) q[m] = () => q;
    q.or = (f: string) => { state.filters.push(f); return q; };
    q.range = (a: number, b: number) => { from = a; to = b; if (table === "public_pet_pros") state.ranges.push([a, b]); return q; };
    q.then = (ok: (v: unknown) => unknown) => Promise.resolve(table === "public_pet_pros"
      ? { data: Array.from({ length: Math.max(0, Math.min(to + 1, state.total) - from) }, (_, i) => ({ id: `p${from + i}`, business_name: `Pro ${String(from + i).padStart(5, "0")}`, category: "grooming" })), count: state.total, error: null }
      : { data: [], count: 0, error: null }).then(ok);
    return q;
  };
  return { supabase: { from: reader, rpc: vi.fn(), functions: { invoke: vi.fn() } } };
});

describe("Public Listings beyond 1,000", () => {
  beforeEach(() => { state.total = 0; state.ranges.length = 0; state.filters.length = 0; });

  it("reads every row of a long list, not just the first 1,000", async () => {
    const all = Array.from({ length: 2350 }, (_, i) => i);
    const rows = await fetchAllRows<number>((from, to) => Promise.resolve({ data: all.slice(from, to + 1), error: null }));
    expect(rows).toHaveLength(2350);
    expect(rows[2349]).toBe(2349);
  });

  it("stops and reports a failed page instead of returning a partial list", async () => {
    await expect(fetchAllRows((from) => Promise.resolve(from === 0 ? { data: [1], error: null } : { data: null, error: new Error("boom") }), 1)).rejects.toThrow("boom");
  });

  it("builds database filters for categories and typed searches", () => {
    expect(listingCategoryFilter("all")).toBeNull();
    expect(listingCategoryFilter("walker")).toContain('"walking"');
    expect(listingCategoryFilter("pet_store")).toContain('"pet store"');
    expect(listingSearchFilter("  ")).toBeNull();
    expect(listingSearchFilter("Santa Monica, CA (west)")).toBe('business_name.ilike."%Santa Monica CA west%",address.ilike."%Santa Monica CA west%",category.ilike."%Santa Monica CA west%"');
    expect(listingSearchFilter("groomers")).toContain('category.in.(');
  });

  it("shows the full count of 20,000+ listings and loads more on request", async () => {
    state.total = 20480;
    render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}><MemoryRouter><PetProDirectory /></MemoryRouter></QueryClientProvider>);
    expect(await screen.findByText("20,480 professionals · showing 60")).toBeInTheDocument();
    expect(state.ranges).toEqual([[0, 59]]);
    fireEvent.click(screen.getByRole("button", { name: "Show more professionals" }));
    expect(await screen.findByText("20,480 professionals · showing 120")).toBeInTheDocument();
    expect(state.ranges).toEqual([[0, 59], [60, 119]]);
    expect(screen.getByText("Pro 00119")).toBeInTheDocument();
  });

  it("filters by category in the database", async () => {
    state.total = 5;
    render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}><MemoryRouter><PetProDirectory /></MemoryRouter></QueryClientProvider>);
    await screen.findByText("5 professionals");
    fireEvent.click(screen.getByRole("button", { name: "pet store" }));
    await waitFor(() => expect(state.filters.some((f) => f.includes('"pet store"'))).toBe(true));
  });
});
