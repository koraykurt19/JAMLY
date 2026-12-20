"use client";

import { useEffect, useState } from "react";
import { CommerceListingWizard } from "@/components/commerce-listing-wizard";
import { LegacyUploadListingForm } from "@/components/legacy-upload-listing-form";
import { useI18n } from "@/components/language-provider";
import { Button } from "@/components/ui/button";
import { ErrorNotice, Skeleton } from "@/components/ui/surface";
import { commerceSchemaAvailable } from "@/lib/commerce-data";
import { getSupabaseBrowserClient } from "@/lib/supabase";

export function UploadListingForm({ creatorId }: { creatorId?: string }) {
  const { language } = useI18n();
  const tr = language === "tr";
  const [availability, setAvailability] = useState<"loading" | "available" | "legacy" | "error">(
    creatorId ? "loading" : "available"
  );
  const [previewWizard, setPreviewWizard] = useState(false);
  const [error, setError] = useState("");
  const [retry, setRetry] = useState(0);

  useEffect(() => {
    const client = getSupabaseBrowserClient();
    if (!client || !creatorId) {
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
          setError(failure instanceof Error ? failure.message : "Publishing could not be checked.");
        }
      });
    return () => {
      active = false;
    };
  }, [creatorId, retry]);

  if (availability === "loading")
    return (
      <div
        role="status"
        aria-label={tr ? "Yayınlama araçları yükleniyor" : "Loading publishing tools"}
        className="space-y-4"
      >
        <Skeleton className="h-24 w-full" />
        <Skeleton className="h-64 w-full" />
      </div>
    );
  if (availability === "error")
    return (
      <ErrorNotice
        title={tr ? "Yayınlama araçları yüklenemedi" : "Publishing tools could not be loaded"}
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
      <div className="space-y-6">
        <div className="rounded-lg border border-white/12 bg-jam-panel p-4">
          <p className="text-sm leading-6 text-content-secondary">
            {tr
              ? "Genişletilmiş ürün ve hizmet yayınlama bu çalışma alanında henüz etkin değil. Mevcut beat ve hizmet yayınlama akışın kullanılabilir."
              : "Expanded product and service publishing is not enabled in this workspace yet. Your existing beat and service publishing flow remains available."}
          </p>
          <Button
            className="mt-3"
            variant="secondary"
            onClick={() => setPreviewWizard((value) => !value)}
          >
            {previewWizard
              ? tr
                ? "Mevcut yayınlayıcıyı aç"
                : "Open current publisher"
              : tr
                ? "Ürün ve hizmet taslağı hazırla"
                : "Prepare a product or service draft"}
          </Button>
        </div>
        {previewWizard ? (
          <CommerceListingWizard creatorId={creatorId} persistenceAvailable={false} />
        ) : (
          <LegacyUploadListingForm creatorId={creatorId} />
        )}
      </div>
    );
  return <CommerceListingWizard creatorId={creatorId} />;
}
