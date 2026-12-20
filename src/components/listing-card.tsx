"use client";

import Link from "next/link";
import {
  ArrowUpRight,
  BadgeCheck,
  Clock3,
  Gauge,
  Layers3,
  SlidersHorizontal,
  Star,
  Music2
} from "lucide-react";
import type { Listing } from "@/lib/types";
import { currency } from "@/lib/format";
import { commerceCategoryLabel, getListingCommerce } from "@/lib/listing-commerce";
import { useI18n } from "@/components/language-provider";
import { useAudioPlayer } from "@/components/audio-player-provider";
import { ShortlistButton } from "@/components/shortlist-button";
import { isBeatLicenseListing } from "@/lib/beat-licenses";
import { SafeImage } from "@/components/safe-image";
import { EmbeddedAudioWaveform } from "@/components/embedded-audio-waveform";

type ListingCardProps = {
  listing: Listing;
  priority?: boolean;
  creatorVerified?: boolean;
  density?: "standard" | "compact";
  layout?: "grid" | "list";
};

export function ListingCard({
  listing,
  priority = false,
  creatorVerified = false,
  density = "standard",
  layout = "grid"
}: ListingCardProps) {
  const { currencyCode, language, usdTryRate } = useI18n();
  const player = useAudioPlayer();
  const commerce = getListingCommerce(listing);
  const isBeat = commerce.category === "beats" && isBeatLicenseListing(listing);
  const verified = listing.commerce ? commerce.creatorVerified : creatorVerified;
  const trackId = `listing-${listing.id}`;
  const isActive = player.activeTrack?.id === trackId;
  const isPlaying = isActive && player.isPlaying;
  const hasAudio = Boolean(listing.audioPreviewUrl.trim());
  const startingPrice =
    isBeat && listing.licensePrices
      ? Math.min(listing.price, ...Object.values(listing.licensePrices))
      : commerce.packages.length
        ? Math.min(listing.price, ...commerce.packages.map((item) => item.price))
        : listing.price;

  function togglePreview() {
    void player.playTrack({
      id: trackId,
      src: listing.audioPreviewUrl,
      title: listing.title,
      creatorHandle: listing.creatorHandle,
      coverImageUrl: listing.coverImageUrl,
      listingHref: `/listing/${listing.id}`,
      listingId: listing.id
    });
  }

  return (
    <article
      className={`group h-full min-w-0 overflow-hidden rounded-lg border border-white/10 bg-jam-surface transition-[border-color,background-color] duration-200 hover:border-jam-blue/50 focus-within:border-jam-blue/60 ${layout === "list" ? "grid sm:grid-cols-[240px_minmax(0,1fr)]" : "flex flex-col"}`}
    >
      <div className="min-w-0">
        <div className="relative">
          <Link
            href={`/listing/${listing.id}`}
            className="focus-ring block"
            aria-label={`${listing.title} ${language === "tr" ? "detaylarını aç" : "view details"}`}
          >
            <div
              className={
                density === "compact"
                  ? "relative aspect-[16/10] overflow-hidden bg-white/[0.04]"
                  : "relative aspect-[4/3] overflow-hidden bg-white/[0.04]"
              }
            >
              <SafeImage
                src={listing.coverImageUrl}
                alt={
                  language === "tr"
                    ? `${listing.title} kapak görseli`
                    : `${listing.title} cover artwork`
                }
                fill
                sizes="(max-width: 640px) 92vw, (max-width: 1024px) 46vw, 25vw"
                className="object-cover transition duration-300 group-hover:scale-[1.025]"
                priority={priority}
              />
              <div className="absolute inset-0 bg-gradient-to-t from-jam-ink/90 via-transparent to-black/10" />
            </div>
          </Link>

          <div className="absolute left-3 top-3 flex items-center gap-2">
            <span className="rounded-md border border-white/14 bg-jam-ink/90 px-2.5 py-1 text-xs font-medium text-content backdrop-blur-md">
              {commerceCategoryLabel(commerce.category, language)}
            </span>
            {listing.featured ? (
              <span className="rounded-md bg-jam-mint px-2.5 py-1 text-[11px] font-bold text-[#071018]">
                {language === "tr" ? "Öne çıkan" : "Featured"}
              </span>
            ) : null}
          </div>

          <div className="absolute right-3 top-3 [&_button]:min-h-11 [&_button]:min-w-11">
            <ShortlistButton listingId={listing.id} compact />
          </div>

          <span className="absolute bottom-3 right-3 rounded-md border border-white/14 bg-jam-ink/95 px-3 py-2 text-base font-semibold text-white backdrop-blur-md">
            <span className="mr-1.5 text-xs font-normal text-content-secondary">
              {language === "tr" ? "Başlangıç" : "From"}
            </span>
            {currency(startingPrice, language, currencyCode, usdTryRate)}
          </span>
        </div>

        <EmbeddedAudioWaveform
          title={listing.title}
          seed={listing.id}
          src={listing.audioPreviewUrl}
          currentTime={isActive ? player.currentTime : 0}
          duration={isActive ? player.duration : 0}
          isActive={isActive}
          isPlaying={isPlaying}
          disabled={!hasAudio}
          onToggle={togglePreview}
          onSeek={player.seek}
        />
      </div>

      <div
        className={
          density === "compact"
            ? "flex min-w-0 flex-1 flex-col p-4"
            : "flex min-w-0 flex-1 flex-col p-5"
        }
      >
        <p className="mb-2 text-[11px] font-semibold uppercase tracking-[0.12em] text-content-secondary">
          {commerce.kind === "product"
            ? language === "tr"
              ? "Hazır ürün"
              : "Ready-made product"
            : language === "tr"
              ? "Özel hizmet"
              : "Custom service"}
        </p>
        <Link href={`/listing/${listing.id}`} className="focus-ring block rounded-sm">
          <h3 className="line-clamp-2 text-[17px] font-semibold leading-6 tracking-[-0.015em] text-white transition-colors group-hover:text-jam-mint">
            {listing.title}
          </h3>
        </Link>

        <div className="mt-3 flex min-w-0 items-center justify-between gap-3">
          <Link
            href={`/creators/${listing.creatorHandle}`}
            className="focus-ring flex min-h-11 min-w-0 items-center gap-2 rounded-md"
          >
            <SafeImage
              src={listing.creatorAvatarUrl}
              alt={`@${listing.creatorHandle}`}
              width={32}
              height={32}
              sizes="32px"
              className="h-8 w-8 shrink-0 rounded-full border border-white/10 object-cover"
            />
            <span className="min-w-0 truncate text-sm font-medium text-content-secondary transition-colors hover:text-white">
              {listing.creatorName}
            </span>
            {verified ? (
              <BadgeCheck
                size={14}
                className="shrink-0 text-jam-mint"
                aria-label={language === "tr" ? "Doğrulanmış üretici" : "Verified creator"}
              />
            ) : null}
          </Link>
          <span className="truncate text-xs text-content-secondary">{listing.genre}</span>
        </div>
        <p className="mt-2 flex items-center gap-1.5 text-xs text-content-secondary">
          {commerce.rating !== null && commerce.reviewCount > 0 ? (
            <>
              <Star size={13} className="text-jam-gold" aria-hidden />
              <span>
                {commerce.rating.toFixed(1)} · {commerce.reviewCount}{" "}
                {language === "tr"
                  ? "değerlendirme"
                  : commerce.reviewCount === 1
                    ? "review"
                    : "reviews"}
              </span>
            </>
          ) : language === "tr" ? (
            "Henüz değerlendirme yok"
          ) : (
            "No reviews yet"
          )}
          {commerce.completedOrders > 0 ? (
            <span className="ml-auto">
              {commerce.completedOrders} {language === "tr" ? "tamamlandı" : "completed"}
            </span>
          ) : null}
        </p>

        <div className="mt-4 flex flex-wrap gap-2">
          {commerce.kind === "product" ? (
            <>
              {listing.bpm ? <Metadata icon={Gauge} label={`${listing.bpm} BPM`} /> : null}
              {commerce.musicalKey ? <Metadata icon={Music2} label={commerce.musicalKey} /> : null}
              {isBeat ? (
                <Metadata icon={Layers3} label={language === "tr" ? "3 lisans" : "3 licenses"} />
              ) : commerce.fileFormats[0] ? (
                <Metadata icon={Layers3} label={commerce.fileFormats.join(" / ")} />
              ) : null}
              {listing.filesIncluded.some((file) => file.toLowerCase().includes("stem")) ? (
                <Metadata icon={SlidersHorizontal} label="Stems" />
              ) : null}
            </>
          ) : (
            <>
              {commerce.deliveryDays !== null ? (
                <Metadata
                  icon={Clock3}
                  label={
                    language === "tr"
                      ? `${commerce.deliveryDays} gün`
                      : `${commerce.deliveryDays} days`
                  }
                />
              ) : listing.turnaround ? (
                <Metadata icon={Clock3} label={listing.turnaround} />
              ) : null}
              {listing.deliverables[0] ? (
                <Metadata icon={Layers3} label={listing.deliverables[0]} />
              ) : null}
            </>
          )}
        </div>

        {density === "standard" ? (
          <p className="mt-3 line-clamp-2 min-h-10 text-sm leading-6 text-content-secondary">
            {listing.description}
          </p>
        ) : null}

        <div className="flex-1" />
        <Link
          href={`/listing/${listing.id}`}
          className="focus-ring mt-4 flex min-h-11 items-center justify-between border-t border-white/10 text-sm font-semibold text-jam-mint transition-colors hover:text-white"
        >
          {commerce.kind === "product"
            ? language === "tr"
              ? "Lisansları incele"
              : "View licenses"
            : language === "tr"
              ? "Hizmeti incele"
              : "View service"}
          <ArrowUpRight size={16} aria-hidden />
        </Link>
      </div>
    </article>
  );
}

function Metadata({ icon: Icon, label }: { icon: typeof Gauge; label: string }) {
  return (
    <span className="inline-flex min-w-0 items-center gap-1.5 rounded bg-jam-panel px-2 py-1 text-xs font-medium text-content-secondary">
      <Icon size={13} aria-hidden className="shrink-0 text-jam-mint" />
      <span className="truncate">{label}</span>
    </span>
  );
}
