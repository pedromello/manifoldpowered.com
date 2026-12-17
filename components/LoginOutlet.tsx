import Image from "next/image";
import { useEffect, useState } from "react";
import type { LoginOutlet as Outlet } from "models/login_outlet";
import { useI18n } from "lib/i18n";
import css from "./LoginOutlet.module.css";

const storageKey = "manifold.login.lastOutlet";
let lastSeen = "";

export default function LoginOutlet() {
  const { locale, t } = useI18n();
  const [outlet, setOutlet] = useState<Outlet | null>(null);
  useEffect(() => {
    const controller = new AbortController();
    const query = new URLSearchParams({ locale });
    let after = lastSeen;
    try {
      after = localStorage.getItem(storageKey) || after;
    } catch {
      /* Storage may be disabled. */
    }
    if (after) query.set("after", after);
    const timeout = window.setTimeout(() => controller.abort(), 8000);
    void fetch("/api/v1/public/login-outlet?" + query, {
      signal: controller.signal,
      credentials: "omit",
      referrerPolicy: "no-referrer",
    })
      .then(async (response) => {
        if (!response.ok) return;
        const { outlet: next }: { outlet: Outlet | null } =
          await response.json();
        if (controller.signal.aborted || !next) return;
        setOutlet(next);
        lastSeen = next.slug;
        try {
          localStorage.setItem(storageKey, next.slug);
        } catch {
          /* The in-memory cursor still works. */
        }
      })
      .catch(() => {
        /* Artwork is optional. Never interrupt authentication. */
      })
      .finally(() => window.clearTimeout(timeout));
    return () => {
      controller.abort();
      window.clearTimeout(timeout);
    };
  }, [locale]);

  if (!outlet)
    return (
      <div className={css.showcase}>
        <h2 className={css.identity}>{t("Many worlds. One library.")}</h2>
      </div>
    );

  return (
    <div className={css.showcase}>
      <Image
        className={css.scene}
        src={outlet.cover}
        alt=""
        fill
        unoptimized
        referrerPolicy="no-referrer"
        onError={(e) => {
          e.currentTarget.hidden = true;
        }}
      />
      <h2 className={css.identity}>
        {outlet.logo && (
          <Image
            src={outlet.logo}
            alt=""
            width={44}
            height={44}
            unoptimized
            referrerPolicy="no-referrer"
            onError={(e) => {
              e.currentTarget.hidden = true;
            }}
          />
        )}
        <span>{outlet.name}</span>
      </h2>
      <div className={css.games}>
        {outlet.games.map((game, index) => (
          <Image
            key={game.banner + index}
            src={game.banner}
            alt={game.title}
            width={460}
            height={215}
            unoptimized
            referrerPolicy="no-referrer"
            onError={(e) => {
              e.currentTarget.hidden = true;
            }}
          />
        ))}
      </div>
    </div>
  );
}
