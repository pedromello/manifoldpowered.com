import { useRef, useState } from "react";
import {
  ArrowRight,
  ArrowUpRight,
  Check,
  ChevronDown,
  Clipboard,
  Link2,
  Loader2,
  X,
} from "lucide-react";
import {
  IconBrandSteamFilled,
  IconDeviceNintendo,
  IconBrandItch,
} from "@tabler/icons-react";
import { useI18n } from "lib/i18n";
import { importNames, type ImportSource } from "lib/game_import";
import type { useExternalGameImport } from "hooks/useExternalGameImport";
import account from "components/account/Account.module.css";
import css from "./GameImport.module.css";

function StoreIcon({ source }: { source: ImportSource }) {
  switch (source) {
    case "steam":
      return <IconBrandSteamFilled />;
    case "nintendo":
      return <IconDeviceNintendo />;
    case "itch":
      return <IconBrandItch />;
    case "playstation":
      return (
        <svg viewBox="0 0 24 24" fill="currentColor">
          <path d="M9 2.2v17.7l3.9 1.25V6.35c0-.73.32-1.25.85-1.07.7.22.82.94.82 1.63v6c3 1.42 5.36.02 5.36-3.53 0-3.58-1.35-5.2-5.41-6.47L9 1.27v.93Zm-1.1 10-5.3 1.87c-2.5.91-3.19 2.18-1.12 3.07 1.82.79 4.04 1.02 6.42.72v-1.95l-1.76.59c-1.05.36-2.47-.05-1.12-.56L7.9 14.9v-2.7Zm6.08 3.2c2.75-.94 5.44-1.08 8.15-.18 2.43.83 2.56 2.11.1 3.1l-8.25 3.01v-2.65l5.65-1.99c1.05-.39.25-.86-.91-.8-1.02.04-2.51.52-4.74 1.31v-1.8Z" />
        </svg>
      );
  }
}

export function ExternalImportReferenceForm({
  sources,
  form,
}: {
  sources: ImportSource[];
  form: ReturnType<typeof useExternalGameImport>;
}) {
  const { t } = useI18n();
  const {
    input,
    change: onChange,
    reference,
    busy,
    phase,
    error,
    submit,
  } = form;
  const source = reference?.source;
  const help: Record<ImportSource, string> = {
    steam: t("Use a Steam game link or its numeric App ID."),
    nintendo: t("Use a Brazilian or US Nintendo eShop product link."),
    playstation: t(
      "Use the specific edition’s product link from the Brazilian or US PlayStation Store.",
    ),
    itch: t(
      "Use a public itch.io project link. Choose the edition after previewing it.",
    ),
  };
  const field = useRef<HTMLInputElement>(null);
  const [pasteFailed, setPasteFailed] = useState(false);

  function change(value: string) {
    setPasteFailed(false);
    onChange(value);
  }

  async function paste() {
    const target = field.current;
    if (!target) return;
    try {
      const value = (await navigator.clipboard.readText()).trim();
      if (!target.isConnected || target.value || target.readOnly) return;
      if (value) {
        change(value);
        return;
      }
    } catch {
      // Browsers can disallow the clipboard API while still allowing manual paste.
    }
    if (target.isConnected && !target.value && !target.readOnly) {
      target.focus();
      setPasteFailed(true);
    }
  }

  const pending =
    phase === "waiting"
      ? t("Updating the catalog…")
      : phase === "preview"
        ? t("Loading preview...")
        : t("Checking game…");
  return (
    <form
      onSubmit={submit}
      className={`${account.panel} ${css.form}`}
      aria-busy={busy}
    >
      <label htmlFor="game-reference">{t("Game link")}</label>
      <div className={css.field} data-invalid={!!error && !reference}>
        <span
          key={source ?? "link"}
          className={css.fieldIcon}
          data-source={source}
          aria-hidden="true"
        >
          {source ? <StoreIcon source={source} /> : <Link2 size={19} />}
        </span>
        <input
          id="game-reference"
          ref={field}
          type="text"
          autoComplete="off"
          autoCapitalize="none"
          spellCheck={false}
          required
          value={input}
          readOnly={busy}
          onChange={(event) => change(event.target.value)}
          placeholder={t("Paste the game link")}
          aria-invalid={!!error && !reference}
          aria-describedby="game-feedback"
        />
        {input ? (
          <button
            type="button"
            disabled={busy}
            className={css.clear}
            aria-label={t("Clear field")}
            onClick={() => {
              change("");
              field.current?.focus();
            }}
          >
            <X size={18} aria-hidden="true" />
          </button>
        ) : (
          <button type="button" className={css.paste} onClick={paste}>
            <Clipboard size={16} aria-hidden="true" />
            {t("Paste")}
          </button>
        )}
      </div>

      <div id="game-feedback" className={css.feedback} aria-live="polite">
        {error ? (
          <p className={css.error} role="alert">
            {error}
          </p>
        ) : pasteFailed ? (
          <p>{t("Paste directly into the field.")}</p>
        ) : (
          reference && (
            <div className={css.recognized} key={reference.source}>
              <span>
                <Check size={16} aria-hidden="true" />
                {reference.source === "steam"
                  ? `Steam · App ID ${reference.value}`
                  : importNames[reference.source]}
              </span>
              <a href={reference.url} target="_blank" rel="noopener noreferrer">
                {t("View in store")}
                <ArrowUpRight size={15} aria-hidden="true" />
              </a>
            </div>
          )
        )}
      </div>

      <div className={css.stores}>
        <p id="supported-stores">{t("Supported stores")}</p>
        <ul aria-labelledby="supported-stores">
          {sources.map((key) => (
            <li key={key} data-source={key} data-active={key === source}>
              <span aria-hidden="true">
                <StoreIcon source={key} />
              </span>
              {importNames[key]}
            </li>
          ))}
        </ul>
      </div>
      <div className={css.actions}>
        <details className={`${account.help} ${css.help}`}>
          <summary>
            {t("Which links can I use?")}
            <ChevronDown size={16} aria-hidden="true" />
          </summary>
          <div>
            {sources.map((key) => (
              <p key={key}>{help[key]}</p>
            ))}
          </div>
        </details>
        <button
          type="submit"
          className={css.submit}
          disabled={busy || !input.trim()}
        >
          {busy && (
            <Loader2
              size={18}
              aria-hidden="true"
              className="motion-safe:animate-spin"
            />
          )}
          <span role="status">
            {busy
              ? pending
              : source === "itch"
                ? t("Preview project")
                : t("Add to catalog")}
          </span>
          {!busy && <ArrowRight size={18} aria-hidden="true" />}
        </button>
      </div>
    </form>
  );
}
