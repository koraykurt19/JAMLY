"use client";

import Link from "next/link";
import { use, useEffect, useState } from "react";
import { ListingEditorForm } from "@/components/listing-editor-form";
import { DashboardState } from "@/components/dashboard-state";
import { ErrorNotice } from "@/components/ui/surface";
import { useI18n } from "@/components/language-provider";
import { getSupabaseBrowserClient } from "@/lib/supabase";
import { fetchListing } from "@/lib/supabase-data";
import { useCurrentAccount } from "@/lib/use-current-account";
import type { Listing } from "@/lib/types";

type PageState =
  | { status: "loading" }
  | { status: "ready"; listing: Listing; ownerId: string }
  | { status: "error"; message: string };

export default function CreatorListingEditorPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  const { language } = useI18n();
  const tr = language === "tr";
  const account = useCurrentAccount();
  const profile = account.state.status === "signed-in" ? account.state.profile : null;
  const accountId = profile?.id;
  const activeAccount = profile?.accountStatus === "active";
  const [state, setState] = useState<PageState>({ status: "loading" });
  useEffect(() => {
    const client = getSupabaseBrowserClient();
    if (!client || !accountId || !activeAccount) return;
    let active = true;
    setState({ status: "loading" });
    fetchListing(client, id)
      .then((listing) => {
        if (!listing) throw new Error(tr ? "İlan bulunamadı." : "Listing not found.");
        if (listing.creatorId !== accountId)
          throw new Error(tr ? "Bu ilanı düzenleme yetkin yok." : "You do not own this listing.");
        if (active) setState({ status: "ready", listing, ownerId: accountId });
      })
      .catch((failure) => {
        if (active)
          setState({
            status: "error",
            message:
              failure instanceof Error
                ? failure.message
                : tr
                  ? "İlan yüklenemedi."
                  : "Listing could not be loaded."
          });
      });
    return () => {
      active = false;
    };
  }, [accountId, activeAccount, id, tr]);

  if (account.state.status === "loading") return <DashboardState status="loading" />;
  if (account.state.status === "signed-out") return <DashboardState status="signed-out" />;
  const error =
    account.state.status === "error"
      ? account.state.message
      : account.state.status === "demo"
        ? tr
          ? "İlan düzenlemek için bağlı bir hesaba giriş yap."
          : "Sign in to a connected account to edit a listing."
        : !activeAccount
          ? tr
            ? "Bu hesap ilan düzenleyemez."
            : "This account cannot edit listings."
          : state.status === "error"
            ? state.message
            : "";
  return (
    <section className="mx-auto w-full max-w-5xl px-4 py-10 sm:px-6 lg:px-8">
      <Link
        href="/dashboard/creator"
        className="focus-ring inline-flex min-h-11 items-center rounded-md text-sm font-semibold text-content-secondary hover:text-white"
      >
        ← {tr ? "Üretici paneline dön" : "Back to creator workspace"}
      </Link>
      {error ? (
        <div className="mt-7">
          <ErrorNotice
            title={tr ? "İlan düzenleyici açılamadı" : "Listing editor could not be opened"}
            message={error}
          />
        </div>
      ) : state.status === "ready" && state.ownerId === accountId ? (
        <div className="mt-7">
          <ListingEditorForm
            key={`${state.ownerId}:${state.listing.id}`}
            listing={state.listing}
            isDemo={false}
          />
        </div>
      ) : (
        <DashboardState status="loading" />
      )}
    </section>
  );
}
