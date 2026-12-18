import Image from "next/image";
import { Check, User } from "lucide-react";
import { useId, useLayoutEffect, useRef, useState } from "react";
import { AvatarStyle } from "generated/prisma/enums";
import { useI18n } from "lib/i18n";
import css from "./ProfileAvatar.module.css";

const styles = Object.values(AvatarStyle);
const labels: Record<AvatarStyle, string> = {
  default: "Default",
  arcade: "Arcade",
  characters: "Characters",
};

const segmenter =
  typeof Intl.Segmenter === "function"
    ? new Intl.Segmenter(undefined, { granularity: "grapheme" })
    : null;

function initialOf(username: string) {
  const name = username?.trim() || "";
  const first =
    segmenter?.segment(name).containing(0)?.segment ??
    Array.from(name)[0] ??
    "";
  return first.toUpperCase();
}

function artwork(initial: string, style: AvatarStyle) {
  const letter = initial.normalize("NFD").replace(/[\u0300-\u036f]/g, "");
  if (/^[A-Z0-9]$/.test(letter)) {
    const folder = style === "arcade" ? "arcade" : "personagens";
    return `/images/account/${folder}/${letter}.webp`;
  }
  return style === "arcade"
    ? "/images/library/cartridges.webp"
    : "/images/account/pilot.webp";
}

type AvatarProps = { username: string; variant: AvatarStyle; size: number };

export function ProfileAvatar({ username, variant, size }: AvatarProps) {
  const initial = initialOf(username);
  if (variant !== "arcade" && variant !== "characters") {
    return (
      <span
        aria-hidden="true"
        className={css.initial}
        style={{ width: size, height: size, fontSize: size * 0.385 }}
      >
        {initial || <User size={size / 2} />}
      </span>
    );
  }
  return (
    <Image
      className={css.sprite}
      src={artwork(initial, variant)}
      width={size}
      height={size}
      alt=""
      unoptimized
    />
  );
}

export function AvatarEditor({
  username,
  current,
  draft,
  onChange,
  save,
  onReturn,
  titleId,
}: {
  username: string;
  current: AvatarStyle;
  draft: AvatarStyle;
  onChange: (style: AvatarStyle) => void;
  save: (style: AvatarStyle) => Promise<void>;
  onReturn: () => void;
  titleId: string;
}) {
  const { t } = useI18n();
  const [failed, setFailed] = useState(false);
  const [saving, setSaving] = useState(false);
  const choices = useRef<HTMLFieldSetElement>(null);
  const group = useId();
  useLayoutEffect(() => {
    choices.current
      ?.querySelector<HTMLInputElement>("input:checked")
      ?.focus({ preventScroll: true });
  }, []);
  return (
    <form
      className={css.editor}
      onKeyDown={(event) => {
        if (event.key === "Escape") {
          event.preventDefault();
          onReturn();
        }
      }}
      onSubmit={async (event) => {
        event.preventDefault();
        if (draft === current || saving) return;
        setSaving(true);
        setFailed(false);
        try {
          await save(draft);
          if (choices.current) onReturn();
        } catch {
          setFailed(true);
        } finally {
          setSaving(false);
        }
      }}
    >
      <h2 id={titleId}>{t("Edit avatar")}</h2>
      <div className={css.preview}>
        <ProfileAvatar
          key={draft}
          username={username}
          variant={draft}
          size={84}
        />
        <strong title={username}>{username}</strong>
      </div>
      <fieldset
        className={css.options}
        ref={choices}
        disabled={saving}
        aria-label={t("Avatar style")}
      >
        {styles.map((style) => (
          <label key={style} className={css.option}>
            <input
              type="radio"
              name={group}
              value={style}
              checked={draft === style}
              onChange={() => {
                onChange(style);
                setFailed(false);
              }}
            />
            <ProfileAvatar username={username} variant={style} size={44} />
            <span>{t(labels[style])}</span>
            {draft === style && (
              <Check
                className={css.check}
                size={15}
                strokeWidth={3}
                aria-hidden="true"
              />
            )}
          </label>
        ))}
      </fieldset>
      {failed ? (
        <p role="alert" className={css.error}>
          {t("Could not save your avatar. Try again.")}
        </p>
      ) : (
        <p>{t("Your avatar appears on your reviews.")}</p>
      )}
      <div className={css.actions}>
        <button type="button" onClick={onReturn} disabled={saving}>
          {t("Cancel")}
        </button>
        <button type="submit" disabled={saving || current === draft}>
          {t(saving ? "Saving…" : "Save avatar")}
        </button>
      </div>
    </form>
  );
}
