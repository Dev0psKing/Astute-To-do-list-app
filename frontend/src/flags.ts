// ---------------------------------------------------------------------------
// Feature flags exposed by the server on #app (data-feature-*) plus the
// per-device low-data runtime switch.
// ---------------------------------------------------------------------------

export const FEATURE_KEYS = [
  "comments",
  "notifications",
  "audit",
  "templates",
  "calendar",
  "transfer",
  "guest_links",
  "offline",
  "low_data",
  "i18n",
] as const;

export type FeatureKey = (typeof FEATURE_KEYS)[number];

const LOW_DATA_STORAGE_KEY = "astute-low-data";
let lowDataActive: boolean | null = null;

export function featureOn(key: FeatureKey): boolean {
  const app = document.getElementById("app");
  if (!app) return false;
  return app.getAttribute(`data-feature-${key}`) === "1";
}

export function anyFeatureOn(...keys: FeatureKey[]): boolean {
  return keys.some((key) => featureOn(key));
}

function readStoredLowData(): boolean {
  try {
    return window.localStorage.getItem(LOW_DATA_STORAGE_KEY) === "1";
  } catch {
    return false;
  }
}

export function lowDataMode(): boolean {
  if (!featureOn("low_data")) return false;
  if (lowDataActive === null) lowDataActive = readStoredLowData();
  return lowDataActive;
}

export function setLowDataMode(enabled: boolean, persist = true): void {
  const next = Boolean(enabled);
  if (lowDataActive === next) return;
  lowDataActive = next;
  if (persist) {
    try {
      if (next) window.localStorage.setItem(LOW_DATA_STORAGE_KEY, "1");
      else window.localStorage.removeItem(LOW_DATA_STORAGE_KEY);
    } catch {
      // Storage can be unavailable; the in-memory switch still works.
    }
  }
  window.dispatchEvent(
    new CustomEvent("astute:low-data-change", { detail: { enabled: next } })
  );
}

export function initFlags(): void {
  lowDataActive = readStoredLowData();
}
