import { useEffect, useRef, type ReactNode } from "react";
import { X } from "lucide-react";
import { useI18n } from "lib/i18n";

export function GameDecisionDialog({
  title,
  children,
  busy = false,
  onClose,
}: {
  title: string;
  children: ReactNode;
  busy?: boolean;
  onClose: () => void;
}) {
  const { t } = useI18n();
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const dialog = ref.current;
    dialog?.showModal();
    return () => dialog?.close();
  }, []);
  return (
    <dialog
      ref={ref}
      aria-labelledby="game-decision-title"
      onCancel={(event) => {
        event.preventDefault();
        if (!busy) onClose();
      }}
      className="fixed inset-0 m-auto max-h-[90dvh] w-[min(36rem,95vw)] overflow-y-auto rounded-xl border border-white/10 bg-[#14101c] p-6 text-white shadow-2xl backdrop:bg-black/65"
    >
      <div className="mb-4 flex items-start justify-between gap-4">
        <h2 id="game-decision-title" className="break-words text-xl font-black">
          {title}
        </h2>
        <button
          type="button"
          onClick={onClose}
          disabled={busy}
          aria-label={t("Close")}
          className="rounded-lg p-1 text-white/70 hover:bg-white/10"
        >
          <X size={20} />
        </button>
      </div>
      {children}
    </dialog>
  );
}
