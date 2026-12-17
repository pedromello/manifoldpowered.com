import Image from "next/image";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import {
  ArrowLeft,
  ArrowUp,
  ArrowUpRight,
  FileText,
  Printer,
  ShieldCheck,
} from "lucide-react";
import { LanguageSwitcher } from "components/LanguageSwitcher";
import { SeoHead } from "components/SeoHead";
import { useI18n, type AppLocale } from "lib/i18n";
import styles from "./LegalPage.module.css";
import { CookieSettings } from "./CookieNotice";

export type LegalDocument = Record<
  AppLocale,
  {
    title: string;
    summary: string;
    sections: {
      id: string;
      title: string;
      paragraphs: string[];
      link?: { label: string; href: string };
    }[];
  }
>;

const email = "pedro@manifoldpowered.com";

export default function LegalPage({
  kind,
  copy,
}: {
  kind: "terms" | "privacy";
  copy: LegalDocument;
}) {
  const { locale, t } = useI18n();
  const br = locale === "pt-BR";
  const privacy = kind === "privacy";
  const { title, summary, sections } = copy[locale];
  const Icon = privacy ? ShieldCheck : FileText;
  const [active, setActive] = useState(sections[0].id);
  const menu = useRef<HTMLDetailsElement>(null);
  const indexTitle = br ? "Nesta página" : "On this page";
  const contact = br ? "Fale com o Manifold" : "Contact Manifold";
  const items = [...sections, { id: "contact", title: contact }];

  useEffect(() => {
    const elements = [...sections.map((s) => s.id), "contact"].map((id) =>
      document.getElementById(id),
    );
    function update() {
      const atEnd =
        window.scrollY + window.innerHeight >=
        document.documentElement.scrollHeight - 2;
      const current = elements
        .filter((el) => el && el.getBoundingClientRect().top <= 140)
        .at(-1);
      setActive(atEnd ? "contact" : (current?.id ?? sections[0].id));
    }
    update();
    window.addEventListener("scroll", update, { passive: true });
    window.addEventListener("resize", update);
    return () => {
      window.removeEventListener("scroll", update);
      window.removeEventListener("resize", update);
    };
  }, [sections]);

  const index = (
    <nav aria-label={indexTitle} className={styles.index}>
      {items.map(({ id, title: label }, i) => (
        <a
          key={id}
          href={"#" + id}
          aria-current={active === id ? "location" : undefined}
          onClick={() => {
            if (menu.current) menu.current.open = false;
          }}
        >
          <span aria-hidden="true">{String(i + 1).padStart(2, "0")}</span>
          {label}
        </a>
      ))}
    </nav>
  );

  return (
    <div id="top" className={styles.page}>
      <SeoHead
        path={"/" + kind}
        locale={locale}
        title={title + " | Manifold"}
        description={summary}
      />
      <header className={styles.header}>
        <div className={styles.wrap}>
          <Link
            href="/store"
            className={styles.brand}
            aria-label={t("Manifold Store")}
          >
            <Image
              src="/images/brand/manifold-logo.png"
              width={34}
              height={34}
              priority
              alt=""
            />{" "}
            MANIFOLD
          </Link>
          <div className={styles.actions}>
            <LanguageSwitcher compact />
            <Link href="/store" className={styles.back}>
              <ArrowLeft size={16} aria-hidden />
              <span className="sr-only sm:not-sr-only">
                {t("Back to Store")}
              </span>
            </Link>
          </div>
        </div>
      </header>
      <main className={styles.wrap}>
        <div className={styles.hero}>
          <nav
            className={styles.tabs}
            aria-label={br ? "Documentos legais" : "Legal documents"}
          >
            <Link href="/terms" aria-current={!privacy ? "page" : undefined}>
              <FileText size={16} aria-hidden />
              {t("Terms of Service")}
            </Link>
            <Link href="/privacy" aria-current={privacy ? "page" : undefined}>
              <ShieldCheck size={16} aria-hidden />
              {t("Privacy Policy")}
            </Link>
          </nav>
          <h1>{title}</h1>
          <p>{summary}</p>
          <div className={styles.meta}>
            <time dateTime="2026-12-17">
              {br
                ? "Atualização de 17 de dezembro de 2026"
                : "Updated December 17, 2026"}
            </time>
            <button type="button" onClick={() => window.print()}>
              <Printer size={15} aria-hidden />
              {br ? "Imprimir ou salvar em PDF" : "Print or save as PDF"}
            </button>
          </div>
          <div aria-hidden="true" className={styles.art}>
            <Icon size={68} strokeWidth={1.3} />
          </div>
        </div>
        <div className={styles.reader}>
          <aside className={styles.side}>
            <p>{indexTitle}</p>
            {index}
          </aside>
          <details ref={menu} className={styles.mobile}>
            <summary>{indexTitle}</summary>
            {index}
          </details>
          <article>
            {sections.map(({ id, title: heading, paragraphs, link }, i) => (
              <section key={id} id={id} tabIndex={-1}>
                <h2>
                  <span aria-hidden="true">
                    {String(i + 1).padStart(2, "0")}
                  </span>
                  {heading}
                </h2>
                {paragraphs.map((p) => (
                  <p key={p}>{p}</p>
                ))}
                {id === "cookies" && (
                  <p>
                    <CookieSettings />
                  </p>
                )}
                {link &&
                  (link.href.startsWith("/") ? (
                    <Link href={link.href}>
                      {link.label}
                      <ArrowUpRight size={15} aria-hidden />
                    </Link>
                  ) : (
                    <a href={link.href}>
                      {link.label} <ArrowUpRight size={15} aria-hidden />
                    </a>
                  ))}
              </section>
            ))}
            <section id="contact" tabIndex={-1}>
              <h2>
                <span aria-hidden="true">
                  {String(items.length).padStart(2, "0")}
                </span>
                {contact}
              </h2>
              <p>
                <strong>
                  {br
                    ? "Operador do Manifold e controlador dos dados"
                    : "Manifold operator and data controller"}
                </strong>
                <br />
                Pedro Renato Ferreira Cabral de Mello
                <br />
                CNPJ 46.682.573/0001-43 · Rio de Janeiro, RJ,{" "}
                {br ? "Brasil" : "Brazil"}
              </p>
              <p>
                {br
                  ? "Escreva para a equipe e diga o que você precisa. Se o pedido envolver uma conta, use o e-mail cadastrado, se possível. Nunca envie senha, código de acesso ou dados de cartão."
                  : "Tell our team what you need. For account requests, use the email on your account if possible. Never send passwords, login codes or card details."}
              </p>
              <a href={"mailto:" + email}>
                {email} <ArrowUpRight size={16} aria-hidden />
              </a>
            </section>
          </article>
        </div>
      </main>
      <footer className={styles.wrap}>
        <CookieSettings />
        <Link href={privacy ? "/terms" : "/privacy"}>
          {t(privacy ? "Terms of Service" : "Privacy Policy")}
        </Link>
        <a href="#top">
          {br ? "Voltar ao topo" : "Back to top"}{" "}
          <ArrowUp size={15} aria-hidden />
        </a>
      </footer>
    </div>
  );
}
