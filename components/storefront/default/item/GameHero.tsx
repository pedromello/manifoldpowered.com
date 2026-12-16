import Link from "next/link";
import { ArrowLeft } from "lucide-react";

import { ReviewSummary } from "components/store/ReviewSummary";
import { GameArtwork } from "components/store/GameArtwork";
import type { GameDetailApi } from "components/store/types";
import { useI18n } from "lib/i18n";

export function GameHero({
  game,
  backHref,
  backLabel,
}: {
  game: GameDetailApi;
  backHref: string;
  backLabel: string;
}) {
  const { t } = useI18n();
  return (
    <section className="w-full">
      <div className="grid gap-6">
        <div className="flex min-w-0 flex-col items-start gap-4">
          <Link
            href={backHref}
            className="group flex items-center gap-2 text-sm font-semibold text-white/75 transition-colors hover:text-white"
          >
            <ArrowLeft
              size={16}
              className="transition-transform group-hover:-translate-x-0.5"
            />
            {backLabel}
          </Link>

          <h1 className="max-w-4xl text-4xl font-black leading-[0.98] tracking-[-0.045em] text-white sm:text-5xl lg:text-6xl">
            {game.title}
          </h1>

          <p className="hidden lg:block max-w-2xl text-base font-medium leading-7 text-white/75 sm:text-lg">
            {game.description}
          </p>

          <ReviewSummary
            positive={game.positive_reviews}
            negative={game.negative_reviews}
            reviewScore={game.review_score}
          />
          <div className="hidden lg:flex flex-wrap items-center gap-2">
            {game.tags.slice(0, 5).map((tag) => (
              <span
                key={tag}
                className="rounded-md border border-white/10 bg-white/[0.04] px-2.5 py-1 text-[10px] font-bold uppercase tracking-[0.14em] text-white/55"
              >
                {tag}
              </span>
            ))}
            {game.tags.length > 5 && (
              <span className="px-1 text-[11px] font-semibold text-white/35">
                {t("+{count} more", { count: game.tags.length - 5 })}
              </span>
            )}
          </div>
        </div>

        <GameArtwork
          src={game.media.banner}
          alt={t("{title} cover", { title: game.title })}
          loading="eager"
          className="hidden lg:block aspect-[16/9] rounded-xl border border-white/10"
        />
      </div>
    </section>
  );
}
