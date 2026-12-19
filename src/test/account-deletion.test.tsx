import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { DeleteMyAccountCard } from "@/components/profile/DeleteMyAccountCard";

const { invoke, signOut, success, error } = vi.hoisted(() => ({
  invoke: vi.fn(), signOut: vi.fn(), success: vi.fn(), error: vi.fn(),
}));
vi.mock("@/hooks/useAuth", () => ({ useAuth: () => ({ signOut }) }));
vi.mock("@/integrations/supabase/client", () => ({ supabase: { functions: { invoke } } }));
vi.mock("sonner", () => ({ toast: { success, error } }));

function openConfirmation() {
  render(<MemoryRouter initialEntries={["/settings"]}><Routes>
    <Route path="/settings" element={<DeleteMyAccountCard />} />
    <Route path="/auth" element={<div>Signed out after deletion</div>} />
  </Routes></MemoryRouter>);
  fireEvent.click(screen.getByRole("button", { name: "Delete My Account" }));
}

describe("account deletion confirmation", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    signOut.mockResolvedValue(undefined);
    invoke.mockResolvedValue({ data: { success: true }, error: null });
  });

  it("requires explicit DELETE confirmation before sending a request", () => {
    openConfirmation();
    expect(screen.getByRole("button", { name: "Permanently Delete" })).toBeDisabled();
    fireEvent.change(screen.getByPlaceholderText("Type DELETE to confirm"), { target: { value: "delete" } });
    expect(screen.getByRole("button", { name: "Permanently Delete" })).toBeDisabled();
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    expect(invoke).not.toHaveBeenCalled();
  });

  it("submits confirmed deletion and signs out after success", async () => {
    openConfirmation();
    fireEvent.change(screen.getByPlaceholderText("Type DELETE to confirm"), { target: { value: "DELETE" } });
    fireEvent.click(screen.getByRole("button", { name: "Permanently Delete" }));
    await waitFor(() => expect(invoke).toHaveBeenCalledWith("delete-my-account"));
    expect(await screen.findByText("Signed out after deletion")).toBeInTheDocument();
    expect(signOut).toHaveBeenCalledOnce();
    expect(success).toHaveBeenCalledWith("Your account has been deleted");
  });

  it("shows deletion failures without signing out or claiming success", async () => {
    invoke.mockResolvedValue({ data: { error: "Deletion could not be completed" }, error: null });
    openConfirmation();
    fireEvent.change(screen.getByPlaceholderText("Type DELETE to confirm"), { target: { value: "DELETE" } });
    fireEvent.click(screen.getByRole("button", { name: "Permanently Delete" }));
    await waitFor(() => expect(error).toHaveBeenCalledWith("Deletion could not be completed"));
    expect(signOut).not.toHaveBeenCalled();
    expect(success).not.toHaveBeenCalled();
    expect(screen.getByRole("button", { name: "Permanently Delete" })).toBeEnabled();
  });
});