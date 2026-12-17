import Link from "next/link";
import { useI18n } from "lib/i18n";
import { CookieSettings } from "./CookieNotice";

export function LegalLinks({ newTab = false }: { newTab?: boolean }) {
  const { t } = useI18n();
  const props = newTab ? { target: "_blank", rel: "noopener noreferrer" } : {};
  return (
    <>
      <Link
        href="/terms"
        {...props}
        className="text-white/70 hover:text-white hover:underline underline-offset-4"
      >
        {t("Terms of Service")}
      </Link>
      <Link
        href="/privacy"
        {...props}
        className="text-white/70 hover:text-white hover:underline underline-offset-4"
      >
        {t("Privacy Policy")}
      </Link>
      <CookieSettings />
    </>
  );
}

export function AuthLegalLinks() {
  return (
    <div className="mt-5 flex flex-wrap justify-center gap-x-5 gap-y-2 text-xs leading-5">
      <LegalLinks newTab />
    </div>
  );
}
