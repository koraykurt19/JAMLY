"use client";

import { Archive, Eye, EyeOff, Loader2 } from "lucide-react";
import { useEffect, useState } from "react";
import { useI18n } from "@/components/language-provider";
import { getSupabaseBrowserClient } from "@/lib/supabase";
import { setListingActiveState } from "@/lib/supabase-data";
import { commerceSchemaAvailable, setCommerceListingStatus } from "@/lib/commerce-data";
import { assertPrivateDeliverables } from "@/lib/commerce-security-client";
import type { CommerceStatus } from "@/lib/listing-commerce";

export function ListingVisibilityControl({
  listingId,
  isActive,
  exclusiveSold,
  isDemo,
  status,
  requiresPrivateDelivery = true,
  onChanged
}: {
  listingId: string;
  isActive: boolean;
  exclusiveSold: boolean;
  isDemo: boolean;
  status?: CommerceStatus;
  requiresPrivateDelivery?: boolean;
  onChanged: () => void;
}) {
  const { language } = useI18n();
  const tr = language === "tr";
  const [loading, setLoading] = useState(false);
  const [message, setMessage] = useState("");
  const [expanded, setExpanded] = useState(false);
  useEffect(() => {
    const client = getSupabaseBrowserClient();
    if (!client || isDemo) return;
    let active = true;
    commerceSchemaAvailable(client)
      .then((available) => {
        if (active) setExpanded(available);
      })
      .catch(() => undefined);
    return () => {
      active = false;
    };
  }, [isDemo, listingId]);

  async function change(nextStatus: CommerceStatus) {
    if (loading || (exclusiveSold && nextStatus === "published")) return;
    if (isDemo) {
      setMessage(
        tr ? "Demo modunda değişiklikler kaydedilmez." : "Changes are not saved in demo mode."
      );
      return;
    }
    const client = getSupabaseBrowserClient();
    if (!client) return;
    setLoading(true);
    setMessage("");
    try {
      if (nextStatus === "published" && requiresPrivateDelivery)
        await assertPrivateDeliverables(client);
      if (await commerceSchemaAvailable(client))
        await setCommerceListingStatus(client, listingId, nextStatus);
      else if (nextStatus !== "archived")
        await setListingActiveState(client, listingId, nextStatus === "published");
      else
        throw new Error(
          tr
            ? "Arşivleme bu çalışma alanında henüz etkin değil."
            : "Archiving is not enabled in this workspace yet."
        );
      onChanged();
    } catch (failure) {
      setMessage(
        failure instanceof Error
          ? failure.message
          : tr
            ? "İlan güncellenemedi."
            : "Listing could not be updated."
      );
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="flex flex-col items-start gap-2 sm:items-end">
      <div className="flex flex-wrap justify-end gap-2">
        <button
          type="button"
          onClick={() => void change(isActive ? "draft" : "published")}
          disabled={loading || exclusiveSold}
          className="focus-ring inline-flex min-h-11 items-center gap-2 rounded-md border border-white/12 bg-black/20 px-3 text-xs font-bold text-content-secondary transition hover:border-jam-blue/55 hover:bg-jam-blue/10 hover:text-white disabled:cursor-not-allowed disabled:opacity-45"
        >
          {loading ? (
            <Loader2 size={15} className="animate-spin" />
          ) : isActive ? (
            <EyeOff size={15} />
          ) : (
            <Eye size={15} />
          )}
          {exclusiveSold
            ? tr
              ? "Exclusive satıldı"
              : "Exclusive sold"
            : isActive
              ? tr
                ? "Yayından kaldır"
                : "Unpublish"
              : tr
                ? "Yayınla"
                : "Publish"}
        </button>
        {expanded && status !== "archived" ? (
          <button
            type="button"
            onClick={() => void change("archived")}
            disabled={loading}
            className="focus-ring inline-flex min-h-11 items-center gap-2 rounded-md border border-white/12 px-3 text-xs font-semibold text-content-secondary hover:bg-white/5 disabled:opacity-45"
          >
            <Archive size={15} />
            {tr ? "Arşivle" : "Archive"}
          </button>
        ) : null}
      </div>
      {status === "archived" ? (
        <p className="text-xs text-content-secondary">{tr ? "Arşivde" : "Archived"}</p>
      ) : null}
      {message ? (
        <p role="alert" className="max-w-64 text-xs leading-5 text-jam-danger">
          {message}
        </p>
      ) : null}
    </div>
  );
}
