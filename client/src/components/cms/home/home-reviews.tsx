import type { FeaturedReview } from "@/service/review.service";

export default function HomeReviews({
  reviews,
}: {
  reviews: FeaturedReview[];
}) {
  if (reviews.length === 0) return null;

  return (
    <section className="bg-muted/40 py-14">
      <div className="mx-auto w-full max-w-7xl space-y-6 px-4 md:px-8">
        <h2 className="text-center text-2xl font-semibold tracking-tight md:text-3xl">
          What Customers Say
        </h2>

        <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
          {reviews.map((review) => (
            <article key={review.id} className="rounded-xl border bg-card p-6">
              <div className="flex gap-1 text-amber-500" aria-label={`${review.rating} out of 5 stars`}>
                {Array.from({ length: 5 }, (_, index) => (
                  <span key={index} aria-hidden="true">
                    {index < review.rating ? "★" : "☆"}
                  </span>
                ))}
              </div>
              {review.title ? (
                <h3 className="mt-3 font-semibold">{review.title}</h3>
              ) : null}
              <p className="mt-2 line-clamp-4 text-sm leading-6 text-muted-foreground">
                {review.body}
              </p>
              <div className="mt-5 border-t pt-4 text-sm">
                <p className="font-medium">{review.user.name || "Verified customer"}</p>
                <p className="text-muted-foreground">{review.product.name}</p>
              </div>
            </article>
          ))}
        </div>
      </div>
    </section>
  );
}
