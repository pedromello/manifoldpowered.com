import { LoaderCircle } from "lucide-react";
import { useRouter } from "next/router";
import { useEffect, useState } from "react";
import { useI18n } from "lib/i18n";
import styles from "./NavigationFeedback.module.css";

// The Pages Router can report errors without the locale prefix used at start.
function routeKey(url: string) {
  return url.replace(/^\/(?:pt-BR|en)(?=\/|$)/, "");
}

function loadingMessage(url: string) {
  const path = url.split(/[?#]/, 1)[0];
  if (path.startsWith("/item/")) return "Opening game…";
  if (/^\/store\/[^/]+\/selections\/[^/]+/.test(path))
    return "Opening selection…";
  return "Loading…";
}

export function NavigationFeedback() {
  const { events } = useRouter();
  const { t } = useI18n();
  const [pending, setPending] = useState(false);
  const [message, setMessage] = useState("");

  useEffect(() => {
    let current: string | null = null;
    let timer: number;

    function reset() {
      current = null;
      window.clearTimeout(timer);
      setPending(false);
      setMessage("");
    }

    function start(url: string, { shallow }: { shallow: boolean }) {
      if (shallow) return reset();
      current = routeKey(url);
      const label = loadingMessage(current);
      window.clearTimeout(timer);
      setPending(true);
      setMessage("");
      // Keep fast navigations quiet, including for screen readers.
      timer = window.setTimeout(() => setMessage(label), 350);
    }

    function finish(url: string) {
      if (routeKey(url) === current) reset();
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
      window.clearTimeout(timer);
      events.off("routeChangeStart", start);
      events.off("routeChangeComplete", finish);
      events.off("routeChangeError", fail);
      events.off("hashChangeStart", reset);
      window.removeEventListener("pagehide", reset);
    };
  }, [events]);

  return (
    <div className={styles.feedback} role="status" aria-atomic="true">
      {pending && <div className={styles.track} aria-hidden="true" />}
      {message && (
        <div className={styles.label}>
          <LoaderCircle size={16} aria-hidden="true" />
          {t(message)}
        </div>
      )}
    </div>
  );
}
