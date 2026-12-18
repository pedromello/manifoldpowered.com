import Image from "next/image";
import Link from "next/link";
import { useRouter } from "next/router";
import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import {
  ArrowLeft,
  BadgeCheck,
  Building2,
  ChevronRight,
  Ellipsis,
  Gamepad2,
  PanelLeftClose,
  PanelLeftOpen,
  SquarePlus,
  Store,
  X,
} from "lucide-react";

import { UserMenu } from "components/store/UserMenu";
import { LanguageSwitcher } from "components/LanguageSwitcher";
import { useI18n } from "lib/i18n";
import account from "components/account/Account.module.css";
import css from "./CreatorWorkspaceLayout.module.css";

const destinations = [
  { href: "/store/mine", label: "My Outlets", short: "Outlets", icon: Store },
  { href: "/studio", label: "My Studios", short: "Studios", icon: Building2 },
] as const;

function currentSection(path: string) {
  if (
    path === "/store/new" ||
    path === "/onboarding/create" ||
    path === "/studio/ownership-claims"
  ) {
    return path;
  }
  if (path === "/studio" || path.startsWith("/studio/")) return "/studio";
  if (path.startsWith("/store/")) return "/store/mine";
  return null;
}

function Brand({ mobile = false }: { mobile?: boolean }) {
  const { t } = useI18n();
  const label = mobile ? t("Creator workspace") : "Manifold";
  return (
    <Link
      href="/store"
      className={css.brand}
      aria-label={`${label} · ${t("Back to Store")}`}
    >
      <Image
        src="/images/brand/manifold-logo.png"
        alt=""
        width={34}
        height={34}
      />
      <span>{label}</span>
    </Link>
  );
}

export function CreatorWorkspaceLayout({ children }: { children: ReactNode }) {
  const router = useRouter();
  const { t } = useI18n();
  const [collapsed, setCollapsed] = useState(false);
  const [open, setOpen] = useState(false);
  const dialog = useRef<HTMLDialogElement>(null);
  const menuId = useId();
  const sidebarId = useId();
  const section = currentSection(router.pathname);
  const actions = [
    {
      href: "/store/new?new=1",
      path: "/store/new",
      label: t("Create Outlet"),
      icon: SquarePlus,
    },
    {
      href: "/onboarding/create",
      path: "/onboarding/create",
      label: t("Create Studio"),
      icon: Gamepad2,
    },
    {
      href: "/studio/ownership-claims",
      path: "/studio/ownership-claims",
      label: t("Claim a game"),
      icon: BadgeCheck,
    },
  ];
  const activeTab = destinations.findIndex((item) => item.href === section);
  const inActions = actions.some((item) => item.path === section);
  const toggleLabel = collapsed ? t("Expand sidebar") : t("Collapse sidebar");

  useEffect(() => {
    const desktop = window.matchMedia("(min-width: 1024px)");
    function dismiss() {
      dialog.current?.close();
    }
    desktop.addEventListener("change", dismiss);
    router.events.on("routeChangeStart", dismiss);
    return () => {
      desktop.removeEventListener("change", dismiss);
      router.events.off("routeChangeStart", dismiss);
    };
  }, [router.events]);

  function links(mobile: boolean) {
    return destinations.map(({ href, label, short, icon: Icon }) => (
      <Link
        key={href}
        href={href}
        className={mobile ? css.tab : css.item}
        aria-label={t(label)}
        aria-current={section === href ? "page" : undefined}
      >
        <Icon size={mobile ? 21 : 19} strokeWidth={1.8} aria-hidden="true" />
        <span>{t(mobile ? short : label)}</span>
      </Link>
    ));
  }

  function shortcuts(mobile: boolean) {
    const close = mobile ? () => dialog.current?.close() : undefined;
    return (
      <>
        <div className={css.shortcuts}>
          {actions.map(({ href, path, label, icon: Icon }) => (
            <Link
              key={href}
              href={href}
              className={css.item}
              onClick={close}
              aria-current={section === path ? "page" : undefined}
            >
              <Icon size={19} strokeWidth={1.8} aria-hidden="true" />
              <span>{label}</span>
              {mobile && <ChevronRight size={16} aria-hidden="true" />}
            </Link>
          ))}
        </div>
        <div className={css.back}>
          <Link href="/store" className={css.item} onClick={close}>
            <ArrowLeft size={19} aria-hidden="true" />
            <span>{t("Back to Store")}</span>
          </Link>
        </div>
      </>
    );
  }

  return (
    <div className={css.layout} data-collapsed={collapsed}>
      <aside className={`${account.theme} ${css.sidebar}`} id={sidebarId}>
        <Brand />
        <nav aria-label={t("Creator workspace navigation")}>
          <div className={css.primary} data-active={activeTab}>
            {links(false)}
          </div>
          <h2>{t("Actions")}</h2>
          {shortcuts(false)}
        </nav>
      </aside>

      <header className={`${account.theme} ${css.header}`}>
        <div className={css.context}>
          <button
            type="button"
            className={css.iconButton}
            onClick={() => setCollapsed(!collapsed)}
            aria-label={toggleLabel}
            title={toggleLabel}
            aria-expanded={!collapsed}
            aria-controls={sidebarId}
          >
            {collapsed ? (
              <PanelLeftOpen size={19} aria-hidden="true" />
            ) : (
              <PanelLeftClose size={19} aria-hidden="true" />
            )}
          </button>
          <span>{t("Creator workspace")}</span>
        </div>
        <Brand mobile />
        <div className={css.account}>
          <LanguageSwitcher compact className={css.language} />
          <UserMenu variant="store-home" />
        </div>
      </header>

      <main className={css.content}>{children}</main>

      <nav
        className={`${account.theme} ${css.dock}`}
        aria-label={t("Creator workspace navigation")}
        data-active={open || inActions ? 2 : activeTab}
      >
        {links(true)}
        <button
          type="button"
          className={css.tab}
          aria-haspopup="dialog"
          aria-controls={menuId}
          aria-expanded={open}
          onClick={() => {
            dialog.current?.showModal();
            setOpen(true);
          }}
        >
          <Ellipsis size={22} aria-hidden="true" />
          <span>{t("More")}</span>
        </button>
      </nav>
      <dialog
        id={menuId}
        ref={dialog}
        className={`${account.theme} ${css.sheet}`}
        aria-labelledby={menuId + "-title"}
        onClose={() => setOpen(false)}
        onClick={(event) => {
          if (event.target === event.currentTarget) event.currentTarget.close();
        }}
      >
        <div className={css.surface}>
          <div className={css.sheetHeader}>
            <h2 id={menuId + "-title"}>{t("More options")}</h2>
            <button
              type="button"
              className={css.iconButton}
              aria-label={t("Close")}
              onClick={() => dialog.current?.close()}
            >
              <X size={20} aria-hidden="true" />
            </button>
          </div>
          <nav aria-label={t("Actions")}>{shortcuts(true)}</nav>
        </div>
      </dialog>
    </div>
  );
}
