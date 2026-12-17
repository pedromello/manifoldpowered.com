import type { FormEvent } from "react";

interface Props {
  label: string;
  type: "url" | "text";
  placeholder: string;
  hint?: string;
  value: string;
  onChange: (value: string) => void;
  onSubmit: (event: FormEvent<HTMLFormElement>) => void;
  busy: boolean;
  submitLabel: string;
  error: string | null;
}

export function ExternalImportReferenceForm({
  label,
  type,
  placeholder,
  hint,
  value,
  onChange,
  onSubmit,
  busy,
  submitLabel,
  error,
}: Props) {
  return (
    <form
      onSubmit={onSubmit}
      className="flex min-w-0 flex-col gap-4 [overflow-wrap:anywhere]"
      aria-busy={busy}
    >
      <label className="font-bold">
        {label}
        <input
          type={type}
          aria-invalid={!!error}
          aria-describedby={error ? "import-error" : undefined}
          required
          value={value}
          onChange={(event) => onChange(event.target.value)}
          placeholder={placeholder}
          className="mt-2 w-full rounded-xl border border-white/35 bg-black/20 p-3 text-base placeholder:text-white/65 focus:outline-2 focus:outline-violet-300"
        />
      </label>
      {hint && <p className="text-sm text-white/70">{hint}</p>}
      {error && (
        <p id="import-error" role="alert" className="text-rose-300">
          {error}
        </p>
      )}
      <button
        type="submit"
        disabled={busy || !value.trim()}
        className="rounded-xl bg-linear-to-r from-violet-600 to-fuchsia-600 p-3 font-bold disabled:opacity-60"
      >
        {submitLabel}
      </button>
    </form>
  );
}
