import { fireEvent, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { PhotoModal } from "../components/PhotoModal";
import { MOCK_CLOUDS, MOCK_PHOTOS } from "../test/fixtures";

const CLOUD_MAP = new Map(MOCK_CLOUDS.map((c) => [c.id, c]));

function renderModal(overrides: Partial<Parameters<typeof PhotoModal>[0]> = {}) {
  const props: Parameters<typeof PhotoModal>[0] = {
    photo: MOCK_PHOTOS[0],
    cloudById: CLOUD_MAP,
    onClose: vi.fn(),
    onSaveMeta: vi.fn().mockResolvedValue(undefined),
    onReanalyze: vi.fn().mockResolvedValue(undefined),
    onDelete: vi.fn().mockResolvedValue(undefined),
    ...overrides,
  };
  return { ...render(<PhotoModal {...props} />), props };
}

describe("PhotoModal", () => {
  it("displays photo metadata, palette swatches, and cloud field guide cards", () => {
    renderModal();

    expect(screen.getByLabelText("Photo title")).toHaveValue("Apricot Evening Drift");
    expect(screen.getByText("48.5% cloud veil")).toBeInTheDocument();
    expect(screen.getByText("Golden Peach")).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Cumulus" })).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Cirrus" })).toBeInTheDocument();
    expect(document.querySelector(".code-badge")).not.toBeInTheDocument();
    expect(screen.getByText("31.2%")).toBeInTheDocument();
    expect(screen.getByText("91%")).toBeInTheDocument();
  });

  it("displays open clear-sky fallback card when no clouds are detected", () => {
    renderModal({ photo: MOCK_PHOTOS[2] });
    expect(screen.getByText(/serene, open sky/i)).toBeInTheDocument();
  });

  it("displays analyzing banner and skeleton field guide when engine_mode is pending", () => {
    renderModal({
      photo: {
        ...MOCK_PHOTOS[2],
        color_mood: "pending",
        color_mood_label: "Analyzing…",
        palette: [],
        engine_mode: "pending",
        upload_stage: "analyzing",
      },
    });
    expect(screen.getByText("Predicting cloud formations…")).toBeInTheDocument();
    expect(screen.getByText("Analyzing cloud formations…")).toBeInTheDocument();
    expect(screen.queryByText(/serene, open sky/i)).not.toBeInTheDocument();
  });

  it("saves edited title on blur and skips saving unchanged title", async () => {
    const user = userEvent.setup();
    const { props } = renderModal();

    const input = screen.getByLabelText("Photo title");
    await user.click(input);
    await user.tab();
    expect(props.onSaveMeta).not.toHaveBeenCalled();

    await user.clear(input);
    await user.type(input, "Golden Hour Drift");
    await user.tab();
    expect(props.onSaveMeta).toHaveBeenCalledWith({ title: "Golden Hour Drift" });
  });

  it("saves updated captured date on change", () => {
    const { props, container } = renderModal();
    const dateInput = container.querySelector('input[type="date"]') as HTMLInputElement;
    fireEvent.change(dateInput, { target: { value: "2026-12-20" } });
    expect(props.onSaveMeta).toHaveBeenCalledWith({ captured_date: "2026-12-20" });
  });

  it("toggles patterns, hold-to-peek, and adjusts pattern opacity slider", async () => {
    const user = userEvent.setup();
    renderModal();

    const toggleBtn = screen.getByRole("button", { name: /patterns on/i });
    await user.click(toggleBtn);
    expect(screen.getByRole("button", { name: /patterns off/i })).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: /patterns off/i }));
    expect(screen.getByRole("button", { name: /patterns on/i })).toBeInTheDocument();

    const peekBtn = screen.getByRole("button", { name: /hold to peek/i });
    fireEvent.mouseDown(peekBtn);
    fireEvent.mouseUp(peekBtn);

    const slider = screen.getByLabelText(/pattern & veil/i);
    expect(screen.getByText("72%")).toBeInTheDocument();
    fireEvent.change(slider, { target: { value: "45" } });
    expect(screen.getByText("45%")).toBeInTheDocument();
  });

  it("spotlights and locks cloud legend pills on hover and click", async () => {
    const user = userEvent.setup();
    renderModal();

    const cuPill = screen.getByRole("button", { name: "Cumulus" });
    const ciPill = screen.getByRole("button", { name: "Cirrus" });

    await user.hover(cuPill);
    expect(cuPill).toHaveClass("spotlight");
    expect(ciPill).toHaveClass("dimmed");

    await user.unhover(cuPill);
    expect(cuPill).not.toHaveClass("spotlight");
    expect(ciPill).not.toHaveClass("dimmed");

    // Lock spotlight via click
    await user.click(cuPill);
    expect(cuPill).toHaveClass("spotlight");
    expect(ciPill).toHaveClass("dimmed");

    await user.unhover(cuPill);
    expect(cuPill).toHaveClass("spotlight");

    // Unlock via second click
    await user.click(cuPill);
    expect(cuPill).not.toHaveClass("spotlight");
  });

  it("triggers reanalyze, delete, and close via buttons, backdrop, and Escape", async () => {
    const user = userEvent.setup();
    const { props } = renderModal();

    await user.click(screen.getByTitle("Re-analyze cloud masks"));
    expect(props.onReanalyze).toHaveBeenCalledTimes(1);

    await user.click(screen.getByTitle("Delete photo"));
    expect(props.onDelete).toHaveBeenCalledTimes(1);

    await user.click(screen.getByTitle("Close (Esc)"));
    expect(props.onClose).toHaveBeenCalledTimes(1);

    fireEvent.click(screen.getByRole("dialog"));
    expect(props.onClose).toHaveBeenCalledTimes(2);

    await user.keyboard("{Escape}");
    expect(props.onClose).toHaveBeenCalledTimes(3);
  });

  it("shows Flag mistake button when analyzed and hides it while analyzing", async () => {
    const user = userEvent.setup();
    const onFlagMistake = vi.fn();

    const first = renderModal({ onFlagMistake, flagged: false });
    const flagBtn = screen.getByRole("button", { name: /flag mistake/i });
    await user.click(flagBtn);
    expect(onFlagMistake).toHaveBeenCalledTimes(1);
    first.unmount();

    renderModal({
      onFlagMistake,
      photo: { ...MOCK_PHOTOS[2], engine_mode: "pending", upload_stage: "analyzing" },
    });
    expect(screen.queryByRole("button", { name: /flag mistake/i })).not.toBeInTheDocument();
  });
});
