import { fireEvent, render, screen } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";
import AdminDashboard from "@/pages/AdminDashboard";

const state = vi.hoisted(() => ({ pending: 0 }));
vi.mock("@/hooks/useAuth", () => ({ useAuth: () => ({ user: { id: "admin-1", email: "admin@pawbucks.app" }, signOut: vi.fn(), loading: false }) }));
vi.mock("@/integrations/supabase/client", () => {
  const reader = (table: string) => { const q: Record<string, unknown> = {}; for (const m of ["select", "eq", "in", "order"]) q[m] = () => q; q.then = (ok: (v: unknown) => unknown) => Promise.resolve(table === "user_roles" ? { data: [{ role: "admin" }], error: null } : { data: null, count: state.pending, error: null }).then(ok); return q; };
  return { supabase: { from: reader, rpc: vi.fn(), auth: { signOut: vi.fn() } } };
});
vi.mock("@/components/admin/OverviewTab", () => ({ OverviewTab: () => <p>Overview content</p> }));
vi.mock("@/components/pros/AdminPetPros", () => ({ AdminPetPros: () => <p>Public Pet Pros content</p> }));

const renderAt = (path: string) => render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}><MemoryRouter initialEntries={[path]}><AdminDashboard /></MemoryRouter></QueryClientProvider>);

describe("Admin Dashboard listing ownership requests", () => {
  beforeEach(() => { state.pending = 0; });

  it("opens Public Pet Pros straight from the claim email link", async () => {
    renderAt("/admin/dashboard?tab=public-pet-pros");
    expect(await screen.findByText("Public Pet Pros content")).toBeInTheDocument();
    expect(screen.queryByText("Overview content")).not.toBeInTheDocument();
  });

  it("falls back to the Overview for an unknown section", async () => {
    renderAt("/admin/dashboard?tab=nope");
    expect(await screen.findByText("Overview content")).toBeInTheDocument();
  });

  it("shows the pending count in the menu and an Overview alert that opens the requests", async () => {
    state.pending = 2;
    renderAt("/admin/dashboard");
    expect(await screen.findByText("2 listing ownership requests awaiting approval")).toBeInTheDocument();
    expect(screen.getByLabelText("2 pending ownership requests")).toHaveTextContent("2");
    fireEvent.click(screen.getByRole("button", { name: "Review requests" }));
    expect(await screen.findByText("Public Pet Pros content")).toBeInTheDocument();
  });

  it("shows no alert or count when nothing is pending", async () => {
    renderAt("/admin/dashboard");
    expect(await screen.findByText("Overview content")).toBeInTheDocument();
    expect(screen.queryByText(/awaiting approval/)).not.toBeInTheDocument();
    expect(screen.queryByLabelText(/pending ownership/)).not.toBeInTheDocument();
  });
});
