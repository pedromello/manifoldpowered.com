import Head from "next/head";
import { useRouter } from "next/router";
import { useEffect, type ReactNode } from "react";
import useSWR from "swr";
import { Loader2 } from "lucide-react";
import { fetchJson, isAuthenticationError } from "lib/api-client";
import { useI18n } from "lib/i18n";

interface Props {
  permission: string;
  title: string;
  heading: string;
  description?: string;
  navigation?: ReactNode;
  children: (userId: string) => ReactNode;
}

export function ExternalImportLayout({
  permission,
  title,
  heading,
  description,
  navigation,
  children,
}: Props) {
  const { t } = useI18n();
  const router = useRouter();
  const {
    data: user,
    error,
    isLoading,
  } = useSWR<{ id: string; features: string[] }>("/api/v1/user", fetchJson, {
    shouldRetryOnError: false,
  });
  const needsLogin = isAuthenticationError(error) || user === null;
  useEffect(() => {
    if (needsLogin)
      void router.replace(
        `/login?callbackUrl=${encodeURIComponent(router.asPath)}`,
      );
  }, [needsLogin, router]);

  return (
    <>
      <Head>
        <title>{`${title} | Manifold`}</title>
        <meta name="robots" content="noindex, nofollow" />
      </Head>
      <main className="min-h-screen bg-[#1D0F3B] px-4 py-24 text-white">
        <div className="mx-auto max-w-lg rounded-2xl border border-white/10 bg-white/5 p-8">
          {navigation}
          <h1 className="text-3xl font-black">{heading}</h1>
          {description && <p className="my-5 text-white/65">{description}</p>}
          {isLoading || needsLogin ? (
            <Loader2
              className="animate-spin text-white/40"
              aria-label={t("Loading...")}
            />
          ) : error ? (
            <p role="alert">{t("Could not load your account. Try again.")}</p>
          ) : user?.features?.includes(permission) ? (
            children(user.id)
          ) : (
            <p>{t("Activate your account to import games.")}</p>
          )}
        </div>
      </main>
    </>
  );
}
