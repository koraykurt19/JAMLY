"use client";

import Link from "next/link";
import { useState } from "react";
import { UploadListingForm } from "@/components/upload-listing-form";
import { CommerceListingWizard } from "@/components/commerce-listing-wizard";
import { SectionHeading } from "@/components/section-heading";
import { DashboardState } from "@/components/dashboard-state";
import { ErrorNotice } from "@/components/ui/surface";
import { Button } from "@/components/ui/button";
import { useI18n } from "@/components/language-provider";
import { useCurrentAccount } from "@/lib/use-current-account";

export default function UploadListingPage() {
  const { language, t } = useI18n();
  const account = useCurrentAccount();
  const [prepareDraft, setPrepareDraft] = useState(false);
  const tr = language === "tr";
  const profile = account.state.status === "signed-in" ? account.state.profile : null;
  if (account.state.status === "loading") return <DashboardState status="loading" />;
  if (account.state.status === "signed-out")
    return (
      <>
        <DashboardState status="signed-out" />
        <section className="mx-auto w-full max-w-5xl px-4 pb-12 sm:px-6 lg:px-8">
          <div className="rounded-lg border border-white/12 bg-jam-surface p-5 sm:p-7">
            <h2 className="text-xl font-semibold text-white">
              {tr ? "Önce fikrini hazırla." : "Prepare your idea first."}
            </h2>
            <p className="mt-2 max-w-2xl text-sm leading-6 text-content-secondary">
              {tr
                ? "Giriş yapmadan metin taslağı hazırlayabilir ve seçtiğin dosyaları bu tarayıcıda önizleyebilirsin. Dosyalar yüklenmez ve ilan yayınlanmaz; bu taslak hesabına otomatik aktarılmaz."
                : "Prepare a text draft and preview selected files in this browser before signing in. Files are not uploaded and no listing is published; this draft is not automatically transferred to an account."}
            </p>
            <Button
              className="mt-4"
              variant="secondary"
              onClick={() => setPrepareDraft((value) => !value)}
            >
              {prepareDraft
                ? tr
                  ? "Taslağı gizle"
                  : "Hide browser draft"
                : tr
                  ? "Tarayıcı taslağı hazırla"
                  : "Prepare a browser draft"}
            </Button>
            {prepareDraft ? (
              <div className="mt-7 border-t border-white/10 pt-7">
                <CommerceListingWizard persistenceAvailable={false} />
              </div>
            ) : null}
          </div>
        </section>
      </>
    );
  return (
    <section className="mx-auto w-full max-w-5xl px-4 py-12 sm:px-6 lg:px-8">
      <SectionHeading
        eyebrow={t("uploadEyebrow")}
        title={
          tr
            ? "Sesini bir ürüne veya hizmete dönüştür."
            : "Turn your sound into a product or service."
        }
        description={
          tr
            ? "Hazır müzik dosyalarını lisansla veya müşteriye özel bir hizmet sun. Taslağını adım adım hazırla."
            : "License ready-made music files or offer work tailored to a client's project. Prepare your listing one step at a time."
        }
      />
      <div className="mt-10 rounded-lg border border-white/10 bg-jam-surface p-4 sm:p-7">
        {account.state.status === "error" ? (
          <ErrorNotice
            title={tr ? "Hesap doğrulanamadı" : "Account could not be verified"}
            message={account.state.message}
          />
        ) : profile && profile.accountStatus !== "active" ? (
          <ErrorNotice
            title={tr ? "Bu hesap ilan yayınlayamaz" : "This account cannot publish listings"}
            action={
              <Link
                href="/account/settings"
                className="focus-ring inline-flex min-h-11 items-center text-jam-mint"
              >
                {tr ? "Hesap ayarları" : "Account settings"}
              </Link>
            }
          />
        ) : (
          <UploadListingForm key={profile?.id ?? "demo"} creatorId={profile?.id} />
        )}
      </div>
    </section>
  );
}
