import { fireEvent, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { ReactNode } from "react";
import { describe, expect, it, vi } from "vitest";
import { Header } from "../components/Header";
import type { SkyState } from "../lib/types";

vi.mock("@clerk/react", () => ({
  SignInButton: ({ children }: { children: ReactNode }) => (
    <div data-testid="clerk-signin-button">{children}</div>
  ),
  UserButton: () => <button data-testid="clerk-user-button" type="button">Account</button>,
}));

const BASE_SKY: SkyState = {
  hour: 17.9,
  formattedTime: "17:54",
  isLive: true,
  phase: "sunset",
  label: "Sunset",
  icon: "☀",
  nightFactor: 0.1,
};

function renderHeader(overrides: Partial<Parameters<typeof Header>[0]> = {}) {
  const props: Parameters<typeof Header>[0] = {
    totalSkies: 3,
    skyState: BASE_SKY,
    onSelectHour: vi.fn(),
    onUploadClick: vi.fn(),
    uploading: false,
    clerkEnabled: true,
    signedIn: true,
    ...overrides,
  };
  return { ...render(<Header {...props} />), props };
}

describe("Header", () => {
  it("opens and closes the Sky Atmosphere popover via click, Escape, and outside click", async () => {
    const user = userEvent.setup();
    renderHeader();

    const trigger = screen.getByRole("button", { name: /sunset · 17:54/i });
    expect(screen.queryByRole("dialog", { name: /preview time of day/i })).not.toBeInTheDocument();

    // Open
    await user.click(trigger);
    expect(screen.getByRole("dialog", { name: /preview time of day/i })).toBeInTheDocument();

    // Close via Escape
    await user.keyboard("{Escape}");
    expect(screen.queryByRole("dialog", { name: /preview time of day/i })).not.toBeInTheDocument();

    // Re-open and close via outside click
    await user.click(trigger);
    expect(screen.getByRole("dialog", { name: /preview time of day/i })).toBeInTheDocument();
    await user.click(screen.getByText("Aurelia Skies"));
    expect(screen.queryByRole("dialog", { name: /preview time of day/i })).not.toBeInTheDocument();
  });

  it("calls onSelectHour with preset hours and marks the active preset pill", async () => {
    const user = userEvent.setup();
    const { props } = renderHeader();

    await user.click(screen.getByRole("button", { name: /sunset · 17:54/i }));

    const presets: [string, number | null][] = [
      ["Sunrise", 6.5],
      ["Midday", 12.5],
      ["Sunset", 17.9],
      ["Night", 23.0],
      ["Live", null],
    ];

    for (const [label, expectedHour] of presets) {
      const btn = screen.getByRole("button", { name: label });
      await user.click(btn);
      expect(props.onSelectHour).toHaveBeenLastCalledWith(expectedHour);
      expect(btn).toHaveClass("active");
    }
  });

  it("calls onSelectHour when scrubbing the time slider", async () => {
    const user = userEvent.setup();
    const { props } = renderHeader();

    await user.click(screen.getByRole("button", { name: /sunset · 17:54/i }));
    const slider = screen.getByRole("slider");
    fireEvent.change(slider, { target: { value: "8.2" } });

    expect(props.onSelectHour).toHaveBeenCalledWith(8.2);
    expect(screen.getByRole("button", { name: "Live" })).not.toHaveClass("active");
  });

  it("renders singular and plural sky counts and handles Upload Skies button state", async () => {
    const user = userEvent.setup();
    const { props, rerender } = renderHeader({ totalSkies: 1 });
    expect(screen.getByText("1 sky")).toBeInTheDocument();

    const uploadBtn = screen.getByRole("button", { name: /upload skies/i });
    await user.click(uploadBtn);
    expect(props.onUploadClick).toHaveBeenCalledTimes(1);

    rerender(<Header {...props} totalSkies={3} uploading={true} />);
    expect(screen.getByText("3 skies")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /uploading…/i })).toBeDisabled();
  });

  it("renders Clerk Sign In button when signed out and UserButton when signed in", () => {
    const { rerender, props } = renderHeader({ clerkEnabled: true, signedIn: false });
    expect(screen.getByTestId("clerk-signin-button")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Sign In" })).toBeInTheDocument();
    expect(screen.queryByTestId("clerk-user-button")).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /upload skies/i })).not.toBeInTheDocument();

    rerender(<Header {...props} clerkEnabled={true} signedIn={true} />);
    expect(screen.getByTestId("clerk-user-button")).toBeInTheDocument();
    expect(screen.queryByTestId("clerk-signin-button")).not.toBeInTheDocument();
  });
});
