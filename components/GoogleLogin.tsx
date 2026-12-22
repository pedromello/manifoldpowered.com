import { Loader2 } from "lucide-react";
import Link from "next/link";
import { useI18n } from "lib/i18n";

export const neonUrl = process.env.NEXT_PUBLIC_NEON_AUTH_URL;
export async function googleClient() {
  const { createAuthClient } = await import("@neon/auth");
  return createAuthClient(neonUrl!);
}

export default function GoogleLogin({
  busy,
  disabled,
  onClick,
  showEmail = true,
}: {
  busy: boolean;
  disabled: boolean;
  onClick: () => void;
  showEmail?: boolean;
}) {
  const { t } = useI18n();
  return (
    <>
      <button
        className="google-login flex h-12 w-full items-center justify-center gap-3 rounded-xl bg-white text-sm font-semibold text-[#201c29] disabled:opacity-65"
        type="button"
        onClick={onClick}
        disabled={disabled}
        aria-busy={busy}
      >
        {busy ? (
          <Loader2 className="animate-spin" size={20} />
        ) : (
          <svg aria-hidden="true" width="20" height="20" viewBox="0 0 24 24">
            <path
              fill="#4285F4"
              d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.75h3.57c2.09-1.92 3.28-4.74 3.28-8.07z"
            />
            <path
              fill="#34A853"
              d="M12 23c2.97 0 5.46-.98 7.28-2.68l-3.57-2.75c-.99.66-2.25 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84A11 11 0 0 0 12 23z"
            />
            <path
              fill="#FBBC05"
              d="M5.84 14.1a6.6 6.6 0 0 1 0-4.2V7.06H2.18a11 11 0 0 0 0 9.88z"
            />
            <path
              fill="#EA4335"
              d="M12 5.37c1.62 0 3.06.56 4.2 1.64l3.15-3.15A10.55 10.55 0 0 0 12 1a11 11 0 0 0-9.82 6.06L5.84 9.9C6.71 7.3 9.14 5.37 12 5.37z"
            />
          </svg>
        )}
        {busy ? t("Connecting to Google…") : t("Continue with Google")}
      </button>
      <p className="-mt-2 text-center text-xs leading-5 text-white/65">
        <Link
          href="/privacy#google"
          target="_blank"
          rel="noopener noreferrer"
          className="underline decoration-white/40 underline-offset-4 hover:text-white"
        >
          {t("How we use your Google account data")}
        </Link>
      </p>
      {showEmail && (
        <div className="flex items-center gap-4 text-xs text-white/55">
          <span className="h-px flex-1 bg-white/15" />
          {t("or use your email")}
          <span className="h-px flex-1 bg-white/15" />
        </div>
      )}
    </>
  );
}
