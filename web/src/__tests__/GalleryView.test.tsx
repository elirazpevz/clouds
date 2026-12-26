import { fireEvent, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { GalleryView } from "../components/GalleryView";
import { MOCK_CATALOG, MOCK_PHOTOS } from "../test/fixtures";

function renderGallery(overrides: Partial<Parameters<typeof GalleryView>[0]> = {}) {
  const props: Parameters<typeof GalleryView>[0] = {
    photos: MOCK_PHOTOS,
    catalog: MOCK_CATALOG,
    viewMode: "gallery",
    loading: false,
    hasFilters: false,
    onOpenPhoto: vi.fn(),
    onResetFilters: vi.fn(),
    onUploadClick: vi.fn(),
    ...overrides,
  };
  return { ...render(<GalleryView {...props} />), props };
}

describe("GalleryView", () => {
  it("renders loading shimmer cards when loading is true", () => {
    const { container } = renderGallery({ loading: true });
    expect(container.querySelectorAll(".shimmer-card")).toHaveLength(4);
  });

  it("renders empty state for no photos without filters and triggers upload", async () => {
    const user = userEvent.setup();
    const { props } = renderGallery({ photos: [], hasFilters: false });

    expect(screen.getByText("Your sky journal is waiting")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Upload Skies" }));
    expect(props.onUploadClick).toHaveBeenCalledTimes(1);
  });

  it("renders filtered empty state and triggers reset", async () => {
    const user = userEvent.setup();
    const { props } = renderGallery({ photos: [], hasFilters: true });

    expect(screen.getByText("No skies match those filters")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Show all skies" }));
    expect(props.onResetFilters).toHaveBeenCalledTimes(1);
  });

  it("renders gallery cards with mood badges, cloud tags, and opens via click or keyboard", async () => {
    const user = userEvent.setup();
    const { props } = renderGallery({ viewMode: "gallery" });

    expect(screen.getByText("Apricot Evening Drift")).toBeInTheDocument();
    expect(screen.getByText("Golden Peach")).toBeInTheDocument();
    expect(screen.getByText("Cu Cumulus")).toBeInTheDocument();
    expect(screen.getByText("Ci Cirrus")).toBeInTheDocument();
    expect(screen.getByText("Clear Sky")).toBeInTheDocument();

    const card1 = screen.getByRole("button", { name: "Open Apricot Evening Drift" });
    await user.click(card1);
    expect(props.onOpenPhoto).toHaveBeenCalledWith("photo-1");

    const card2 = screen.getByRole("button", { name: "Open Lilac Anvil Horizon" });
    fireEvent.keyDown(card2, { key: "Enter" });
    expect(props.onOpenPhoto).toHaveBeenCalledWith("photo-2");

    const card3 = screen.getByRole("button", { name: "Open Still Morning Glass" });
    fireEvent.keyDown(card3, { key: " " });
    expect(props.onOpenPhoto).toHaveBeenCalledWith("photo-3");
  });

  it("groups photos by month descending in date mode", () => {
    const decHeading = new Date(Date.UTC(2026, 11, 1)).toLocaleDateString(undefined, {
      month: "long",
      year: "numeric",
      timeZone: "UTC",
    });
    const novHeading = new Date(Date.UTC(2026, 10, 1)).toLocaleDateString(undefined, {
      month: "long",
      year: "numeric",
      timeZone: "UTC",
    });

    const { container } = renderGallery({ viewMode: "date" });
    const sections = Array.from(container.querySelectorAll(".group-section"));
    expect(sections).toHaveLength(2);

    expect(within(sections[0] as HTMLElement).getByText(new RegExp(decHeading))).toBeInTheDocument();
    expect(within(sections[0] as HTMLElement).getByText("2 photos")).toBeInTheDocument();
    expect(within(sections[1] as HTMLElement).getByText(new RegExp(novHeading))).toBeInTheDocument();
    expect(within(sections[1] as HTMLElement).getByText("1 photo")).toBeInTheDocument();
  });

  it("groups photos by color mood in color mode", () => {
    const { container } = renderGallery({ viewMode: "color" });
    const sections = Array.from(container.querySelectorAll(".group-section"));
    expect(sections).toHaveLength(3);

    expect(within(sections[0] as HTMLElement).getByRole("heading", { name: "Golden Peach" })).toBeInTheDocument();
    expect(within(sections[1] as HTMLElement).getByRole("heading", { name: "Rose Lavender" })).toBeInTheDocument();
    expect(within(sections[2] as HTMLElement).getByRole("heading", { name: "Azure Day" })).toBeInTheDocument();
  });

  it("groups photos by cloud genus (including multi-cloud duplication) and clear skies", () => {
    const { container } = renderGallery({ viewMode: "cloud" });
    const sections = Array.from(container.querySelectorAll(".group-section"));
    expect(sections).toHaveLength(4);

    // Multi-cloud photo-1 appears in both Cumulus and Cirrus
    const cumulusSection = sections[0] as HTMLElement;
    const cirrusSection = sections[1] as HTMLElement;
    const cbSection = sections[2] as HTMLElement;
    const clearSection = sections[3] as HTMLElement;

    expect(within(cumulusSection).getByText("Apricot Evening Drift")).toBeInTheDocument();
    expect(within(cirrusSection).getByText("Apricot Evening Drift")).toBeInTheDocument();
    expect(within(cbSection).getByText("Lilac Anvil Horizon")).toBeInTheDocument();
    expect(within(clearSection).getByRole("heading", { name: "Open Clear Skies" })).toBeInTheDocument();
    expect(within(clearSection).getByText("Still Morning Glass")).toBeInTheDocument();
  });
});
