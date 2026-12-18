import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { GuidedCareSearch } from "@/components/search/GuidedCareSearch";

const invoke = vi.hoisted(() => vi.fn());

vi.mock("@/hooks/useAuth", () => ({ useAuth: () => ({ user: null }) }));
vi.mock("@/integrations/supabase/client", () => ({
  supabase: {
    functions: { invoke },
    from: vi.fn(),
  },
}));

describe("guest guided care search", () => {
  beforeEach(() => {
    invoke.mockReset();
    invoke.mockResolvedValue({ data: { summary: null, picks: [], tips: [], candidate_count: 0 }, error: null });
  });

  it("lets a guest answer the questions and request service recommendations", async () => {
    render(
      <QueryClientProvider client={new QueryClient()}>
        <MemoryRouter>
          <GuidedCareSearch intent="walking" query="Dog walker" lat={null} lng={null} />
        </MemoryRouter>
      </QueryClientProvider>,
    );

    expect(screen.getByText("A few quick questions, no account needed.")).toBeInTheDocument();
    expect(screen.queryByRole("link", { name: "Sign in" })).not.toBeInTheDocument();

    for (const answer of ["Dog", "Adult", "Medium", "Solo walk", "A few times a week", "Average"]) {
      fireEvent.click(screen.getByRole("button", { name: answer }));
    }
    fireEvent.click(screen.getByRole("button", { name: "Show picks for your pet" }));

    await waitFor(() => expect(invoke).toHaveBeenCalledWith("pet-care-recommend", {
      body: {
        intent: "walking",
        query: "Dog walker",
        lat: null,
        lng: null,
        pet: { species: "dog", life_stage: "adult", size: "medium" },
        answers: { outing: "solo_walk", frequency: "weekly", energy: "average" },
      },
    }));
    expect(await screen.findByText(/We don't have matching walkers/)).toBeInTheDocument();
  });
});
