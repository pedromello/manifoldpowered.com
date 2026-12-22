import { renderToStaticMarkup } from "react-dom/server";
import { I18nProvider } from "lib/i18n";
import { terms } from "lib/legal/terms";
import { privacy } from "lib/legal/privacy";
import PrivacyPage from "pages/privacy";
import TermsPage from "pages/terms";
import { AuthLegalLinks } from "components/legal/LegalLinks";

const mockRouter = { locale: "en" };
jest.mock("next/router", () => ({ useRouter: () => mockRouter }));

describe.each(["pt-BR", "en"] as const)(
  "public legal documents in %s",
  (locale) => {
    beforeEach(() => {
      mockRouter.locale = locale;
    });
    test.each([
      ["terms", TermsPage, terms, "/privacy"],
      ["privacy", PrivacyPage, privacy, "/terms"],
    ] as const)(
      "%s renders without sign-in with working anchors",
      (_, Page, copy, other) => {
        const markup = renderToStaticMarkup(
          <I18nProvider>
            <Page />
          </I18nProvider>,
        );
        expect(markup).toContain("<h1>" + copy[locale].title + "</h1>");
        expect(markup).toContain('href="' + other + '"');
        expect(markup).toContain('href="mailto:pedro@manifoldpowered.com"');
        expect(markup).toContain("46.682.573/0001-43");
        const ids = copy[locale].sections.map((s) => s.id);
        expect(ids).toEqual(copy.en.sections.map((s) => s.id));
        for (const id of [...ids, "contact"]) {
          expect(markup.split(' id="' + id + '"')).toHaveLength(2);
          expect(markup).toContain('href="#' + id + '"');
        }
        expect(markup).not.toContain('href="#"');
      },
    );
    test("auth links open separately to preserve unfinished sign-ins", () => {
      const markup = renderToStaticMarkup(
        <I18nProvider>
          <AuthLegalLinks />
        </I18nProvider>,
      );
      for (const path of ["/terms", "/privacy"])
        expect(markup).toContain('href="' + path + '"');
      expect(markup.match(/target="_blank"/g)).toHaveLength(2);
    });
  },
);
