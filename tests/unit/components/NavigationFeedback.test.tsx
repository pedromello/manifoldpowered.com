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
const status = () => host.querySelector('[role="status"]');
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

test("shows the bar immediately but skips the announcement for a fast route", () => {
  start("/pt-BR/store");
  expect(status().childElementCount).toBe(1);
  act(() => jest.advanceTimersByTime(150));
  expect(status().textContent).toBe("");
  emit("routeChangeComplete", "/pt-BR/store");
  act(() => jest.advanceTimersByTime(1000));
  expect(status().childElementCount).toBe(0);
});

test("slow routes announce the destination and ignore a late cancellation of a previous route", () => {
  const selection = "/pt-BR/store/demo/selections/weekend";
  start(selection);
  act(() => jest.advanceTimersByTime(400));
  expect(status().textContent).toBe("Abrindo seleção…");
  start("/pt-BR/item/peak?store=demo");
  emit("routeChangeError", { cancelled: true }, selection);
  act(() => jest.advanceTimersByTime(400));
  expect(status().textContent).toBe("Abrindo jogo…");
  emit("routeChangeError", new Error("Unavailable"), "/item/peak?store=demo");
  expect(status().childElementCount).toBe(0);
});

test("keeps in-page changes quiet and clears a pending transition on pagehide", () => {
  start("/store?page=2", true);
  expect(status().childElementCount).toBe(0);
  start("/item/peak");
  emit("hashChangeStart", "/store#catalog");
  expect(status().childElementCount).toBe(0);
  start("/store");
  act(() => jest.advanceTimersByTime(400));
  expect(status().textContent).toBe("Carregando…");
  act(() => {
    window.dispatchEvent(new Event("pagehide"));
  });
  expect(status().childElementCount).toBe(0);
});

test("uses English for the default locale and removes the timer on unmount", () => {
  mockRouter.locale = "en";
  act(() =>
    root.render(
      <I18nProvider>
        <NavigationFeedback />
      </I18nProvider>,
    ),
  );
  start("/item/peak");
  act(() => jest.advanceTimersByTime(400));
  expect(status().textContent).toBe("Opening game…");
  start("/store");
});
