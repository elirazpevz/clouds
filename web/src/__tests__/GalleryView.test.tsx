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
    expect(screen.getByText("Cumulus")).toBeInTheDocument();
    expect(screen.getByText("Cirrus")).toBeInTheDocument();
    expect(screen.queryByText("Cu Cumulus")).not.toBeInTheDocument();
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
    expect(container.querySelector(".code-badge")).not.toBeInTheDocument();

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

  it("renders uploading and analyzing skeleton cards and handles click guards", async () => {
    const user = userEvent.setup();
    const uploadingPhoto = {
      ...MOCK_PHOTOS[2],
      id: "temp-1",
      title: "Evening Horizon",
      thumb_url: "",
      palette: [],
      color_mood: "pending",
      color_mood_label: "Uploading…",
      engine_mode: "pending",
      upload_stage: "uploading" as const,
    };
    const analyzingPhoto = {
      ...MOCK_PHOTOS[2],
      id: "saved-2",
      title: "Pink Dusk Veil",
      palette: [],
      color_mood: "pending",
      color_mood_label: "Analyzing…",
      engine_mode: "pending",
      upload_stage: "analyzing" as const,
    };

    const { props } = renderGallery({ photos: [uploadingPhoto, analyzingPhoto] });

    const uploadingCard = screen.getByRole("button", { name: "Open Evening Horizon" });
    expect(uploadingCard).toHaveAttribute("aria-busy", "true");
    expect(uploadingCard).toHaveAttribute("aria-disabled", "true");
    expect(within(uploadingCard).getByText("Uploading…")).toBeInTheDocument();
    expect(within(uploadingCard).getByText("Uploading photo…")).toBeInTheDocument();
    expect(within(uploadingCard).queryByText("Clear Sky")).not.toBeInTheDocument();

    await user.click(uploadingCard);
    expect(props.onOpenPhoto).not.toHaveBeenCalled();

    const analyzingCard = screen.getByRole("button", { name: "Open Pink Dusk Veil" });
    expect(analyzingCard).toHaveAttribute("aria-busy", "true");
    expect(within(analyzingCard).getByText("Predicting clouds…")).toBeInTheDocument();
    expect(within(analyzingCard).getByText("Mapping clouds…")).toBeInTheDocument();

    await user.click(analyzingCard);
    expect(props.onOpenPhoto).toHaveBeenCalledWith("saved-2");
  });

  it("groups pending photos into Analyzing Skies and Analyzing Formations sections", () => {
    const pendingPhoto = {
      ...MOCK_PHOTOS[2],
      id: "saved-pending",
      title: "Pending Sunset",
      palette: [],
      color_mood: "pending",
      color_mood_label: "Analyzing…",
      engine_mode: "pending",
      upload_stage: "analyzing" as const,
    };

    const { container, rerender } = renderGallery({
      photos: [pendingPhoto, ...MOCK_PHOTOS],
      viewMode: "color",
    });

    let sections = Array.from(container.querySelectorAll(".group-section"));
    expect(within(sections[0] as HTMLElement).getByRole("heading", { name: /analyzing skies/i })).toBeInTheDocument();
    expect(within(sections[0] as HTMLElement).getByText("Pending Sunset")).toBeInTheDocument();

    rerender(
      <GalleryView
        photos={[pendingPhoto, ...MOCK_PHOTOS]}
        catalog={MOCK_CATALOG}
        viewMode="cloud"
        loading={false}
        hasFilters={false}
        onOpenPhoto={vi.fn()}
        onResetFilters={vi.fn()}
        onUploadClick={vi.fn()}
      />
    );

    sections = Array.from(container.querySelectorAll(".group-section"));
    expect(within(sections[0] as HTMLElement).getByRole("heading", { name: /analyzing formations/i })).toBeInTheDocument();
    expect(within(sections[0] as HTMLElement).getByText("Pending Sunset")).toBeInTheDocument();
    const clearSection = sections[sections.length - 1] as HTMLElement;
    expect(within(clearSection).getByRole("heading", { name: "Open Clear Skies" })).toBeInTheDocument();
    expect(within(clearSection).queryByText("Pending Sunset")).not.toBeInTheDocument();
  });
});
