import { useId, useState } from "react";
import { ChevronDown, Download } from "lucide-react";
import useSWR from "swr";
import { fetchJson } from "lib/api-client";
import { useI18n } from "lib/i18n";
import account from "components/account/Account.module.css";
import css from "./Library.module.css";

export type GameFile = {
  id: string;
  game_id: string;
  display_name: string;
  version: string;
  platform: string;
  size_bytes: string | number;
  created_at: string;
  updated_at: string;
};

function formatBytes(size: GameFile["size_bytes"], locale: string) {
  const bytes = Number(size);
  if (!Number.isFinite(bytes) || bytes < 0) return "";
  const units = ["B", "KB", "MB", "GB", "TB", "PB"];
  const unit =
    bytes < 1
      ? 0
      : Math.min(units.length - 1, Math.floor(Math.log2(bytes) / 10));
  return (
    (bytes / 1024 ** unit).toLocaleString(locale, {
      maximumFractionDigits: 2,
    }) +
    " " +
    units[unit]
  );
}

export function DownloadSection({
  slug,
  title,
}: {
  slug: string;
  title: string;
}) {
  const { locale, t } = useI18n();
  const id = useId();
  const [expanded, setExpanded] = useState(false);
  const [pending, setPending] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);
  const {
    data: files,
    error,
    isLoading,
    mutate,
  } = useSWR<GameFile[]>(
    "/api/v1/games/" + encodeURIComponent(slug) + "/files",
    fetchJson,
    { shouldRetryOnError: false },
  );

  async function download(file: GameFile) {
    if (pending) return;
    setPending(file.id);
    setFailed(false);
    try {
      const result = await fetchJson<{ download_url: string }>(
        "/api/v1/library/download/" + encodeURIComponent(file.id),
      );
      if (!result.download_url) throw new Error("Missing download URL");
      const url = new URL(result.download_url, window.location.origin);
      if (url.protocol !== "https:" && url.origin !== window.location.origin)
        throw new Error("Invalid download URL");
      const anchor = document.createElement("a");
      anchor.href = url.href;
      anchor.target = "_blank";
      anchor.rel = "noopener noreferrer";
      anchor.download = "";
      document.body.appendChild(anchor);
      anchor.click();
      anchor.remove();
    } catch {
      setFailed(true);
    } finally {
      setPending(null);
    }
  }
  function downloadButton(file: GameFile) {
    return (
      <button
        className={css.download}
        type="button"
        disabled={!!pending}
        aria-busy={pending === file.id}
        aria-label={t("Download {game} for {platform}", {
          game: title,
          platform: file.platform,
        })}
        onClick={() => void download(file)}
      >
        <Download size={16} aria-hidden="true" />
        {pending === file.id ? t("Preparing...") : t("Download")}
      </button>
    );
  }
  const showFiles = files && files.length > 1 && expanded;
  return (
    <>
      <div className={css.action}>
        {isLoading ? (
          <span>{t("Checking for files...")}</span>
        ) : error || !files ? (
          <div className={css.problem}>
            <span>{t("Files unavailable")}</span>
            <button type="button" onClick={() => void mutate()}>
              {t("Try again")}
            </button>
          </div>
        ) : !files.length ? (
          <span>{t("No files yet")}</span>
        ) : files.length === 1 ? (
          downloadButton(files[0])
        ) : (
          <button
            className={account.secondary}
            type="button"
            aria-expanded={expanded}
            aria-controls={expanded ? id : undefined}
            aria-label={t(
              expanded ? "Hide files for {game}" : "View files for {game}",
              { game: title },
            )}
            onClick={() => setExpanded(!expanded)}
          >
            {expanded ? t("Hide files") : t("View files")}
            <ChevronDown size={16} aria-hidden="true" />
          </button>
        )}
      </div>
      {showFiles && !error && (
        <ul
          className={css.files}
          id={id}
          aria-label={t("Files for {game}", { game: title })}
        >
          {files.map((file) => (
            <li key={file.id}>
              <div>
                <strong>{file.platform}</strong>
                <p>
                  {[
                    file.display_name,
                    file.version && "v" + file.version,
                    formatBytes(file.size_bytes, locale),
                  ]
                    .filter(Boolean)
                    .join(" · ")}
                </p>
              </div>
              {downloadButton(file)}
            </li>
          ))}
        </ul>
      )}
      {failed && (
        <p role="alert" className={css.failure}>
          {t("There was an error initiating the download.")}
        </p>
      )}
    </>
  );
}
