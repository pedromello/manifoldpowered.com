import type { ReactElement } from "react";
import { CreatorWorkspaceLayout } from "components/creator/CreatorWorkspaceLayout";
import { ExternalGameImportPage } from "components/store/ExternalGameImportPage";

// The studio only determines the return link. Imports never confer ownership.
export default function StudioImportPage() {
  return <ExternalGameImportPage />;
}
StudioImportPage.getLayout = function getLayout(page: ReactElement) {
  return <CreatorWorkspaceLayout>{page}</CreatorWorkspaceLayout>;
};
