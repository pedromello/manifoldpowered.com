import Head from "next/head";
import Link from "next/link";
import { Link2 } from "lucide-react";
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
      <main className="mx-auto min-h-[calc(100svh-4rem)] w-full max-w-[980px] px-5 py-8 sm:px-9 sm:py-16 lg:px-12 lg:py-20">
        <ConnectedApps locale={locale} load={load} disconnect={disconnect} />
      </main>
    </>
  );
}
function CurrentPage() {
  const { t } = useI18n();
  return (
    <Link
      href="/account/connections"
      aria-current="page"
      className="flex min-h-11 items-center gap-3 rounded-lg bg-white/[0.075] px-3 text-sm font-semibold text-white"
    >
      <Link2
        size={18}
        className="shrink-0 text-violet-300"
        aria-hidden="true"
      />
      {t("Connected apps")}
    </Link>
  );
}
ConnectionsPage.getLayout = function getLayout(page: React.ReactElement) {
  return (
    <StoreHomeLayout accountPage={<CurrentPage />}>{page}</StoreHomeLayout>
  );
};
