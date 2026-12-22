import { selectionDescriptionParts } from "lib/selection-description";
import { listSelectionLinkDomains } from "models/selection_link_domains";
import { getServerSideProps } from "pages/store/[slug]/selections/[selectionSlug]";
import { selectionFixture } from "tests/unit/_fixtures/selection";

jest.mock("infra/webserver", () => ({
  __esModule: true,
  default: { getOrigin: () => "http://localhost:3000" },
}));

jest.mock("models/selection_link_domains", () => ({
  listSelectionLinkDomains: jest.fn(),
}));

function context(preview = false) {
  return {
    params: { slug: "example-outlet", selectionSlug: "weekend-coop" },
    query: preview ? { preview: "1" } : {},
    locale: "pt-BR",
    req: {
      headers: {
        cookie: "session_id=test-session",
        "x-vercel-ip-country": "BR",
      },
    },
    res: { setHeader: jest.fn() },
  };
}
afterEach(() => jest.restoreAllMocks());
test("selection content is fetched before rendering and preserves locale and country", async () => {
  const data = selectionFixture();
  const fetcher = jest
    .spyOn(globalThis, "fetch")
    .mockResolvedValue(new Response(JSON.stringify(data)));
  const result = await getServerSideProps(context() as never);
  expect(result).toEqual({
    props: {
      data,
      preview: false,
      descriptionParts: [data.selection.description],
    },
  });
  expect(fetcher.mock.calls[0][0]).toBe(
    "http://localhost:3000/api/v1/stores/example-outlet/selections/weekend-coop?locale=pt-BR",
  );
  expect(fetcher.mock.calls[0][1]).toMatchObject({
    headers: expect.objectContaining({ "x-vercel-ip-country": "BR" }),
  });
});
test("draft preview responses are private and excluded from indexing", async () => {
  jest
    .spyOn(globalThis, "fetch")
    .mockResolvedValue(new Response(JSON.stringify(selectionFixture())));
  const ctx = context(true);
  await getServerSideProps(ctx as never);
  expect(ctx.res.setHeader).toHaveBeenCalledWith(
    "Cache-Control",
    "private, no-store",
  );
  expect(ctx.res.setHeader).toHaveBeenCalledWith(
    "X-Robots-Tag",
    "noindex, nofollow",
  );
  expect(ctx.res.setHeader).toHaveBeenCalledWith("Vary", "Cookie");
});
test.each([401, 403, 404])(
  "unauthorized or missing selection pages return a real 404 (%s)",
  async (status) => {
    jest
      .spyOn(globalThis, "fetch")
      .mockResolvedValue(new Response("{}", { status }));
    await expect(getServerSideProps(context(true) as never)).resolves.toEqual({
      notFound: true,
    });
  },
);

test("the current whitelist controls published description links without republishing", async () => {
  const data = selectionFixture();
  data.selection.description =
    "Site oficial: https://coelhoawards.com/\nhttps://example.test/";
  jest
    .spyOn(globalThis, "fetch")
    .mockImplementation(async () => new Response(JSON.stringify(data)));
  jest
    .mocked(listSelectionLinkDomains)
    .mockResolvedValueOnce(["coelhoawards.com"])
    .mockResolvedValueOnce([])
    .mockRejectedValueOnce(new Error("Unavailable"));

  await expect(getServerSideProps(context() as never)).resolves.toMatchObject({
    props: {
      descriptionParts: [
        "Site oficial: ",
        {
          text: "https://coelhoawards.com/",
          href: "https://coelhoawards.com/",
        },
        "\nhttps://example.test/",
      ],
    },
  });
  for (let attempt = 0; attempt < 2; attempt++) {
    await expect(getServerSideProps(context() as never)).resolves.toMatchObject(
      {
        props: { descriptionParts: [data.selection.description] },
      },
    );
  }
});

test("description links keep surrounding punctuation and preserve balanced URL parentheses", () => {
  expect(
    selectionDescriptionParts(
      "Visite (https://coelhoawards.com/wiki/A_(B)).\nhttp://coelhoawards.com",
      ["coelhoawards.com"],
    ),
  ).toEqual([
    "Visite (",
    {
      text: "https://coelhoawards.com/wiki/A_(B)",
      href: "https://coelhoawards.com/wiki/A_(B)",
    },
    ").\n",
    { text: "http://coelhoawards.com", href: "http://coelhoawards.com/" },
  ]);
});

test("hostname lookalikes, credentials, non-web schemes, and unusual ports stay plain text", () => {
  const blocked = [
    "https://example.test/?next=https://coelhoawards.com/",
    "https://coelhoawards.com.example.test/",
    "https://www.coelhoawards.com/",
    "https://coelhoawards.com@example.test/",
    "https://example.test@coelhoawards.com/",
    "https://coelhoawards.com\\@example.test/",
    "https://coelhoawards.com:8443/",
    "javascript:https://coelhoawards.com/",
    "ftp://coelhoawards.com/",
  ].join("\n");
  expect(selectionDescriptionParts(blocked, ["coelhoawards.com"])).toEqual([
    blocked,
  ]);
});
