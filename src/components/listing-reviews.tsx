"use client";

import Link from "next/link";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { BadgeCheck, Loader2, Star } from "lucide-react";
import { useI18n } from "@/components/language-provider";
import { Button } from "@/components/ui/button";
import { Field, NativeSelect, TextArea } from "@/components/ui/field";
import { shortDate } from "@/lib/format";
import { getSupabaseBrowserClient } from "@/lib/supabase";
import { useCurrentAccount } from "@/lib/use-current-account";
import type { CommerceReview } from "@/lib/listing-commerce";
import {
  COMMERCE_REVIEW_PAGE_SIZE,
  fetchListingReviews,
  fetchReviewEligibility,
  submitListingReview
} from "@/lib/commerce-data";

type ReviewResult = { items: CommerceReview[]; count: number; schemaAvailable: boolean };
type ReviewState =
  | { status: "loading" }
  | ({ status: "ready" } & ReviewResult)
  | { status: "error"; message: string };
type EligibleOrder = { orderId: string; listingTitle: string };
type Eligibility =
  | { ownerId: string | null; status: "loading" }
  | { ownerId: string; status: "ready"; orders: EligibleOrder[] }
  | { ownerId: string; status: "error" };

export function ListingReviews({
  listingId,
  isDemo = false,
  onSubmitted
}: {
  listingId: string;
  isDemo?: boolean;
  onSubmitted?: () => void;
}) {
  const { language } = useI18n();
  const tr = language === "tr";
  const account = useCurrentAccount();
  const signedInProfile = account.state.status === "signed-in" ? account.state.profile : null;
  const ownerId = signedInProfile?.accountStatus === "active" ? signedInProfile.id : null;
  const [page, setPage] = useState(1);
  const [reloadKey, setReloadKey] = useState(0);
  const [state, setState] = useState<ReviewState>({ status: "loading" });
  const [eligibility, setEligibility] = useState<Eligibility>({ ownerId: null, status: "loading" });

  useEffect(() => {
    const client = getSupabaseBrowserClient();
    if (!client || isDemo) {
      setState({ status: "ready", items: [], count: 0, schemaAvailable: false });
      return;
    }
    let active = true;
    setState({ status: "loading" });
    fetchListingReviews(client, listingId, page)
      .then((result) => {
        if (active) setState({ status: "ready", ...result });
      })
      .catch((error) => {
        if (active)
          setState({ status: "error", message: error instanceof Error ? error.message : "" });
      });
    return () => {
      active = false;
    };
  }, [isDemo, listingId, page, reloadKey]);

  const reviewsAvailable = state.status === "ready" && state.schemaAvailable;
  useEffect(() => {
    if (!ownerId || !reviewsAvailable || isDemo) {
      setEligibility({ ownerId, status: "loading" });
      return;
    }
    const client = getSupabaseBrowserClient();
    if (!client) return;
    let active = true;
    setEligibility({ ownerId, status: "loading" });
    fetchReviewEligibility(client, listingId)
      .then((orders) => {
        if (active) setEligibility({ ownerId, status: "ready", orders });
      })
      .catch(() => {
        if (active) setEligibility({ ownerId, status: "error" });
      });
    return () => {
      active = false;
    };
  }, [isDemo, listingId, ownerId, reloadKey, reviewsAvailable]);

  const currentEligibility = eligibility.ownerId === ownerId ? eligibility : null;
  return (
    <section
      className="scroll-mt-24 border-t border-white/10 pt-8"
      id="reviews"
      aria-labelledby="listing-reviews-title"
    >
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <p className="text-xs font-semibold uppercase tracking-[0.18em] text-jam-mint">
            {tr ? "Tamamlanan işlerden" : "From completed orders"}
          </p>
          <h2
            id="listing-reviews-title"
            className="mt-2 text-2xl font-semibold tracking-tight text-white"
          >
            {tr ? "Müşteri değerlendirmeleri" : "Customer reviews"}
          </h2>
        </div>
        {state.status === "ready" && state.schemaAvailable ? (
          <p className="text-sm text-content-secondary">
            {state.count} {tr ? "değerlendirme" : state.count === 1 ? "review" : "reviews"}
          </p>
        ) : null}
      </div>
      <p className="mt-3 max-w-2xl text-sm leading-6 text-content-secondary">
        {tr
          ? "Yalnızca ödemesi tamamlanmış ve teslim edilmiş siparişlerin alıcıları değerlendirme yazabilir. Her sipariş için bir değerlendirme alınır."
          : "Only buyers of paid, delivered orders can leave a review. Each order can be reviewed once."}
      </p>

      {state.status === "loading" ? (
        <p role="status" className="mt-6 flex items-center gap-2 text-sm text-content-secondary">
          <Loader2 size={17} className="animate-spin" />
          {tr ? "Değerlendirmeler yükleniyor…" : "Loading reviews…"}
        </p>
      ) : state.status === "error" ? (
        <div
          role="alert"
          className="mt-6 rounded-lg border border-jam-danger/30 bg-jam-danger/5 p-5"
        >
          <p className="text-sm text-content">
            {tr ? "Değerlendirmeler yüklenemedi." : "Reviews could not be loaded."}
          </p>
          <Button
            variant="secondary"
            className="mt-3"
            onClick={() => setReloadKey((value) => value + 1)}
          >
            {tr ? "Tekrar dene" : "Try again"}
          </Button>
        </div>
      ) : !state.schemaAvailable ? (
        <p className="mt-6 rounded-lg border border-dashed border-white/15 p-5 text-sm text-content-secondary">
          {isDemo
            ? tr
              ? "Örnek ilanlar için gerçek müşteri değerlendirmesi gösterilmez."
              : "Example listings do not display customer reviews."
            : tr
              ? "Değerlendirmeler şu anda kullanılamıyor."
              : "Reviews are currently unavailable."}
        </p>
      ) : state.items.length === 0 ? (
        <p className="mt-6 rounded-lg border border-dashed border-white/15 p-5 text-sm text-content-secondary">
          {tr
            ? "Henüz değerlendirme yok. İlk tamamlanan işten sonra gerçek müşteri görüşleri burada yer alacak."
            : "No reviews yet. Feedback from completed orders will appear here."}
        </p>
      ) : (
        <div className="mt-6 divide-y divide-white/10">
          {state.items.map((review) => (
            <ReviewItem key={review.id} review={review} />
          ))}
        </div>
      )}

      {state.status === "ready" &&
      state.schemaAvailable &&
      state.count > COMMERCE_REVIEW_PAGE_SIZE ? (
        <nav
          className="mt-5 flex items-center gap-3"
          aria-label={tr ? "Değerlendirme sayfaları" : "Review pages"}
        >
          <Button
            variant="secondary"
            disabled={page === 1}
            onClick={() => setPage((value) => Math.max(1, value - 1))}
          >
            {tr ? "Önceki" : "Previous"}
          </Button>
          <span className="text-sm tabular-nums text-content-secondary">
            {page} / {Math.ceil(state.count / COMMERCE_REVIEW_PAGE_SIZE)}
          </span>
          <Button
            variant="secondary"
            disabled={page * COMMERCE_REVIEW_PAGE_SIZE >= state.count}
            onClick={() => setPage((value) => value + 1)}
          >
            {tr ? "Sonraki" : "Next"}
          </Button>
        </nav>
      ) : null}

      {reviewsAvailable && !isDemo ? (
        <div className="mt-8 rounded-lg border border-white/10 bg-jam-surface p-5 sm:p-6">
          <h3 className="text-lg font-semibold text-white">
            {tr ? "Deneyimini paylaş" : "Share your experience"}
          </h3>
          {account.state.status === "loading" ? (
            <p role="status" className="mt-3 text-sm text-content-secondary">
              {tr ? "Hesabın kontrol ediliyor…" : "Checking your account…"}
            </p>
          ) : account.state.status === "error" ? (
            <div className="mt-3">
              <p className="text-sm text-content-secondary">
                {tr
                  ? "Hesabın şu anda kontrol edilemiyor."
                  : "Your account could not be checked right now."}
              </p>
              <Button variant="secondary" className="mt-3" onClick={() => void account.refresh()}>
                {tr ? "Tekrar dene" : "Try again"}
              </Button>
            </div>
          ) : signedInProfile && signedInProfile.accountStatus !== "active" ? (
            <p className="mt-3 text-sm leading-6 text-content-secondary">
              {tr
                ? "Değerlendirme yazmak için hesabının aktif olması gerekir."
                : "Your account must be active to leave a review."}
            </p>
          ) : !ownerId ? (
            <p className="mt-3 text-sm leading-6 text-content-secondary">
              <Link
                href={`/auth/sign-in?next=${encodeURIComponent(`/listing/${listingId}#reviews`)}`}
                className="focus-ring rounded-sm text-jam-mint underline underline-offset-4"
              >
                {tr ? "Giriş yap" : "Sign in"}
              </Link>
              {tr
                ? " ve değerlendirmeye uygun siparişlerini gör."
                : " to see your reviewable orders."}
            </p>
          ) : currentEligibility?.status === "ready" && currentEligibility.orders.length > 0 ? (
            <ReviewComposer
              key={ownerId}
              orders={currentEligibility.orders}
              onSubmitted={() => {
                setPage(1);
                setReloadKey((value) => value + 1);
                onSubmitted?.();
              }}
            />
          ) : currentEligibility?.status === "ready" ? (
            <p className="mt-3 text-sm leading-6 text-content-secondary">
              {tr
                ? "Bu ilan için henüz değerlendirilmemiş, ödemesi tamamlanmış ve teslim edilmiş bir siparişin yok."
                : "You do not have an unreviewed, paid and delivered order for this listing."}
            </p>
          ) : currentEligibility?.status === "error" ? (
            <div className="mt-3">
              <p className="text-sm text-content-secondary">
                {tr
                  ? "Sipariş uygunluğu kontrol edilemedi."
                  : "Your order eligibility could not be checked."}
              </p>
              <Button
                variant="secondary"
                className="mt-3"
                onClick={() => setReloadKey((value) => value + 1)}
              >
                {tr ? "Tekrar dene" : "Try again"}
              </Button>
            </div>
          ) : (
            <p role="status" className="mt-3 text-sm text-content-secondary">
              {tr ? "Siparişlerin kontrol ediliyor…" : "Checking your orders…"}
            </p>
          )}
        </div>
      ) : null}
    </section>
  );
}

function ReviewItem({ review }: { review: CommerceReview }) {
  const { language } = useI18n();
  return (
    <article className="py-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="min-w-0 flex-1">
          <h3 className="break-words text-sm font-semibold text-white">{review.reviewerName}</h3>
          <p className="mt-1 text-xs text-content-secondary">
            {shortDate(review.createdAt, language)}
          </p>
        </div>
        <span
          className="inline-flex items-center gap-1.5 text-sm font-semibold text-white"
          aria-label={`${review.rating} / 5`}
        >
          <Star size={15} fill="currentColor" className="text-jam-mint" />
          {review.rating} / 5
        </span>
      </div>
      {review.verifiedPurchase ? (
        <p className="mt-3 inline-flex items-center gap-1.5 text-xs font-medium text-jam-mint">
          <BadgeCheck size={14} />
          {language === "tr" ? "Doğrulanmış satın alma" : "Verified purchase"}
        </p>
      ) : null}
      <p className="mt-3 whitespace-pre-wrap break-words text-sm leading-7 text-content-secondary">
        {review.body}
      </p>
    </article>
  );
}

function ReviewComposer({
  orders,
  onSubmitted
}: {
  orders: EligibleOrder[];
  onSubmitted: () => void;
}) {
  const { language } = useI18n();
  const tr = language === "tr";
  const [orderId, setOrderId] = useState(orders[0]?.orderId ?? "");
  const [rating, setRating] = useState("");
  const [body, setBody] = useState("");
  const [status, setStatus] = useState<"idle" | "saving" | "success" | "error">("idle");
  const [message, setMessage] = useState("");
  const active = useRef(true);
  useEffect(() => {
    active.current = true;
    return () => {
      active.current = false;
    };
  }, []);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (status === "saving") return;
    const score = Number(rating);
    if (
      !orders.some((order) => order.orderId === orderId) ||
      !Number.isInteger(score) ||
      score < 1 ||
      score > 5 ||
      body.trim().length < 10 ||
      body.trim().length > 3000
    ) {
      setStatus("error");
      setMessage(
        tr
          ? "Bir sipariş ve puan seç; en az 10 karakterlik bir değerlendirme yaz."
          : "Choose an order and rating, then write a review of at least 10 characters."
      );
      return;
    }
    const client = getSupabaseBrowserClient();
    if (!client) {
      setStatus("error");
      setMessage(tr ? "Bağlantı kullanılamıyor." : "The connection is unavailable.");
      return;
    }
    setStatus("saving");
    setMessage("");
    try {
      await submitListingReview(client, { orderId, rating: score, body: body.trim() });
      if (!active.current) return;
      setStatus("success");
      setBody("");
      setMessage(tr ? "Değerlendirmen yayınlandı." : "Your review has been published.");
      onSubmitted();
    } catch (error) {
      if (active.current) {
        setStatus("error");
        setMessage(
          error instanceof Error
            ? error.message
            : tr
              ? "Değerlendirme kaydedilemedi."
              : "Your review could not be saved."
        );
      }
    }
  }

  return (
    <form onSubmit={submit} className="mt-5 space-y-4">
      <div className="grid gap-4 sm:grid-cols-2">
        <Field
          htmlFor="review-order"
          label={tr ? "Tamamlanan sipariş" : "Completed order"}
          required
        >
          <NativeSelect
            id="review-order"
            value={orderId}
            onChange={(event) => setOrderId(event.target.value)}
            disabled={status === "saving"}
          >
            {orders.map((order) => (
              <option value={order.orderId} key={order.orderId}>
                {order.listingTitle} · {order.orderId.slice(0, 8)}
              </option>
            ))}
          </NativeSelect>
        </Field>
        <Field htmlFor="review-rating" label={tr ? "Puanın" : "Your rating"} required>
          <NativeSelect
            id="review-rating"
            value={rating}
            onChange={(event) => setRating(event.target.value)}
            required
            disabled={status === "saving"}
          >
            <option value="">{tr ? "Puan seç" : "Choose a rating"}</option>
            {[5, 4, 3, 2, 1].map((value) => (
              <option key={value} value={value}>
                {value} / 5
              </option>
            ))}
          </NativeSelect>
        </Field>
      </div>
      <Field
        htmlFor="review-body"
        label={tr ? "Değerlendirmen" : "Your review"}
        hint={
          tr
            ? "10–3000 karakter. Lütfen siparişle ilgili deneyimini paylaş."
            : "10–3000 characters. Please describe your experience with this order."
        }
        required
      >
        <TextArea
          id="review-body"
          value={body}
          onChange={(event) => setBody(event.target.value)}
          minLength={10}
          maxLength={3000}
          required
          disabled={status === "saving"}
        />
      </Field>
      <Button type="submit" loading={status === "saving"}>
        {tr ? "Değerlendirmeyi yayınla" : "Publish review"}
      </Button>
      {message ? (
        <p
          role={status === "error" ? "alert" : "status"}
          className={status === "error" ? "text-sm text-jam-danger" : "text-sm text-jam-mint"}
        >
          {message}
        </p>
      ) : null}
    </form>
  );
}
