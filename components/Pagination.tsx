import { useI18n } from "lib/i18n";

export interface PaginationApi {
  page: number;
  limit: number;
  total: number;
  pages: number;
}

type PageInfo =
  | { pagination?: PaginationApi; page?: never; nextPage?: never }
  | { pagination?: never; page: number; nextPage?: number };

export function Pagination({
  pagination,
  page,
  nextPage,
  onPageChange,
}: PageInfo & {
  onPageChange: (updater: (page: number) => number) => void;
}) {
  const { t } = useI18n();
  const current = pagination?.page ?? page ?? 1;
  const next = pagination
    ? current < pagination.pages
      ? current + 1
      : undefined
    : nextPage;
  if (pagination ? pagination.pages <= 1 : current === 1 && !next) return null;

  return (
    <div className="flex items-center justify-center gap-3">
      <button
        type="button"
        disabled={current <= 1}
        onClick={() => onPageChange((page) => Math.max(1, page - 1))}
        className="px-3 py-1.5 rounded-lg bg-white/5 border border-white/10 text-sm font-bold text-white/70 disabled:opacity-30"
      >
        {t("Previous")}
      </button>
      <span className="text-sm font-bold text-white/50">
        {pagination
          ? t("Page {current} of {total}", { current, total: pagination.pages })
          : t("Page {page}", { page: current })}
      </span>
      <button
        type="button"
        disabled={!next}
        onClick={() => next && onPageChange(() => next)}
        className="px-3 py-1.5 rounded-lg bg-white/5 border border-white/10 text-sm font-bold text-white/70 disabled:opacity-30"
      >
        {t("Next")}
      </button>
    </div>
  );
}
