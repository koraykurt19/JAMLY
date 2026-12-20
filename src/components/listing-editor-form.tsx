"use client";

import { useEffect, useState } from "react";
import { CommerceListingWizard } from "@/components/commerce-listing-wizard";
import { LegacyListingEditorForm } from "@/components/legacy-listing-editor-form";
import { useI18n } from "@/components/language-provider";
import { Button } from "@/components/ui/button";
import { ErrorNotice, Skeleton } from "@/components/ui/surface";
import { commerceSchemaAvailable } from "@/lib/commerce-data";
import { getSupabaseBrowserClient } from "@/lib/supabase";
import type { Listing } from "@/lib/types";

export function ListingEditorForm({ listing, isDemo }: { listing: Listing; isDemo: boolean }) {
  const { language } = useI18n();
  const tr = language === "tr";
  const [availability, setAvailability] = useState<"loading" | "available" | "legacy" | "error">(
    "loading"
  );
  const [error, setError] = useState("");
  const [retry, setRetry] = useState(0);
  useEffect(() => {
    const client = getSupabaseBrowserClient();
    if (!client || isDemo) {
      setAvailability("available");
      return;
    }
    let active = true;
    setAvailability("loading");
    commerceSchemaAvailable(client)
      .then((available) => {
        if (active) setAvailability(available ? "available" : "legacy");
      })
      .catch((failure) => {
        if (active) {
          setAvailability("error");
          setError(
            failure instanceof Error ? failure.message : "Listing editor could not be checked."
          );
        }
      });
    return () => {
      active = false;
    };
  }, [isDemo, listing.id, retry]);
  if (availability === "loading")
    return (
      <div
        role="status"
        aria-label={tr ? "Düzenleyici yükleniyor" : "Loading editor"}
        className="space-y-4"
      >
        <Skeleton className="h-24 w-full" />
        <Skeleton className="h-64 w-full" />
      </div>
    );
  if (availability === "error")
    return (
      <ErrorNotice
        title={tr ? "Düzenleyici yüklenemedi" : "Editor could not be loaded"}
        message={error}
        action={
          <Button variant="secondary" onClick={() => setRetry((value) => value + 1)}>
            {tr ? "Tekrar dene" : "Try again"}
          </Button>
        }
      />
    );
  if (availability === "legacy")
    return (
      <div className="space-y-4">
        <p className="rounded-lg border border-white/12 bg-jam-panel p-4 text-sm leading-6 text-content-secondary">
          {tr
            ? "Bu çalışma alanında genişletilmiş ilan seçenekleri henüz etkin değil. Mevcut ilan bilgilerini ve görünürlüğü düzenlemeye devam edebilirsin."
            : "Expanded listing options are not enabled in this workspace yet. Existing listing details and visibility can still be edited."}
        </p>
        <LegacyListingEditorForm listing={listing} isDemo={isDemo} />
      </div>
    );
  return (
    <CommerceListingWizard
      key={listing.id}
      creatorId={isDemo ? undefined : listing.creatorId}
      listing={listing}
    />
  );
}
