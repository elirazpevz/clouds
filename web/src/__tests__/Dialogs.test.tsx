import { fireEvent, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { ConfirmDialog } from "../components/ConfirmDialog";
import { UploadDialog } from "../components/UploadDialog";

describe("ConfirmDialog", () => {
  it("renders title and description and triggers cancel or confirm", async () => {
    const user = userEvent.setup();
    const onConfirm = vi.fn();
    const onCancel = vi.fn();

    render(
      <ConfirmDialog
        open={true}
        title='Remove "Sunset"?'
        description="This action removes the photo permanently."
        previewUrl="blob:http://localhost/preview.jpg"
        onConfirm={onConfirm}
        onCancel={onCancel}
      />
    );

    expect(screen.getByRole("alertdialog")).toBeInTheDocument();
    expect(screen.getByText('Remove "Sunset"?')).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Keep Photo" }));
    expect(onCancel).toHaveBeenCalledTimes(1);

    await user.keyboard("{Escape}");
    expect(onCancel).toHaveBeenCalledTimes(2);

    await user.click(screen.getByRole("button", { name: "Delete Sky" }));
    expect(onConfirm).toHaveBeenCalledTimes(1);
  });
});

describe("UploadDialog", () => {
  it("explains the upload pipeline and handles Browse Files selection", async () => {
    const user = userEvent.setup();
    const onClose = vi.fn();
    const onFilesSelected = vi.fn();

    render(
      <UploadDialog open={true} onClose={onClose} onFilesSelected={onFilesSelected} />
    );

    expect(screen.getByRole("dialog", { name: /upload sky photographs/i })).toBeInTheDocument();
    expect(screen.getByText(/Instant preview/i)).toBeInTheDocument();
    expect(screen.getByText(/Cloud detection/i)).toBeInTheDocument();
    expect(screen.getByText(/Pattern masks/i)).toBeInTheDocument();

    const fileInput = screen.getByLabelText("Choose sky image files") as HTMLInputElement;
    const file = new File([new Uint8Array([0xff, 0xd8, 0xff])], "dawn.jpg", { type: "image/jpeg" });
    fireEvent.change(fileInput, { target: { files: [file] } });

    expect(onClose).toHaveBeenCalledTimes(1);
    expect(onFilesSelected).toHaveBeenCalledTimes(1);

    await user.keyboard("{Escape}");
    expect(onClose).toHaveBeenCalledTimes(2);
  });

  it("handles drag and drop onto the dropzone", () => {
    const onClose = vi.fn();
    const onFilesSelected = vi.fn();

    render(
      <UploadDialog open={true} onClose={onClose} onFilesSelected={onFilesSelected} />
    );

    const dropzone = screen.getByTestId("upload-dropzone");
    const file = new File([new Uint8Array([0xff, 0xd8, 0xff])], "dusk.png", { type: "image/png" });

    fireEvent.dragEnter(dropzone);
    expect(dropzone).toHaveClass("is-drag-over");
    expect(screen.getByText(/Release to upload your skies/i)).toBeInTheDocument();

    fireEvent.drop(dropzone, { dataTransfer: { files: [file] } });
    expect(onClose).toHaveBeenCalledTimes(1);
    expect(onFilesSelected).toHaveBeenCalledTimes(1);
  });
});
