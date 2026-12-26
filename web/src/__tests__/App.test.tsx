import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { AureliaAppInner } from "../App";
import { MOCK_CATALOG, MOCK_PHOTOS } from "../test/fixtures";
import type { SkyPhoto } from "../lib/types";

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
    useAuth: () => ({ isSignedIn: true, getToken: async () => "test-token" }),
  };
});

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
    window.history.replaceState({}, "", "/");
    photosDb = structuredClone(MOCK_PHOTOS);
    confirmSpy = vi.spyOn(window, "confirm").mockReturnValue(true);

    fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = typeof input === "string" ? input : input.toString();
      const method = (init?.method || "GET").toUpperCase();

      if (url === "/api/catalog" && method === "GET") {
        return jsonResponse(MOCK_CATALOG);
      }

      if (url === "/api/me" && method === "GET") {
        return jsonResponse({ user_id: "user-test", is_admin: false });
      }

      if (url === "/api/bugs" && method === "POST") {
        const body = JSON.parse(String(init?.body || "{}"));
        return jsonResponse({ id: "bug-1", status: "open", ...body }, 201);
      }

      if (url.match(/^\/api\/photos\/[^/?]+\/flag$/) && method === "POST") {
        const id = url.split("/")[3];
        const body = JSON.parse(String(init?.body || "{}"));
        return jsonResponse({ id: "flag-1", photo_id: id, status: "open", ...body }, 201);
      }

      if (url === "/api/observatory/state" && method === "GET") {
        return jsonResponse({
          chapters: [],
          total_levels: 11,
          completed_levels: 0,
          total_stars: 0,
          max_stars: 33,
          endless_unlocked: false,
          endless: { answered: 0, correct: 0, streak: 0, best_streak: 0, accuracy_pct: 0 },
          all_clouds: [],
        });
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
        const clouds = (parsed.searchParams.get("cloud") || "")
          .split(",")
          .map((s) => s.trim())
          .filter(Boolean);
        const moods = (parsed.searchParams.get("color_mood") || "")
          .split(",")
          .map((s) => s.trim())
          .filter(Boolean);
        const q = (parsed.searchParams.get("q") || "").toLowerCase();

        const filtered = photosDb.filter((p) => {
          if (clouds.length > 0 && !p.clouds.some((c) => clouds.includes(c.code))) return false;
          if (moods.length > 0 && !moods.includes(p.color_mood)) return false;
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
    window.history.replaceState({}, "", "/");
    vi.unstubAllGlobals();
    confirmSpy.mockRestore();
  });

  it("renders the auth gate when signed out and hides gallery controls", async () => {
    render(
      <AureliaAppInner
        clerkEnabled={true}
        signedIn={false}
        getToken={async () => null}
      />
    );

    expect(await screen.findByText(/your private sanctuary of clouds/i)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Begin Your Sky Journal" })).toBeInTheDocument();
    expect(screen.queryByRole("tablist")).not.toBeInTheDocument();
  });

  it("loads catalog and photos with Authorization Bearer header when signed in", async () => {
    const getToken = vi.fn(async () => "test-token");
    render(
      <AureliaAppInner clerkEnabled={true} signedIn={true} getToken={getToken} />
    );

    expect(await screen.findByText("Apricot Evening Drift")).toBeInTheDocument();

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

    // Reset button is always mounted and disabled before any filter is applied
    const resetBtn = screen.getByRole("button", { name: "Reset" });
    expect(resetBtn).toBeDisabled();

    // Multi-select filter by cloud types via custom SoftSelect
    const cloudTrigger = screen.getByRole("combobox", { name: "Filter by cloud type" });
    await user.click(cloudTrigger);
    await user.click(screen.getByRole("option", { name: "Cumulonimbus" }));
    expect(resetBtn).toBeEnabled();
    await waitFor(() => {
      expect(fetchMock).toHaveBeenCalledWith(
        expect.stringContaining("/api/photos?cloud=Cb"),
        expect.anything()
      );
    });
    expect(await screen.findByText("Lilac Anvil Horizon")).toBeInTheDocument();
    expect(screen.queryByText("Apricot Evening Drift")).not.toBeInTheDocument();

    // Add Cumulus to make it multi-select (Cb,Cu) — both photos appear
    await user.click(screen.getByRole("option", { name: "Cumulus" }));
    await waitFor(() => {
      expect(fetchMock).toHaveBeenCalledWith(
        expect.stringContaining("/api/photos?cloud=Cb%2CCu"),
        expect.anything()
      );
    });
    expect(await screen.findByText("Apricot Evening Drift")).toBeInTheDocument();
    expect(screen.getByText("Lilac Anvil Horizon")).toBeInTheDocument();
    expect(cloudTrigger).toHaveTextContent("+1");

    // Reset
    await user.keyboard("{Escape}");
    await user.click(resetBtn);
    expect(resetBtn).toBeDisabled();
    expect(await screen.findByText("Apricot Evening Drift")).toBeInTheDocument();

    // Filter by sunset mood via custom SoftSelect
    const moodTrigger = screen.getByRole("combobox", { name: "Filter by sunset mood" });
    await user.click(moodTrigger);
    await user.click(screen.getByRole("option", { name: "Rose Lavender" }));
    await waitFor(() => {
      expect(fetchMock).toHaveBeenCalledWith(
        expect.stringContaining("color_mood=rose_lavender"),
        expect.anything()
      );
    });
    await user.keyboard("{Escape}");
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
  });

  it("validates non-image uploads and runs progressive 3-stage upload (preview → upload → prediction)", async () => {
    let resolveUpload!: (res: Response) => void;
    let resolveAnalyze!: (res: Response) => void;
    const uploadDeferred = new Promise<Response>((res) => { resolveUpload = res; });
    const analyzeDeferred = new Promise<Response>((res) => { resolveAnalyze = res; });

    const baseImpl = fetchMock.getMockImplementation()! as (
      input: RequestInfo | URL,
      init?: RequestInit
    ) => Promise<Response>;
    fetchMock.mockImplementation(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = typeof input === "string" ? input : input.toString();
      const method = (init?.method || "GET").toUpperCase();
      if (url === "/api/photos/upload?defer_analysis=1" && method === "POST") {
        return uploadDeferred;
      }
      if (url === "/api/photos/photo-new/reanalyze" && method === "POST") {
        return analyzeDeferred;
      }
      return baseImpl(input, init);
    });

    const user = userEvent.setup();
    render(
      <AureliaAppInner clerkEnabled={true} signedIn={true} getToken={async () => "test-token"} />
    );
    await screen.findByText("Apricot Evening Drift");

    // Open Upload Dialog via header button
    await user.click(screen.getByRole("button", { name: /upload skies/i }));
    expect(await screen.findByRole("dialog", { name: /upload sky photographs/i })).toBeInTheDocument();
    const fileInput = screen.getByLabelText("Choose sky image files") as HTMLInputElement;

    // Invalid file
    const badFile = new File(["hello"], "notes.txt", { type: "text/plain" });
    fireEvent.change(fileInput, { target: { files: [badFile] } });
    expect(await screen.findByText(/please choose image files/i)).toBeInTheDocument();
    expect(fetchMock.mock.calls.some(([url]) => String(url).includes("/upload"))).toBe(false);

    // Re-open Upload Dialog and choose a valid image file
    await user.click(screen.getByRole("button", { name: /upload skies/i }));
    const goodInput = screen.getByLabelText("Choose sky image files") as HTMLInputElement;
    const goodFile = new File([new Uint8Array([0xff, 0xd8, 0xff])], "sunset.jpg", {
      type: "image/jpeg",
      lastModified: Date.UTC(2026, 11, 22),
    });
    fireEvent.change(goodInput, { target: { files: [goodFile] } });
    expect(screen.queryByRole("dialog", { name: /upload sky photographs/i })).not.toBeInTheDocument();

    const optimisticCard = await screen.findByRole("button", { name: "Open Sunset" });
    expect(optimisticCard).toHaveAttribute("aria-busy", "true");
    expect(within(optimisticCard).getByText("Uploading…")).toBeInTheDocument();
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();

    const uploadCall = fetchMock.mock.calls.find(([url]) => String(url) === "/api/photos/upload?defer_analysis=1");
    expect(uploadCall).toBeTruthy();
    expect(uploadCall![1]?.body).toBeInstanceOf(FormData);

    // Stage 1 resolves: card updates in-place with server title and moves to "Predicting clouds…"
    const savedPending: SkyPhoto = {
      ...MOCK_PHOTOS[0],
      id: "photo-new",
      title: "Fresh Sunset Upload",
      original_filename: "sunset.jpg",
      captured_date: "2026-12-21",
      color_mood: "pending",
      color_mood_label: "Analyzing…",
      color_mood_hex: "#E5C683",
      palette: [],
      clouds: [],
      global_top3: [],
      total_cloud_cover: 0,
      engine_mode: "pending",
    };
    resolveUpload(jsonResponse({ created: [savedPending], errors: [] }));

    const analyzingCard = await screen.findByRole("button", { name: "Open Fresh Sunset Upload" });
    expect(analyzingCard).toHaveAttribute("aria-busy", "true");
    expect(within(analyzingCard).getByText("Predicting clouds…")).toBeInTheDocument();
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();

    // Stage 2 resolves: card updates in-place with mood, palette, and cloud tags (modal stays closed)
    const analyzedPhoto: SkyPhoto = {
      ...MOCK_PHOTOS[0],
      id: "photo-new",
      title: "Fresh Sunset Upload",
      original_filename: "sunset.jpg",
      captured_date: "2026-12-21",
    };
    resolveAnalyze(jsonResponse(analyzedPhoto));

    await waitFor(() => {
      const readyCard = screen.getByRole("button", { name: "Open Fresh Sunset Upload" });
      expect(readyCard).toHaveAttribute("aria-busy", "false");
      expect(within(readyCard).getByText("Golden Peach")).toBeInTheDocument();
      expect(within(readyCard).getByText("Cumulus")).toBeInTheDocument();
    });
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(await screen.findByText(/Cloud patterns ready for "Fresh Sunset Upload"\./i)).toBeInTheDocument();
  });

  it("keeps uploaded photo in gallery with error state when prediction fails", async () => {
    const baseImpl = fetchMock.getMockImplementation()! as (
      input: RequestInfo | URL,
      init?: RequestInit
    ) => Promise<Response>;
    fetchMock.mockImplementation(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = typeof input === "string" ? input : input.toString();
      const method = (init?.method || "GET").toUpperCase();
      if (url === "/api/photos/upload?defer_analysis=1" && method === "POST") {
        const savedPending: SkyPhoto = {
          ...MOCK_PHOTOS[2],
          id: "photo-fail",
          title: "Cloudy Horizon",
          color_mood: "pending",
          color_mood_label: "Analyzing…",
          palette: [],
          clouds: [],
          engine_mode: "pending",
        };
        return jsonResponse({ created: [savedPending], errors: [] });
      }
      if (url === "/api/photos/photo-fail/reanalyze" && method === "POST") {
        return jsonResponse({ error: "ZeroGPU busy" }, 500);
      }
      return baseImpl(input, init);
    });

    const user = userEvent.setup();
    render(
      <AureliaAppInner clerkEnabled={true} signedIn={true} getToken={async () => "test-token"} />
    );
    await screen.findByText("Apricot Evening Drift");

    await user.click(screen.getByRole("button", { name: /upload skies/i }));
    const fileInput = screen.getByLabelText("Choose sky image files") as HTMLInputElement;
    const goodFile = new File([new Uint8Array([0xff, 0xd8, 0xff])], "cloudy.jpg", { type: "image/jpeg" });
    fireEvent.change(fileInput, { target: { files: [goodFile] } });

    const errorCard = await screen.findByRole("button", { name: "Open Cloudy Horizon" });
    await waitFor(() => {
      expect(within(errorCard).getByText("! Prediction failed")).toBeInTheDocument();
    });
    expect(await screen.findByText(/Prediction failed for "Cloudy Horizon"/i)).toBeInTheDocument();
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

    // Delete opens custom ConfirmDialog (not window.confirm)
    await user.click(screen.getByTitle("Delete photo"));
    expect(confirmSpy).not.toHaveBeenCalled();
    expect(await screen.findByRole("alertdialog")).toBeInTheDocument();

    // Cancel keeps both photo and modal
    await user.click(screen.getByRole("button", { name: "Keep Photo" }));
    expect(screen.queryByRole("alertdialog")).not.toBeInTheDocument();
    expect(screen.getByLabelText("Photo title")).toBeInTheDocument();

    // Confirm actually deletes
    await user.click(screen.getByTitle("Delete photo"));
    await user.click(await screen.findByRole("button", { name: "Delete Sky" }));
    expect(await screen.findByText("Sky photo removed.")).toBeInTheDocument();
    expect(screen.queryByLabelText("Photo title")).not.toBeInTheDocument();
    expect(screen.queryByText("Apricot Evening Drift")).not.toBeInTheDocument();
  });

  it("shows loading card instead of unauthenticated gate while auth is loading", async () => {
    render(
      <AureliaAppInner
        clerkEnabled={true}
        authLoaded={false}
        signedIn={false}
        getToken={async () => null}
        initialPath="/"
      />
    );

    expect(await screen.findByText("Preparing your sky sanctuary…")).toBeInTheDocument();
    expect(screen.queryByText(/your private sanctuary of clouds/i)).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Begin Your Sky Journal" })).not.toBeInTheDocument();
    expect(fetchMock.mock.calls.some(([url]) => String(url).startsWith("/api/photos"))).toBe(false);
  });

  it("switches smoothly between Sky Journal (/) and Observatory (/observatory) with history support", async () => {
    const user = userEvent.setup();
    render(
      <AureliaAppInner clerkEnabled={true} signedIn={true} getToken={async () => "test-token"} />
    );
    await screen.findByText("Apricot Evening Drift");

    expect(screen.getByRole("button", { name: /upload skies/i })).toBeInTheDocument();
    expect(screen.queryByPlaceholderText(/search skies/i)).not.toBeInTheDocument();

    await user.click(screen.getByRole("link", { name: /Observatory/i }));
    await waitFor(() => expect(window.location.pathname).toBe("/observatory"));
    expect(await screen.findByText("A calm journey to read the sky")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /upload skies/i })).not.toBeInTheDocument();
    expect(screen.queryByRole("tablist")).not.toBeInTheDocument();

    // Browser Back
    window.history.back();
    await waitFor(() => expect(window.location.pathname).toBe("/"));
    expect(await screen.findByText("Apricot Evening Drift")).toBeInTheDocument();

    // Link navigation back to Observatory and then Sky Journal
    await user.click(screen.getByRole("link", { name: /Observatory/i }));
    await waitFor(() => expect(window.location.pathname).toBe("/observatory"));
    await user.click(screen.getByRole("link", { name: "Sky Journal" }));
    await waitFor(() => expect(window.location.pathname).toBe("/"));
    expect(await screen.findByText("Apricot Evening Drift")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /upload skies/i })).toBeInTheDocument();
  });

  it("opens directly in The Observatory when loaded at /observatory", async () => {
    render(
      <AureliaAppInner
        clerkEnabled={true}
        signedIn={true}
        getToken={async () => "test-token"}
        initialPath="/observatory"
      />
    );

    expect(await screen.findByText("A calm journey to read the sky")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /Observatory/i })).toHaveAttribute("aria-current", "page");
  });
});
