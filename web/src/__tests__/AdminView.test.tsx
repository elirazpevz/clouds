import {
  RouterProvider,
  createMemoryHistory,
  createRootRoute,
  createRouter,
} from "@tanstack/react-router";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { AdminView } from "../components/AdminView";
import { AppContext, type AppContextValue } from "../lib/appContext";
import type { AdminOverview, AdminPhotoFlagRow, AdminPhotoItem, BugReportItem } from "../lib/types";
import { MOCK_CATALOG, MOCK_PHOTOS } from "../test/fixtures";

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

const DAILY = Array.from({ length: 30 }, (_, i) => ({
  date: `2026-11-${String(i + 1).padStart(2, "0")}`,
  images: i >= 23 ? 2 : 1,
  users: i === 29 ? 1 : 0,
  flags: 0,
}));

const MOCK_OVERVIEW: AdminOverview = {
  total_users: 4,
  users_last_7d: 2,
  users_last_30d: 4,
  active_users_7d: 3,
  active_users_30d: 4,
  users_source: "clerk",
  total_images: 12,
  images_last_7d: 5,
  images_last_30d: 12,
  low_confidence_images: 1,
  low_confidence_threshold: 0.7,
  avg_confidence: 0.78,
  open_flags: 1,
  total_flags: 1,
  flags_last_7d: 1,
  flags_last_30d: 1,
  open_bugs: 1,
  total_bugs: 1,
  bugs_last_7d: 1,
  bugs_last_30d: 1,
  daily_series: DAILY,
  cloud_stats: [
    { taxonomy_id: 1, name: "Cumulus", count: 6, avg_confidence: 0.84, low_confidence_count: 0 },
    { taxonomy_id: 5, name: "Cumulonimbus", count: 2, avg_confidence: 0.62, low_confidence_count: 1 },
  ],
};

function makeAdminPhotos(): AdminPhotoItem[] {
  return [
    {
      ...MOCK_PHOTOS[1],
      id: "admin-low-1",
      title: "Hazy Storm Edge",
      user_id: "user_abcdef123456",
      min_confidence: 0.52,
      avg_confidence: 0.52,
      flags: [
        {
          id: "flag-1",
          photo_id: "admin-low-1",
          user_id: "user_abcdef123456",
          suggested_cloud: "Cumulus",
          comment: "Mask looks too big on the right side.",
          status: "open",
          created_at: "2026-12-26T10:00:00Z",
          resolved_at: null,
        },
      ],
      open_flag_count: 1,
    },
    {
      ...MOCK_PHOTOS[0],
      id: "admin-high-1",
      title: "Clear Afternoon Puffs",
      user_id: "user_999988887777",
      min_confidence: 0.91,
      avg_confidence: 0.91,
      flags: [],
      open_flag_count: 0,
    },
  ];
}

function renderAdmin(overrides: Partial<AppContextValue> = {}) {
  const value: AppContextValue = {
    clerkEnabled: true,
    authLoaded: true,
    signedIn: true,
    isAdmin: true,
    adminChecked: true,
    getToken: async () => "admin-token",
    toasts: [],
    pushToast: vi.fn(),
    ...overrides,
  };

  const rootRoute = createRootRoute({
    component: () => (
      <AppContext.Provider value={value}>
        <AdminView />
      </AppContext.Provider>
    ),
  });
  const router = createRouter({
    routeTree: rootRoute,
    history: createMemoryHistory({ initialEntries: ["/admin"] }),
  });

  return { ...render(<RouterProvider router={router} />), value };
}

describe("AdminView", () => {
  let photos: AdminPhotoItem[];
  let flags: AdminPhotoFlagRow[];
  let bugs: BugReportItem[];
  let fetchMock: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    photos = makeAdminPhotos();
    flags = [
      {
        id: "flag-1",
        photo_id: "admin-low-1",
        user_id: "user_abcdef123456",
        suggested_cloud: "Cumulus",
        comment: "Mask looks too big on the right side.",
        status: "open",
        created_at: "2026-12-26T10:00:00Z",
        resolved_at: null,
        photo_exists: true,
        photo_title: "Hazy Storm Edge",
        photo_thumb_url: "/api/media/admin-low-1/thumb",
        photo_clouds: [{ taxonomy_id: 5, name: "Cumulonimbus", confidence: 0.52 }],
      },
    ];
    bugs = [
      {
        id: "bug-1",
        user_id: "user_abcdef123456",
        category: "ui",
        description: "Sunset button overlaps on narrow tablet.",
        page_path: "/observatory",
        user_agent: "Mozilla/5.0 TestBrowser",
        status: "open",
        created_at: "2026-12-26T12:00:00Z",
        resolved_at: null,
      },
    ];

    fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = typeof input === "string" ? input : input.toString();
      const method = (init?.method || "GET").toUpperCase();

      if (url === "/api/catalog") return jsonResponse(MOCK_CATALOG);
      if (url === "/api/admin/overview") {
        return jsonResponse({
          ...MOCK_OVERVIEW,
          open_flags: flags.filter((f) => f.status === "open").length,
          open_bugs: bugs.filter((b) => b.status === "open").length,
        });
      }
      if (url.startsWith("/api/admin/photos")) {
        const parsed = new URL(url, "http://localhost");
        const filter = parsed.searchParams.get("filter") || "all";
        let list = photos;
        if (filter === "low_confidence") {
          list = photos.filter((p) => p.min_confidence !== null && p.min_confidence < 0.7);
        } else if (filter === "flagged") {
          list = photos.filter((p) => p.flags.length > 0);
        }
        return jsonResponse({ count: list.length, threshold: 0.7, photos: list });
      }
      if (url.startsWith("/api/admin/flags") && method === "GET") {
        const parsed = new URL(url, "http://localhost");
        const status = parsed.searchParams.get("status");
        const list = status ? flags.filter((f) => f.status === status) : flags;
        return jsonResponse({ count: list.length, flags: list });
      }
      if (url.match(/^\/api\/admin\/flags\/[^/]+$/) && method === "PATCH") {
        const id = url.split("/")[4];
        const { status } = JSON.parse(String(init?.body || "{}"));
        flags = flags.map((f) => (f.id === id ? { ...f, status } : f));
        photos = photos.map((p) => ({
          ...p,
          flags: p.flags.map((f) => (f.id === id ? { ...f, status } : f)),
          open_flag_count: p.flags.filter((f) => (f.id === id ? status === "open" : f.status === "open")).length,
        }));
        return jsonResponse(flags.find((f) => f.id === id));
      }
      if (url.startsWith("/api/admin/bugs") && method === "GET") {
        const parsed = new URL(url, "http://localhost");
        const status = parsed.searchParams.get("status");
        const list = status ? bugs.filter((b) => b.status === status) : bugs;
        return jsonResponse({ count: list.length, bugs: list });
      }
      if (url.match(/^\/api\/admin\/bugs\/[^/]+$/) && method === "PATCH") {
        const id = url.split("/")[4];
        const { status } = JSON.parse(String(init?.body || "{}"));
        bugs = bugs.map((b) => (b.id === id ? { ...b, status } : b));
        return jsonResponse(bugs.find((b) => b.id === id));
      }
      return jsonResponse({ error: `Unhandled ${method} ${url}` }, 404);
    });

    vi.stubGlobal("fetch", fetchMock);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("blocks non-admin users with a clear explanation card", async () => {
    renderAdmin({ isAdmin: false, adminChecked: true });
    expect(await screen.findByText("Sanctuary Admin is restricted")).toBeInTheDocument();
    expect(screen.getByText(/ADMIN_EMAILS/i)).toBeInTheDocument();
    expect(fetchMock.mock.calls.some(([u]) => String(u).startsWith("/api/admin/"))).toBe(false);
  });

  it("renders analytics KPIs, toggles 7d/30d chart, and uses full cloud names only", async () => {
    const user = userEvent.setup();
    renderAdmin();

    expect(await screen.findByText("Sanctuary Admin")).toBeInTheDocument();
    expect(await screen.findByText("+2 (7d)")).toBeInTheDocument();
    expect(screen.getByText("+5 (7d)")).toBeInTheDocument();
    expect(screen.getByText("Cumulonimbus")).toBeInTheDocument();
    expect(screen.queryByText(/\bCb\b/)).not.toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "30 Days" }));
    expect(screen.getByText(/last 30 days/i)).toBeInTheDocument();
  });

  it("filters low-confidence skies and opens the mask inspector modal", async () => {
    const user = userEvent.setup();
    renderAdmin();

    await user.click(await screen.findByRole("tab", { name: /Masks & Predictions/i }));
    const lowCard = await screen.findByRole("button", { name: /Hazy Storm Edge/i });
    expect(lowCard).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Clear Afternoon Puffs/i })).not.toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "All Skies" }));
    expect(await screen.findByRole("button", { name: /Clear Afternoon Puffs/i })).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: /Hazy Storm Edge/i }));
    expect(await screen.findByRole("dialog", { name: /Inspect Hazy Storm Edge/i })).toBeInTheDocument();
    expect(screen.getByText("Mask looks too big on the right side.")).toBeInTheDocument();
    expect(screen.getByText("Global Classifier Top 3")).toBeInTheDocument();
  });

  it("resolves flagged mistakes and bug reports", async () => {
    const user = userEvent.setup();
    renderAdmin();

    await user.click(await screen.findByRole("tab", { name: /Flagged Mistakes/i }));
    expect(await screen.findByText("Mask looks too big on the right side.")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Mark Resolved" }));
    await waitFor(() => {
      expect(screen.getByText("No open flagged mistakes.")).toBeInTheDocument();
    });

    await user.click(screen.getByRole("tab", { name: /Bug Reports/i }));
    expect(await screen.findByText("Sunset button overlaps on narrow tablet.")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Mark Resolved" }));
    await waitFor(() => {
      expect(screen.getByText("No open bug reports.")).toBeInTheDocument();
    });
  });
});
