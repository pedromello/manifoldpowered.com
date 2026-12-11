import { renderToStaticMarkup } from "react-dom/server";
import { ItchMetadataPreview } from "components/store/ItchMetadataPreview";
import type { ItchMetadata } from "contracts/itch-submissions";

const project: ItchMetadata = {
  project_url: "https://example-studio.itch.io/example",
  title: "Example",
  summary: null,
  studio: null,
  cover_url: null,
  platforms: ["HTML5", "Windows", "macOS"],
  classification: "game",
  edition: null,
  discovery: "unverified",
  listing_evidence_url: null,
  captured_at: "2026-12-10T00:00:00.000Z",
};

test("distinguishes browser play, marked downloads and other declared platforms", () => {
  const html = renderToStaticMarkup(
    <ItchMetadataPreview
      metadata={{ ...project, download_platforms: ["Windows"] }}
    />,
  );
  expect(html).toContain("Playable in the browser (HTML5)");
  expect(html).toContain("<strong>Download platforms</strong> · Windows</p>");
  expect(html).toContain(
    "<strong>Platforms listed on itch.io</strong> · macOS</p>",
  );
});

test("platform names alone do not identify a downloadable build", () => {
  const html = renderToStaticMarkup(<ItchMetadataPreview metadata={project} />);
  expect(html).not.toContain("Download platforms");
  expect(html).toContain(
    "<strong>Platforms listed on itch.io</strong> · Windows, macOS</p>",
  );
});
