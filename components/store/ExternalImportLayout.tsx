import Link from "next/link";
import { ArrowLeft } from "lucide-react";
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

  const studio =
    router.pathname?.startsWith("/studio/") &&
    typeof router.query?.slug === "string"
      ? router.query.slug
      : null;
  return (
    <>
      <Head>
        <title>{`${title} | Manifold`}</title>
        <meta name="robots" content="noindex, nofollow" />
      </Head>
      <main className="min-h-screen bg-[#0b0812] px-4 py-10 sm:py-16 text-white">
        <div className="mx-auto max-w-xl rounded-2xl border border-violet-300/20 bg-[#14101c] p-5 sm:p-8">
          {navigation ?? (
            <Link
              href={studio ? "/studio/" + encodeURIComponent(studio) : "/store"}
              className="mb-5 inline-flex items-center gap-2 text-sm font-semibold text-violet-300 hover:text-white"
            >
              <ArrowLeft size={16} />
              {studio ? t("Back to Studio") : t("Back to Manifold")}
            </Link>
          )}
          {studio && (
            <p className="mb-2 text-xs font-bold uppercase tracking-widest text-violet-300">
              {t("Public catalog")}
            </p>
          )}
          <h1 className="text-3xl font-black">{heading}</h1>
          {description && <p className="my-5 text-white/75">{description}</p>}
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
          {studio && (
            <Link
              className="mt-6 inline-flex text-sm font-semibold text-violet-300 underline"
              href="/studio/ownership-claims"
            >
              {t("Claim ownership")}
            </Link>
          )}
        </div>
      </main>
    </>
  );
}
