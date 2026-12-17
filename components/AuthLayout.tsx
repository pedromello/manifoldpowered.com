import Head from "next/head";
import Image from "next/image";
import Link from "next/link";
import type { ReactNode } from "react";
import { ArrowLeft, Check } from "lucide-react";
import { LanguageSwitcher } from "components/LanguageSwitcher";
import { useI18n } from "lib/i18n";
import styles from "./LoginPortal.module.css";
import LoginOutlet from "./LoginOutlet";
import { AuthLegalLinks } from "components/legal/LegalLinks";

interface AuthLayoutProps {
  title: string;
  description?: string;
  children: ReactNode;
  portal?: boolean;
}

const benefits = [
  "One library across every Manifold Outlet",
  "Passwordless sign-in with a six-digit code",
  "Your library and downloads stay with your account",
] as const;

export default function AuthLayout({
  title,
  description = "Join Manifold",
  children,
  portal = false,
}: AuthLayoutProps) {
  const { t } = useI18n();
  return (
    <div
      className={portal ? styles.page : "min-h-screen bg-[#0b0812] text-white"}
    >
      <Head>
        <title>{title}</title>
        <meta name="description" content={t(description)} />
        <meta name="robots" content="noindex" />
        <meta name="theme-color" content="#0b0812" />
        <link rel="icon" href="/images/brand/manifold-ico.ico" />
      </Head>

      <header className="border-b border-white/[0.08]">
        <div className="mx-auto flex min-h-16 max-w-6xl items-center justify-between gap-4 px-4 sm:px-6">
          <Link
            href="/store"
            className="inline-flex min-h-11 shrink-0 items-center gap-2.5 rounded-lg focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-violet-300"
            aria-label={t("Manifold Store")}
          >
            <Image
              src="/images/brand/manifold-logo.png"
              alt=""
              width={34}
              height={34}
              className="h-[34px] w-[34px] rounded-lg"
              priority
            />
            <span className="text-sm font-black tracking-[0.16em]">
              MANIFOLD
            </span>
          </Link>

          <div className="flex shrink-0 items-center gap-2 sm:gap-3">
            <LanguageSwitcher
              compact
              className="min-h-11 min-w-11 focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-violet-300"
            />
            <Link
              href="/store"
              className="inline-flex min-h-11 min-w-11 items-center justify-center gap-2 rounded-lg px-2 text-sm font-semibold text-white/70 transition-colors hover:text-white focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-violet-300"
            >
              <ArrowLeft size={16} aria-hidden="true" />
              <span className="sr-only sm:not-sr-only">
                {t("Back to Store")}
              </span>
            </Link>
          </div>
        </div>
      </header>

      {portal ? (
        <main className={styles.stage}>
          <div className={styles.panel}>
            <section className={styles.controls} aria-live="polite">
              {children}
              <AuthLegalLinks />
            </section>
            <LoginOutlet />
          </div>
        </main>
      ) : (
        <main className="mx-auto grid w-full max-w-lg content-start items-center gap-8 px-4 pt-6 pb-10 sm:px-6 sm:py-10 md:min-h-[calc(100svh-4rem)] md:max-w-6xl md:grid-cols-[minmax(0,1fr)_minmax(0,1fr)] md:content-center md:gap-8 lg:grid-cols-[minmax(0,460px)_minmax(0,1fr)] lg:gap-14 lg:py-16">
          <section
            className="min-w-0 rounded-2xl border border-violet-300/20 bg-[#14101c] p-5 shadow-[0_20px_70px_rgba(0,0,0,0.3)] sm:p-8"
            aria-live="polite"
          >
            {children}
            <AuthLegalLinks />
          </section>

          <section
            className="min-w-0 rounded-2xl border border-white/10 bg-[radial-gradient(ellipse_at_top_right,rgba(124,58,237,0.18),transparent_75%)] p-5 sm:p-8 lg:p-10"
            aria-labelledby="auth-benefits-heading"
          >
            <p className="text-xs font-bold uppercase tracking-[0.18em] text-violet-300">
              {t("Your Manifold account")}
            </p>
            <h2
              id="auth-benefits-heading"
              className="mt-3 text-2xl leading-tight font-black tracking-[-0.035em] md:text-3xl lg:text-4xl"
            >
              {t("Your games follow you, not the storefront.")}
            </h2>
            <p className="mt-3 max-w-lg text-sm leading-6 text-white/70 sm:text-base">
              {t(
                "Discover a game through any creator-run Outlet and keep it in the same personal library.",
              )}
            </p>

            <ul className="mt-5 space-y-3 sm:mt-6">
              {benefits.map((benefit) => (
                <li
                  key={benefit}
                  className="flex items-center gap-3 text-sm font-medium text-white/75"
                >
                  <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-md border border-violet-400/20 bg-violet-400/[0.08] text-violet-300">
                    <Check size={14} aria-hidden="true" />
                  </span>
                  {t(benefit)}
                </li>
              ))}
            </ul>
          </section>
        </main>
      )}

      <style jsx global>{`
        html,
        body {
          background-color: #0b0812 !important;
        }
      `}</style>
    </div>
  );
}
