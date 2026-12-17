import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/router";
import { ExternalImportReferenceForm } from "./ExternalImportReferenceForm";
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
        <ExternalImportReferenceForm
          label={t(store.messages.inputLabel)}
          type={store.input.type}
          placeholder={
            provider === "steam" ? "400" : t("Paste the product link")
          }
          hint={
            store.messages.hint
              ? t(store.messages.hint)
              : t("Example: {reference}", {
                  reference: store.input.placeholder,
                })
          }
          value={input}
          onChange={(value) => {
            setInput(value);
            setError(null);
          }}
          onSubmit={submit}
          busy={busy}
          submitLabel={t(busy ? "Update in progress" : "Add to catalog")}
          error={error}
        />
      )}
    </ExternalImportLayout>
  );
}
