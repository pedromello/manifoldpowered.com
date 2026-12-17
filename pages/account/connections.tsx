import Head from "next/head";
import { useCallback } from "react";
import { useRouter } from "next/router";
import ConnectedApps, {
  type Connection,
} from "components/account/ConnectedApps";
import { StoreHomeLayout } from "components/store/StoreHomeLayout";
import { useI18n } from "lib/i18n";

export function getServerSideProps() {
  if (
    process.env.NEXT_PUBLIC_MCP_STAGING !== "1" ||
    process.env.VERCEL_ENV === "production"
  )
    return { notFound: true };
  return { props: {} };
}
export default function ConnectionsPage() {
  const router = useRouter();
  const { locale, t } = useI18n();
  const send = useCallback(
    async (id?: string) => {
      const response = await fetch("/api/v1/user/connections", {
        method: id ? "DELETE" : "GET",
        cache: "no-store",
        credentials: "same-origin",
        ...(id
          ? {
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({ id }),
            }
          : {}),
      });
      if (response.status === 401)
        void router.replace("/login?callbackUrl=%2Faccount%2Fconnections");
      if (!response.ok) throw new Error("Connection request failed");
      return response;
    },
    [router],
  );
  const load = useCallback(async (): Promise<Connection[]> => {
    const response = await send();
    return (await response.json()).connections;
  }, [send]);
  const disconnect = useCallback(
    async (id: string) => {
      await send(id);
    },
    [send],
  );
  return (
    <>
      <Head>
        <title>{t("Connected apps") + " | Manifold"}</title>
        <meta name="robots" content="noindex,nofollow" />
      </Head>
      <main className="mx-auto min-h-[70vh] w-full max-w-[980px] px-4 py-9 sm:px-8 lg:px-12 lg:py-16">
        <ConnectedApps locale={locale} load={load} disconnect={disconnect} />
      </main>
    </>
  );
}
ConnectionsPage.getLayout = function getLayout(page: React.ReactElement) {
  return <StoreHomeLayout>{page}</StoreHomeLayout>;
};
