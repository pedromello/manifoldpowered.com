import { useId } from "react";
import { DownloadSection } from "./DownloadSection";
import type { GameApi } from "components/store/types";
import { GameArtwork } from "components/store/GameArtwork";
import { useI18n } from "lib/i18n";
import css from "./Library.module.css";

export function LibraryGameCard({
  gameItem,
}: {
  gameItem: { id: string; acquired_at: string; game: GameApi };
}) {
  const { locale, t } = useI18n();
  const title = useId();
  const { game, acquired_at } = gameItem;
  const acquiredDate = new Date(acquired_at).toLocaleDateString(locale, {
    dateStyle: "medium",
  });
  return (
    <article className={css.game} aria-labelledby={title}>
      <GameArtwork src={game.media?.banner} className={css.cover} />
      <div className={css.identity}>
        <h2 id={title}>{game.title}</h2>
        {game.developer_name && <p>{game.developer_name}</p>}
      </div>
      <time className={css.date} dateTime={acquired_at}>
        <span>{t("Added on")}</span>
        {acquiredDate}
      </time>
      <DownloadSection slug={game.slug} title={game.title} />
    </article>
  );
}
