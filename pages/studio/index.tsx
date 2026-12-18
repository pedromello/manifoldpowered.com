import Head from "next/head";
import { CreatorPicker } from "components/creator/CreatorPicker";
import { CreatorWorkspaceLayout } from "components/creator/CreatorWorkspaceLayout";
import { useI18n } from "lib/i18n";

export default function MyStudiosPage() {
  const { t } = useI18n();

  return (
    <>
      <Head>
        <title>{t("My Studios | Manifold")}</title>
      </Head>
      <CreatorPicker kind="studios" />
    </>
  );
}

MyStudiosPage.getLayout = function getLayout(page: React.ReactElement) {
  return <CreatorWorkspaceLayout>{page}</CreatorWorkspaceLayout>;
};
