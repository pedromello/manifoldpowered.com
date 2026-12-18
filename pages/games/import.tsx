import type { ReactElement } from "react";
import { ExternalGameImportPage } from "components/store/ExternalGameImportPage";
import { StoreHomeLayout } from "components/store/StoreHomeLayout";

export default function ImportGamePage() {
  return <ExternalGameImportPage />;
}
ImportGamePage.getLayout = function getLayout(page: ReactElement) {
  return (
    <StoreHomeLayout compactSidebar>
      <main>{page}</main>
    </StoreHomeLayout>
  );
};
