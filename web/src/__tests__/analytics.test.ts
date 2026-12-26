import { afterEach, describe, expect, it, vi } from "vitest";
import { identifySession, trackEvent } from "../lib/analytics";

describe("Umami analytics helper", () => {
  afterEach(() => {
    delete window.umami;
  });

  it("calls window.umami.track with and without event properties", () => {
    const track = vi.fn();
    window.umami = { track };

    trackEvent("photo-delete");
    expect(track).toHaveBeenCalledWith("photo-delete");

    trackEvent("sky-upload-complete", { primary_cloud: "Cumulus", cloud_cover_pct: 48 });
    expect(track).toHaveBeenCalledWith("sky-upload-complete", {
      primary_cloud: "Cumulus",
      cloud_cover_pct: 48,
    });
  });

  it("calls window.umami.identify with opaque userId", () => {
    const identify = vi.fn();
    window.umami = { track: vi.fn(), identify };

    identifySession("user_abc123");
    expect(identify).toHaveBeenCalledWith("user_abc123");
  });

  it("safely no-ops when window.umami is absent (e.g., ad-blocker)", () => {
    expect(() => trackEvent("photo-inspect", { clouds_count: 2 })).not.toThrow();
    expect(() => identifySession("user_abc123")).not.toThrow();
  });

  it("swallows tracker errors so app flows never crash", () => {
    window.umami = {
      track: vi.fn(() => {
        throw new Error("blocked");
      }),
      identify: vi.fn(() => {
        throw new Error("blocked");
      }),
    };

    expect(() => trackEvent("gallery-view-change", { mode: "date" })).not.toThrow();
    expect(() => identifySession("user_abc123")).not.toThrow();
  });
});
