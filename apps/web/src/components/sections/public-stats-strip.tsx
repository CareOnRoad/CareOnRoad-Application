import { StarIcon } from "@/components/ui/icons";

import type { PublicWebStats } from "@careonroad/api-contract/web-stats";

/**
 * The public statistics strip.
 *
 * Shows the web visit counter and the Google Play rating. Both numbers come
 * from the backend (`GET /api/v1/public/stats`), never from a hard-coded
 * constant.
 *
 * Rules:
 *
 *  - a missing number renders "—", never `0`. "We have no rating yet" and
 *    "the app is rated 0 stars" are very different statements.
 *  - the rating is only shown when the backend published one. The app has
 *    just been released, so "Chưa có đánh giá" is the honest default.
 */
export function PublicStatsStrip({
  stats
}: {
  stats: PublicWebStats | null;
}) {
  const visits = stats?.total_visits;
  const rating = stats?.rating ?? null;

  return (
    <div className="mt-6 flex flex-wrap items-stretch gap-3">
      <div className="flex items-center gap-3 rounded-full border border-border-soft bg-surface/80 px-5 py-3 shadow-card backdrop-blur">
        <span className="grid h-9 w-9 place-items-center rounded-full bg-brand text-brand-deep">
          <VisitorsIcon className="h-4 w-4" />
        </span>
        <div className="flex flex-col leading-tight">
          <span className="text-xs uppercase tracking-wide text-ink-subtle">
            Lượt truy cập web
          </span>
          <span className="text-sm font-bold text-ink">
            {formatNumber(visits)}
          </span>
        </div>
      </div>

      <div className="flex items-center gap-3 rounded-full border border-border-soft bg-surface/80 px-5 py-3 shadow-card backdrop-blur">
        <span className="grid h-9 w-9 place-items-center rounded-full bg-brand text-brand-deep">
          <StarIcon className="h-4 w-4" />
        </span>
        <div className="flex flex-col leading-tight">
          <span className="text-xs uppercase tracking-wide text-ink-subtle">
            Đánh giá CH Play
          </span>
          <span className="text-sm font-bold text-ink">
            {rating ? (
              <>
                {rating.value.toFixed(1)}/5
                <span className="ml-1 font-normal text-ink-subtle">
                  ({formatNumber(rating.rating_count)} đánh giá)
                </span>
              </>
            ) : (
              "Chưa có đánh giá"
            )}
          </span>
        </div>
      </div>
    </div>
  );
}

/** Renders a count with a thousands separator, or "—" when it is unknown. */
function formatNumber(value: number | undefined | null): string {
  if (value === undefined || value === null) {
    return "—";
  }
  return new Intl.NumberFormat("vi-VN").format(value);
}

/** A simple "two people" glyph for the visit counter. */
function VisitorsIcon({ className }: { className?: string }) {
  return (
    <svg
      className={className}
      fill="none"
      stroke="currentColor"
      strokeWidth={1.6}
      strokeLinecap="round"
      strokeLinejoin="round"
      viewBox="0 0 24 24"
      aria-hidden
    >
      <circle cx="9" cy="8" r="3.2" />
      <path d="M3 20a6 6 0 0 1 12 0" />
      <path d="M16 5.5a3.2 3.2 0 0 1 0 6" />
      <path d="M18 20a5.6 5.6 0 0 0-2.2-4.4" />
    </svg>
  );
}
