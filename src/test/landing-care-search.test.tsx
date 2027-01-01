import { fireEvent, render, screen } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { LandingCareSearch } from "@/components/search/LandingCareSearch";

const { rpcMock } = vi.hoisted(() => ({ rpcMock: vi.fn() }));

vi.mock("@/integrations/supabase/client", () => ({
  supabase: { rpc: rpcMock },
}));
vi.mock("@/hooks/useAuth", () => ({ useAuth: () => ({ user: null }) }));

vi.mock("@/hooks/useUserLocation", () => ({
  useUserLocation: () => ({
    userLocation: null,
    locationLoading: false,
    requestLocation: vi.fn(),
  }),
}));

vi.mock("@/components/search/GuidedCareSearch", () => ({
  GuidedCareSearch: () => <div data-testid="guided-search" />,
}));

function renderSearch() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={client}>
      <MemoryRouter>
        <LandingCareSearch />
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

describe("LandingCareSearch", () => {
  beforeEach(() => rpcMock.mockReset());

  it("runs a live platform search from a service shortcut and links to the provider", async () => {
    rpcMock.mockResolvedValue({
      data: {
        services: [],
        products: [],
        places: [],
        providers: [{
          id: "merchant-1",
          source: "network",
          business_name: "iHikeDogs LLC",
          matched_service: "Adventure Hike",
          category: "hiker",
        }],
      },
      error: null,
    });
    renderSearch();

    fireEvent.click(screen.getByRole("button", { name: "Dog Hikes" }));

    expect(screen.getByRole("textbox", { name: "Search local pet care" })).toHaveValue("Dog Hikes");
    const providerLink = await screen.findByRole("link", { name: "View iHikeDogs LLC" });
    expect(providerLink).toHaveAttribute("href", "/merchant/merchant-1");
    expect(rpcMock).toHaveBeenCalledWith("search_pet_care_network", {
      p_query: "Dog Hikes",
      p_user_lat: null,
      p_user_lng: null,
      p_limit: 6,
      p_sort: "best",
      p_radius_miles: null,
    });
  });

  it("keeps search failures visible instead of showing a blank results area", async () => {
    rpcMock.mockResolvedValue({ data: null, error: new Error("unavailable") });
    renderSearch();

    fireEvent.change(screen.getByRole("textbox", { name: "Search local pet care" }), {
      target: { value: "walker" },
    });

    expect(await screen.findByRole("alert")).toHaveTextContent("Search isn't available right now. Please try again.");
  });
});
