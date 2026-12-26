import { useState } from "react";
import Head from "next/head";
import { BellOff } from "lucide-react";
import { useI18n } from "lib/i18n";

export default function Unsubscribe() {
  const { t } = useI18n();
  const [status, setStatus] = useState<"ready" | "pending" | "done" | "error">(
    "ready",
  );
  async function cancel() {
    setStatus("pending");
    try {
      const response = await fetch("/api/v1/outlet-alerts/unsubscribe", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ token: window.location.hash.slice(1) }),
      });
      if (!response.ok) throw new Error();
      window.history.replaceState(null, "", window.location.pathname);
      setStatus("done");
    } catch {
      setStatus("error");
    }
  }
  return (
    <main className="grid min-h-screen place-items-center bg-[#0d0913] px-5 text-white">
      <Head>
        <title>{`${t("Selection email")} | Manifold`}</title>
        <meta name="robots" content="noindex,nofollow" />
        <meta name="referrer" content="no-referrer" />
      </Head>
      <section className="max-w-md space-y-5 rounded-xl border border-white/10 bg-white/[0.04] p-6">
        <BellOff aria-hidden="true" className="text-violet-300" />
        <h1 className="text-2xl font-black">{t("Selection email")}</h1>
        {status === "done" ? (
          <p role="status">{t("This subscription is no longer active.")}</p>
        ) : (
          <>
            <p className="text-white/70">
              {t(
                "You will keep following this Outlet. Other subscriptions stay the same.",
              )}
            </p>
            <button
              type="button"
              onClick={cancel}
              disabled={status === "pending"}
              className="min-h-11 rounded-xl bg-violet-600 px-4 text-sm font-bold disabled:opacity-40"
            >
              {t("Unsubscribe from this Outlet")}
            </button>
            {status === "error" && (
              <p role="alert" className="text-rose-300">
                {t("Could not update alerts. Try again.")}
              </p>
            )}
          </>
        )}
      </section>
    </main>
  );
}
