import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vite-plus/test";

const { signOut } = vi.hoisted(() => ({ signOut: vi.fn(async () => ({ ok: true as const })) }));
vi.mock("~/features/auth/api/session", () => ({ signOut }));

import { NoAccessPage } from "~/features/auth/pages/no-access";

describe("NoAccessPage", () => {
  const assign = vi.fn();

  afterEach(() => {
    vi.unstubAllGlobals();
    assign.mockReset();
  });

  it("says the account isn't invited", () => {
    render(
      <QueryClientProvider client={new QueryClient()}>
        <NoAccessPage />
      </QueryClientProvider>,
    );
    expect(screen.getByText("Not invited to Hot Shots")).toBeTruthy();
  });

  it("signs out, forgets the cache and goes to /sign-in", async () => {
    vi.stubGlobal("location", { ...window.location, assign });
    const queryClient = new QueryClient();
    queryClient.setQueryData(["currentUser"], { id: "x" });
    window.localStorage.setItem("REACT_QUERY_OFFLINE_CACHE", "{}");
    render(
      <QueryClientProvider client={queryClient}>
        <NoAccessPage />
      </QueryClientProvider>,
    );

    fireEvent.click(screen.getByRole("button", { name: "Sign out" }));

    await waitFor(() => expect(assign).toHaveBeenCalledWith("/sign-in"));
    expect(signOut).toHaveBeenCalled();
    expect(queryClient.getQueryData(["currentUser"])).toBeUndefined();
    expect(window.localStorage.getItem("REACT_QUERY_OFFLINE_CACHE")).toBeNull();
  });
});
