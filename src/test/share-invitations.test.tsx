import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter } from "react-router-dom";
import { beforeEach, expect, it, vi } from "vitest";
import { ShareInvitationPrompt } from "@/components/ShareInvitationPrompt";

const { rpc } = vi.hoisted(() => ({ rpc: vi.fn() }));
vi.mock("@/integrations/supabase/client", () => ({ supabase: { rpc } }));
vi.mock("@/hooks/useAuth", () => ({ useAuth: () => ({ user: { id: "new-person" } }) }));

let open = true;
const mount = (path: string) => render(
  <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
    <MemoryRouter initialEntries={[path]}><ShareInvitationPrompt /></MemoryRouter>
  </QueryClientProvider>,
);
beforeEach(() => {
  open = true;
  rpc.mockReset().mockImplementation(async (name: string) => {
    if (name === "respond_share_invitation") { open = false; return { data: "ok", error: null }; }
    return { data: open ? [{ id: "inv", owner_name: "Jordan Lee", invited_at: "2027-01-01" }] : [], error: null };
  });
});

it("lets a person who just signed up accept the invitation before creating a pet", async () => {
  mount("/create-pet-profile");
  fireEvent.click(await screen.findByRole("button", { name: "Accept invitation" }));
  await screen.findByText("You joined Jordan Lee's account");
  expect(rpc).toHaveBeenCalledWith("respond_share_invitation", { p_invitation: "inv", p_accept: true });
});

it("declines and closes the invitation", async () => {
  mount("/home");
  fireEvent.click(await screen.findByRole("button", { name: "Decline" }));
  await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  expect(rpc).toHaveBeenCalledWith("respond_share_invitation", { p_invitation: "inv", p_accept: false });
});
