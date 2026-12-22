import { useState } from "react";

import { GameHero } from "components/storefront/default/item/GameHero";
import { ItemDescription } from "components/storefront/default/item/ItemDescription";
import { PurchaseCard } from "components/storefront/default/item/PurchaseCard";
import { ReviewsSection } from "components/storefront/default/item/ReviewsSection";
import {
  RedeemSuccessModal,
  ReviewComposerModal,
  ConfirmDeleteReviewModal,
} from "components/storefront/default/item/ItemModals";
import type { ItemViewProps } from "components/storefront/types";
import { isFree } from "lib/price";
import { useI18n } from "lib/i18n";

/**
 * Manifold's own product page, and the fallback for any outlet without a
 * bespoke one.
 *
 * Like DefaultStorefront this is a view — ownership, wishlist, reviews and the
 * acquisition all arrive as props from `useItemController`.
 */
export function DefaultItemPage({
  game,
  store,
  affiliateLinks,
  affiliateRevisionId,
  outletReview,
  isInLibrary,
  isCheckingLibrary,
  isRedeeming,
  redeem,
  acquisitionError,
  showSuccessModal,
  dismissSuccess,
  wishlist,
  reviews,
  backHref,
  isPreview,
}: ItemViewProps) {
  const { t } = useI18n();
  const [reviewMode, setReviewMode] = useState<"create" | "edit" | null>(null);
  const [showDeleteModal, setShowDeleteModal] = useState(false);

  const isFreeGame = isFree(game);

  return (
    <>
      <main className="store-arrival w-full bg-[#0b0812] pb-8 text-white">
        <div className="mx-auto grid max-w-[1500px] grid-cols-1 gap-6 px-4 py-10 sm:px-6 lg:grid-cols-12 lg:px-10 lg:py-10">
          <div className="min-w-0 lg:col-span-8">
            <GameHero
              game={
                reviews.summary
                  ? {
                      ...game,
                      positive_reviews: reviews.summary.positiveReviews,
                      negative_reviews: reviews.summary.negativeReviews,
                      review_score: reviews.summary.reviewScore,
                    }
                  : game
              }
              backHref={backHref}
              backLabel={
                store
                  ? t("Back to {name}", { name: store.name })
                  : backHref?.startsWith("/search?")
                    ? t("Back to search")
                    : t("Back to Outlets")
              }
            />
          </div>
          <aside className="flex flex-col gap-8 min-w-0 lg:col-span-4 lg:row-span-2">
            <PurchaseCard
              game={game}
              storeSlug={store?.slug}
              storeName={store?.name}
              affiliateLinks={affiliateLinks}
              affiliateRevisionId={affiliateRevisionId}
              isFreeGame={isFreeGame}
              isInLibrary={isInLibrary}
              isCheckingLibrary={isCheckingLibrary}
              isRedeeming={isRedeeming}
              acquisitionError={acquisitionError}
              onRedeem={redeem}
              wishlist={wishlist}
              isPreview={isPreview}
            />
          </aside>
          <ItemDescription
            game={game}
            store={store}
            outletReview={outletReview}
          />
        </div>

        <div className="border-t border-white/[0.08]">
          <ReviewsSection
            reviews={reviews}
            readOnly={isPreview}
            onWriteReview={() => {
              reviews.clearError();
              setReviewMode("create");
            }}
            onEditReview={() => {
              reviews.clearError();
              setReviewMode("edit");
            }}
            onDeleteReview={() => {
              reviews.clearError();
              setShowDeleteModal(true);
            }}
          />
        </div>
      </main>

      {!isPreview && showSuccessModal && (
        <RedeemSuccessModal
          gameTitle={game.title}
          continueHref={backHref}
          onDismiss={dismissSuccess}
        />
      )}

      {!isPreview && reviewMode && (
        <ReviewComposerModal
          gameTitle={game.title}
          mode={reviewMode}
          initialReview={
            reviewMode === "edit" && reviews.userReview
              ? {
                  message: reviews.userReview.message,
                  recommended: reviews.userReview.recommended,
                }
              : undefined
          }
          isSubmitting={reviews.isSubmitting}
          error={reviews.error}
          onSubmit={async (input) => {
            const saved =
              reviewMode === "edit"
                ? await reviews.update(input)
                : await reviews.post(input);
            if (saved) setReviewMode(null);
          }}
          onDismiss={() => {
            reviews.clearError();
            setReviewMode(null);
          }}
        />
      )}

      {!isPreview && showDeleteModal && (
        <ConfirmDeleteReviewModal
          isDeleting={reviews.isDeleting}
          error={reviews.error}
          onConfirm={async () => {
            const removed = await reviews.remove();
            if (removed) setShowDeleteModal(false);
          }}
          onDismiss={() => {
            reviews.clearError();
            setShowDeleteModal(false);
          }}
        />
      )}
    </>
  );
}
