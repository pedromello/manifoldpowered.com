/** @jest-environment jsdom */
import { EventEmitter } from "node:events";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { NavigationFeedback } from "components/NavigationFeedback";
import { I18nProvider } from "lib/i18n";

const mockEvents = new EventEmitter();
const mockRouter = { events: mockEvents, locale: "pt-BR" };
jest.mock("next/router", () => ({ useRouter: () => mockRouter }));

let host: HTMLDivElement;
let root: Root;
const bar = () => host.querySelector('[role="progressbar"]');
const emit = (event: string, ...args: unknown[]) =>
  act(() => {
    mockEvents.emit(event, ...args);
  });
const start = (url: string, shallow = false) =>
  emit("routeChangeStart", url, { shallow });

beforeEach(() => {
  jest.useFakeTimers();
  globalThis.IS_REACT_ACT_ENVIRONMENT = true;
  host = document.createElement("div");
  root = createRoot(host);
  mockRouter.locale = "pt-BR";
  act(() =>
    root.render(
      <I18nProvider>
        <NavigationFeedback />
      </I18nProvider>,
    ),
  );
});

afterEach(() => {
  act(() => root.unmount());
  expect(mockEvents.eventNames()).toEqual([]);
  expect(jest.getTimerCount()).toBe(0);
  jest.useRealTimers();
});

test("shows an indeterminate bar immediately and removes it on completion", () => {
  start("/pt-BR/store");
  expect(bar().getAttribute("aria-label")).toBe("Carregando…");
  expect(bar().hasAttribute("aria-valuenow")).toBe(false);
  emit("routeChangeComplete", "/pt-BR/store");
  expect(host.childElementCount).toBe(0);
});

test.each([
  "/pt-BR/store/demo/selections/weekend",
  "/pt-BR/item/peak?store=demo",
  "/pt-BR/store",
])("keeps only the bar on screen even when %s takes several seconds", (url) => {
  start(url);
  act(() => jest.advanceTimersByTime(5000));
  expect(host.childElementCount).toBe(1);
  expect(bar()).toBe(host.firstElementChild);
  expect(bar().childNodes).toHaveLength(0);
  expect(host.textContent).toBe("");
});

test("a late cancellation cannot hide the bar for the next route", () => {
  const selection = "/pt-BR/store/demo/selections/weekend";
  start(selection);
  start("/pt-BR/item/peak?store=demo");
  emit("routeChangeError", { cancelled: true }, selection);
  expect(bar()).not.toBeNull();
  emit("routeChangeError", new Error("Unavailable"), "/item/peak?store=demo");
  expect(bar()).toBeNull();
});

test("keeps in-page changes quiet and clears a pending transition on pagehide", () => {
  start("/store?page=2", true);
  expect(bar()).toBeNull();
  start("/item/peak");
  emit("hashChangeStart", "/store#catalog");
  expect(bar()).toBeNull();
  start("/store");
  expect(bar()).not.toBeNull();
  act(() => {
    window.dispatchEvent(new Event("pagehide"));
  });
  expect(bar()).toBeNull();
});

test("exposes an English accessible name in the default locale", () => {
  mockRouter.locale = "en";
  act(() =>
    root.render(
      <I18nProvider>
        <NavigationFeedback />
      </I18nProvider>,
    ),
  );
  start("/item/peak");
  expect(bar().getAttribute("aria-label")).toBe("Loading…");
  expect(host.textContent).toBe("");
});
