import { useSyncExternalStore } from "react";
import {
  ANALYTICS,
  ESSENTIAL,
  CONSENT_COOKIE,
  CONSENT_DAYS,
  type CookieChoice,
} from "contracts/cookie-consent";
import { GOOGLE_ANALYTICS_ID } from "lib/google-analytics";

export const OPEN_PREFERENCES = "manifold:open-cookie-preferences";
const changed = "manifold:cookie-choice";
let blocked = false;

export function readChoice(): CookieChoice | null {
  if (typeof document === "undefined") return null;
  if (blocked) return ESSENTIAL;
  try {
    const value = document.cookie
      .split(";")
      .map((chunk) => chunk.trim())
      .find((chunk) => chunk.startsWith(CONSENT_COOKIE + "="))
      ?.slice(CONSENT_COOKIE.length + 1);
    return value === ANALYTICS || value === ESSENTIAL ? value : null;
  } catch {
    return null;
  }
}

export function analyticsAllowed() {
  return readChoice() === ANALYTICS;
}

function subscribe(refresh: () => void) {
  const storage = (event: StorageEvent) => {
    if (event.key === changed || event.key === null) refresh();
  };
  window.addEventListener(changed, refresh);
  window.addEventListener("storage", storage);
  window.addEventListener("pageshow", refresh);
  window.addEventListener("focus", refresh);
  document.addEventListener("visibilitychange", refresh);
  return () => {
    window.removeEventListener(changed, refresh);
    window.removeEventListener("storage", storage);
    window.removeEventListener("pageshow", refresh);
    window.removeEventListener("focus", refresh);
    document.removeEventListener("visibilitychange", refresh);
  };
}

// Undefined during SSR/hydration, null on a browser awaiting a decision.
export function useCookieChoice() {
  return useSyncExternalStore<CookieChoice | null | undefined>(
    subscribe,
    readChoice,
    () => undefined,
  );
}

export function setGoogleMeasurement(enabled: boolean) {
  // Removing a script tag does not stop an already initialized tracker.
  Reflect.set(window, "ga-disable-" + GOOGLE_ANALYTICS_ID, !enabled);
  if (enabled) return;
  try {
    for (const pair of document.cookie.split(";")) {
      const name = pair.split("=")[0].trim();
      if (!/^_ga(?:_[A-Za-z0-9_-]+)?$/.test(name)) continue;
      const expired = name + "=; Path=/; Max-Age=0; SameSite=Lax";
      document.cookie = expired;
      if (/(^|\.)manifoldpowered\.com$/.test(location.hostname)) {
        document.cookie = expired + "; Domain=manifoldpowered.com";
      }
    }
  } catch {
    /* The browser can disable all cookie access. */
  }
}

export function saveChoice(choice: CookieChoice) {
  try {
    document.cookie =
      CONSENT_COOKIE +
      "=" +
      choice +
      "; Path=/; Max-Age=" +
      CONSENT_DAYS * 86400 +
      "; SameSite=Lax" +
      (location.protocol === "https:" ? "; Secure" : "");
    blocked = false;
    blocked = readChoice() !== choice;
  } catch {
    blocked = true;
  }
  const granted = analyticsAllowed();
  setGoogleMeasurement(granted);
  window.dispatchEvent(new Event(changed));
  try {
    // Only notify other tabs. The cookie is the single source of truth.
    localStorage.setItem(changed, "1");
    localStorage.removeItem(changed);
  } catch {
    /* Tabs also refresh on focus. */
  }
  if (!granted) {
    // Only the server can expire the HttpOnly visit cookie.
    void fetch("/api/v1/events", {
      method: "DELETE",
      credentials: "same-origin",
      headers: { "Content-Type": "application/json" },
      keepalive: true,
    }).catch(() => undefined);
  }
  return !blocked;
}
