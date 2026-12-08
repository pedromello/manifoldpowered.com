import {
  Children,
  isValidElement,
  useState,
  type ReactElement,
  type ReactNode,
} from "react";
import GiftCardOperationsPage from "pages/backoffice/gift-cards";
import useSWR from "swr";
import type { GiftCardAdminOrder } from "models/gift_card_operations";

jest.mock("react", () => ({
  ...jest.requireActual("react"),
  useState: jest.fn(),
}));
jest.mock("swr", () => ({ __esModule: true, default: jest.fn() }));
jest.mock("lib/i18n", () => ({
  useI18n: () => ({
    t: (message: string) => message,
    translateError: (message: string | undefined, fallback: string) =>
      message || fallback,
    locale: "en",
  }),
}));

type Element = ReactElement<Record<string, unknown>>;
const originalFetch = global.fetch;
const mutate = jest.fn();
let state: unknown[], cursor: number;
let summary: {
  recent_orders?: GiftCardAdminOrder[];
  products: Array<{
    id: string;
    code: string;
    name: string;
    amount_minor: number;
    currency: string;
    enabled: boolean;
    available: boolean;
  }>;
  last_sync_at: string | null;
  last_error: string | null;
};

beforeEach(() => {
  jest.clearAllMocks();
  state = [];
  summary = { products: [], last_sync_at: null, last_error: null };
  jest.mocked(useState).mockImplementation(((initial: unknown) => {
    const index = cursor++;
    if (!(index in state)) state[index] = initial;
    return [
      state[index],
      (value: unknown) => {
        state[index] = value;
      },
    ];
  }) as typeof useState);
  (useSWR as unknown as jest.Mock).mockImplementation(() => ({
    data: summary,
    mutate,
    isLoading: false,
  }));
  mutate.mockResolvedValue(undefined);
  global.fetch = jest.fn();
});
afterEach(() => {
  global.fetch = originalFetch;
});

function elements(node: ReactNode): Element[] {
  if (!isValidElement(node)) return [];
  const element = node as Element;
  return [
    element,
    ...Children.toArray(element.props.children as ReactNode).flatMap(elements),
  ];
}
function text(node: ReactNode): string {
  if (typeof node === "string" || typeof node === "number") return String(node);
  if (!isValidElement(node)) return "";
  return Children.toArray((node as Element).props.children as ReactNode)
    .map(text)
    .join("");
}
function render() {
  cursor = 0;
  return GiftCardOperationsPage({ manualTracking: true });
}
function operation(node: ReactNode, label = "Sync catalog") {
  const card = elements(node).find(
    (element) =>
      element.type === "div" &&
      Children.toArray(element.props.children as ReactNode).some(
        (child) =>
          isValidElement(child) && child.type === "h3" && text(child) === label,
      ),
  );
  if (!card) throw new Error(`Missing operation ${label}`);
  return card;
}
function run(node: ReactNode) {
  const button = elements(operation(node)).find(
    (element) => element.type === "button",
  )!;
  return (button.props.onClick as () => void)();
}
async function settle() {
  // The click deliberately returns void; flush its request and summary promises.
  await new Promise<void>((resolve) => setImmediate(resolve));
}

test.each([
  [false, "Disabled", "Enable"],
  [true, "Enabled", "Disable"],
] as const)(
  "sales enabled=%s displays %s beside the %s action",
  (enabled, status, action) => {
    const name = "Synthetic gift card";
    summary.products = [
      {
        id: "synthetic-product",
        code: "synthetic-product",
        name,
        amount_minor: 2500,
        currency: "BRL",
        enabled,
        available: true,
      },
    ];

    const row = elements(render()).find(
      (element) => element.type === "tr" && text(element).includes(name),
    );
    const sales = elements(row)
      .filter((element) => element.type === "td")
      .at(-1);
    const statusLabel = elements(sales).find(
      (element) => element.type === "span",
    );
    const button = elements(sales).find((element) => element.type === "button");
    expect(text(statusLabel)).toBe(status);
    expect(text(button)).toBe(action);
    expect(button?.props["aria-label"]).toBe(`${action}: ${name}`);
  },
);

test("the per-order action submits only the eligible order", async () => {
  const eligible = "7a330000-0000-4000-8000-000000000001";
  const order: GiftCardAdminOrder = {
    id: eligible,
    product_name: "Synthetic gift card",
    amount_minor: 1000,
    currency: "BRL",
    created_at: "2026-12-01T12:00:00.000Z",
    fulfillment_status: "QUEUED",
    payment_status: "PAID",
    payment_provider: "appmax",
    payment_reference: "synthetic-payment",
    payment_environment: "production",
    paid_at: "2026-12-01T12:02:00.000Z",
    issuance_started_at: null,
    submitted_at: null,
    fulfilled_at: null,
    provider_confirmed: false,
    provider_reference: null,
    manual_delivery: null,
    can_take_over: true,
    provider_error: null,
    provider_http_status: null,
    last_error: null,
    last_tracking_at: null,
    next_tracking_at: null,
    can_submit: true,
    can_track: false,
    can_check_payment: false,
  };
  summary.recent_orders = [
    order,
    {
      ...order,
      id: "7a330000-0000-4000-8000-000000000002",
      paid_at: null,
      payment_status: "PENDING",
      can_submit: false,
      can_check_payment: true,
    },
  ];
  jest.mocked(global.fetch).mockResolvedValue({
    ok: true,
    json: async () => ({
      processed: 1,
      succeeded: 1,
      failed: 0,
      remaining: 0,
      last_error: null,
    }),
  } as Response);
  const summaryRow = (node: ReactNode) =>
    elements(node).find(
      (element) => element.type === "tr" && text(element).includes(eligible),
    )!;
  const disclosure = (node: ReactNode) =>
    elements(summaryRow(node)).find(
      (element) => element.props["aria-expanded"] !== undefined,
    )!;
  const sendButtons = (node: ReactNode) =>
    elements(node).filter(
      (element) => element.type === "button" && text(element) === "Send order",
    );
  const closed = render();
  expect(disclosure(closed).props["aria-expanded"]).toBe(false);
  expect(sendButtons(closed)).toHaveLength(0);

  const clickRow = (node: ReactNode) =>
    (summaryRow(node).props.onClick as (event: unknown) => void)({
      currentTarget: { ownerDocument: { getSelection: () => null } },
    });
  clickRow(closed);
  const open = render();
  expect(disclosure(open).props["aria-expanded"]).toBe(true);

  const stopPropagation = jest.fn();
  (disclosure(open).props.onClick as (event: unknown) => void)({
    stopPropagation,
  });
  expect(stopPropagation).toHaveBeenCalledTimes(1);
  const collapsed = render();
  expect(disclosure(collapsed).props["aria-expanded"]).toBe(false);
  expect(sendButtons(collapsed)).toHaveLength(0);
  expect(global.fetch).not.toHaveBeenCalled();

  clickRow(collapsed);
  const buttons = sendButtons(render());
  expect(buttons).toHaveLength(1);
  expect(buttons[0].props["aria-label"]).toBe(`Send order ${eligible}`);
  (buttons[0].props.onClick as () => void)();
  await settle();
  expect(global.fetch).toHaveBeenCalledTimes(1);
  expect(global.fetch).toHaveBeenCalledWith(
    "/api/v1/backoffice/gift-cards/submit-paid-orders",
    expect.objectContaining({
      method: "POST",
      body: JSON.stringify({ order_id: eligible }),
    }),
  );
  expect(mutate).toHaveBeenCalledTimes(1);
});

test("a successful sync keeps its pending and completion feedback beside the clicked button and refreshes products", async () => {
  let finish!: (value: Response) => void;
  jest.mocked(global.fetch).mockReturnValue(
    new Promise((resolve) => {
      finish = resolve;
    }),
  );
  mutate.mockImplementation(async () => {
    summary = {
      ...summary,
      products: [
        {
          id: "synthetic-product",
          code: "synthetic-product",
          name: "Synthetic gift card",
          amount_minor: 2500,
          currency: "BRL",
          enabled: false,
          available: true,
        },
      ],
    };
  });
  run(render());
  const pending = operation(render());
  expect(pending.props["aria-busy"]).toBe(true);
  expect(
    elements(pending).some(
      (element) =>
        element.props.role === "status" &&
        text(element).includes("Please wait"),
    ),
  ).toBe(true);
  finish({
    ok: true,
    json: async () => ({
      processed: 1,
      succeeded: 1,
      failed: 0,
      remaining: 0,
      last_error: null,
    }),
  } as Response);
  await settle();
  const node = render();
  const completed = operation(node);
  expect(completed.props["aria-busy"]).toBe(false);
  expect(
    elements(completed).some(
      (element) =>
        element.props.role === "status" &&
        text(element).includes("Succeeded: 1"),
    ),
  ).toBe(true);
  expect(text(node)).toContain("Synthetic gift card");
  expect(mutate).toHaveBeenCalledTimes(1);
});

test("the real configuration failure remains visible at sync even if refreshing the summary also fails", async () => {
  const message = "Gift card sandbox configuration requires verification.";
  jest.mocked(global.fetch).mockResolvedValue({
    ok: false,
    status: 503,
    json: async () => ({ message }),
  } as Response);
  mutate.mockRejectedValue(new Error("Summary unavailable"));
  run(render());
  await settle();
  const card = operation(render());
  expect(card.props["aria-busy"]).toBe(false);
  expect(
    elements(card).some(
      (element) => element.props.role === "alert" && text(element) === message,
    ),
  ).toBe(true);
  expect(text(card)).not.toContain("Summary unavailable");
  expect(mutate).toHaveBeenCalledTimes(1);
});

test("a failed sync refreshes persisted error state without claiming success", async () => {
  jest.mocked(global.fetch).mockResolvedValue({
    ok: false,
    status: 400,
    json: async () => ({
      message:
        "Gift card catalog could not be validated. The previous catalog was preserved.",
    }),
  } as Response);
  mutate.mockImplementation(async () => {
    summary = { ...summary, last_error: "CATALOG_SYNC_FAILED" };
  });
  run(render());
  await settle();
  const node = render();
  const card = operation(node);
  expect(elements(card).some((element) => element.props.role === "alert")).toBe(
    true,
  );
  expect(text(node)).toContain("CATALOG_SYNC_FAILED");
  expect(text(card)).not.toContain("Succeeded:");
});

test.each([
  null,
  { processed: 1 },
  { processed: "1", succeeded: 1, failed: 0, remaining: 0, last_error: null },
])(
  "an invalid successful response is a visible error instead of a render failure (%j)",
  async (result) => {
    jest
      .mocked(global.fetch)
      .mockResolvedValue({ ok: true, json: async () => result } as Response);
    run(render());
    await settle();
    const card = operation(render());
    expect(
      elements(card).some(
        (element) =>
          element.props.role === "alert" &&
          text(element) === "The operation could not be completed.",
      ),
    ).toBe(true);
    expect(text(card)).not.toContain("Succeeded:");
    expect(mutate).toHaveBeenCalledTimes(1);
  },
);
