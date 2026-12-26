import {
  RouterProvider,
  createMemoryHistory,
  createRootRoute,
  createRoute,
  createRouter,
} from "@tanstack/react-router";
import { fireEvent, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { ReactNode } from "react";
import { describe, expect, it, vi } from "vitest";
import { Header } from "../components/Header";
import type { SkyState } from "../lib/types";

vi.mock("@clerk/react", () => {
  const UserButton = ({ children }: { children?: ReactNode }) => (
    <div data-testid="clerk-user-button">
      <button type="button">Account</button>
      {children}
    </div>
  );
  UserButton.MenuItems = ({ children }: { children?: ReactNode }) => (
    <div data-testid="clerk-user-menu">{children}</div>
  );
  UserButton.Action = ({
    label,
    onClick,
  }: {
    label: string;
    labelIcon?: ReactNode;
    onClick?: () => void;
  }) => (
    <button type="button" onClick={onClick}>
      {label}
    </button>
  );
  return {
    SignInButton: ({ children }: { children: ReactNode }) => (
      <div data-testid="clerk-signin-button">{children}</div>
    ),
    UserButton,
  };
});

const BASE_SKY: SkyState = {
  hour: 17.9,
  formattedTime: "17:54",
  isLive: true,
  phase: "sunset",
  label: "Sunset",
  icon: "☀",
  nightFactor: 0.1,
};

function renderHeader(
  overrides: Partial<Parameters<typeof Header>[0]> = {},
  initialPath = "/"
) {
  const props: Parameters<typeof Header>[0] = {
    skyState: BASE_SKY,
    onSelectHour: vi.fn(),
    clerkEnabled: true,
    signedIn: true,
    ...overrides,
  };

  let currentProps = props;
  const rootRoute = createRootRoute({
    component: () => <Header {...currentProps} />,
  });
  const indexRoute = createRoute({
    getParentRoute: () => rootRoute,
    path: "/",
    component: () => null,
  });
  const observatoryRoute = createRoute({
    getParentRoute: () => rootRoute,
    path: "/observatory",
    component: () => null,
  });
  const router = createRouter({
    routeTree: rootRoute.addChildren([indexRoute, observatoryRoute]),
    history: createMemoryHistory({ initialEntries: [initialPath] }),
  });

  const view = render(<RouterProvider router={router} />);
  const rerenderHeader = (nextProps: Parameters<typeof Header>[0]) => {
    currentProps = nextProps;
    view.rerender(<RouterProvider router={router} />);
  };

  return { ...view, rerenderHeader, props, router };
}

describe("Header", () => {
  it("opens and closes the Sky Atmosphere popover via click, Escape, and outside click", async () => {
    const user = userEvent.setup();
    renderHeader();

    const trigger = await screen.findByRole("button", { name: /sunset · 17:54/i });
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

    await user.click(await screen.findByRole("button", { name: /sunset · 17:54/i }));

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

    await user.click(await screen.findByRole("button", { name: /sunset · 17:54/i }));
    const slider = screen.getByRole("slider");
    fireEvent.change(slider, { target: { value: "8.2" } });

    expect(props.onSelectHour).toHaveBeenCalledWith(8.2);
    expect(screen.getByRole("button", { name: "Live" })).not.toHaveClass("active");
  });

  it("renders Clerk Sign In button when signed out and UserButton when signed in", async () => {
    const first = renderHeader({ clerkEnabled: true, signedIn: false });
    expect(await screen.findByTestId("clerk-signin-button")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Sign In" })).toBeInTheDocument();
    expect(screen.queryByTestId("clerk-user-button")).not.toBeInTheDocument();
    first.unmount();

    renderHeader({ clerkEnabled: true, signedIn: true });
    expect(await screen.findByTestId("clerk-user-button")).toBeInTheDocument();
    expect(screen.queryByTestId("clerk-signin-button")).not.toBeInTheDocument();
  });

  it("navigates between Sky Journal and Observatory with TanStack Router links", async () => {
    const user = userEvent.setup();
    const { router } = renderHeader({ signedIn: true }, "/");

    const journalLink = await screen.findByRole("link", { name: "Sky Journal" });
    const obsLink = screen.getByRole("link", { name: /Observatory/i });
    expect(journalLink).toHaveAttribute("href", "/");
    expect(journalLink).toHaveAttribute("aria-current", "page");
    expect(obsLink).toHaveAttribute("href", "/observatory");
    expect(screen.queryByRole("button", { name: /upload skies/i })).not.toBeInTheDocument();

    await user.click(obsLink);
    expect(router.state.location.pathname).toBe("/observatory");
    expect(screen.getByRole("link", { name: /Observatory/i })).toHaveAttribute("aria-current", "page");
    expect(screen.getByTestId("clerk-user-button")).toBeInTheDocument();
  });

  it("shows loading skeletons instead of Sign In while Clerk is initializing", async () => {
    renderHeader({ clerkEnabled: true, authLoaded: false, signedIn: false });
    expect(await screen.findByLabelText("Loading account")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Sign In" })).not.toBeInTheDocument();
    expect(screen.queryByTestId("clerk-user-button")).not.toBeInTheDocument();
  });

  it("tucks Report a bug in the profile menu and gates Admin Console behind isAdmin", async () => {
    const user = userEvent.setup();
    const onOpenBugReport = vi.fn();

    const first = renderHeader({ signedIn: true, isAdmin: false, onOpenBugReport });
    expect(await screen.findByRole("button", { name: "Report a bug" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Admin Console" })).not.toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Report a bug" }));
    expect(onOpenBugReport).toHaveBeenCalledTimes(1);
    first.unmount();

    const second = renderHeader({ signedIn: true, isAdmin: true, onOpenBugReport });
    const adminBtn = await screen.findByRole("button", { name: "Admin Console" });
    expect(adminBtn).toBeInTheDocument();
    await user.click(adminBtn);
    expect(second.router.state.location.pathname).toBe("/admin");
  });
});
