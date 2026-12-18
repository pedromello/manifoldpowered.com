import { useEffect, useRef, useState, type FormEvent } from "react";
import { useRouter } from "next/router";
import { useI18n } from "lib/i18n";
import {
  detectImport,
  importHint,
  itchEndpoint,
  type ImportSource,
} from "lib/game_import";
import { getExternalStore } from "lib/external_stores";
import { parseItchProjectUrl } from "lib/itch";
import {
  requestExternalImport,
  externalImportErrorMessage,
} from "lib/external_import_client";
import {
  itchPreviewResultSchema,
  itchReceiptSchema,
  type ItchPreviewResult,
  type ItchReceipt,
} from "contracts/itch-submissions";

export type Confirmation = { receipt: ItchReceipt; created: boolean };
type Phase = "idle" | "request" | "waiting" | "preview" | "confirm";

export function useExternalGameImport(
  sources: ImportSource[],
  onConfirmed: (value: Confirmation) => Promise<void>,
) {
  const router = useRouter();
  const { query } = router;
  const { t, translateError, locale } = useI18n();
  const updating = query.refresh !== undefined;
  const [input, setInput] = useState(() =>
    updating && typeof query.url === "string"
      ? (parseItchProjectUrl(query.url) ?? "")
      : "",
  );
  const [preview, setPreview] = useState<ItchPreviewResult | null>(null);
  const [edition, setEdition] = useState<"demo" | "full" | "">("");
  const [phase, setPhase] = useState<Phase>("idle");
  const [error, setError] = useState<string | null>(null);
  const current = useRef<AbortController | null>(null);
  useEffect(() => () => current.current?.abort(), []);
  const detected = detectImport(input);
  const allowed = detected && sources.includes(detected.source);
  const reference = allowed ? detected : null;

  function change(value: string) {
    if (current.current) return;
    setInput(value);
    setError(null);
    setPreview(null);
    setEdition("");
  }

  function invalidMessage() {
    const source = detected?.source ?? importHint(input);
    if (source && !sources.includes(source))
      return t("Your account cannot import from this store.");
    if (source === "itch" || updating)
      return t(
        "Enter a public itch.io project URL, such as https://creator.itch.io/game.",
      );
    if (source) return t(getExternalStore(source).messages.invalidReference);
    return t("Paste a game link from one of the supported stores.");
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (current.current) return;
    if (!reference || (updating && reference.source !== "itch")) {
      setError(invalidMessage());
      return;
    }
    const { source, value } = reference;
    const controller = new AbortController();
    current.current = controller;
    const { signal } = controller;
    setError(null);
    setPhase(source === "itch" ? "preview" : "request");
    try {
      if (source === "itch") {
        const response = await fetch(itchEndpoint + "/preview", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ project_url: value }),
          signal,
        });
        const body = await response.json();
        if (signal.aborted) return;
        if (!response.ok) {
          setError(
            translateError(
              body?.message,
              "Could not load this itch.io project.",
            ),
          );
          return;
        }
        const snapshot = itchPreviewResultSchema.parse(body);
        setInput(value);
        setEdition(
          updating && (query.edition === "demo" || query.edition === "full")
            ? query.edition
            : (snapshot.metadata.edition ?? ""),
        );
        setPreview(snapshot);
        return;
      }
      const game = await requestExternalImport(
        source,
        value,
        locale,
        ({ state }) => {
          if (state === "in_progress" && !signal.aborted) setPhase("waiting");
        },
        signal,
      );
      if (!signal.aborted) await router.push(`/item/${game.slug}`);
    } catch (cause) {
      if (!signal.aborted)
        setError(
          source === "itch"
            ? t("Could not load this itch.io project.")
            : translateError(
                externalImportErrorMessage(cause, source),
                getExternalStore(source).messages.failure,
              ),
        );
    } finally {
      current.current = null;
      if (!signal.aborted) setPhase("idle");
    }
  }

  async function confirm() {
    if (
      current.current ||
      reference?.source !== "itch" ||
      !preview ||
      !edition ||
      preview.metadata.classification === "other"
    )
      return;
    const controller = new AbortController();
    current.current = controller;
    const { signal } = controller;
    setPhase("confirm");
    setError(null);
    try {
      const response = await fetch(itchEndpoint, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          preview_id: preview.preview_id,
          edition,
          refresh_game_id: query.refresh,
        }),
        signal,
      });
      const body = await response.json();
      if (signal.aborted) return;
      if (!response.ok) {
        setError(
          translateError(
            body?.message,
            "Could not submit this project for review.",
          ),
        );
        return;
      }
      await onConfirmed({
        receipt: itchReceiptSchema.parse(body),
        created: response.status === 201,
      });
    } catch {
      if (!signal.aborted)
        setError(t("Could not submit this project for review."));
    } finally {
      current.current = null;
      if (!signal.aborted) setPhase("idle");
    }
  }
  return {
    input,
    change,
    reference,
    submit,
    phase,
    busy: phase !== "idle",
    error,
    updating,
    preview,
    edition,
    setEdition,
    confirm,
  };
}
