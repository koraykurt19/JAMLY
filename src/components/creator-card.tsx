"use client";

import Link from "next/link";
import { ArrowUpRight, BadgeCheck, MapPin, Pause, Play } from "lucide-react";
import { useAudioPlayer } from "@/components/audio-player-provider";
import { useI18n } from "@/components/language-provider";
import type { Creator, Listing } from "@/lib/types";
import { SafeImage } from "@/components/safe-image";
import { Tooltip } from "@/components/ui/tooltip";

export function CreatorCard({
  creator,
  previewListing
}: {
  creator: Creator;
  previewListing?: Listing;
}) {
  const { language } = useI18n();
  const player = useAudioPlayer();
  const trackId = previewListing ? `creator-preview-${previewListing.id}` : null;
  const isPlaying = Boolean(trackId && player.activeTrack?.id === trackId && player.isPlaying);
  const hasPreview = Boolean(previewListing?.audioPreviewUrl.trim());

  function togglePreview() {
    if (!previewListing || !trackId) return;
    void player.playTrack({
      id: trackId,
      src: previewListing.audioPreviewUrl,
      title: previewListing.title,
      creatorHandle: creator.handle,
      coverImageUrl: previewListing.coverImageUrl,
      listingHref: `/listing/${previewListing.id}`,
      listingId: previewListing.id
    });
  }

  return (
    <article className="group flex h-full flex-col overflow-hidden rounded-lg border border-white/10 bg-jam-surface transition-colors duration-200 hover:border-jam-blue/50 focus-within:border-jam-blue/60">
      <div className="relative aspect-[16/9] overflow-hidden bg-white/[0.04]">
        <SafeImage
          src={creator.coverUrl}
          alt={language === "tr" ? `${creator.name} çalışma alanı` : `${creator.name} studio cover`}
          fill
          sizes="(max-width: 768px) 92vw, (max-width: 1200px) 46vw, 33vw"
          className="object-cover transition duration-300 group-hover:scale-[1.025]"
        />
        <div className="absolute inset-0 bg-gradient-to-t from-jam-ink/80 via-transparent to-transparent" />
        {hasPreview ? (
          <div className="absolute bottom-4 right-4">
            <Tooltip
              label={
                language === "tr"
                  ? "Üreticinin ses önizlemesini dinle"
                  : "Listen to this creator’s audio preview"
              }
            >
              <button
                type="button"
                onClick={togglePreview}
                className="focus-ring flex h-11 w-11 items-center justify-center rounded-full bg-jam-blue text-jam-ink transition-colors hover:bg-jam-mint"
                aria-label={
                  isPlaying
                    ? `${creator.name} ${language === "tr" ? "portföyünü duraklat" : "pause portfolio"}`
                    : `${creator.name} ${language === "tr" ? "portföyünü oynat" : "play portfolio"}`
                }
              >
                {isPlaying ? <Pause size={18} /> : <Play size={18} fill="currentColor" />}
              </button>
            </Tooltip>
          </div>
        ) : null}
      </div>

      <div className="relative flex flex-1 flex-col p-5 pt-11">
        <SafeImage
          src={creator.avatarUrl}
          alt={creator.name}
          width={68}
          height={68}
          sizes="68px"
          className="absolute -top-9 left-5 h-[68px] w-[68px] rounded-lg border-4 border-jam-surface object-cover"
        />
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <div className="flex items-center gap-1.5">
              <Link href={`/creators/${creator.handle}`} className="focus-ring min-w-0 rounded-sm">
                <h3 className="truncate text-lg font-semibold tracking-tight text-white transition-colors group-hover:text-jam-mint">
                  {creator.name}
                </h3>
              </Link>
              {creator.verified ? (
                <BadgeCheck
                  size={16}
                  className="shrink-0 text-jam-mint"
                  aria-label={language === "tr" ? "Doğrulanmış" : "Verified"}
                />
              ) : null}
            </div>
            <p className="mt-0.5 text-sm text-content-secondary">@{creator.handle}</p>
          </div>
        </div>

        <p className="mt-4 line-clamp-2 min-h-12 text-sm leading-6 text-content-secondary">
          {creator.headline}
        </p>

        <div className="mt-4 flex flex-wrap gap-2">
          {creator.specialties.slice(0, 3).map((specialty) => (
            <span
              key={specialty}
              className="rounded bg-jam-panel px-2 py-1 text-xs font-medium text-content-secondary"
            >
              {specialty}
            </span>
          ))}
        </div>

        {creator.location ? (
          <p className="mt-4 inline-flex items-center gap-1.5 text-xs text-content-secondary">
            <MapPin size={13} aria-hidden />
            {creator.location}
          </p>
        ) : null}
        <div className="flex-1" />
        <div className="mt-4 border-t border-white/10">
          <Link
            href={`/creators/${creator.handle}`}
            className="focus-ring flex min-h-11 items-center justify-between gap-3 text-sm font-semibold text-jam-mint transition-colors hover:text-white"
            aria-label={`${creator.name} ${language === "tr" ? "profilini gör" : "view profile"}`}
          >
            {language === "tr" ? "Profili keşfet" : "Explore profile"}
            <ArrowUpRight size={17} aria-hidden />
          </Link>
        </div>
      </div>
    </article>
  );
}
