import Link from "next/link";
import { useEffect, useRef } from "react";
import type { ItchReceipt } from "contracts/itch-submissions";
import { useI18n } from "lib/i18n";

export function ItchReceiptPanel({
  receipt,
  created,
  statusLabel,
}: {
  receipt: ItchReceipt;
  created?: boolean;
  statusLabel: string;
}) {
  const { t } = useI18n();
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    heading.current?.focus();
  }, [receipt.id]);
  const { title, project_url, status, game_slug, kind } = receipt;
  function message() {
    if (kind === "enrichment") {
      if (status === "PENDING" && created !== false)
        return t(
          "Update submitted for review. The current game stays public until approval.",
        );
      if (status === "PENDING")
        return t(
          "An update for this catalog entry is already awaiting moderation.",
        );
      return status === "APPROVED"
        ? t("Moderation approved the update to this catalog entry.")
        : t("Moderation declined the proposed catalog changes.");
    }
    if (status === "APPROVED")
      return game_slug
        ? t("This game is in the catalog.")
        : t(
            "This project was approved. The catalog entry is currently unavailable.",
          );
    if (status === "REJECTED") return t("Moderation declined this submission.");
    if (created === true)
      return t(
        "Game imported successfully. It is not public yet. Once moderation approves it, it will appear in the catalog.",
      );
    if (created === false)
      return t(
        "This game has already been imported and is awaiting moderation review.",
      );
    return t("Your submission is private and awaiting moderation.");
  }
  return (
    <section
      aria-labelledby="itch-receipt"
      className="mt-5 space-y-3 rounded-xl border border-violet-300/30 bg-violet-500/10 p-4"
    >
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2
          ref={heading}
          tabIndex={-1}
          id="itch-receipt"
          className="text-xl font-bold"
        >
          {t("Private receipt")}
        </h2>
        <span className="rounded-md border border-white/20 px-2 py-0.5 text-sm text-white/80">
          {statusLabel}
        </span>
      </div>
      <div>
        <p className="break-words font-bold">{title}</p>
        <p className="break-all text-sm text-white/70">{project_url}</p>
      </div>
      <div role="status">
        <p>{message()}</p>
      </div>
      {(status === "APPROVED" || kind === "enrichment") && game_slug && (
        <Link
          href={`/item/${encodeURIComponent(game_slug)}`}
          className="inline-block font-bold text-violet-200 underline"
        >
          {t("View catalog entry")}
        </Link>
      )}
    </section>
  );
}
