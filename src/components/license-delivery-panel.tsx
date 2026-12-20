"use client";

import { Check, Clock3, Download, Loader2, PackageCheck, ShieldCheck } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { useI18n } from "@/components/language-provider";
import { getSupabaseBrowserClient } from "@/lib/supabase";
import { type OrderSummary } from "@/lib/supabase-data";
import type { BeatLicenseTier, Listing } from "@/lib/types";
import { purchasedLicensePresentation } from "@/lib/purchased-license";
import { purchasedDeliveryUrl } from "@/lib/commerce-security-client";

export function LicenseDeliveryPanel({
  order,
  listing
}: {
  order: OrderSummary;
  listing: Listing | null;
}) {
  const { language, t } = useI18n();
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const generation = useRef(0);
  const identity = useRef<string | null | undefined>(undefined);

  useEffect(() => {
    const client = getSupabaseBrowserClient();
    if (!client) return;
    const { data } = client.auth.onAuthStateChange((_event, session) => {
      const next = session?.user.id ?? null;
      if (identity.current !== undefined && identity.current !== next) {
        generation.current += 1;
        setLoading(false);
        setError("");
      }
      identity.current = next;
    });
    return () => {
      generation.current += 1;
      data.subscription.unsubscribe();
    };
  }, [order.id]);

  if (order.licenseTier === "service") {
    return null;
  }

  const tier = order.licenseTier satisfies BeatLicenseTier;
  const purchased = purchasedLicensePresentation(order.licenseSnapshot, listing, tier, language);
  const { tieredBeat, name, files } = purchased;

  if (order.paymentStatus !== "paid" || order.statusCode === "cancelled") {
    return (
      <div className="rounded-lg border border-jam-gold/25 bg-jam-gold/10 p-5">
        <div className="flex items-start gap-3">
          <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-md bg-jam-gold/15 text-jam-gold">
            <Clock3 size={20} />
          </span>
          <div>
            <p className="text-xs font-semibold uppercase text-jam-gold">
              {order.statusCode === "cancelled"
                ? language === "tr"
                  ? "Sipariş iptal edildi"
                  : "Order cancelled"
                : language === "tr"
                  ? "Ödeme bekleniyor"
                  : "Awaiting payment"}
            </p>
            <h2 className="mt-1 text-lg font-semibold text-white">{name}</h2>
            <p className="mt-2 text-sm leading-6 text-white/52">
              {language === "tr"
                ? "Teslim paketi yalnızca ödeme durumu onaylandıktan sonra açılır."
                : "The delivery package unlocks only after the payment status is confirmed."}
            </p>
          </div>
        </div>
      </div>
    );
  }

  async function downloadPackage() {
    const client = getSupabaseBrowserClient();
    if (!client) {
      setError(t("deliveryUnavailable"));
      return;
    }

    setLoading(true);
    setError("");
    const operation = ++generation.current;
    try {
      const { data: before } = await client.auth.getUser();
      if (!before.user || operation !== generation.current) return;
      identity.current = before.user.id;
      const signedUrl = await purchasedDeliveryUrl(client, order.id);
      const { data: after } = await client.auth.getUser();
      if (operation !== generation.current || after.user?.id !== before.user.id) return;
      const anchor = document.createElement("a");
      anchor.href = signedUrl;
      anchor.download = "";
      anchor.rel = "noopener noreferrer";
      document.body.appendChild(anchor);
      anchor.click();
      anchor.remove();
    } catch (downloadError) {
      if (operation !== generation.current) return;
      setError(
        `${t("downloadError")}: ${
          downloadError instanceof Error ? downloadError.message : t("unknownError")
        }`
      );
    } finally {
      if (operation === generation.current) setLoading(false);
    }
  }

  return (
    <div className="rounded-lg border border-jam-blue/25 bg-jam-blue/10 p-5">
      <div className="flex items-start gap-3">
        <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-md bg-jam-blue/15 text-jam-blue">
          <PackageCheck size={20} />
        </span>
        <div>
          <p className="text-xs font-semibold uppercase tracking-[0.18em] text-jam-blue">
            {t("licensePurchased")}
          </p>
          <h2 className="mt-1 text-lg font-semibold text-white">{name}</h2>
          {purchased.qualifier ? (
            <p className="mt-1 text-sm text-white/52">{purchased.qualifier}</p>
          ) : null}
        </div>
      </div>

      <div className="mt-4 grid gap-2">
        {files.map((file) => (
          <span key={file} className="flex items-center gap-2 text-sm text-white/64">
            <Check size={14} className="text-jam-mint" />
            {file}
          </span>
        ))}
      </div>

      <div className="mt-4 flex items-center gap-2 text-xs text-white/40">
        <ShieldCheck size={14} />
        {t("licenseVersion")}: {order.licenseTermsVersion ?? "-"}
      </div>

      {
        <button
          type="button"
          onClick={downloadPackage}
          disabled={loading}
          className="focus-ring mt-5 inline-flex w-full items-center justify-center gap-2 rounded-full bg-jam-mint px-5 py-3 text-sm font-bold text-black transition hover:bg-white disabled:cursor-not-allowed disabled:opacity-60"
        >
          {loading ? <Loader2 size={17} className="animate-spin" /> : <Download size={17} />}
          {loading ? t("preparingDownload") : t("downloadPackage")}
        </button>
      }

      {error ? <p className="mt-3 text-sm leading-6 text-red-300">{error}</p> : null}
      {purchased.terms ? (
        <details className="mt-4 text-sm leading-6 text-content-secondary">
          <summary className="focus-ring cursor-pointer">
            {language === "tr" ? "Satın alınan lisans koşulları" : "Purchased license terms"}
          </summary>
          <p className="mt-3 whitespace-pre-wrap">{purchased.terms}</p>
        </details>
      ) : null}
      {tieredBeat ? (
        <p className="mt-4 text-xs leading-5 text-white/38">{purchased.legalNotice}</p>
      ) : null}
    </div>
  );
}
