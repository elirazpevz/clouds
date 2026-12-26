export type AnalyticsProps = Record<string, string | number | boolean>;

interface UmamiTracker {
  track: (eventName?: string, data?: AnalyticsProps) => void;
  identify?: (id: string, data?: AnalyticsProps) => void;
}

declare global {
  interface Window {
    umami?: UmamiTracker;
  }
}

/**
 * Sends a privacy-friendly custom event to Umami Cloud.
 * Never throws when blocked by ad-blockers, offline, or in tests.
 */
export function trackEvent(eventName: string, data?: AnalyticsProps): void {
  if (typeof window === "undefined") return;
  try {
    const tracker = window.umami;
    if (!tracker || typeof tracker.track !== "function") return;
    if (data && Object.keys(data).length > 0) {
      tracker.track(eventName, data);
    } else {
      tracker.track(eventName);
    }
  } catch {
    // Analytics must never break app flows
  }
}

/**
 * Associates the session with an opaque, non-PII user ID (e.g. Clerk userId).
 */
export function identifySession(opaqueUserId: string): void {
  if (typeof window === "undefined" || !opaqueUserId) return;
  try {
    window.umami?.identify?.(opaqueUserId);
  } catch {
    // Analytics must never break app flows
  }
}
