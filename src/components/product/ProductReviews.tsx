import type { PublishedReviewDTO } from '@/lib/reviews/service'

/**
 * Plain-text product reviews display (spec 018 FR-018-15).
 * NEVER uses dangerouslySetInnerHTML; displays zero author contact info.
 */
export function ProductReviews({
  averageRating,
  count,
  reviews,
}: {
  averageRating: number | null
  count: number
  reviews: PublishedReviewDTO[]
}) {
  if (count === 0) return null

  return (
    <section className="container py-8" data-testid="product-reviews" aria-label="Verified customer reviews">
      <div className="mb-4 flex items-baseline gap-3">
        <h2 className="text-2xl font-bold">Verified Reviews</h2>
        {averageRating !== null ? (
          <p className="text-sm text-neutral-600">
            <strong>{averageRating.toFixed(1)}</strong> / 5 ({count})
          </p>
        ) : null}
      </div>
      <ul className="space-y-4">
        {reviews.map((rev) => (
          <li key={rev.id} className="rounded-lg border p-4">
            <div className="mb-1 flex items-center justify-between text-sm">
              <span aria-label={`Rating ${rev.rating} out of 5`} className="font-semibold">
                {'★'.repeat(rev.rating)}
                {'☆'.repeat(5 - rev.rating)}
              </span>
              {rev.publishedAt ? (
                <time dateTime={rev.publishedAt} className="text-xs text-neutral-500">
                  {new Date(rev.publishedAt).toLocaleDateString()}
                </time>
              ) : null}
            </div>
            {rev.text ? <p className="whitespace-pre-wrap text-sm text-neutral-800">{rev.text}</p> : null}
          </li>
        ))}
      </ul>
    </section>
  )
}
