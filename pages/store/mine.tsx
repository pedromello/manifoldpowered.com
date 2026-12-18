import Head from "next/head";
import { CreatorPicker } from "components/creator/CreatorPicker";
import { CreatorWorkspaceLayout } from "components/creator/CreatorWorkspaceLayout";
import { useI18n } from "lib/i18n";

export default function MyStoresPage() {
  const { t } = useI18n();

  return (
    <>
      <Head>
        <title>{t("My Outlets | Manifold")}</title>
      </Head>
      <CreatorPicker kind="stores" />
    </>
  );
}

MyStoresPage.getLayout = function getLayout(page: React.ReactElement) {
  return <CreatorWorkspaceLayout>{page}</CreatorWorkspaceLayout>;
};
