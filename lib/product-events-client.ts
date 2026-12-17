import type {
  ClientEventInput,
  ClientProductEvent,
} from "contracts/product-events";
import {
  EVENT_BATCH_SIZE,
  EVENT_CONTEXT_HEADER,
} from "contracts/product-event-constants";
import type { AffiliateLink } from "contracts/outlet-affiliates";
import { analyticsAllowed } from "lib/cookie-preferences";

type Pending = {
  event: ClientProductEvent;
  generation: string;
  attempt: number;
};
type Runtime = {
  allowed?: () => boolean;
  fetch: typeof fetch;
  now: () => number;
  uuid: () => string;
  schedule: (callback: () => void, ms: number) => ReturnType<typeof setTimeout>;
  cancel: (timer: ReturnType<typeof setTimeout>) => void;
};
export function createProductEventsClient(runtime: Runtime) {
  let generation: string | null = null;
  let booting: Promise<boolean> | null = null;
  let sending = false;
  let inFlightCount = 0;
  let queue: Pending[] = [];
  let timer: ReturnType<typeof setTimeout> | undefined;
  let cooldown = 0;
  let epoch = 0;
  let recognizedAt = 0;
  const listeners = new Set<() => void>();
  const pageIds = new Set<string>();
  function schedule(ms = 2000) {
    if (timer) runtime.cancel(timer);
    timer = runtime.schedule(() => {
      timer = undefined;
      void flush().catch(() => undefined);
    }, ms);
  }
  function reset() {
    epoch++;
    generation = null;
    queue = [];
    if (timer) runtime.cancel(timer);
    timer = undefined;
  }
  async function ready(): Promise<boolean> {
    if (runtime.allowed?.() === false) return false;
    if (generation && runtime.now() - recognizedAt < 60_000) return true;
    if (runtime.now() < cooldown) return false;
    if (booting) return booting;
    const startEpoch = epoch;
    booting = (async () => {
      try {
        const response = await runtime.fetch("/api/v1/events", {
          method: "POST",
          credentials: "same-origin",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ type: "bootstrap" }),
        });
        if (!response.ok) {
          cooldown = runtime.now() + 60_000;
          return false;
        }
        const data = await response.json();
        if (startEpoch !== epoch || typeof data.generation !== "string")
          return false;
        const changed = generation !== data.generation;
        if (changed) {
          epoch++;
          queue = [];
        }
        generation = data.generation;
        recognizedAt = runtime.now();
        if (changed) for (const listener of listeners) listener();
        return true;
      } catch {
        cooldown = runtime.now() + 60_000;
        return false;
      } finally {
        booting = null;
      }
    })();
    return booting;
  }
  function capture(input: ClientEventInput, id = runtime.uuid()) {
    if (runtime.allowed?.() === false) return false;
    // No attribution of occurrences collected before a recognized server context.
    if (!generation || queue.length + inFlightCount >= 50) return false;
    queue.push({
      event: {
        ...input,
        id,
        schema_version: 1,
        client_occurred_at: new Date(runtime.now()).toISOString(),
      } as ClientProductEvent,
      generation,
      attempt: 0,
    });
    if (queue.length >= EVENT_BATCH_SIZE) void flush().catch(() => undefined);
    else schedule();
    return true;
  }
  function capturePage(input: ClientEventInput, id: string) {
    const pageKey = generation + ":" + id;
    if (pageIds.has(pageKey)) return;
    if (capture(input)) {
      pageIds.add(pageKey);
      if (pageIds.size > 100) pageIds.delete(pageIds.values().next().value!);
    }
  }
  async function flush() {
    // Recheck on pagehide and on retries, even when the caller holds an old client.
    if (runtime.allowed?.() === false) return reset();
    if (sending || !queue.length) return;
    if (runtime.now() < cooldown) {
      schedule(cooldown - runtime.now());
      return;
    }
    sending = true;
    const batch = queue.splice(0, EVENT_BATCH_SIZE);
    inFlightCount = batch.length;
    const capturedGeneration = batch[0].generation;
    const startEpoch = epoch;
    try {
      const response = await runtime.fetch("/api/v1/events", {
        method: "POST",
        credentials: "same-origin",
        keepalive: true,
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          type: "events",
          context_generation: capturedGeneration,
          events: batch.map((p) => p.event),
        }),
      });
      if (startEpoch !== epoch) return;
      if (response.status === 409) {
        reset();
        void ready();
        return;
      }
      if (response.status === 429 || response.status >= 500) {
        const seconds = Number(response.headers.get("Retry-After"));
        cooldown =
          runtime.now() +
          (response.status === 429
            ? Math.min(60_000, Math.max(1000, seconds * 1000 || 1000))
            : 2000);
        retry(batch);
      }
    } catch {
      if (startEpoch === epoch) {
        cooldown = runtime.now() + 2000;
        retry(batch);
      }
    } finally {
      sending = false;
      inFlightCount = 0;
      if (queue.length) schedule(Math.max(0, cooldown - runtime.now()) || 2000);
    }
  }
  function retry(batch: Pending[]) {
    const once = batch
      .filter((p) => p.attempt === 0 && p.generation === generation)
      .map((p) => ({ ...p, attempt: 1 }));
    queue = [...once, ...queue].slice(0, 50);
  }
  function recognize(value: string) {
    reset();
    generation = value;
    recognizedAt = runtime.now();
    for (const listener of listeners) listener();
  }
  function subscribe(listener: () => void) {
    listeners.add(listener);
    return () => {
      listeners.delete(listener);
    };
  }
  return { ready, capture, capturePage, flush, reset, recognize, subscribe };
}

let singleton: ReturnType<typeof createProductEventsClient> | undefined;
export function productEventsClient() {
  if (
    typeof window === "undefined" ||
    !analyticsAllowed() ||
    process.env.NEXT_PUBLIC_PRODUCT_EVENTS_ENABLED !== "true"
  )
    return null;
  if (!singleton) {
    singleton = createProductEventsClient({
      allowed: analyticsAllowed,
      fetch: window.fetch.bind(window),
      now: Date.now,
      uuid: () => crypto.randomUUID(),
      schedule: (cb, ms) => setTimeout(cb, ms),
      cancel: (timer) => window.clearTimeout(timer),
    });
    document.addEventListener("visibilitychange", () => {
      if (document.visibilityState === "hidden")
        void singleton?.flush().catch(() => undefined);
    });
    window.addEventListener("pagehide", () => {
      void singleton?.flush().catch(() => undefined);
    });
    window.addEventListener("storage", (event) => {
      if (event.key === "manifold:event-context-reset") singleton?.reset();
    });
  }
  return singleton;
}
export function discardProductEvents() {
  singleton?.reset();
}
export function resetProductEventsClient() {
  discardProductEvents();
  if (!analyticsAllowed()) return;
  try {
    localStorage.setItem("manifold:event-context-reset", String(Date.now()));
  } catch {
    /* storage may be unavailable */
  }
}
export function acceptProductEventContext(response: Response) {
  if (!response.ok) return;
  resetProductEventsClient();
  const value = response.headers.get(EVENT_CONTEXT_HEADER);
  if (value) productEventsClient()?.recognize(value);
}
export function trackExternalStore(input: ClientEventInput) {
  try {
    const client = productEventsClient();
    if (client?.capture(input)) void client.flush().catch(() => undefined);
  } catch {
    // Instrumentation must never prevent an external navigation.
  }
}

export function affiliateClickEvent(input: {
  storeSlug: string;
  gameSlug?: string;
  link: AffiliateLink;
  publishedRevisionId: string;
  placement: "outlet_links" | "purchase_primary" | "purchase_alternative";
  locale?: "en" | "pt-BR";
}): ClientEventInput {
  return {
    name: "affiliate_link_clicked",
    target: {
      store_slug: input.storeSlug,
      ...(input.gameSlug ? { game_slug: input.gameSlug } : {}),
      link_id: input.link.id,
      published_revision_id: input.publishedRevisionId,
    },
    properties: {
      locale: input.locale ?? "en",
      entry_surface: input.gameSlug ? "game_page" : "outlet_page",
      merchant: input.link.merchant,
      kind: input.link.kind,
      platform: input.link.platform,
      media_type: input.link.media_type,
      country: input.link.country,
      placement: input.placement,
    },
  };
}

export function trackAffiliateLink(
  input: Parameters<typeof affiliateClickEvent>[0] & { isPreview?: boolean },
) {
  if (input.isPreview || !input.publishedRevisionId) return;
  trackExternalStore(affiliateClickEvent(input));
}
