import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { AureliaAppInner } from "../App";
import { MOCK_CATALOG, MOCK_PHOTOS } from "../test/fixtures";
import type { SkyPhoto } from "../lib/types";

vi.mock("@clerk/react", () => ({
  SignInButton: ({ children }: { children: ReactNode }) => (
    <div data-testid="clerk-signin-button">{children}</div>
  ),
  UserButton: () => <button data-testid="clerk-user-button" type="button">Account</button>,
  useAuth: () => ({ isSignedIn: true, getToken: async () => "test-token" }),
}));

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

describe("AureliaAppInner", () => {
  let photosDb: SkyPhoto[];
  let fetchMock: ReturnType<typeof vi.fn>;
  let confirmSpy: ReturnType<typeof vi.spyOn>;

  beforeEach(() => {
    photosDb = structuredClone(MOCK_PHOTOS);
    confirmSpy = vi.spyOn(window, "confirm").mockReturnValue(true);

    fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = typeof input === "string" ? input : input.toString();
      const method = (init?.method || "GET").toUpperCase();

      if (url === "/api/catalog" && method === "GET") {
        return jsonResponse(MOCK_CATALOG);
      }

      if (url.startsWith("/api/photos/upload") && method === "POST") {
        const createdPhoto: SkyPhoto = {
          ...MOCK_PHOTOS[0],
          id: "photo-new",
          title: "Fresh Sunset Upload",
          original_filename: "sunset.jpg",
        };
        photosDb = [createdPhoto, ...photosDb];
        return jsonResponse({ created: [createdPhoto], errors: [] });
      }

      if (url.match(/^\/api\/photos\/[^/?]+\/reanalyze$/) && method === "POST") {
        const id = url.split("/")[3];
        const found = photosDb.find((p) => p.id === id);
        if (!found) return jsonResponse({ error: "Not found" }, 404);
        const updated = { ...found, total_cloud_cover: 55.2 };
        photosDb = photosDb.map((p) => (p.id === id ? updated : p));
        return jsonResponse(updated);
      }

      if (url.match(/^\/api\/photos\/[^/?]+$/) && method === "GET") {
        const id = url.split("/")[3];
        const found = photosDb.find((p) => p.id === id);
        return found ? jsonResponse(found) : jsonResponse({ error: "Not found" }, 404);
      }

      if (url.match(/^\/api\/photos\/[^/?]+$/) && method === "PATCH") {
        const id = url.split("/")[3];
        const patch = JSON.parse(String(init?.body || "{}")) as { title?: string; captured_date?: string };
        const found = photosDb.find((p) => p.id === id);
        if (!found) return jsonResponse({ error: "Not found" }, 404);
        const updated = {
          ...found,
          ...(patch.title ? { title: patch.title } : {}),
          ...(patch.captured_date ? { captured_date: patch.captured_date } : {}),
        };
        photosDb = photosDb.map((p) => (p.id === id ? updated : p));
        return jsonResponse(updated);
      }

      if (url.match(/^\/api\/photos\/[^/?]+$/) && method === "DELETE") {
        const id = url.split("/")[3];
        photosDb = photosDb.filter((p) => p.id !== id);
        return jsonResponse({ deleted: true, id });
      }

      if (url.startsWith("/api/photos") && method === "GET") {
        const parsed = new URL(url, "http://localhost");
        const cloud = parsed.searchParams.get("cloud") || "";
        const mood = parsed.searchParams.get("color_mood") || "";
        const q = (parsed.searchParams.get("q") || "").toLowerCase();

        const filtered = photosDb.filter((p) => {
          if (cloud && !p.clouds.some((c) => c.code === cloud)) return false;
          if (mood && p.color_mood !== mood) return false;
          if (q && !`${p.title} ${p.color_mood_label}`.toLowerCase().includes(q)) return false;
          return true;
        });

        return jsonResponse({
          count: filtered.length,
          total_in_library: photosDb.length,
          photos: filtered,
        });
      }

      return jsonResponse({ error: `Unhandled mock: ${method} ${url}` }, 404);
    });

    vi.stubGlobal("fetch", fetchMock);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    confirmSpy.mockRestore();
  });

  it("renders the auth gate when signed out and hides gallery controls", () => {
    render(
      <AureliaAppInner
        clerkEnabled={true}
        signedIn={false}
        getToken={async () => null}
      />
    );

    expect(screen.getByText(/your private sanctuary of clouds/i)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Begin Your Sky Journal" })).toBeInTheDocument();
    expect(screen.queryByRole("tablist")).not.toBeInTheDocument();
  });

  it("loads catalog and photos with Authorization Bearer header when signed in", async () => {
    const getToken = vi.fn(async () => "test-token");
    render(
      <AureliaAppInner clerkEnabled={true} signedIn={true} getToken={getToken} />
    );

    expect(await screen.findByText("Apricot Evening Drift")).toBeInTheDocument();
    expect(screen.getByText("3 skies")).toBeInTheDocument();

    const photosCall = fetchMock.mock.calls.find(([url]) => String(url).startsWith("/api/photos"));
    expect(photosCall).toBeTruthy();
    const headers = new Headers(photosCall![1]?.headers);
    expect(headers.get("Authorization")).toBe("Bearer test-token");
  });

  it("switches between Gallery, By Date, By Color, and By Cloud Type tabs", async () => {
    const user = userEvent.setup();
    render(
      <AureliaAppInner clerkEnabled={true} signedIn={true} getToken={async () => "test-token"} />
    );
    await screen.findByText("Apricot Evening Drift");

    const decHeading = new Date(Date.UTC(2026, 11, 1)).toLocaleDateString(undefined, {
      month: "long",
      year: "numeric",
      timeZone: "UTC",
    });
    const dateTab = screen.getByRole("tab", { name: "By Date" });
    await user.click(dateTab);
    expect(dateTab).toHaveAttribute("aria-selected", "true");
    expect(screen.getByText(new RegExp(decHeading))).toBeInTheDocument();

    const colorTab = screen.getByRole("tab", { name: "By Color" });
    await user.click(colorTab);
    expect(colorTab).toHaveAttribute("aria-selected", "true");
    expect(screen.getByRole("heading", { name: "Golden Peach" })).toBeInTheDocument();

    const cloudTab = screen.getByRole("tab", { name: "By Cloud Type" });
    await user.click(cloudTab);
    expect(cloudTab).toHaveAttribute("aria-selected", "true");
    expect(screen.getByRole("heading", { name: "Open Clear Skies" })).toBeInTheDocument();
  });

  it("filters by cloud type, color mood pill, search, and resets filters", async () => {
    const user = userEvent.setup();
    render(
      <AureliaAppInner clerkEnabled={true} signedIn={true} getToken={async () => "test-token"} />
    );
    await screen.findByText("Apricot Evening Drift");

    // Filter by cloud type
    const cloudSelect = screen.getByDisplayValue("All cloud types");
    await user.selectOptions(cloudSelect, "Cb");
    await waitFor(() => {
      expect(fetchMock).toHaveBeenCalledWith(
        expect.stringContaining("/api/photos?cloud=Cb"),
        expect.anything()
      );
    });
    expect(await screen.findByText("Lilac Anvil Horizon")).toBeInTheDocument();
    expect(screen.queryByText("Apricot Evening Drift")).not.toBeInTheDocument();

    // Reset
    await user.click(screen.getByRole("button", { name: "Reset" }));
    expect(await screen.findByText("Apricot Evening Drift")).toBeInTheDocument();

    // Filter by mood pill
    const moodBtn = screen.getByRole("button", { name: /Golden Peach/i });
    await user.click(moodBtn);
    await waitFor(() => {
      expect(fetchMock).toHaveBeenCalledWith(
        expect.stringContaining("color_mood=golden_peach"),
        expect.anything()
      );
    });

    // Filter by search
    const searchInput = screen.getByPlaceholderText(/search skies, moods, clouds/i);
    await user.type(searchInput, "Apricot");
    await waitFor(() => {
      expect(fetchMock).toHaveBeenCalledWith(
        expect.stringContaining("q=Apricot"),
        expect.anything()
      );
    });
  });

  it("validates non-image uploads and uploads valid image files via FormData", async () => {
    const { container } = render(
      <AureliaAppInner clerkEnabled={true} signedIn={true} getToken={async () => "test-token"} />
    );
    await screen.findByText("Apricot Evening Drift");

    const fileInput = container.querySelector('input[type="file"]') as HTMLInputElement;

    // Invalid file
    const badFile = new File(["hello"], "notes.txt", { type: "text/plain" });
    fireEvent.change(fileInput, { target: { files: [badFile] } });
    expect(await screen.findByText(/please choose image files/i)).toBeInTheDocument();
    expect(fetchMock.mock.calls.some(([url]) => String(url).includes("/upload"))).toBe(false);

    // Valid image file
    const goodFile = new File([new Uint8Array([0xff, 0xd8, 0xff])], "sunset.jpg", { type: "image/jpeg" });
    fireEvent.change(fileInput, { target: { files: [goodFile] } });

    expect(await screen.findByText(/Added "Fresh Sunset Upload" to your sky gallery\./i)).toBeInTheDocument();
    expect(await screen.findByLabelText("Photo title")).toHaveValue("Fresh Sunset Upload");

    const uploadCall = fetchMock.mock.calls.find(([url]) => String(url) === "/api/photos/upload");
    expect(uploadCall).toBeTruthy();
    expect(uploadCall![1]?.body).toBeInstanceOf(FormData);
  });

  it("supports full modal CRUD: open, rename, reanalyze, and delete", async () => {
    const user = userEvent.setup();
    render(
      <AureliaAppInner clerkEnabled={true} signedIn={true} getToken={async () => "test-token"} />
    );
    await screen.findByText("Apricot Evening Drift");

    // Open
    await user.click(screen.getByRole("button", { name: "Open Apricot Evening Drift" }));
    const titleInput = await screen.findByLabelText("Photo title");
    expect(titleInput).toHaveValue("Apricot Evening Drift");

    // Rename (PATCH)
    await user.clear(titleInput);
    await user.type(titleInput, "Renamed Twilight Sky");
    await user.tab();
    await waitFor(() => {
      expect(fetchMock).toHaveBeenCalledWith(
        "/api/photos/photo-1",
        expect.objectContaining({ method: "PATCH" })
      );
    });

    // Reanalyze (POST)
    await user.click(screen.getByTitle("Re-analyze cloud masks"));
    expect(await screen.findByText("55.2% cloud veil")).toBeInTheDocument();
    expect(fetchMock).toHaveBeenCalledWith(
      "/api/photos/photo-1/reanalyze",
      expect.objectContaining({ method: "POST" })
    );

    // Delete (DELETE)
    await user.click(screen.getByTitle("Delete photo"));
    expect(confirmSpy).toHaveBeenCalled();
    expect(await screen.findByText("Sky photo removed.")).toBeInTheDocument();
    expect(screen.queryByLabelText("Photo title")).not.toBeInTheDocument();
    expect(screen.getByText("2 skies")).toBeInTheDocument();
  });
});
