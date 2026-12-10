import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/router";
import { ExternalImportLayout } from "./ExternalImportLayout";
import { useI18n } from "lib/i18n";
import {
  requestExternalImport,
  externalImportErrorMessage,
} from "lib/external_import_client";
import {
  getExternalStore,
  type ExternalStoreProvider,
} from "lib/external_stores";

export function ExternalGameImportPage({
  provider,
}: {
  provider: ExternalStoreProvider;
}) {
  const store = getExternalStore(provider);
  const router = useRouter();
  const { t, translateError, locale } = useI18n();
  const [input, setInput] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const controller = useRef<AbortController | null>(null);
  useEffect(() => () => controller.current?.abort(), []);

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    if (busy) return;
    setError(null);
    const value = store.normalizeReference(input);
    if (!value) {
      setError(t(store.messages.invalidReference));
      return;
    }
    setBusy(true);
    controller.current = new AbortController();
    try {
      const body = await requestExternalImport(
        provider,
        value,
        locale,
        () => {},
        controller.current.signal,
      );
      await router.push(`/item/${body.slug}`);
    } catch (error) {
      setError(
        translateError(
          externalImportErrorMessage(error, provider),
          store.messages.failure,
        ),
      );
    } finally {
      setBusy(false);
    }
  }

  return (
    <ExternalImportLayout
      permission={store.permission}
      title={t(store.messages.title)}
      heading={t(store.messages.heading)}
      description={t(store.messages.description)}
    >
      {() => (
        <form onSubmit={submit} className="flex flex-col gap-4">
          <label className="font-bold">
            {t(store.messages.inputLabel)}
            <input
              type={store.input.type}
              required
              value={input}
              onChange={(event) => setInput(event.target.value)}
              placeholder={store.input.placeholder}
              className="mt-2 w-full rounded-xl border border-white/20 bg-black/20 p-3 text-sm"
            />
          </label>
          {store.messages.hint && (
            <p className="text-sm text-white/50">{t(store.messages.hint)}</p>
          )}
          {error && (
            <p role="alert" className="text-rose-300">
              {error}
            </p>
          )}
          <button
            type="submit"
            disabled={busy || !input.trim()}
            className="rounded-xl bg-violet-500 p-3 font-black disabled:opacity-50"
          >
            {t(busy ? "Update in progress" : "Add to catalog")}
          </button>
        </form>
      )}
    </ExternalImportLayout>
  );
}
