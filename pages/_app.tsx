import type { AppProps } from "next/app";
import { Analytics, type BeforeSend } from "@vercel/analytics/next";
import { ANALYTICS } from "contracts/cookie-consent";
import { analyticsAllowed, useCookieChoice } from "lib/cookie-preferences";
import { CookieNotice } from "components/legal/CookieNotice";
import "../styles/global.css";

import { ReactElement, ReactNode } from "react";
import { NextPage } from "next";
import Head from "next/head";
import { useRouter } from "next/router";
import { PullToRefresh } from "components/PullToRefresh";
import { NavigationFeedback } from "components/NavigationFeedback";
import { GoogleAnalytics } from "components/GoogleAnalytics";
import { I18nProvider } from "lib/i18n";
import { isNoIndexRoute } from "lib/seo";

export type NextPageWithLayout<P = Record<string, unknown>, IP = P> = NextPage<
  P,
  IP
> & {
  getLayout?: (page: ReactElement) => ReactNode;
};

type AppPropsWithLayout = AppProps & {
  Component: NextPageWithLayout;
};

// The Vercel script can stay in memory after a preferences change.
const filterAnalytics: BeforeSend = (event) => {
  if (!analyticsAllowed()) return null;
  const url = new URL(event.url, window.location.origin);
  url.search = "";
  url.hash = "";
  return { ...event, url: url.href };
};

export default function App({ Component, pageProps }: AppPropsWithLayout) {
  const router = useRouter();
  const choice = useCookieChoice();
  const authorizing = router.pathname.startsWith("/mcp/");
  const measure =
    choice === ANALYTICS &&
    router.isReady &&
    !authorizing &&
    router.pathname !== "/desktop/google" &&
    !router.pathname.startsWith("/signup/activate/") &&
    router.pathname !== "/outlet-alerts/unsubscribe" &&
    !router.query.neon_auth_session_verifier &&
    !router.query.google;
  const getLayout = Component.getLayout ?? ((page) => page);

  return (
    <I18nProvider>
      <Head>
        <meta name="theme-color" content="#1d0f3b" />
        <meta
          name="viewport"
          content="width=device-width, initial-scale=1, viewport-fit=cover, maximum-scale=1"
        />
        {isNoIndexRoute(router.pathname) && (
          <meta name="robots" content="noindex, nofollow" />
        )}
      </Head>
      {getLayout(<Component {...pageProps} />)}
      <NavigationFeedback />
      {!authorizing && (
        <>
          <PullToRefresh />
          <CookieNotice />
        </>
      )}
      {measure && (
        <>
          <Analytics beforeSend={filterAnalytics} />
          <GoogleAnalytics />
        </>
      )}
    </I18nProvider>
  );
}
