import Head from "next/head";
import { Link2, Loader2, Plus, Trash2 } from "lucide-react";
import { useRef, useState, type FormEvent, type ReactElement } from "react";
import useSWR from "swr";
import {
  BackofficeLayout,
  useBackofficeAccess,
} from "components/backoffice/BackofficeLayout";
import {
  selectionLinkDomainInputSchema,
  type SelectionLinkDomainsResponse,
} from "contracts/selection-link-domains";
import { fetchJson } from "lib/api-client";
import { useI18n } from "lib/i18n";
import { selectionRequest } from "lib/selection-client";

const endpoint = "/api/v1/backoffice/selection-link-domains";
const button =
  "inline-flex min-h-10 shrink-0 items-center justify-center gap-2 rounded-lg px-3 text-sm font-semibold transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-violet-300 disabled:opacity-40";

type DomainMutation = { method: "POST" | "DELETE"; hostname: string };
type Feedback =
  | { message: "Domain added." | "Domain removed." }
  | { error: string | null; fallback: string };

export default function BackofficeSelectionLinkDomains() {
  const { t, translateError } = useI18n();
  const { user } = useBackofficeAccess();
  const canRead = user?.features.includes("read:home:any");
  const canWrite = user?.features.includes("update:home:any");
  const { data, error, isLoading, isValidating, mutate } =
    useSWR<SelectionLinkDomainsResponse>(canRead ? endpoint : null, fetchJson, {
      shouldRetryOnError: false,
    });
  const [hostname, setHostname] = useState("");
  const [invalidHostname, setInvalidHostname] = useState(false);
  const [pending, setPending] = useState<DomainMutation | null>(null);
  const [feedback, setFeedback] = useState<Feedback | null>(null);
  const writeInProgress = useRef(false);

  async function changeDomain(
    method: DomainMutation["method"],
    target: string,
  ) {
    if (!canWrite || !data || writeInProgress.current) return;
    writeInProgress.current = true;
    setPending({ method, hostname: target });
    setFeedback(null);
    try {
      await mutate(
        () =>
          selectionRequest<SelectionLinkDomainsResponse>(endpoint, {
            method,
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ hostname: target }),
          }),
        { revalidate: false },
      );
      if (method === "POST") setHostname("");
      setInvalidHostname(false);
      setFeedback({
        message: method === "POST" ? "Domain added." : "Domain removed.",
      });
    } catch (cause) {
      setFeedback({
        error: cause instanceof Error ? cause.message : null,
        fallback:
          method === "POST"
            ? "Could not add the domain."
            : "Could not remove the domain.",
      });
      await mutate().catch(() => {});
    } finally {
      writeInProgress.current = false;
      setPending(null);
    }
  }

  function addDomain(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const result = selectionLinkDomainInputSchema.safeParse({ hostname });
    setInvalidHostname(!result.success);
    if (result.success) void changeDomain("POST", result.data.hostname);
  }

  const adding = pending?.method === "POST";
  const feedbackFailed = feedback && "error" in feedback;

  return (
    <div className="max-w-3xl">
      <Head>
        <title>{t("Selection link domains | Manifold Admin")}</title>
      </Head>
      <h1 className="text-2xl font-bold tracking-tight sm:text-3xl">
        {t("Selection link domains")}
      </h1>
      <p className="mt-2 text-sm leading-relaxed text-white/60">
        {t("Manage which websites can be linked from selection descriptions.")}{" "}
        {t("Changes also apply to published selections.")}
      </p>

      {canRead ? (
        <>
          {canWrite && (
            <form
              onSubmit={addDomain}
              className="mt-6 rounded-xl border border-white/10 bg-white/[0.03] p-4 sm:p-5"
            >
              <label
                htmlFor="selection-link-hostname"
                className="block text-sm font-semibold"
              >
                {t("Hostname")}
              </label>
              <div className="mt-2 flex flex-col gap-2 sm:flex-row">
                <input
                  id="selection-link-hostname"
                  type="text"
                  inputMode="url"
                  autoComplete="off"
                  spellCheck={false}
                  required
                  placeholder="coelhoawards.com"
                  value={hostname}
                  disabled={!data || !!pending}
                  aria-invalid={invalidHostname || undefined}
                  aria-describedby={
                    invalidHostname
                      ? "selection-link-hostname-hint selection-link-hostname-error"
                      : "selection-link-hostname-hint"
                  }
                  onChange={(event) => {
                    setHostname(event.target.value);
                    setInvalidHostname(false);
                    setFeedback(null);
                  }}
                  className="min-h-10 min-w-0 flex-1 rounded-lg border border-white/15 bg-[#100c17] px-3 text-sm placeholder:text-white/35 focus-visible:outline focus-visible:outline-2 focus-visible:outline-violet-300 disabled:opacity-40"
                />
                <button
                  type="submit"
                  className={
                    button + " bg-violet-300 text-[#1a0e36] hover:bg-violet-200"
                  }
                  disabled={!data || !!pending || !hostname.trim()}
                >
                  {adding ? (
                    <Loader2 size={16} className="animate-spin" aria-hidden />
                  ) : (
                    <Plus size={16} aria-hidden />
                  )}
                  {t(adding ? "Adding domain…" : "Add domain")}
                </button>
              </div>
              <p
                id="selection-link-hostname-hint"
                className="mt-2 text-sm text-white/55"
              >
                {t("Enter only the hostname. Add each subdomain separately.")}
              </p>
              {invalidHostname && (
                <p
                  id="selection-link-hostname-error"
                  role="alert"
                  className="mt-2 text-sm text-rose-300"
                >
                  {t("Enter a hostname such as coelhoawards.com.")}
                </p>
              )}
            </form>
          )}

          {feedback && (
            <p
              role={feedbackFailed ? "alert" : "status"}
              className={
                feedbackFailed
                  ? "mt-4 text-sm text-rose-300"
                  : "mt-4 text-sm text-emerald-300"
              }
            >
              {"error" in feedback
                ? translateError(feedback.error, feedback.fallback)
                : t(feedback.message)}
            </p>
          )}

          <section aria-labelledby="allowed-hostnames" className="mt-7">
            <h2 id="allowed-hostnames" className="text-lg font-semibold">
              {t("Allowed hostnames")}
            </h2>
            {isLoading && (
              <p role="status" className="mt-3 text-sm text-white/60">
                {t("Loading…")}
              </p>
            )}
            {error && (
              <div className="mt-3 flex flex-wrap items-center gap-3">
                <p role="alert" className="text-sm text-rose-300">
                  {t("Could not load the allowed domains.")}
                </p>
                <button
                  type="button"
                  className={
                    button + " border border-white/15 hover:bg-white/10"
                  }
                  disabled={isValidating || !!pending}
                  onClick={() => void mutate().catch(() => {})}
                >
                  {t(isValidating ? "Loading…" : "Try again")}
                </button>
              </div>
            )}
            {data?.domains.length === 0 && (
              <p className="mt-3 text-sm text-white/60">
                {t("No domains are allowed yet.")}
              </p>
            )}
            {!!data?.domains.length && (
              <ul className="mt-3 divide-y divide-white/10 rounded-xl border border-white/10">
                {data.domains.map((domain) => {
                  const removing =
                    pending?.method === "DELETE" && pending.hostname === domain;
                  return (
                    <li
                      key={domain}
                      className="flex items-center justify-between gap-3 px-4 py-2.5"
                    >
                      <span className="flex min-w-0 items-center gap-2 text-sm">
                        <Link2
                          size={16}
                          className="shrink-0 text-white/45"
                          aria-hidden
                        />
                        <span className="break-all">{domain}</span>
                      </span>
                      {canWrite && (
                        <button
                          type="button"
                          aria-label={t(
                            removing
                              ? "Removing {hostname}…"
                              : "Remove {hostname}",
                            {
                              hostname: domain,
                            },
                          )}
                          className={
                            button + " text-rose-300 hover:bg-rose-500/10"
                          }
                          disabled={!!pending}
                          onClick={() => void changeDomain("DELETE", domain)}
                        >
                          {removing ? (
                            <Loader2
                              size={16}
                              className="animate-spin"
                              aria-hidden
                            />
                          ) : (
                            <Trash2 size={16} aria-hidden />
                          )}
                          {t(removing ? "Removing…" : "Remove")}
                        </button>
                      )}
                    </li>
                  );
                })}
              </ul>
            )}
          </section>
        </>
      ) : (
        <p role="alert" className="mt-6 text-sm text-rose-300">
          {t("You do not have permission to view selection link domains.")}
        </p>
      )}
    </div>
  );
}

BackofficeSelectionLinkDomains.getLayout = (page: ReactElement) => (
  <BackofficeLayout>{page}</BackofficeLayout>
);
