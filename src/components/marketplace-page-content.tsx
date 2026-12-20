"use client";

import { Suspense } from "react";
import { MarketplaceExplorer } from "@/components/marketplace-explorer";
import { SectionHeading } from "@/components/section-heading";
import { useI18n } from "@/components/language-provider";
import { Skeleton } from "@/components/ui/surface";

export type MarketplacePageMode = "discover" | "beats" | "services";

export function MarketplacePageContent({
  mode = "discover",
  initialQuery = ""
}: {
  mode?: MarketplacePageMode;
  initialQuery?: string;
}) {
  const { language } = useI18n();
  const tr = language === "tr";
  return (
    <section className="mx-auto w-full max-w-[1440px] px-4 py-10 sm:px-6 lg:px-8">
      <div className="mb-8">
        <SectionHeading
          eyebrow={tr ? "JAMLY PAZAR YERİ" : "JAMLY MARKETPLACE"}
          title={
            mode === "beats"
              ? tr
                ? "Bir sonraki parçanın temelini bul."
                : "Find the foundation of your next track."
              : mode === "services"
                ? tr
                  ? "Doğru uzmanla üret."
                  : "Make it with the right specialist."
                : tr
                  ? "Sesini bul. Birlikte üret."
                  : "Find your sound. Make it together."
          }
          description={
            mode === "services"
              ? tr
                ? "Miks, vokal, prodüksiyon ve daha fazlası. Kapsamı, teslim süresini ve paketleri karşılaştır."
                : "Mixing, vocals, production and more. Compare scope, delivery and packages."
              : tr
                ? "Hazır müzik ürünleri ve projen için özel hizmetler. Dinle, karşılaştır ve doğru üreticiyle buluş."
                : "Ready-made music products and custom services for your project. Listen, compare and meet your next collaborator."
          }
        />
      </div>
      <Suspense fallback={<Skeleton className="h-96 w-full" />}>
        <MarketplaceExplorer mode={mode} initialQuery={initialQuery} />
      </Suspense>
    </section>
  );
}
