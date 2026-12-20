"use client";

import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { LockKeyhole, PackageCheck } from "lucide-react";
import { useI18n } from "@/components/language-provider";
import { SandboxPaymentPanel } from "@/components/sandbox-payment-panel";
import { SafeImage } from "@/components/safe-image";
import { Button } from "@/components/ui/button";
import { CheckboxField } from "@/components/ui/field";
import { ErrorNotice } from "@/components/ui/surface";
import { getListingCommerce } from "@/lib/listing-commerce";
import { createProductOrder } from "@/lib/commerce-data";
import { assertPrivateDeliverables } from "@/lib/commerce-security-client";
import { currency } from "@/lib/format";
import { getSupabaseBrowserClient } from "@/lib/supabase";
import { useCurrentAccount } from "@/lib/use-current-account";
import type { Listing } from "@/lib/types";

export function ProductCheckout({ listing }: { listing: Listing }) {
  const account = useCurrentAccount();
  const params = useSearchParams();
  const requestedPackage = params.get("package") || null;
  const identity =
    account.state.status === "signed-in"
      ? `${account.state.profile.id}:${account.state.profile.accountStatus}`
      : account.state.status;
  return (
    <ProductCheckoutSession
      key={`${listing.id}:${requestedPackage ?? ""}:${identity}`}
      listing={listing}
      requestedPackage={requestedPackage}
      account={account}
    />
  );
}

function ProductCheckoutSession({
  listing,
  requestedPackage,
  account
}: {
  listing: Listing;
  requestedPackage: string | null;
  account: ReturnType<typeof useCurrentAccount>;
}) {
  const { language, currencyCode, usdTryRate } = useI18n();
  const tr = language === "tr";
  const commerce = getListingCommerce(listing);
  const [packageId, setPackageId] = useState<string | null>(() => requestedPackage || null);
  const selectedPackage = commerce.packages.find((item) => item.id === packageId);
  const invalidPackage = Boolean(packageId && !selectedPackage);
  const [accepted, setAccepted] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [order, setOrder] = useState<{
    id: string;
    owner: string;
    paid: boolean;
    generation: number;
  } | null>(null);
  const operation = useRef(0);
  const active =
    account.state.status === "signed-in" && account.state.profile.accountStatus === "active";
  const owner = active && account.state.status === "signed-in" ? account.state.profile.id : null;
  const available =
    commerce.kind === "product" &&
    commerce.status === "published" &&
    listing.isActive &&
    !listing.exclusiveSold;
  const visibleOrder = order?.owner === owner ? order : null;
  const price = selectedPackage?.price ?? listing.price;

  useEffect(() => {
    operation.current += 1;
    setBusy(false);
    setError("");
    setAccepted(false);
    setOrder(null);
    return () => {
      operation.current += 1;
    };
  }, [owner]);

  async function purchase() {
    if (
      busy ||
      !active ||
      !owner ||
      !accepted ||
      invalidPackage ||
      !available ||
      owner === listing.creatorId
    )
      return;
    const client = getSupabaseBrowserClient();
    if (!client) {
      setError(tr ? "Satın almak için giriş yapın." : "Sign in to purchase.");
      return;
    }
    const generation = ++operation.current;
    setBusy(true);
    setError("");
    try {
      await assertPrivateDeliverables(client);
      if (generation !== operation.current) return;
      const id = await createProductOrder(client, listing.id, packageId, true, owner);
      if (generation === operation.current) setOrder({ id, owner, paid: false, generation });
    } catch (failure) {
      if (generation === operation.current)
        setError(
          failure instanceof Error
            ? failure.message
            : tr
              ? "Sipariş oluşturulamadı."
              : "Order could not be created."
        );
    } finally {
      if (generation === operation.current) setBusy(false);
    }
  }

  return (
    <section className="mx-auto w-full max-w-5xl px-4 py-10 sm:px-6">
      <Link
        href={`/listing/${listing.id}`}
        className="focus-ring inline-flex min-h-11 items-center rounded-sm text-sm text-content-secondary"
      >
        ← {tr ? "İlana dön" : "Back to listing"}
      </Link>
      <h1 className="mt-5 text-3xl font-semibold tracking-tight">
        {tr ? "Ürün lisansını incele" : "Review your product license"}
      </h1>
      <div className="mt-8 grid gap-7 lg:grid-cols-[minmax(0,1fr)_340px]">
        <div className="space-y-6">
          <div className="flex gap-4 rounded-lg border border-white/12 bg-jam-panel p-5">
            <SafeImage
              src={listing.coverImageUrl}
              alt={listing.title}
              width={88}
              height={88}
              className="h-[88px] w-[88px] shrink-0 rounded-md object-cover"
            />
            <div className="min-w-0">
              <h2 className="text-xl font-semibold">{listing.title}</h2>
              <Link
                href={`/creators/${listing.creatorHandle}`}
                className="focus-ring mt-2 inline-flex min-h-11 items-center rounded-sm text-sm text-jam-mint"
              >
                @{listing.creatorHandle}
              </Link>
            </div>
          </div>
          {commerce.packages.length ? (
            <fieldset className="space-y-3">
              <legend className="mb-3 text-base font-semibold">
                {tr ? "Paket seçimi" : "Choose a package"}
              </legend>
              <label
                className={`flex cursor-pointer items-center gap-3 rounded-lg border p-4 ${packageId === null ? "border-jam-blue bg-jam-blue/8" : "border-white/12 bg-jam-panel"}`}
              >
                <input
                  type="radio"
                  name="product-package"
                  checked={packageId === null}
                  disabled={!!visibleOrder || busy}
                  onChange={() => {
                    setPackageId(null);
                    setAccepted(false);
                  }}
                  className="focus-ring h-4 w-4 accent-jam-blue"
                />
                <span className="flex flex-1 flex-wrap justify-between gap-2 text-sm font-semibold">
                  <span>{commerce.licenseName || (tr ? "Standart ürün" : "Standard product")}</span>
                  <span>{currency(listing.price, language, currencyCode, usdTryRate)}</span>
                </span>
              </label>
              {commerce.packages.map((item) => (
                <label
                  key={item.id}
                  className={`flex cursor-pointer items-start gap-3 rounded-lg border p-4 ${packageId === item.id ? "border-jam-blue bg-jam-blue/8" : "border-white/12 bg-jam-panel"}`}
                >
                  <input
                    type="radio"
                    name="product-package"
                    value={item.id}
                    checked={packageId === item.id}
                    disabled={!!visibleOrder || busy}
                    onChange={() => {
                      setPackageId(item.id);
                      setAccepted(false);
                    }}
                    className="focus-ring mt-1 h-4 w-4 accent-jam-blue"
                  />
                  <span className="min-w-0 flex-1">
                    <span className="flex flex-wrap justify-between gap-2 font-semibold">
                      <span>{item.name}</span>
                      <span>{currency(item.price, language, currencyCode, usdTryRate)}</span>
                    </span>
                    <span className="mt-2 block text-sm leading-6 text-content-secondary">
                      {item.description}
                    </span>
                    {item.features.length ? (
                      <span className="mt-2 block text-xs leading-6 text-content-secondary">
                        {item.features.join(" · ")}
                      </span>
                    ) : null}
                  </span>
                </label>
              ))}
            </fieldset>
          ) : null}
          <div className="rounded-lg border border-white/12 p-5">
            <h2 className="font-semibold">
              {commerce.licenseName || (tr ? "Ürün lisansı" : "Product license")}
            </h2>
            <p className="mt-3 whitespace-pre-wrap text-sm leading-7 text-content-secondary">
              {commerce.licenseTerms ||
                (tr
                  ? "Satın almadan önce lisans koşullarını üreticiden isteyin."
                  : "Ask the creator for license terms before purchasing.")}
            </p>
            <p className="mt-4 text-sm text-content-secondary">
              {tr ? "Dosya biçimleri" : "File formats"}: {commerce.fileFormats.join(", ") || "—"}
            </p>
          </div>
        </div>
        <aside className="h-fit rounded-lg border border-white/12 bg-jam-panel p-5 lg:sticky lg:top-24">
          <PackageCheck size={24} className="text-jam-mint" />
          <p className="mt-4 text-sm text-content-secondary">
            {tr ? "Sipariş toplamı" : "Order total"}
          </p>
          <p className="mt-2 text-3xl font-semibold">
            {currency(price, language, currencyCode, usdTryRate)}
          </p>
          <p className="mt-2 text-xs leading-5 text-content-secondary">
            {tr
              ? "Fiyatlar USD olarak belirlenir; diğer para birimleri gösterim içindir."
              : "Prices are set in USD; other currencies are display conversions."}
          </p>
          {invalidPackage ? (
            <p role="alert" className="mt-5 text-sm text-jam-danger">
              {tr
                ? "Bu paket bulunamadı. Geçerli bir paket seçin."
                : "This package no longer exists. Select a current package."}
            </p>
          ) : null}
          {!available ? (
            <p className="mt-5 text-sm text-jam-warning">
              {tr ? "Bu ürün şu anda satışta değil." : "This product is not currently available."}
            </p>
          ) : null}
          {owner === listing.creatorId ? (
            <p className="mt-5 text-sm text-jam-warning">
              {tr ? "Kendi ürününüzü satın alamazsınız." : "You cannot purchase your own product."}
            </p>
          ) : account.state.status === "signed-in" && !active ? (
            <p role="status" className="mt-5 text-sm leading-6 text-jam-warning">
              {tr
                ? "Bu hesap şu anda satın alma yapamaz."
                : "This account cannot make purchases at the moment."}
            </p>
          ) : account.state.status === "error" ? (
            <div className="mt-5">
              <p role="alert" className="text-sm leading-6 text-jam-danger">
                {tr
                  ? "Hesap durumu doğrulanamadı. Lütfen tekrar deneyin."
                  : "Account status could not be verified. Please retry."}
              </p>
              <Button variant="secondary" className="mt-3" onClick={() => void account.refresh()}>
                {tr ? "Tekrar dene" : "Retry"}
              </Button>
            </div>
          ) : !owner && account.state.status !== "loading" ? (
            <Link
              href={`/auth/sign-in?next=${encodeURIComponent(`/checkout/${listing.id}${packageId ? `?package=${encodeURIComponent(packageId)}` : ""}`)}`}
              className="focus-ring mt-5 inline-flex min-h-11 w-full items-center justify-center gap-2 rounded-md bg-jam-blue px-4 font-semibold text-jam-ink"
            >
              <LockKeyhole size={16} />
              {tr ? "Satın almak için giriş yap" : "Sign in to purchase"}
            </Link>
          ) : visibleOrder ? (
            visibleOrder.paid ? (
              <Link
                href={`/orders/${visibleOrder.id}`}
                className="focus-ring mt-5 inline-flex min-h-11 w-full items-center justify-center rounded-md bg-jam-blue px-4 font-semibold text-jam-ink"
              >
                {tr ? "Siparişi görüntüle" : "View order"}
              </Link>
            ) : (
              <>
                <p role="status" className="mt-5 text-sm leading-6 text-content-secondary">
                  {tr
                    ? "Sipariş oluşturuldu. İndirme erişimi ödeme onayından sonra açılır."
                    : "Order created. Downloads unlock after payment is confirmed."}
                </p>
                <SandboxPaymentPanel
                  orderId={visibleOrder.id}
                  onPaid={() => {
                    if (operation.current !== visibleOrder.generation) return;
                    setOrder((current) =>
                      current?.owner === owner &&
                      current.id === visibleOrder.id &&
                      current.generation === visibleOrder.generation
                        ? { ...current, paid: true }
                        : current
                    );
                  }}
                />
              </>
            )
          ) : (
            <div className="mt-4">
              <CheckboxField
                checked={accepted}
                onChange={setAccepted}
                label={
                  tr
                    ? "Ürün lisansını okudum ve kabul ediyorum."
                    : "I have read and accept the product license."
                }
              />
              <Button
                fullWidth
                loading={busy || account.state.status === "loading"}
                disabled={
                  !active ||
                  !available ||
                  invalidPackage ||
                  !accepted ||
                  !commerce.licenseTerms.trim()
                }
                onClick={() => void purchase()}
              >
                {tr ? "Siparişi oluştur" : "Create order"}
              </Button>
            </div>
          )}
          {error ? (
            <div className="mt-4">
              <ErrorNotice
                title={tr ? "Sipariş tamamlanamadı" : "Order could not be completed"}
                message={error}
              />
            </div>
          ) : null}
        </aside>
      </div>
    </section>
  );
}
