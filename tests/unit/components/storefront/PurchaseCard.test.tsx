import { renderToStaticMarkup } from "react-dom/server";

import { PurchaseCard } from "components/storefront/default/item/PurchaseCard";
import type { GameDetailApi } from "components/store/types";

jest.mock("next/router", () => ({
  useRouter: () => ({ push: jest.fn() }),
}));

const game: GameDetailApi = {
  id: "game-1",
  slug: "signal-and-sky",
  title: "Signal & Sky",
  description: "A thoughtful cooperative adventure.",
  detailed_description: "A thoughtful cooperative adventure.",
  launch_date: "2026-08-25T00:00:00.000Z",
  price: "19.90",
  display_price: {
    amount: "19.90",
    base_amount: null,
    currency: "USD",
    symbol: "$",
  },
  developer_name: "Lantern Studio",
  tags: ["Adventure", "Co-op"],
  media: { screenshots: [], videos: [] },
  purchase_mode: "PLATFORM",
  external_offer: null,
  meta_tags: {},
  social_links: {
    steam_page: "https://store.steampowered.com/app/123",
  },
};

test("distinguishes test acquisitions from real charges", () => {
  const markup = renderToStaticMarkup(
    <PurchaseCard
      game={game}
      isFreeGame={false}
      isInLibrary={false}
      isCheckingLibrary={false}
      isRedeeming={false}
      acquisitionError={null}
      onRedeem={jest.fn()}
      isPreview={false}
      wishlist={{
        count: 0,
        isWishlisted: false,
        isToggling: false,
        toggle: jest.fn(),
      }}
    />,
  );
  expect(markup).toContain("Test acquisition · No charge");
  expect(markup).not.toContain("Buy now");
});

describe("PurchaseCard draft preview", () => {
  test.each([false, true])(
    "Nintendo region, price and preview=%s",
    (isPreview) => {
      const markup = renderToStaticMarkup(
        <PurchaseCard
          game={{
            ...game,
            nintendo_nsuid: "70010000003208",
            claimable: false,
            price: null,
            purchase_mode: "NINTENDO_ONLY",
            ownership_status: "UNCLAIMED",
            social_links: {},
            external_offer: {
              provider: "NINTENDO",
              country: "BR",
              currency: "BRL",
              amount: "30.00",
              original_amount: "60.00",
              discount_percent: 50,
              captured_at: "2026-09-07T12:00:00Z",
              url: "https://www.nintendo.com/pt-br/store/products/test/",
            },
          }}
          isPreview={isPreview}
          isFreeGame={false}
          isInLibrary={false}
          isCheckingLibrary={false}
          isRedeeming={false}
          acquisitionError={null}
          onRedeem={jest.fn()}
          wishlist={{
            count: 0,
            isWishlisted: false,
            isToggling: false,
            toggle: jest.fn(),
          }}
        />,
      );
      expect(markup).toContain("Nintendo eShop Brazil");
      expect(markup).toContain("Reference price");
      expect(markup).not.toContain("Claim ownership");
      expect(markup).not.toContain("Buy now");
      expect(markup).not.toContain("Add to Library");
      expect(markup).not.toContain("Stay Connected");
      expect(
        markup.includes(
          'href="https://www.nintendo.com/pt-br/store/products/test/"',
        ),
      ).toBe(!isPreview);
    },
  );
  test("keeps price and product facts but removes acquisition and account controls", () => {
    const markup = renderToStaticMarkup(
      <PurchaseCard
        game={game}
        isFreeGame={false}
        isInLibrary={false}
        isCheckingLibrary={false}
        isRedeeming={false}
        acquisitionError={null}
        onRedeem={jest.fn()}
        isPreview
        wishlist={{
          count: 4,
          isWishlisted: false,
          isToggling: false,
          toggle: jest.fn(),
        }}
      />,
    );

    expect(markup).toContain("$19.90");
    expect(markup).toContain("Signal &amp; Sky");
    expect(markup.indexOf("Signal &amp; Sky")).toBeLessThan(
      markup.indexOf("$19.90"),
    );
    expect(markup).toContain("Lantern Studio");
    expect(markup).toContain("Purchasing is disabled in preview");
    expect(markup).not.toContain("Test acquisition");
    expect(markup).toContain(
      "Open the published Outlet to test acquisition and attribution.",
    );
    expect(markup).not.toContain("Buy now");
    expect(markup).not.toContain("Add to Library");
    expect(markup).not.toContain("View on Steam");
    expect(markup).not.toContain("Add to Wishlist");
    expect(markup).not.toContain("In Library");
    expect(markup).not.toContain("Stay Connected");
  });
  test.each([false, true])(
    "social heading is present when visible links exist (preview=%s)",
    (isPreview) => {
      const markup = renderToStaticMarkup(
        <PurchaseCard
          game={{ ...game, social_links: { website: "https://example.test" } }}
          isPreview={isPreview}
          isFreeGame={false}
          isInLibrary={false}
          isCheckingLibrary={false}
          isRedeeming={false}
          acquisitionError={null}
          onRedeem={jest.fn()}
          wishlist={{
            count: 0,
            isWishlisted: false,
            isToggling: false,
            toggle: jest.fn(),
          }}
        />,
      );
      expect(markup).toContain("Stay Connected");
      expect(markup).toContain('href="https://example.test"');
    },
  );
});

test.each([false, true])(
  "PlayStation uses its regional store and hides expired promotions (expired=%s)",
  (expired) => {
    const markup = renderToStaticMarkup(
      <PurchaseCard
        game={{
          ...game,
          price: null,
          purchase_mode: "PLAYSTATION_ONLY",
          claimable: false,
          ownership_status: "UNCLAIMED",
          social_links: {},
          external_offer: {
            provider: "PLAYSTATION",
            country: "BR",
            currency: "BRL",
            amount: "30.00",
            original_amount: "60.00",
            discount_percent: 50,
            captured_at: new Date().toISOString(),
            expires_at: new Date(
              Date.now() + (expired ? -60000 : 60000),
            ).toISOString(),
            url: "https://store.playstation.com/pt-br/product/UP0000-PPSA00001_00-0000000000000001",
          },
        }}
        isFreeGame={false}
        isInLibrary={false}
        isCheckingLibrary={false}
        isRedeeming={false}
        acquisitionError={null}
        onRedeem={jest.fn()}
        isPreview={false}
        wishlist={{
          count: 0,
          isWishlisted: false,
          isToggling: false,
          toggle: jest.fn(),
        }}
      />,
    );
    expect(markup).toContain("PlayStation Store Brazil");
    expect(markup).toContain("View on PlayStation Store");
    expect(markup).toContain("Reference price");
    expect(markup).not.toContain("Claim ownership");
    expect(markup).not.toContain("Buy now");
    expect(markup).not.toContain("Add to Library");
    expect(markup.includes("-50%")).toBe(!expired);
    expect(markup.includes("line-through")).toBe(!expired);
  },
);

test.each([
  ["demo", "Demo"],
  ["full", "Full game"],
] as const)(
  "shows the itch.io brand and canonical source beside the %s edition",
  (edition, label) => {
    const canonical = "https://angus-studio.itch.io/flappy-paper";
    const markup = renderToStaticMarkup(
      <PurchaseCard
        game={{
          ...game,
          itch_project_url: canonical + "/?utm_source=review",
          itch_edition: edition,
        }}
        isFreeGame={false}
        isInLibrary={false}
        isCheckingLibrary={false}
        isRedeeming={false}
        acquisitionError={null}
        onRedeem={jest.fn()}
        isPreview={false}
        wishlist={{
          count: 0,
          isWishlisted: false,
          isToggling: false,
          toggle: jest.fn(),
        }}
      />,
    );
    expect(markup).toContain(`href="${canonical}"`);
    expect(markup).toContain("tabler-icon-brand-itch");
    expect(markup).toContain("View game on itch.io");
    expect(markup).toContain(label);
    expect(markup).not.toContain("utm_source");
  },
);
