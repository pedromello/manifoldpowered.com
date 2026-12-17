import { useLayoutEffect, useId, useRef, type ReactNode } from "react";
import styles from "./Account.module.css";

type ConfirmActionProps = {
  title: string;
  mark?: ReactNode;
  children: ReactNode;
  cancelLabel: string;
  confirmLabel: string;
  pending: boolean;
  error?: string;
  onCancel: () => void;
  onConfirm: () => void;
};

// Mount only while a confirmation is active. The native dialog keeps focus
// inside, dismisses on Escape, and returns focus to its opener on cancel.
export default function ConfirmAction({
  title,
  mark,
  children,
  cancelLabel,
  confirmLabel,
  pending,
  error,
  onCancel,
  onConfirm,
}: ConfirmActionProps) {
  const ref = useRef<HTMLDialogElement>(null);
  const id = useId();
  useLayoutEffect(() => {
    const dialog = ref.current!;
    dialog.showModal();
    // Close before React removes the node, while the opener is still focusable.
    return () => dialog.close();
  }, []);
  return (
    <dialog
      ref={ref}
      className={styles.dialog}
      aria-labelledby={id}
      aria-describedby={id + "-body"}
      onCancel={(event) => {
        event.preventDefault();
        if (!pending) onCancel();
      }}
    >
      <div className={styles.dialogHeading}>
        {mark}
        <h2 id={id}>{title}</h2>
      </div>
      <p id={id + "-body"}>{children}</p>
      {error && (
        <p className={styles.failure} role="alert">
          {error}
        </p>
      )}
      <div className={styles.actions}>
        <button type="button" disabled={pending} onClick={onCancel}>
          {cancelLabel}
        </button>
        <button
          type="button"
          className={styles.destructive}
          disabled={pending}
          onClick={onConfirm}
        >
          {confirmLabel}
        </button>
      </div>
    </dialog>
  );
}
