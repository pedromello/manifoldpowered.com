import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { Check, ChevronDown, Cookie, X } from "lucide-react";
import {
  ANALYTICS,
  ESSENTIAL,
  CONSENT_DAYS,
  type CookieChoice,
} from "contracts/cookie-consent";
import {
  OPEN_PREFERENCES,
  useCookieChoice,
  saveChoice,
  setGoogleMeasurement,
} from "lib/cookie-preferences";
import { discardProductEvents } from "lib/product-events-client";
import { useI18n } from "lib/i18n";
import css from "./CookieNotice.module.css";

export function CookieSettings() {
  const { locale } = useI18n();
  return (
    <button
      type="button"
      className={css.settings}
      onClick={() => window.dispatchEvent(new Event(OPEN_PREFERENCES))}
    >
      {locale === "pt-BR" ? "Preferências de cookies" : "Cookie settings"}
    </button>
  );
}

export function CookieNotice() {
  const { locale } = useI18n();
  const br = locale === "pt-BR";
  const choice = useCookieChoice();
  const [opened, setOpened] = useState(false);
  const [hidden, setHidden] = useState(false);
  const [expanded, setExpanded] = useState(false);
  const [storageError, setStorageError] = useState(false);
  const panel = useRef<HTMLElement>(null);
  const trigger = useRef<HTMLElement | null>(null);
  const visible = opened || (choice === null && !hidden);

  useEffect(() => {
    if (choice === undefined) return;
    setGoogleMeasurement(choice === ANALYTICS);
    if (choice !== ANALYTICS) discardProductEvents();
  }, [choice]);

  useEffect(() => {
    function open() {
      trigger.current =
        document.activeElement instanceof HTMLElement
          ? document.activeElement
          : null;
      setExpanded(true);
      setOpened(true);
    }
    window.addEventListener(OPEN_PREFERENCES, open);
    return () => window.removeEventListener(OPEN_PREFERENCES, open);
  }, []);

  useEffect(() => {
    if (opened) panel.current?.focus({ preventScroll: true });
  }, [opened]);

  function close() {
    setHidden(true);
    setOpened(false);
    setStorageError(false);
    setExpanded(false);
    if (opened) trigger.current?.focus({ preventScroll: true });
  }

  function choose(value: CookieChoice) {
    if (saveChoice(value)) close();
    else {
      setStorageError(true);
      setOpened(true);
    }
  }

  if (!visible || typeof window === "undefined" || window.self !== window.top)
    return null;
  return (
    <div className={css.space}>
      <section
        aria-labelledby="cookie-heading"
        ref={panel}
        tabIndex={-1}
        className={css.notice}
        onKeyDown={(event) => {
          if (event.key === "Escape") close();
        }}
      >
        <span className={css.icon}>
          <Cookie size={19} strokeWidth={1.8} aria-hidden />
        </span>
        <h2 id="cookie-heading" className="sr-only">
          {br ? "Cookies no Manifold" : "Cookies on Manifold"}
        </h2>
        <button
          type="button"
          className={css.close}
          aria-label={
            br
              ? "Fechar sem alterar preferências"
              : "Close without changing preferences"
          }
          onClick={close}
        >
          <X size={17} aria-hidden />
        </button>
        <p className={css.summary}>
          {br
            ? "Cookies mantêm seu login e idioma. Podemos medir como você descobre jogos?"
            : "Cookies remember your login and language. May we measure how you discover games?"}{" "}
          <button
            type="button"
            className={css.more}
            aria-controls="cookie-details"
            aria-expanded={expanded}
            onClick={() => setExpanded(!expanded)}
          >
            {expanded ? (br ? "Menos" : "Less") : br ? "Detalhes" : "Details"}
            <ChevronDown size={13} aria-hidden />
          </button>
        </p>
        <div className={css.details} hidden={!expanded} id="cookie-details">
          <p>
            {br
              ? "Com sua permissão, Google Analytics, Vercel Analytics e o Manifold medem visitas, cliques e interações. O Manifold pode associar a visita à sua conta ao entrar."
              : "With your permission, Google Analytics, Vercel Analytics and Manifold measure visits, clicks and interactions. Manifold may link this visit to your account when you sign in."}
          </p>
          <p>
            {br
              ? `Sua escolha vale por até ${CONSENT_DAYS} dias neste navegador. Você pode alterá-la no rodapé.`
              : `We remember your choice for up to ${CONSENT_DAYS} days in this browser. Change it in the footer.`}{" "}
            <Link href="/privacy#cookies" onClick={close}>
              {br ? "Política de privacidade" : "Privacy policy"}
            </Link>
          </p>
        </div>
        {storageError && (
          <p role="status">
            {br
              ? "Não foi possível salvar a escolha. As métricas estão desativadas nesta aba."
              : "Could not save your preference. Analytics are off in this tab."}
          </p>
        )}
        <div className={css.buttons}>
          <button
            type="button"
            aria-pressed={choice === ESSENTIAL}
            onClick={() => choose(ESSENTIAL)}
          >
            {choice === ESSENTIAL && <Check size={15} aria-hidden />}
            {br ? "Só essenciais" : "Essential only"}
          </button>
          <button
            type="button"
            aria-pressed={choice === ANALYTICS}
            onClick={() => choose(ANALYTICS)}
          >
            {choice === ANALYTICS && <Check size={15} aria-hidden />}
            {br ? "Aceitar métricas" : "Allow analytics"}
          </button>
        </div>
      </section>
    </div>
  );
}
