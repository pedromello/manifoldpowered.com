import Link from "next/link";
import useSWR from "swr";
import {
  User,
  LogOut,
  Library,
  Building2,
  Store,
  Loader2,
  Shield,
  Download,
  Link2,
  Receipt,
  ChevronDown,
  X,
  type LucideIcon,
} from "lucide-react";
import { useState, useRef, useLayoutEffect, useId, useCallback } from "react";
import { useRouter } from "next/router";
import { useI18n } from "lib/i18n";
import { fetchJson } from "lib/api-client";
import { acceptProductEventContext } from "lib/product-events-client";
import account from "components/account/Account.module.css";
import css from "./UserMenu.module.css";

type MenuUser = { username: string; features: string[] };

export function UserMenu({
  variant = "default",
}: {
  variant?: "default" | "store-home";
}) {
  const router = useRouter();
  const { t } = useI18n();
  const [isOpen, setIsOpen] = useState(false);
  const [signingOut, setSigningOut] = useState(false);
  const [failed, setFailed] = useState(false);
  const wrapper = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const dialog = useRef<HTMLDialogElement>(null);
  const id = useId();

  const {
    data: user,
    error,
    isLoading,
    mutate,
  } = useSWR<MenuUser>("/api/v1/user", fetchJson, {
    shouldRetryOnError: false,
  });
  const expanded = isOpen && !!user && !error && !isLoading;
  function close() {
    setIsOpen(false);
  }
  const dismiss = useCallback(() => {
    dialog.current?.close();
    setIsOpen(false);
    trigger.current?.focus({ preventScroll: true });
  }, []);

  useLayoutEffect(() => {
    if (!expanded) return;
    const panel = dialog.current;
    if (!panel) return;
    const compact = window.matchMedia("(max-width: 640px)");
    if (compact.matches) panel.showModal();
    else panel.show();

    function dismissOutside(event: Event) {
      if (!wrapper.current?.contains(event.target as Node)) close();
    }
    function dismissOnEscape(event: KeyboardEvent) {
      if (event.key === "Escape" && !event.defaultPrevented) {
        event.preventDefault();
        dismiss();
      }
    }
    // The store has separate desktop and mobile headers. Close before
    // a breakpoint change can leave a modal attached to the hidden header.
    const wide = window.matchMedia("(min-width: 1024px)");
    compact.addEventListener("change", close);
    wide.addEventListener("change", close);
    if (!compact.matches) {
      document.addEventListener("pointerdown", dismissOutside);
      document.addEventListener("focusin", dismissOutside);
      document.addEventListener("keydown", dismissOnEscape);
    }
    return () => {
      compact.removeEventListener("change", close);
      wide.removeEventListener("change", close);
      document.removeEventListener("pointerdown", dismissOutside);
      document.removeEventListener("focusin", dismissOutside);
      document.removeEventListener("keydown", dismissOnEscape);
      panel.close();
    };
  }, [expanded, dismiss]);

  async function handleSignOut() {
    if (signingOut) return;
    setSigningOut(true);
    setFailed(false);
    try {
      const response = await fetch("/api/v1/sessions", { method: "DELETE" });
      if (!response.ok) throw new Error("Sign out failed");
      acceptProductEventContext(response);
      close();
      await mutate();
      void router.push("/store");
    } catch {
      setFailed(true);
    } finally {
      setSigningOut(false);
    }
  }

  const isStoreHome = variant === "store-home";
  if (isLoading) {
    return (
      <div className={css.loading}>
        <Loader2
          className="h-5 w-5 motion-safe:animate-spin"
          aria-hidden="true"
        />
      </div>
    );
  }
  if (error || !user) {
    return (
      <Link
        href={`/login?callbackUrl=${encodeURIComponent(router.asPath)}`}
        aria-label={t("Log in")}
        className={
          isStoreHome
            ? "flex h-10 shrink-0 items-center gap-2 rounded-lg border border-white/10 bg-white/[0.04] px-4 text-sm font-semibold text-white/70 transition-colors hover:border-white/20 hover:text-white"
            : "flex shrink-0 items-center gap-2 rounded-xl bg-white px-5 py-2.5 text-xs font-black uppercase tracking-wider text-black transition-colors hover:bg-white/90"
        }
      >
        <User size={16} />
        <span className="hidden sm:inline">{t("Log in")}</span>
      </Link>
    );
  }

  const can = (feature: string) => user.features?.includes(feature);
  const admin = can("read:dashboard:any")
    ? "/backoffice"
    : can("review:itch_submission:any") || can("read:game:any")
      ? "/backoffice/games"
      : null;
  const imports = [
    ["Steam", "/games/steam-import", "Import from Steam"],
    ...(can("import:itch_game")
      ? [["itch.io", "/games/itch-import", "Import from itch.io"]]
      : []),
    [
      "PlayStation Store",
      "/games/playstation-import",
      "Import from PlayStation Store",
    ],
    ["Nintendo eShop", "/games/nintendo-import", "Import from Nintendo eShop"],
  ];
  function entry(href: string, label: string, Icon: LucideIcon) {
    return (
      <Link
        href={href}
        onClick={close}
        className={css.item}
        aria-current={router.pathname === href ? "page" : undefined}
      >
        <Icon size={18} aria-hidden="true" />
        {t(label)}
      </Link>
    );
  }

  return (
    <div ref={wrapper} className={`${account.theme} ${css.root}`}>
      <button
        ref={trigger}
        type="button"
        className={css.trigger}
        aria-label={t("User menu")}
        aria-expanded={expanded}
        aria-haspopup="dialog"
        aria-controls={expanded ? id : undefined}
        onClick={() => {
          setFailed(false);
          setIsOpen(!isOpen);
        }}
      >
        {user.username?.charAt(0).toUpperCase() || <User size={18} />}
      </button>
      {expanded && (
        <dialog
          ref={dialog}
          id={id}
          className={css.panel}
          aria-labelledby={id + "-account"}
          onCancel={(event) => {
            event.preventDefault();
            dismiss();
          }}
          onClick={(event) => {
            if (event.target === event.currentTarget) dismiss();
          }}
        >
          <div className={css.surface}>
            <div className={css.identity}>
              <span className={css.pilot} aria-hidden="true" />
              <div id={id + "-account"}>
                <span>{t("My account")}</span>
                <strong title={user.username}>{user.username}</strong>
              </div>
              <button
                type="button"
                className={css.close}
                aria-label={t("Close")}
                onClick={dismiss}
              >
                <X size={19} />
              </button>
            </div>
            <nav aria-label={t("My account")}>
              <div className={css.group}>
                {entry("/library", "My Library", Library)}
                {can("read:own_sale") &&
                  entry("/library/purchases", "Purchase history", Receipt)}
                {process.env.NEXT_PUBLIC_MCP_STAGING === "1" &&
                  user.username &&
                  entry("/account/connections", "Connected apps", Link2)}
              </div>
              <div className={css.group}>
                <details className={css.imports}>
                  <summary className={css.item}>
                    <Download size={18} aria-hidden="true" />
                    {t("Import games")}
                    <ChevronDown
                      aria-hidden="true"
                      size={16}
                      className={css.chevron}
                    />
                  </summary>
                  <div className={css.sources}>
                    {imports.map(([name, href, label]) => (
                      <Link
                        key={href}
                        href={href}
                        onClick={close}
                        aria-label={t(label)}
                        aria-current={
                          router.pathname === href ? "page" : undefined
                        }
                      >
                        {name}
                      </Link>
                    ))}
                  </div>
                </details>
                {entry("/studio", "My Studios", Building2)}
                {entry("/store/mine", "My Outlets", Store)}
                {admin && entry(admin, "Backoffice", Shield)}
              </div>
            </nav>
            <div className={css.group}>
              <button
                type="button"
                className={`${css.item} ${css.signOut}`}
                onClick={handleSignOut}
                disabled={signingOut}
              >
                <LogOut size={18} aria-hidden="true" />
                {t(signingOut ? "Signing out…" : "Sign out of account")}
              </button>
              {failed && (
                <p className={css.failure} role="alert">
                  {t("Could not sign out. Try again.")}
                </p>
              )}
            </div>
          </div>
        </dialog>
      )}
    </div>
  );
}
