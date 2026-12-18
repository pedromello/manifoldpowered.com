import Link from "next/link";
import Head from "next/head";
import { useRouter } from "next/router";
import { useEffect, type ReactNode } from "react";
import { ArrowLeft, Loader2 } from "lucide-react";
import useSWR from "swr";
import { fetchJson, isAuthenticationError } from "lib/api-client";
import { permittedSources, type ImportSource } from "lib/game_import";
import { useI18n } from "lib/i18n";
import account from "components/account/Account.module.css";
import css from "./GameImport.module.css";

interface Props {
  children: (userId: string, sources: ImportSource[]) => ReactNode;
}

export function ExternalImportLayout({ children }: Props) {
  const { t } = useI18n();
  const router = useRouter();
  const {
    data: user,
    error,
    isLoading,
    mutate,
  } = useSWR<{ id: string; features: string[] }>("/api/v1/user", fetchJson, {
    shouldRetryOnError: false,
  });
  const needsLogin = isAuthenticationError(error) || user === null;
  useEffect(() => {
    if (needsLogin && router.isReady)
      void router.replace(
        `/login?callbackUrl=${encodeURIComponent(router.asPath)}`,
      );
  }, [needsLogin, router]);
  const inStudio = router.pathname.startsWith("/studio/");
  const slug = router.query.slug;
  const studio = inStudio && typeof slug === "string" ? slug : null;
  const receipt = router.query.receipt !== undefined;
  const updating = router.query.refresh !== undefined;
  const title = receipt
    ? t("Private receipt")
    : updating
      ? t("Update from itch.io")
      : t("Import Game");
  const sources = permittedSources(user?.features ?? []);
  const loading = !router.isReady || isLoading || needsLogin;
  return (
    <>
      <Head>
        <title>{title} | Manifold</title>
        <meta name="robots" content="noindex, nofollow" />
      </Head>
      <div className={`${account.theme} ${css.page}`}>
        <div className={account.panel}>
          {inStudio && !studio ? (
            <span className={account.back} aria-hidden="true" />
          ) : (
            <Link
              href={studio ? "/studio/" + encodeURIComponent(studio) : "/store"}
              className={account.back}
            >
              <ArrowLeft size={17} aria-hidden="true" />
              {inStudio ? t("Back to Studio") : t("Back to Manifold")}
            </Link>
          )}
          <header className={`${account.masthead} ${css.heading}`}>
            <h1>{receipt ? t("Your submissions") : title}</h1>
            {!receipt && (
              <p>
                {updating
                  ? t(
                      "Preview the latest project details. The current game stays public until moderation approves the update.",
                    )
                  : t("Add a game to Manifold’s public catalog.")}
              </p>
            )}
          </header>
        </div>
        {loading ? (
          <Loader2
            className="motion-safe:animate-spin text-white/40"
            aria-label={t("Loading...")}
          />
        ) : error ? (
          <div role="alert" className={account.empty}>
            <p>{t("Could not load your account. Try again.")}</p>
            <button className={css.textButton} onClick={() => void mutate()}>
              {t("Try again")}
            </button>
          </div>
        ) : !user || !sources.length ? (
          <p>{t("Activate your account to import games.")}</p>
        ) : (receipt || updating) && !sources.includes("itch") ? (
          <p role="alert">{t("Your account cannot import from this store.")}</p>
        ) : (
          children(user.id, sources)
        )}
      </div>
    </>
  );
}
