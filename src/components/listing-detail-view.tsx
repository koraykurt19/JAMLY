"use client";

import Link from "next/link";
import {
  ArrowLeft,
  ArrowUpRight,
  BadgeCheck,
  Check,
  Clock3,
  FileAudio,
  Music2,
  ShieldCheck,
  Star
} from "lucide-react";
import { AudioPreview } from "@/components/audio-preview";
import { CreativeBriefBuilder } from "@/components/creative-brief-builder";
import { ListingCard } from "@/components/listing-card";
import { ListingReviews } from "@/components/listing-reviews";
import { OrderRequestButton } from "@/components/order-request-button";
import { ReportButton } from "@/components/report-button";
import { SafeImage } from "@/components/safe-image";
import { ShortlistButton } from "@/components/shortlist-button";
import { StartConversationButton } from "@/components/start-conversation-button";
import { useI18n } from "@/components/language-provider";
import { currency, shortDate } from "@/lib/format";
import {
  beatLicenseTiers,
  getBeatLicenseCopy,
  getBeatLicensePrice,
  isBeatLicenseListing,
  licenseLegalNotice
} from "@/lib/beat-licenses";
import {
  commerceCategoryLabel,
  getListingCommerce,
  type CommercePackage
} from "@/lib/listing-commerce";
import { localizeCreator, localizeListing } from "@/lib/i18n";
import type { Creator, Listing } from "@/lib/types";

type ListingDetailViewProps = {
  listing: Listing;
  creator: Creator | null;
  relatedListings: Listing[];
  isDemo?: boolean;
  onRefresh?: () => void;
};

export function ListingDetailView({
  listing,
  creator,
  relatedListings,
  isDemo = false,
  onRefresh
}: ListingDetailViewProps) {
  const { currencyCode, language, t, usdTryRate } = useI18n();
  const tr = language === "tr";
  const item = localizeListing(listing, language);
  const maker = creator ? localizeCreator(creator, language) : null;
  const commerce = getListingCommerce(item);
  const product = commerce.kind === "product";
  const tieredBeat = product && commerce.category === "beats" && isBeatLicenseListing(item);
  const available = item.isActive && !item.exclusiveSold && commerce.status === "published";
  const packages = tieredBeat ? [] : commerce.packages;
  const startingPrice =
    tieredBeat && item.licensePrices
      ? Math.min(...Object.values(item.licensePrices))
      : packages.length
        ? Math.min(item.price, ...packages.map((pack) => pack.price))
        : item.price;
  const related = Array.from(
    new Map(
      relatedListings
        .filter(
          (other) =>
            other.id !== item.id &&
            other.isActive &&
            !other.exclusiveSold &&
            getListingCommerce(other).status === "published"
        )
        .map((other) => [other.id, other])
    ).values()
  ).slice(0, 4);
  const formatPrice = (amount: number) => currency(amount, language, currencyCode, usdTryRate);
  const revisionCopy =
    commerce.revisions === null
      ? item.revisionPolicy
      : commerce.revisions === 0
        ? tr
          ? "Revizyon dahil değildir."
          : "Revisions are not included."
        : `${commerce.revisions} ${tr ? "revizyon dahildir." : commerce.revisions === 1 ? "revision included." : "revisions included."}`;
  const deliveryCopy = product
    ? tr
      ? "Ödeme tamamlandıktan sonra dosya erişimi"
      : "File access after payment completes"
    : commerce.deliveryDays
      ? `${commerce.deliveryDays} ${tr ? "gün" : commerce.deliveryDays === 1 ? "day" : "days"}`
      : item.turnaround;
  const displayRating =
    commerce.reviewCount > 0 &&
    commerce.rating !== null &&
    commerce.rating >= 1 &&
    commerce.rating <= 5;

  return (
    <article className="mx-auto w-full max-w-[1440px] px-4 py-8 sm:px-6 lg:px-8">
      <Link
        href="/marketplace"
        className="focus-ring inline-flex min-h-11 items-center gap-2 rounded-md text-sm font-semibold text-content-secondary hover:text-white"
      >
        <ArrowLeft size={16} />
        {t("backMarketplace")}
      </Link>

      {!available || isDemo ? (
        <p
          role="status"
          className="mt-4 rounded-lg border border-white/15 bg-jam-surface px-4 py-3 text-sm text-content-secondary"
        >
          {isDemo
            ? tr
              ? "Bu bir örnek ilandır; gerçek bir satın alma veya müşteri değerlendirmesi göstermez."
              : "This is an example listing; it does not represent a live purchase or customer review."
            : item.exclusiveSold
              ? tr
                ? "Bu ilan exclusive olarak satıldı ve yeni sipariş kabul etmiyor."
                : "This listing has sold exclusively and is no longer accepting orders."
              : commerce.status === "archived"
                ? tr
                  ? "Bu ilan arşivlendi ve yeni sipariş kabul etmiyor."
                  : "This listing is archived and is not accepting new orders."
                : tr
                  ? "Taslak önizlemesi. Bu ilan henüz yayınlanmadı."
                  : "Draft preview. This listing is not published yet."}
        </p>
      ) : null}

      <header className="mt-6 border-b border-white/10 pb-6">
        <p className="text-xs font-semibold uppercase tracking-[0.18em] text-jam-mint">
          {product
            ? tr
              ? "Hazır ürün"
              : "Ready-made product"
            : tr
              ? "Özel hizmet"
              : "Custom service"}{" "}
          <span aria-hidden="true" className="mx-2 text-white/30">
            /
          </span>
          {commerceCategoryLabel(commerce.category, language)}
        </p>
        <h1 className="mt-3 max-w-5xl break-words text-3xl font-semibold leading-tight tracking-tight text-white sm:text-4xl">
          {item.title}
        </h1>
        <div className="mt-4 flex flex-wrap items-center gap-x-5 gap-y-2 text-sm">
          <Link
            href={`/creators/${item.creatorHandle}`}
            className="focus-ring inline-flex min-h-11 min-w-0 items-center gap-2 rounded-md font-medium text-white hover:text-jam-mint"
          >
            <span className="break-all">{item.creatorName || `@${item.creatorHandle}`}</span>
            {commerce.creatorVerified ? (
              <BadgeCheck
                size={17}
                className="shrink-0 text-jam-mint"
                aria-label={tr ? "Doğrulanmış üretici" : "Verified creator"}
              />
            ) : null}
            <span className="text-content-secondary">@{item.creatorHandle}</span>
          </Link>
          <a
            href="#reviews"
            className="focus-ring inline-flex min-h-11 items-center gap-1.5 rounded-md text-content-secondary hover:text-white"
          >
            {displayRating ? (
              <>
                <Star size={15} fill="currentColor" className="text-jam-mint" />
                <span className="font-semibold text-white">{commerce.rating?.toFixed(1)}</span>
                <span>
                  ({commerce.reviewCount}{" "}
                  {tr ? "değerlendirme" : commerce.reviewCount === 1 ? "review" : "reviews"})
                </span>
              </>
            ) : tr ? (
              "Henüz değerlendirme yok"
            ) : (
              "No reviews yet"
            )}
          </a>
          {commerce.creatorLocation ? (
            <span className="text-content-secondary">{commerce.creatorLocation}</span>
          ) : null}
        </div>
      </header>

      <div className="mt-7 grid items-start gap-7 lg:grid-cols-[minmax(0,1.45fr)_minmax(19rem,0.8fr)] xl:gap-10">
        <div className="min-w-0">
          <div className="overflow-hidden rounded-xl border border-white/10 bg-jam-surface">
            <div className="relative aspect-[16/10] overflow-hidden bg-white/5">
              <SafeImage
                src={imageSource(item.coverImageUrl)}
                alt={tr ? `${item.title} kapak görseli` : `${item.title} cover artwork`}
                fill
                priority
                sizes="(max-width: 1024px) 94vw, 60vw"
                className="object-cover"
              />
            </div>
            <div className="p-3 sm:p-4">
              <AudioPreview
                src={item.audioPreviewUrl}
                title={item.title}
                markers={item.markers}
                track={{
                  id: `listing-${item.id}`,
                  creatorHandle: item.creatorHandle,
                  coverImageUrl: item.coverImageUrl,
                  listingHref: `/listing/${item.id}`,
                  listingId: item.id
                }}
              />
            </div>
          </div>
          <p className="mt-3 text-xs leading-5 text-content-secondary">
            {tr
              ? "Bu ses yalnızca önizlemedir. Satın alınan dosyalar herkese açık önizlemeden ayrı tutulur."
              : "This audio is a preview. Purchased files are kept separately from the public preview."}
          </p>

          <section className="mt-9" aria-labelledby="listing-description-title">
            <h2
              id="listing-description-title"
              className="text-2xl font-semibold tracking-tight text-white"
            >
              {product
                ? tr
                  ? "Bu ürün hakkında"
                  : "About this product"
                : tr
                  ? "Bu hizmet hakkında"
                  : "About this service"}
            </h2>
            <p className="mt-4 whitespace-pre-wrap break-words text-sm leading-7 text-content-secondary">
              {item.description}
            </p>
            <dl className="mt-6 grid grid-cols-2 gap-x-5 gap-y-5 border-y border-white/10 py-5 sm:grid-cols-3">
              <Detail label={tr ? "Tür" : "Genre"} value={item.genre} />
              {commerce.subgenre ? (
                <Detail label={tr ? "Alt tür" : "Subgenre"} value={commerce.subgenre} />
              ) : null}
              {item.bpm ? <Detail label="BPM" value={String(item.bpm)} /> : null}
              {commerce.musicalKey ? (
                <Detail label={tr ? "Ton" : "Musical key"} value={commerce.musicalKey} />
              ) : null}
              {commerce.vocalType ? (
                <Detail label={tr ? "Vokal türü" : "Vocal type"} value={commerce.vocalType} />
              ) : null}
              <Detail
                label={tr ? "Yayın tarihi" : "Published"}
                value={shortDate(item.createdAt, language)}
              />
            </dl>
          </section>
        </div>

        <aside className="min-w-0 space-y-5 lg:sticky lg:top-24">
          <section
            className="rounded-xl border border-white/15 bg-jam-surface p-5 sm:p-6"
            aria-label={tr ? "Sipariş seçenekleri" : "Order options"}
          >
            <p className="text-sm text-content-secondary">
              {tr ? "Başlangıç fiyatı" : "Starting price"}
            </p>
            <p className="mt-1 break-words text-3xl font-semibold tracking-tight text-white">
              {formatPrice(startingPrice)}
              <span className="ml-2 text-xs font-normal text-content-secondary">
                {currencyCode}
              </span>
            </p>
            <div className="mt-5 space-y-3 border-y border-white/10 py-4 text-sm text-content-secondary">
              <p className="flex items-start gap-2.5">
                <Clock3 size={17} className="mt-0.5 shrink-0 text-jam-mint" />
                <span>
                  {deliveryCopy ||
                    (tr
                      ? "Teslim ayrıntılarını üreticiyle doğrula."
                      : "Confirm delivery details with the creator.")}
                </span>
              </p>
              <p className="flex items-start gap-2.5">
                <FileAudio size={17} className="mt-0.5 shrink-0 text-jam-mint" />
                <span>
                  {commerce.fileFormats.length
                    ? commerce.fileFormats.join(" · ")
                    : tr
                      ? "Dosya biçimlerini üreticiyle doğrula."
                      : "Confirm file formats with the creator."}
                </span>
              </p>
              {!product ? (
                <p className="flex items-start gap-2.5">
                  <Check size={17} className="mt-0.5 shrink-0 text-jam-mint" />
                  <span>{revisionCopy}</span>
                </p>
              ) : null}
            </div>
            {tieredBeat ? (
              <div className="mt-4 space-y-2">
                {beatLicenseTiers.map((tier) => (
                  <p
                    key={tier}
                    className="flex flex-wrap items-center justify-between gap-2 text-sm"
                  >
                    <span className="text-content-secondary">
                      {getBeatLicenseCopy(tier, language).name}
                    </span>
                    <span className="font-semibold text-white">
                      {formatPrice(getBeatLicensePrice(item, tier))}
                    </span>
                  </p>
                ))}
              </div>
            ) : null}
            {available ? (
              product ? (
                <Link
                  href={`/checkout/${item.id}`}
                  className="focus-ring mt-5 inline-flex min-h-12 w-full items-center justify-center gap-2 rounded-md bg-jam-blue px-4 py-3 text-center text-sm font-bold text-jam-ink hover:bg-jam-mint"
                >
                  {tieredBeat
                    ? t("compareLicenses")
                    : tr
                      ? "Satın alma seçenekleri"
                      : "Purchase options"}
                  <ArrowUpRight size={17} />
                </Link>
              ) : (
                <div className="mt-5">
                  <OrderRequestButton listing={item} />
                </div>
              )
            ) : (
              <p className="mt-5 rounded-md bg-white/5 p-3 text-center text-sm font-medium text-content-secondary">
                {tr ? "Yeni siparişlere kapalı" : "Closed to new orders"}
              </p>
            )}
            <div className="mt-4">
              <StartConversationButton
                artistId={item.creatorId}
                listingId={item.id}
                label={product ? "message" : "offer"}
                variant="compact"
              />
            </div>
            <div className="mt-4 flex flex-wrap items-center gap-2">
              <ShortlistButton listingId={item.id} />
              <ReportButton targetType="listing" targetId={item.id} />
            </div>
          </section>

          <section
            className="rounded-xl border border-white/10 p-5"
            aria-labelledby="listing-creator-title"
          >
            <div className="flex items-start gap-3">
              <SafeImage
                src={imageSource(maker?.avatarUrl || item.creatorAvatarUrl)}
                alt={maker?.name || item.creatorName}
                width={52}
                height={52}
                className="h-[52px] w-[52px] shrink-0 rounded-lg object-cover"
              />
              <div className="min-w-0">
                <h2 id="listing-creator-title" className="text-base font-semibold text-white">
                  {maker?.name || item.creatorName}
                </h2>
                <p className="mt-1 break-all text-sm text-content-secondary">
                  @{item.creatorHandle}
                </p>
                {commerce.creatorVerified ? (
                  <p className="mt-2 inline-flex items-center gap-1.5 text-xs font-medium text-jam-mint">
                    <BadgeCheck size={14} />
                    {tr ? "Doğrulanmış üretici" : "Verified creator"}
                  </p>
                ) : null}
              </div>
            </div>
            {maker?.headline ? (
              <p className="mt-4 break-words text-sm leading-6 text-content-secondary">
                {maker.headline}
              </p>
            ) : null}
            {commerce.completedOrders > 0 ? (
              <p className="mt-3 text-sm text-content-secondary">
                {commerce.completedOrders}{" "}
                {tr
                  ? "bu ilanda tamamlanan sipariş"
                  : commerce.completedOrders === 1
                    ? "completed order for this listing"
                    : "completed orders for this listing"}
              </p>
            ) : null}
            <Link
              href={`/creators/${item.creatorHandle}`}
              className="focus-ring mt-4 inline-flex min-h-11 items-center gap-2 rounded-md text-sm font-semibold text-jam-mint hover:text-white"
            >
              {tr ? "Profili ve portföyü keşfet" : "Explore profile and portfolio"}
              <ArrowUpRight size={16} />
            </Link>
          </section>
        </aside>
      </div>

      {packages.length > 0 ? (
        <section
          className="mt-12 border-t border-white/10 pt-8"
          aria-labelledby="listing-packages-title"
        >
          <h2
            id="listing-packages-title"
            className="text-2xl font-semibold tracking-tight text-white"
          >
            {tr ? "Paketleri karşılaştır" : "Compare packages"}
          </h2>
          <p className="mt-3 max-w-2xl text-sm leading-6 text-content-secondary">
            {product
              ? tr
                ? "Dahil olanları ve lisans koşullarını karşılaştır. Son fiyat satın alma adımında doğrulanır."
                : "Compare what is included and read the license terms. The final price is confirmed at checkout."
              : tr
                ? "Kapsamı, teslimi ve revizyonları karşılaştır; projenin ayrıntıları için özel teklif iste."
                : "Compare scope, delivery and revisions, then request an offer for your project."}
          </p>
          <div className="mt-6 grid items-stretch gap-4 md:grid-cols-2 xl:grid-cols-3">
            {packages.map((pack) => (
              <PackageCard
                key={pack.id}
                pack={pack}
                listing={item}
                available={available}
                product={product}
              />
            ))}
          </div>
        </section>
      ) : null}

      <section
        className="mt-12 grid gap-6 border-t border-white/10 pt-8 lg:grid-cols-2"
        aria-labelledby="listing-license-title"
      >
        <div>
          <div className="flex items-center gap-2 text-jam-mint">
            <ShieldCheck size={20} />
            <h2
              id="listing-license-title"
              className="text-2xl font-semibold tracking-tight text-white"
            >
              {tr ? "Lisans ve kapsam" : "License and scope"}
            </h2>
          </div>
          <h3 className="mt-5 text-base font-semibold text-white">
            {commerce.licenseName ||
              (product ? item.licenseType : tr ? "Özel hizmet" : "Custom service")}
          </h3>
          <p className="mt-3 whitespace-pre-wrap break-words text-sm leading-7 text-content-secondary">
            {commerce.licenseTerms ||
              (tieredBeat
                ? licenseLegalNotice[language]
                : tr
                  ? "Kullanım haklarını ve teslim kapsamını sipariş vermeden önce üreticiyle doğrula."
                  : "Confirm usage rights and delivery scope with the creator before placing an order.")}
          </p>
          {tieredBeat && available ? (
            <Link
              href={`/checkout/${item.id}`}
              className="focus-ring mt-3 inline-flex min-h-11 items-center rounded-md text-sm font-semibold text-jam-mint underline underline-offset-4"
            >
              {t("compareLicenses")}
            </Link>
          ) : null}
        </div>
        <div className="rounded-lg border border-white/10 bg-jam-surface p-5">
          <h3 className="flex items-center gap-2 text-base font-semibold text-white">
            <Music2 size={18} className="text-jam-mint" />
            {tr ? "Teslim beklentileri" : "Delivery expectations"}
          </h3>
          <p className="mt-3 text-sm leading-7 text-content-secondary">{deliveryCopy}</p>
          <p className="mt-3 text-sm leading-7 text-content-secondary">{revisionCopy}</p>
          <ul className="mt-4 space-y-2 text-sm text-content-secondary">
            {(commerce.fileFormats.length ? commerce.fileFormats : item.filesIncluded).map(
              (file) => (
                <li key={file} className="flex items-start gap-2">
                  <Check size={15} className="mt-0.5 shrink-0 text-jam-mint" />
                  <span>{file}</span>
                </li>
              )
            )}
          </ul>
        </div>
      </section>

      <section className="mt-10 border-t border-white/10 pt-8" aria-labelledby="listing-faq-title">
        <h2 id="listing-faq-title" className="text-2xl font-semibold tracking-tight text-white">
          {tr ? "Sık sorulan sorular" : "Frequently asked questions"}
        </h2>
        {commerce.faq.length ? (
          <div className="mt-5 divide-y divide-white/10">
            {commerce.faq.map((faq, index) => (
              <details key={`${index}-${faq.question}`} className="group py-4">
                <summary className="focus-ring cursor-pointer break-words rounded-sm text-sm font-semibold leading-6 text-white marker:text-jam-mint">
                  {faq.question}
                </summary>
                <p className="mt-3 whitespace-pre-wrap break-words text-sm leading-7 text-content-secondary">
                  {faq.answer}
                </p>
              </details>
            ))}
          </div>
        ) : (
          <p className="mt-4 text-sm leading-7 text-content-secondary">
            {tr
              ? "Üretici henüz bir SSS eklememiş. Sorularını doğrudan mesajla iletebilirsin."
              : "The creator has not added an FAQ yet. Send them a message with your questions."}
          </p>
        )}
      </section>

      <div className="mt-10">
        <ListingReviews key={item.id} listingId={item.id} isDemo={isDemo} onSubmitted={onRefresh} />
      </div>

      {related.length ? (
        <section
          className="mt-12 border-t border-white/10 pt-8"
          aria-labelledby="listing-related-title"
        >
          <div className="flex flex-wrap items-end justify-between gap-4">
            <div>
              <p className="text-xs font-semibold uppercase tracking-[0.18em] text-jam-mint">
                {t("moreFromCreator")}
              </p>
              <h2
                id="listing-related-title"
                className="mt-2 text-2xl font-semibold tracking-tight text-white"
              >
                {tr ? "Keşfetmeye devam et" : "Keep exploring"}
              </h2>
            </div>
            <Link
              href={`/creators/${item.creatorHandle}`}
              className="focus-ring inline-flex min-h-11 items-center gap-2 rounded-md text-sm font-semibold text-content-secondary hover:text-white"
            >
              {tr ? "Tüm portföy" : "Full portfolio"}
              <ArrowUpRight size={16} />
            </Link>
          </div>
          <div className="mt-6 grid gap-5 sm:grid-cols-2 xl:grid-cols-4">
            {related.map((other) => (
              <ListingCard
                key={other.id}
                listing={localizeListing(other, language)}
                creatorVerified={getListingCommerce(other).creatorVerified}
                density="compact"
              />
            ))}
          </div>
        </section>
      ) : null}

      <details className="mt-10 border-t border-white/10 pt-6">
        <summary className="focus-ring cursor-pointer rounded-sm text-sm font-semibold text-content-secondary marker:text-jam-mint">
          {tr ? "Projen için yaratıcı brief hazırla" : "Build a creative brief for your project"}
        </summary>
        <div className="mt-5 max-w-2xl">
          <CreativeBriefBuilder />
        </div>
      </details>
    </article>
  );
}

function Detail({ label, value }: { label: string; value: string }) {
  return (
    <div className="min-w-0">
      <dt className="text-xs font-medium text-content-secondary">{label}</dt>
      <dd className="mt-1 break-words text-sm font-semibold text-white">{value || "—"}</dd>
    </div>
  );
}

function PackageCard({
  pack,
  listing,
  available,
  product
}: {
  pack: CommercePackage;
  listing: Listing;
  available: boolean;
  product: boolean;
}) {
  const { language, currencyCode, usdTryRate } = useI18n();
  const tr = language === "tr";
  return (
    <article className="flex min-w-0 flex-col rounded-xl border border-white/12 bg-jam-surface p-5">
      <h3 className="break-words text-lg font-semibold text-white">{pack.name}</h3>
      <p className="mt-3 text-2xl font-semibold tracking-tight text-white">
        {currency(pack.price, language, currencyCode, usdTryRate)}
      </p>
      {pack.description ? (
        <p className="mt-3 whitespace-pre-wrap break-words text-sm leading-6 text-content-secondary">
          {pack.description}
        </p>
      ) : null}
      <dl className="mt-5 space-y-3 border-y border-white/10 py-4 text-sm">
        {!product && pack.deliveryDays !== null ? (
          <div className="flex flex-wrap justify-between gap-2">
            <dt className="text-content-secondary">{tr ? "Teslim" : "Delivery"}</dt>
            <dd className="font-medium text-white">
              {pack.deliveryDays} {tr ? "gün" : "days"}
            </dd>
          </div>
        ) : null}
        {pack.revisions !== null ? (
          <div className="flex flex-wrap justify-between gap-2">
            <dt className="text-content-secondary">{tr ? "Revizyonlar" : "Revisions"}</dt>
            <dd className="font-medium text-white">{pack.revisions}</dd>
          </div>
        ) : null}
      </dl>
      <ul className="my-5 space-y-2 text-sm text-content-secondary">
        {pack.features.map((feature) => (
          <li key={feature} className="flex gap-2">
            <Check size={15} className="mt-0.5 shrink-0 text-jam-mint" />
            <span className="break-words">{feature}</span>
          </li>
        ))}
      </ul>
      <div className="mt-auto">
        {!available ? (
          <p className="text-sm text-content-secondary">
            {tr ? "Yeni siparişlere kapalı" : "Closed to new orders"}
          </p>
        ) : product ? (
          <Link
            href={`/checkout/${listing.id}?package=${encodeURIComponent(pack.id)}`}
            className="focus-ring flex min-h-11 items-center justify-center gap-2 rounded-md bg-jam-blue px-4 text-sm font-semibold text-jam-ink hover:bg-jam-mint"
          >
            {tr ? "Bu paketi seç" : "Choose this package"}
            <ArrowUpRight size={16} />
          </Link>
        ) : (
          <StartConversationButton
            artistId={listing.creatorId}
            listingId={listing.id}
            label="offer"
            variant="compact"
          />
        )}
      </div>
    </article>
  );
}

function imageSource(value: string) {
  if (value.startsWith("/") && !value.startsWith("//")) return value;
  try {
    const url = new URL(value);
    if (url.protocol === "https:" || url.protocol === "http:") return value;
  } catch {
    /* Fall back to the existing brand asset. */
  }
  return "/brand/jamly-logo-20260730.png";
}
