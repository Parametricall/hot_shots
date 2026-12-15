import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vite-plus/test";
import { InstallBanner } from "~/components/install-banner";

describe("InstallBanner", () => {
  it("installs or snoozes where the browser can install", () => {
    const onInstall = vi.fn();
    const onDismiss = vi.fn();
    render(
      <InstallBanner name="Hot Shots" offer="prompt" onInstall={onInstall} onDismiss={onDismiss} />,
    );
    fireEvent.click(screen.getByRole("button", { name: "Install" }));
    fireEvent.click(screen.getByRole("button", { name: "Not now" }));
    expect(onInstall).toHaveBeenCalledOnce();
    expect(onDismiss).toHaveBeenCalledOnce();
  });

  it("explains Add to Home Screen on iOS, with no install button", () => {
    render(<InstallBanner name="Hot Shots" offer="ios" onDismiss={() => {}} />);
    expect(screen.getByText("Add to Home Screen", { exact: false })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Install" })).not.toBeInTheDocument();
  });
});
