/**
 * @jest-environment jsdom
 * @jest-environment-options {"url":"https://www.manifoldpowered.com/store"}
 */
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import type { AppProps } from "next/app";
import type { BeforeSend } from "@vercel/analytics/next";
import App from "pages/_app";
import { CookieSettings } from "components/legal/CookieNotice";
import { readChoice } from "lib/cookie-preferences";
import { ANALYTICS, ESSENTIAL, CONSENT_COOKIE } from "contracts/cookie-consent";

const mockRouter = {
  events: { on: jest.fn(), off: jest.fn() },
  locale: "pt-BR",
  pathname: "/store",
  isReady: true,
  query: {},
};
let mockBeforeSend: BeforeSend;
jest.mock("next/router", () => ({ useRouter: () => mockRouter }));
jest.mock("components/PullToRefresh", () => ({ PullToRefresh: () => null }));
jest.mock("components/GoogleAnalytics", () => ({
  GoogleAnalytics: () => <i data-ga />,
}));
jest.mock("@vercel/analytics/next", () => ({
  Analytics: ({ beforeSend }: { beforeSend: BeforeSend }) => {
    mockBeforeSend = beforeSend;
    return <i data-vercel />;
  },
}));

let root: Root;
let host: HTMLDivElement;
const originalFetch = globalThis.fetch;
function render() {
  const props = {
    Component: CookieSettings,
    pageProps: {},
  } as unknown as AppProps;
  act(() => root.render(<App {...props} />));
}
function click(text: string) {
  const button = [...host.querySelectorAll("button")].find(
    (b) => b.textContent === text || b.getAttribute("aria-label") === text,
  );
  expect(button).toBeDefined();
  act(() => button!.click());
}
const scripts = () => host.querySelectorAll("[data-vercel],[data-ga]").length;
beforeEach(() => {
  (
    globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
  ).IS_REACT_ACT_ENVIRONMENT = true;
  globalThis.fetch = jest.fn().mockResolvedValue({});
  mockRouter.locale = "pt-BR";
  mockRouter.query = {};
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
  for (const c of document.cookie.split(";"))
    document.cookie = c.split("=")[0].trim() + "=; Max-Age=0; Path=/";
  globalThis.fetch = originalFetch;
});
test("unknown and obsolete choices never imply consent, including on dismiss", () => {
  document.cookie = CONSENT_COOKIE + "=v0-analytics; Path=/";
  render();
  expect(scripts()).toBe(0);
  expect(host.textContent).toContain("Cookies no Manifold");
  click("Fechar sem alterar preferências");
  expect(readChoice()).toBeNull();
  expect(scripts()).toBe(0);
  expect(fetch).not.toHaveBeenCalled();
  click("Preferências de cookies");
  expect(host.querySelector("#cookie-details")?.hasAttribute("hidden")).toBe(
    false,
  );
  click("Só essenciais");
  expect(readChoice()).toBe(ESSENTIAL);
  expect(scripts()).toBe(0);
  expect(host.querySelector("#cookie-heading")).toBeNull();
});
test("accept, revisit and withdraw without a page reload or loss of functional cookies", () => {
  document.cookie = "NEXT_LOCALE=pt-BR; Path=/";
  document.cookie = "session_id=test; Path=/";
  render();
  click("Aceitar métricas");
  expect(scripts()).toBe(2);
  expect(readChoice()).toBe(ANALYTICS);
  const event = {
    type: "pageview" as const,
    url: "https://www.manifoldpowered.com/store?private=id#fragment",
  };
  expect(mockBeforeSend(event)?.url).toBe(
    "https://www.manifoldpowered.com/store",
  );
  act(() => root.render(null));
  render();
  expect(host.querySelector("#cookie-heading")).toBeNull();
  expect(scripts()).toBe(2);
  document.cookie = "_ga_COOKIE=test; Path=/; Domain=manifoldpowered.com";
  click("Preferências de cookies");
  click("Só essenciais");
  expect(mockBeforeSend(event)).toBeNull();
  expect(scripts()).toBe(0);
  expect(document.cookie).not.toContain("_ga_");
  expect(document.cookie).toContain("session_id=test");
  expect(document.cookie).toContain("NEXT_LOCALE=pt-BR");
  expect(fetch).toHaveBeenCalledWith(
    "/api/v1/events",
    expect.objectContaining({ method: "DELETE" }),
  );
});
test("English notice, callback exclusion and a change from another tab", () => {
  mockRouter.locale = "en";
  mockRouter.query = { neon_auth_session_verifier: "synthetic" };
  render();
  click("Allow analytics");
  expect(scripts()).toBe(0);
  mockRouter.query = {};
  render();
  expect(scripts()).toBe(2);
  document.cookie = CONSENT_COOKIE + "=" + ESSENTIAL + "; Path=/";
  act(() => {
    window.dispatchEvent(new Event("focus"));
  });
  expect(scripts()).toBe(0);
});
