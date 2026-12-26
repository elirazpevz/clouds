import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { BugReportDialog } from "../components/BugReportDialog";
import { FlagMistakeDialog } from "../components/FlagMistakeDialog";
import { MOCK_CLOUDS, MOCK_PHOTOS } from "../test/fixtures";

describe("Feedback dialogs", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("FlagMistakeDialog shows full cloud names only and submits optional suggestion + note", async () => {
    const user = userEvent.setup();
    const onSubmit = vi.fn().mockResolvedValue(undefined);
    const onClose = vi.fn();

    render(
      <FlagMistakeDialog
        open={true}
        photo={MOCK_PHOTOS[0]}
        catalogClouds={MOCK_CLOUDS}
        onClose={onClose}
        onSubmit={onSubmit}
      />
    );

    const select = screen.getByLabelText("Suggested cloud type");
    expect(select).toHaveTextContent("Cumulus");
    expect(select).toHaveTextContent("Cumulonimbus");
    expect(select).not.toHaveTextContent(/\bCu\b/);
    expect(select).not.toHaveTextContent(/\bCb\b/);

    const submitBtn = screen.getByRole("button", { name: "Submit Flag" });
    expect(submitBtn).toBeDisabled();

    await user.selectOptions(select, "Cirrus");
    await user.type(screen.getByPlaceholderText(/flat gray layer/i), "Looks like high wispy streaks.");
    expect(submitBtn).toBeEnabled();

    await user.click(submitBtn);
    await waitFor(() => {
      expect(onSubmit).toHaveBeenCalledWith({
        suggested_cloud: "Cirrus",
        comment: "Looks like high wispy streaks.",
      });
    });
  });

  it("BugReportDialog selects category, validates description, and posts to /api/bugs", async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      new Response(JSON.stringify({ id: "bug-1", status: "open" }), {
        status: 201,
        headers: { "Content-Type": "application/json" },
      })
    );
    vi.stubGlobal("fetch", fetchMock);

    const user = userEvent.setup();
    const onSubmitted = vi.fn();
    const onClose = vi.fn();
    const onError = vi.fn();

    render(
      <BugReportDialog
        open={true}
        getToken={async () => "tok-1"}
        onClose={onClose}
        onSubmitted={onSubmitted}
        onError={onError}
      />
    );

    await user.click(screen.getByRole("radio", { name: "Observatory" }));
    const sendBtn = screen.getByRole("button", { name: "Send Report" });
    expect(sendBtn).toBeDisabled();

    await user.type(screen.getByPlaceholderText(/describe what happened/i), "Diagram clips on narrow phone.");
    await user.click(sendBtn);

    await waitFor(() => {
      expect(fetchMock).toHaveBeenCalledWith(
        "/api/bugs",
        expect.objectContaining({ method: "POST" })
      );
      expect(onSubmitted).toHaveBeenCalledTimes(1);
      expect(onClose).toHaveBeenCalledTimes(1);
    });
    expect(onError).not.toHaveBeenCalled();

    const payload = JSON.parse(String(fetchMock.mock.calls[0][1]?.body));
    expect(payload.category).toBe("observatory");
    expect(payload.description).toBe("Diagram clips on narrow phone.");
  });
});
