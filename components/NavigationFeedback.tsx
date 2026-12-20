import { useRouter } from "next/router";
import { useEffect, useState } from "react";
import { useI18n } from "lib/i18n";
import styles from "./NavigationFeedback.module.css";

// The Pages Router can report errors without the locale prefix used at start.
function routeKey(url: string) {
  return url.replace(/^\/(?:pt-BR|en)(?=\/|$)/, "");
}

export function NavigationFeedback() {
  const { events } = useRouter();
  const { t } = useI18n();
  const [pending, setPending] = useState<string | null>(null);

  useEffect(() => {
    function reset() {
      setPending(null);
    }

    function start(url: string, { shallow }: { shallow: boolean }) {
      setPending(shallow ? null : routeKey(url));
    }

    function finish(url: string) {
      setPending((current) => (current === routeKey(url) ? null : current));
    }

    function fail(_error: unknown, url: string) {
      finish(url);
    }

    events.on("routeChangeStart", start);
    events.on("routeChangeComplete", finish);
    events.on("routeChangeError", fail);
    events.on("hashChangeStart", reset);
    window.addEventListener("pagehide", reset);
    return () => {
      events.off("routeChangeStart", start);
      events.off("routeChangeComplete", finish);
      events.off("routeChangeError", fail);
      events.off("hashChangeStart", reset);
      window.removeEventListener("pagehide", reset);
    };
  }, [events]);

  if (pending === null) return null;
  return (
    <div
      className={styles.track}
      role="progressbar"
      aria-label={t("Loading…")}
    />
  );
}
