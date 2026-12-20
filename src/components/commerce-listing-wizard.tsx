"use client";

/* eslint-disable @next/next/no-img-element -- Local selected-file previews use blob URLs. */

import Link from "next/link";
import {
  ArrowLeft,
  ArrowRight,
  Check,
  FileAudio,
  FileImage,
  Plus,
  Save,
  Trash2,
  Upload
} from "lucide-react";
import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import { useI18n } from "@/components/language-provider";
import { Button } from "@/components/ui/button";
import { Field, NativeSelect, TextArea, TextInput } from "@/components/ui/field";
import { ErrorNotice, SuccessNotice } from "@/components/ui/surface";
import { getSupabaseBrowserClient } from "@/lib/supabase";
import { assertPrivateDeliverables } from "@/lib/commerce-security-client";
import { saveCommerceListing, setCommerceListingStatus } from "@/lib/commerce-data";
import {
  FILE_FORMATS,
  MUSICAL_KEYS,
  PRODUCT_CATEGORIES,
  SERVICE_CATEGORIES,
  VOCAL_TYPES,
  commerceCategoryLabel,
  getListingCommerce,
  validateCommerceListing,
  type CommerceStatus
} from "@/lib/listing-commerce";
import { beatLicenseTiers, getBeatLicenseCopy } from "@/lib/beat-licenses";
import { currency } from "@/lib/format";
import type { Listing } from "@/lib/types";
import {
  buildListingWizardInput,
  createListingWizardValues,
  displayListingPrice,
  listingDraftKey,
  listingHasMusicalFields,
  listingHasVocalFields,
  localizeListingWizardError,
  readListingDraft,
  toListingUsd,
  type ListingWizardDraft,
  type ListingWizardValues
} from "@/lib/listing-wizard";
import {
  listingAssetAccept,
  listingAssetMaxMegabytes,
  uploadListingAssets,
  validateListingAsset,
  type ListingAssetKind,
  type ListingUploadProgress,
  type UploadedListingAsset
} from "@/lib/listing-uploads";

const stepsEn = ["Overview", "Media & music", "Pricing & delivery", "Review & publish"];
const stepsTr = ["Genel bilgiler", "Medya ve müzik", "Fiyat ve teslim", "İncele ve yayınla"];
const assetNames: Record<ListingAssetKind, [string, string]> = {
  preview: ["Public audio preview", "Herkese açık ses önizlemesi"],
  cover: ["Cover artwork", "Kapak görseli"],
  mp3: ["Private MP3 license file", "Özel MP3 lisans dosyası"],
  unlimited: ["Private unlimited license ZIP", "Özel unlimited lisans ZIP paketi"],
  exclusive: ["Private exclusive license ZIP", "Özel exclusive lisans ZIP paketi"],
  product: ["Private product ZIP", "Özel ürün ZIP paketi"]
};

export function CommerceListingWizard({
  creatorId,
  listing,
  persistenceAvailable = true
}: {
  creatorId?: string;
  listing?: Listing;
  persistenceAvailable?: boolean;
}) {
  const { currencyCode, language, usdTryRate } = useI18n();
  const tr = language === "tr";
  const id = useId();
  const [values, setValues] = useState(() =>
    createListingWizardValues(currencyCode, usdTryRate, listing)
  );
  const [listingId, setListingId] = useState(() => listing?.id ?? crypto.randomUUID());
  const [status, setStatus] = useState<CommerceStatus>(() =>
    listing ? getListingCommerce(listing).status : "draft"
  );
  const [step, setStep] = useState(0);
  const [files, setFiles] = useState<Partial<Record<ListingAssetKind, File>>>({});
  const [previews, setPreviews] = useState({
    preview: listing?.audioPreviewUrl ?? "",
    cover: listing?.coverImageUrl ?? ""
  });
  const [savedDraft, setSavedDraft] = useState<ListingWizardDraft | null>(null);
  const [draftReady, setDraftReady] = useState(false);
  const [localSaved, setLocalSaved] = useState(false);
  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState<ListingUploadProgress | null>(null);
  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");
  const [savedRemotely, setSavedRemotely] = useState(false);
  const [dirty, setDirty] = useState(false);
  const active = useRef(true);
  const uploadController = useRef<AbortController | null>(null);
  const objectUrls = useRef(new Set<string>());
  const [confirmedAssets, setConfirmedAssets] = useState<UploadedListingAsset[]>([]);
  const errorSummary = useRef<HTMLDivElement>(null);
  const draftKey = listingDraftKey(creatorId, listing?.id);
  const pricingRate = values.priceRate;
  const isBeat = values.kind === "product" && values.category === "beats";
  const isVocal = listingHasVocalFields(values.category);
  const isMusical = listingHasMusicalFields(values.kind, values.category);
  const canPersist = Boolean(creatorId && persistenceAvailable);
  const stepNames = tr ? stepsTr : stepsEn;
  const reviewPrices = (
    isBeat
      ? [values.nonExclusive, values.unlimited, values.exclusive]
      : [
          values.price,
          ...(values.kind === "service" ? values.packages.map((item) => item.price) : [])
        ]
  )
    .map((value) => toListingUsd(value, values.priceCurrency, pricingRate))
    .filter((value) => Number.isFinite(value) && value > 0);
  const reviewStartingPrice = reviewPrices.length ? Math.min(...reviewPrices) : 0;

  useEffect(() => {
    active.current = true;
    const previewsToRevoke = objectUrls.current;
    try {
      setSavedDraft(readListingDraft(localStorage.getItem(draftKey), creatorId));
    } catch {
      /* Browser storage can be unavailable. */
    }
    setDraftReady(true);
    return () => {
      active.current = false;
      uploadController.current?.abort();
      previewsToRevoke.forEach((url) => URL.revokeObjectURL(url));
    };
  }, [creatorId, draftKey]);

  useEffect(() => {
    if (!draftReady || !dirty) return;
    const timer = window.setTimeout(() => {
      try {
        localStorage.setItem(
          draftKey,
          JSON.stringify({
            version: 1,
            ownerId: creatorId ?? "demo",
            listingId,
            updatedAt: new Date().toISOString(),
            values
          } satisfies ListingWizardDraft)
        );
        setDirty(false);
        setLocalSaved(true);
      } catch {
        setLocalSaved(false);
      }
    }, 700);
    return () => window.clearTimeout(timer);
  }, [creatorId, dirty, draftKey, draftReady, listingId, values]);

  function update<Key extends keyof ListingWizardValues>(
    key: Key,
    value: ListingWizardValues[Key]
  ) {
    setDirty(true);
    setLocalSaved(false);
    setValues((current) => ({ ...current, [key]: value }));
  }

  function changeCurrency(next: "USD" | "TRY") {
    const convert = (value: string) =>
      value.trim()
        ? displayListingPrice(
            toListingUsd(value, values.priceCurrency, pricingRate),
            next,
            usdTryRate
          )
        : "";
    setDirty(true);
    setValues((current) => ({
      ...current,
      priceCurrency: next,
      priceRate: usdTryRate,
      price: convert(current.price),
      nonExclusive: convert(current.nonExclusive),
      unlimited: convert(current.unlimited),
      exclusive: convert(current.exclusive),
      packages: current.packages.map((item) => ({ ...item, price: convert(item.price) }))
    }));
  }

  function changeKind(kind: ListingWizardValues["kind"]) {
    setDirty(true);
    setValues((current) => {
      const defaults = createListingWizardValues(current.priceCurrency, usdTryRate);
      return {
        ...current,
        kind,
        category: kind === "product" ? "beats" : "mixing-mastering",
        licenseName: kind === "product" ? defaults.licenseName : "",
        licenseTerms: kind === "product" ? defaults.licenseTerms : "",
        fileFormats: kind === "product" ? defaults.fileFormats : [],
        packages: [],
        vocalType: ""
      };
    });
  }

  function changeCategory(category: ListingWizardValues["category"]) {
    setDirty(true);
    setValues((current) => {
      const defaults = createListingWizardValues(current.priceCurrency, usdTryRate);
      const changesBeatModel = (current.category === "beats") !== (category === "beats");
      return {
        ...current,
        category,
        vocalType: listingHasVocalFields(category) ? current.vocalType : "",
        ...(changesBeatModel
          ? {
              licenseName: category === "beats" ? defaults.licenseName : "",
              licenseTerms: category === "beats" ? defaults.licenseTerms : "",
              fileFormats: category === "beats" ? defaults.fileFormats : []
            }
          : {})
      };
    });
  }

  function selectFile(kind: ListingAssetKind, file: File | null) {
    if (file) {
      const failure = validateListingAsset(kind, file);
      if (failure) {
        setError(
          tr
            ? `Dosya kabul edilmedi. ${listingAssetAccept(kind)} biçiminde, boş olmayan ve ${listingAssetMaxMegabytes(kind)} MiB sınırını aşmayan bir dosya seç.`
            : `File not accepted. Choose a nonempty ${listingAssetAccept(kind)} file no larger than ${listingAssetMaxMegabytes(kind)} MiB.`
        );
        return;
      }
    }
    setError("");
    setFiles((current) => ({ ...current, [kind]: file ?? undefined }));
    if (kind === "preview" || kind === "cover") {
      const previous = previews[kind];
      if (objectUrls.current.has(previous)) {
        URL.revokeObjectURL(previous);
        objectUrls.current.delete(previous);
      }
      const url = file
        ? URL.createObjectURL(file)
        : (confirmedAssets.find((asset) => asset.kind === kind)?.publicUrl ??
          (kind === "preview" ? listing?.audioPreviewUrl : listing?.coverImageUrl) ??
          "");
      if (file) objectUrls.current.add(url);
      setPreviews((current) => ({ ...current, [kind]: url }));
    }
  }

  function hasAsset(kind: ListingAssetKind) {
    if (files[kind] || confirmedAssets.some((asset) => asset.kind === kind)) return true;
    if (kind === "preview") return Boolean(listing?.audioPreviewUrl);
    if (kind === "cover") return Boolean(listing?.coverImageUrl);
    if (kind === "product")
      return Boolean(
        listing &&
        getListingCommerce(listing).category !== "beats" &&
        listing.deliveryFiles?.nonExclusive
      );
    return Boolean(listing?.deliveryFiles?.[kind === "mp3" ? "nonExclusive" : kind]);
  }

  function validateStep(target: number) {
    if (
      target === 0 &&
      (values.title.trim().length < 5 ||
        !values.genre.trim() ||
        values.description.trim().length < 30)
    )
      return tr
        ? "En az 5 karakterlik başlık, tür ve en az 30 karakterlik açıklama ekle."
        : "Add a title of at least 5 characters, a genre, and a description of at least 30 characters.";
    if (target === 1) {
      if (!hasAsset("preview") || !hasAsset("cover"))
        return tr
          ? "Ses önizlemesi ve kapak görseli seç."
          : "Choose an audio preview and cover artwork.";
      if (
        isMusical &&
        values.bpm &&
        (!Number.isInteger(Number(values.bpm)) ||
          Number(values.bpm) < 40 ||
          Number(values.bpm) > 240)
      )
        return tr
          ? "BPM, 40–240 arasında tam sayı olmalıdır."
          : "BPM must be a whole number from 40 to 240.";
    }
    if (target === 2) {
      const prices = isBeat
        ? [values.nonExclusive, values.unlimited, values.exclusive]
        : [values.price];
      if (
        prices.some(
          (value) =>
            !value.trim() ||
            !Number.isFinite(Number(value)) ||
            toListingUsd(value, values.priceCurrency, pricingRate) <= 0
        )
      )
        return tr
          ? "Geçerli, sıfırdan büyük fiyatlar belirle."
          : "Set valid prices greater than zero.";
      if (
        values.kind === "service" &&
        (!Number.isInteger(Number(values.deliveryDays)) ||
          Number(values.deliveryDays) < 1 ||
          Number(values.deliveryDays) > 365)
      )
        return tr
          ? "Hizmet teslim süresini 1–365 gün arasında belirle."
          : "Set service delivery from 1 to 365 days.";
      if (values.kind === "product" && !values.fileFormats.length)
        return tr
          ? "Teslim paketindeki gerçek dosya biçimlerini seç."
          : "Select the actual formats included in the delivery package.";
      if (
        isBeat &&
        ["mp3", "unlimited", "exclusive"].some((kind) => !hasAsset(kind as ListingAssetKind))
      )
        return tr
          ? "Üç lisans için de özel teslim dosyaları gereklidir."
          : "Private files are required for all three licenses.";
      if (
        values.kind === "product" &&
        !isBeat &&
        (!hasAsset("product") || !values.licenseName.trim() || !values.licenseTerms.trim())
      )
        return tr
          ? "Özel ürün ZIP paketini, lisans adını ve kullanım şartlarını ekle."
          : "Add the private product ZIP, license name and usage terms.";
    }
    return "";
  }

  function showError(message: string) {
    setError(localizeListingWizardError(message, language));
    window.requestAnimationFrame(() => errorSummary.current?.focus());
  }

  function saveLocal() {
    try {
      localStorage.setItem(
        draftKey,
        JSON.stringify({
          version: 1,
          ownerId: creatorId ?? "demo",
          listingId,
          updatedAt: new Date().toISOString(),
          values
        } satisfies ListingWizardDraft)
      );
      setDirty(false);
      setLocalSaved(true);
      setSuccess(
        tr
          ? "Metin taslağı bu tarayıcıya kaydedildi. Yeniden açarken dosyaları tekrar seçmen gerekir."
          : "Text draft saved in this browser. Select files again when reopening it."
      );
    } catch {
      showError(tr ? "Tarayıcı taslağı kaydedemedi." : "This browser could not save the draft.");
    }
  }

  async function save(nextStatus: CommerceStatus) {
    if (busy) return;
    if (!creatorId || !canPersist) {
      showError(
        tr
          ? "Bu çalışma alanında yayınlama kullanılamıyor. Taslağını bu tarayıcıya kaydedebilirsin."
          : "Publishing is unavailable in this workspace. You can save a browser draft."
      );
      return;
    }
    if (listing?.exclusiveSold && nextStatus === "published") {
      showError(
        tr
          ? "Exclusive satılan bir ilan tekrar yayınlanamaz."
          : "An exclusively sold listing cannot be republished."
      );
      return;
    }
    setError("");
    setSuccess("");
    if (nextStatus === "published") {
      for (let index = 0; index < 3; index++) {
        const failure = validateStep(index);
        if (failure) {
          setStep(index);
          showError(failure);
          return;
        }
      }
    }
    const validationInput = buildListingWizardInput({
      values,
      status: nextStatus,
      listingId,
      ownerId: creatorId,
      rate: pricingRate,
      existing: listing,
      assets: confirmedAssets
    });
    // These references are used only for local validation. Rebuild the persisted
    // input below from the actual uploaded objects; never save pending markers.
    if (files.preview) validationInput.audioPreviewUrl = "pending-audio-preview";
    if (files.cover) validationInput.coverImageUrl = "pending-cover-artwork";
    if (isBeat && validationInput.deliveryFiles) {
      if (files.mp3) validationInput.deliveryFiles.nonExclusive = "pending-private-mp3";
      if (files.unlimited) validationInput.deliveryFiles.unlimited = "pending-private-unlimited";
      if (files.exclusive) validationInput.deliveryFiles.exclusive = "pending-private-exclusive";
    }
    if (values.kind === "product" && !isBeat && files.product)
      validationInput.productDeliveryPath = "pending-private-product";
    const structuralErrors = validateCommerceListing(validationInput);
    if (structuralErrors.length) {
      showError(structuralErrors[0]);
      return;
    }
    const client = getSupabaseBrowserClient();
    if (!client) {
      showError(tr ? "Bağlantı kullanılamıyor." : "The connection is unavailable.");
      return;
    }
    const controller = new AbortController();
    uploadController.current = controller;
    setBusy(true);
    let pending: Awaited<ReturnType<typeof uploadListingAssets>> | null = null;
    try {
      const { data: authData, error: authError } = await client.auth.getUser();
      if (!active.current || controller.signal.aborted) return;
      if (authError || authData.user?.id !== creatorId)
        throw new Error(
          tr
            ? "Bu taslak için doğru hesaba giriş yap."
            : "Sign in to the account that owns this draft."
        );
      const kinds: ListingAssetKind[] = [
        "preview",
        "cover",
        ...(isBeat
          ? (["mp3", "unlimited", "exclusive"] as ListingAssetKind[])
          : values.kind === "product"
            ? (["product"] as ListingAssetKind[])
            : [])
      ];
      const selected = kinds.flatMap((kind) => (files[kind] ? [{ kind, file: files[kind]! }] : []));
      if (selected.length)
        pending = await uploadListingAssets({
          client,
          ownerId: creatorId,
          listingId,
          files: selected,
          signal: controller.signal,
          onProgress: (value) => {
            if (active.current) setProgress(value);
          }
        });
      if (!active.current || controller.signal.aborted)
        throw new DOMException("Upload cancelled.", "AbortError");
      setProgress(null);
      const allAssets = [
        ...confirmedAssets.filter(
          (asset) => !pending?.assets.some((next) => next.kind === asset.kind)
        ),
        ...(pending?.assets ?? [])
      ];
      if (nextStatus === "published" && values.kind === "product")
        await assertPrivateDeliverables(client);
      const input = buildListingWizardInput({
        values,
        status: nextStatus,
        listingId,
        ownerId: creatorId,
        rate: pricingRate,
        existing: listing,
        assets: allAssets
      });
      if (!active.current || controller.signal.aborted)
        throw new DOMException("Upload cancelled.", "AbortError");
      const savedId = await saveCommerceListing(client, input);
      // A successful save owns these objects, even if the component just unmounted.
      pending = null;
      if (!active.current) return;
      setConfirmedAssets(allAssets);
      setListingId(savedId);
      setStatus(nextStatus);
      setSavedRemotely(true);
      setFiles({});
      setPreviews((current) => ({
        preview: allAssets.find((asset) => asset.kind === "preview")?.publicUrl ?? current.preview,
        cover: allAssets.find((asset) => asset.kind === "cover")?.publicUrl ?? current.cover
      }));
      setProgress(null);
      setSuccess(
        nextStatus === "published"
          ? tr
            ? "İlan yayınlandı."
            : "Listing published."
          : nextStatus === "archived"
            ? tr
              ? "Arşivdeki ilan güncellendi."
              : "Archived listing updated."
            : tr
              ? "Taslak sunucuya kaydedildi."
              : "Draft saved to your account."
      );
      try {
        localStorage.removeItem(draftKey);
      } catch {
        /* The remote save remains successful. */
      }
      setDirty(false);
      setLocalSaved(false);
    } catch (failure) {
      await pending?.rollback();
      if (active.current)
        showError(
          failure instanceof Error
            ? failure.message
            : tr
              ? "İlan kaydedilemedi."
              : "Listing could not be saved."
        );
    } finally {
      if (active.current) {
        setBusy(false);
        setProgress(null);
      }
    }
  }

  async function changeStatus(nextStatus: CommerceStatus) {
    const client = getSupabaseBrowserClient();
    if (!client || busy || !listing) return;
    setBusy(true);
    setError("");
    setSuccess("");
    try {
      if (nextStatus === "published" && values.kind === "product")
        await assertPrivateDeliverables(client);
      if (!active.current) return;
      await setCommerceListingStatus(client, listing.id, nextStatus);
      if (active.current) {
        setStatus(nextStatus);
        setSuccess(tr ? "İlan durumu güncellendi." : "Listing status updated.");
      }
    } catch (failure) {
      if (active.current)
        showError(failure instanceof Error ? failure.message : "Listing could not be updated.");
    } finally {
      if (active.current) setBusy(false);
    }
  }

  const inputId = (name: string) => `${id}-${name}`;
  const textField = (
    name: keyof ListingWizardValues,
    label: string,
    options: {
      number?: boolean;
      required?: boolean;
      hint?: string;
      min?: number;
      max?: number;
    } = {}
  ) => (
    <Field label={label} htmlFor={inputId(name)} required={options.required} hint={options.hint}>
      <TextInput
        id={inputId(name)}
        type={options.number ? "number" : "text"}
        min={options.min}
        max={options.max}
        step={options.number ? "0.01" : undefined}
        maxLength={name === "title" ? 160 : 500}
        value={values[name] as string}
        onChange={(event) => update(name, event.target.value as never)}
      />
    </Field>
  );
  const selectField = (
    name: "musicalKey" | "vocalType",
    label: string,
    options: readonly string[]
  ) => (
    <Field label={label} htmlFor={inputId(name)}>
      <NativeSelect
        id={inputId(name)}
        value={values[name]}
        onChange={(event) => update(name, event.target.value)}
      >
        <option value="">{tr ? "Belirtilmedi" : "Not specified"}</option>
        {options.map((option) => (
          <option key={option} value={option}>
            {option}
          </option>
        ))}
      </NativeSelect>
    </Field>
  );

  return (
    <form
      onSubmit={(event) => {
        event.preventDefault();
        if (step < 3) {
          const failure = validateStep(step);
          if (failure) showError(failure);
          else {
            setError("");
            setStep(step + 1);
          }
        } else void save(listing ? status : "draft");
      }}
      className="space-y-6"
    >
      <div className="flex flex-wrap items-start justify-between gap-4 border-b border-white/10 pb-5">
        <div>
          <p className="text-xs font-semibold uppercase tracking-[0.18em] text-jam-mint">
            {listing ? (tr ? "İlanı düzenle" : "Edit listing") : tr ? "Yeni ilan" : "New listing"}
          </p>
          <h2 className="mt-2 text-2xl font-semibold text-white">{stepNames[step]}</h2>
          <p className="mt-2 text-sm text-content-secondary">
            {localSaved
              ? tr
                ? "Metin taslağı bu tarayıcıda kaydedildi."
                : "Text draft saved in this browser."
              : tr
                ? "Dosyalar yalnızca kaydettiğinde yüklenir."
                : "Files upload only when you save."}
          </p>
        </div>
        <Button variant="secondary" disabled={busy} onClick={saveLocal}>
          <Save size={16} />
          {tr ? "Tarayıcıya kaydet" : "Save browser draft"}
        </Button>
      </div>
      <ol
        aria-label={tr ? "İlan adımları" : "Listing steps"}
        className="grid grid-cols-2 gap-2 sm:grid-cols-4"
      >
        {stepNames.map((name, index) => (
          <li key={name}>
            <button
              type="button"
              disabled={busy || index > step}
              onClick={() => setStep(index)}
              aria-current={index === step ? "step" : undefined}
              className={`focus-ring flex min-h-11 w-full items-center gap-2 rounded-md border px-3 text-left text-xs font-semibold ${index === step ? "border-jam-blue/60 bg-jam-blue/10 text-white" : "border-white/10 text-content-secondary disabled:opacity-45"}`}
            >
              <span className="shrink-0">
                {index < step ? <Check size={14} /> : `0${index + 1}`}
              </span>
              {name}
            </button>
          </li>
        ))}
      </ol>
      {savedDraft ? (
        <div className="rounded-md border border-jam-blue/30 bg-jam-blue/8 p-4">
          <p className="text-sm text-content-secondary">
            {tr
              ? "Bu hesap için kaydedilmiş bir tarayıcı taslağı var. Dosyaların tekrar seçilmesi gerekir."
              : "A browser draft is available for this account. Files must be selected again."}
          </p>
          <div className="mt-3 flex flex-wrap gap-2">
            <Button
              size="sm"
              onClick={() => {
                setValues(savedDraft.values);
                setListingId(savedDraft.listingId);
                setSavedDraft(null);
                setDirty(false);
              }}
            >
              {tr ? "Taslağı geri yükle" : "Restore draft"}
            </Button>
            <Button
              size="sm"
              variant="ghost"
              onClick={() => {
                try {
                  localStorage.removeItem(draftKey);
                } catch {}
                setSavedDraft(null);
              }}
            >
              {tr ? "Tarayıcı taslağını sil" : "Discard browser draft"}
            </Button>
          </div>
        </div>
      ) : null}
      {!canPersist ? (
        <p
          role="status"
          className="rounded-md border border-white/12 bg-jam-panel p-4 text-sm leading-6 text-content-secondary"
        >
          {tr
            ? "Bu çalışma alanında genişletilmiş yayınlama henüz kullanılamıyor. Metin taslağı oluşturabilir ve dosyalarını önizleyebilirsin; bu işlem yayınlama değildir."
            : "Expanded publishing is not available in this workspace yet. You can prepare a browser draft and preview files; this does not publish a listing."}
        </p>
      ) : null}
      {error ? (
        <div ref={errorSummary} tabIndex={-1} className="focus-ring rounded-md">
          <ErrorNotice
            title={tr ? "İlan kaydedilemedi" : "Listing could not be saved"}
            message={error}
          />
        </div>
      ) : null}
      {success ? <SuccessNotice title={success} /> : null}
      <fieldset disabled={busy} className="min-w-0 space-y-6 disabled:opacity-70">
        {step === 0 ? (
          <>
            <div className="grid gap-3 sm:grid-cols-2">
              {(["product", "service"] as const).map((kind) => (
                <label
                  key={kind}
                  className={`flex min-h-24 cursor-pointer items-start gap-3 rounded-lg border p-4 ${values.kind === kind ? "border-jam-blue/60 bg-jam-blue/8" : "border-white/12 bg-jam-panel"}`}
                >
                  <input
                    className="mt-1 accent-jam-blue"
                    type="radio"
                    name={`${id}-kind`}
                    value={kind}
                    checked={values.kind === kind}
                    disabled={Boolean(listing)}
                    onChange={() => changeKind(kind)}
                  />
                  <span>
                    <span className="block font-semibold text-white">
                      {kind === "product"
                        ? tr
                          ? "Hazır ürün"
                          : "Ready-made product"
                        : tr
                          ? "Özel hizmet"
                          : "Custom service"}
                    </span>
                    <span className="mt-1 block text-sm leading-6 text-content-secondary">
                      {kind === "product"
                        ? tr
                          ? "Satın almaya hazır dosyalar ve lisanslar."
                          : "Files and licenses ready to purchase."
                        : tr
                          ? "Müşterinin projesine göre üretilen işler."
                          : "Work created for a client's project."}
                    </span>
                  </span>
                </label>
              ))}
            </div>
            {listing ? (
              <p className="text-xs text-content-secondary">
                {tr
                  ? "Mevcut siparişleri korumak için ilan türü sabittir. Diğer tür için yeni bir ilan oluştur."
                  : "Listing type stays fixed to protect existing orders. Create a new listing for the other model."}
              </p>
            ) : null}
            <div className="grid gap-5 sm:grid-cols-2">
              <Field label={tr ? "Kategori" : "Category"} htmlFor={inputId("category")} required>
                <NativeSelect
                  id={inputId("category")}
                  value={values.category}
                  onChange={(event) =>
                    changeCategory(event.target.value as ListingWizardValues["category"])
                  }
                >
                  {(values.kind === "product" ? PRODUCT_CATEGORIES : SERVICE_CATEGORIES).map(
                    (option) => (
                      <option key={option.value} value={option.value}>
                        {tr ? option.labelTr : option.labelEn}
                      </option>
                    )
                  )}
                </NativeSelect>
              </Field>
              {textField("title", tr ? "Başlık" : "Title", { required: true })}
              {textField("genre", tr ? "Tür" : "Genre", {
                required: true,
                hint: tr ? "Örn. Hip-Hop, Pop, Ambient" : "For example Hip-Hop, Pop, Ambient"
              })}
              {textField("subgenre", tr ? "Alt tür" : "Subgenre")}
            </div>
            <Field
              label={tr ? "Açıklama ve kapsam" : "Description and scope"}
              htmlFor={inputId("description")}
              required
              hint={
                tr
                  ? "Ne sunulduğunu, nelerin dahil olmadığını ve müşteriden neler gerektiğini açıkla."
                  : "Explain what is included, what is excluded, and what you need from the buyer."
              }
            >
              <TextArea
                id={inputId("description")}
                value={values.description}
                maxLength={20000}
                rows={6}
                onChange={(event) => update("description", event.target.value)}
              />
            </Field>
            {textField("tags", tr ? "Etiketler" : "Tags", {
              hint: tr
                ? "Virgülle ayır; en fazla 30 etiket."
                : "Separate with commas; up to 30 tags."
            })}
          </>
        ) : null}
        {step === 1 ? (
          <>
            <div className="grid gap-5 sm:grid-cols-2">
              {(["cover", "preview"] as const).map((kind) => (
                <AssetField
                  key={kind}
                  kind={kind}
                  file={files[kind]}
                  existing={hasAsset(kind)}
                  preview={previews[kind]}
                  language={language}
                  onSelect={(file) => selectFile(kind, file)}
                />
              ))}
            </div>
            <p className="rounded-md border border-white/10 p-4 text-sm leading-6 text-content-secondary">
              {tr
                ? "Önizleme herkese açıktır. Satılacak tam dosyaları bu alana yükleme; özel teslim alanını sonraki adımda kullan."
                : "Previews are public. Do not upload the full paid deliverable here; use the private delivery field in the next step."}
            </p>
            <div className="grid gap-5 sm:grid-cols-2">
              {isMusical ? (
                <>
                  {textField("bpm", "BPM", {
                    number: true,
                    min: 40,
                    max: 240,
                    hint: tr ? "İsteğe bağlı, 40–240." : "Optional, 40–240."
                  })}
                  {selectField("musicalKey", tr ? "Müzikal ton" : "Musical key", MUSICAL_KEYS)}
                </>
              ) : null}
              {isVocal
                ? selectField("vocalType", tr ? "Vokal türü" : "Vocal type", VOCAL_TYPES)
                : null}
            </div>
          </>
        ) : null}
        {step === 2 ? (
          <>
            <div className="flex flex-wrap items-end justify-between gap-4">
              <Field
                label={tr ? "Fiyat para birimi" : "Pricing currency"}
                htmlFor={inputId("priceCurrency")}
              >
                <NativeSelect
                  id={inputId("priceCurrency")}
                  value={values.priceCurrency}
                  onChange={(event) => changeCurrency(event.target.value as "USD" | "TRY")}
                >
                  <option value="USD">USD</option>
                  <option value="TRY">TRY</option>
                </NativeSelect>
              </Field>
              <p className="max-w-lg text-xs leading-5 text-content-secondary">
                {tr
                  ? "Fiyatlar USD olarak saklanır. TRY tutarları belirtilen kurla hesaplanır. Kuru yenilemek USD fiyatını değiştirmeden TRY görünümünü günceller."
                  : "Prices are stored in USD. TRY entries use the quoted rate. Refreshing it updates the TRY display while preserving the USD price."}
              </p>
            </div>
            {values.priceCurrency === "TRY" ? (
              <div className="flex flex-wrap items-center gap-3 text-xs text-content-secondary">
                <span>1 USD = {currency(1, language, "TRY", pricingRate)}</span>
                {pricingRate !== usdTryRate ? (
                  <Button variant="ghost" size="sm" onClick={() => changeCurrency("TRY")}>
                    {tr ? "Görüntüleme kurunu güncelle" : "Refresh display rate"}
                  </Button>
                ) : null}
              </div>
            ) : null}
            {isBeat ? (
              <div className="grid gap-4 lg:grid-cols-3">
                {beatLicenseTiers.map((tier) => {
                  const name = getBeatLicenseCopy(tier, language).name;
                  const field = tier === "nonExclusive" ? "nonExclusive" : tier;
                  return (
                    <div key={tier} className="rounded-lg border border-white/12 bg-jam-panel p-4">
                      {textField(field, `${name} (${values.priceCurrency})`, {
                        number: true,
                        min: 0.01,
                        required: true
                      })}
                      <p className="mt-3 text-xs leading-5 text-content-secondary">
                        {getBeatLicenseCopy(tier, language).summary}
                      </p>
                    </div>
                  );
                })}
              </div>
            ) : (
              textField(
                "price",
                `${tr ? "Başlangıç fiyatı" : "Starting price"} (${values.priceCurrency})`,
                { number: true, min: 0.01, required: true }
              )
            )}
            {values.kind === "service" ? (
              <div className="grid gap-5 sm:grid-cols-2">
                {textField("deliveryDays", tr ? "Teslim süresi (gün)" : "Delivery time (days)", {
                  number: true,
                  min: 1,
                  max: 365,
                  required: true
                })}
                {textField("revisions", tr ? "Dahil revizyon sayısı" : "Included revisions", {
                  number: true,
                  min: 0,
                  max: 100
                })}
              </div>
            ) : null}
            <fieldset className="rounded-lg border border-white/12 p-4">
              <legend className="px-1 text-sm font-semibold text-white">
                {tr ? "Teslim dosyası biçimleri" : "Delivered file formats"}
              </legend>
              <div className="flex flex-wrap gap-3">
                {FILE_FORMATS.map((format) => (
                  <label
                    key={format}
                    className="flex min-h-11 cursor-pointer items-center gap-2 rounded-md bg-jam-panel px-3 text-sm text-content-secondary"
                  >
                    <input
                      type="checkbox"
                      checked={values.fileFormats.includes(format)}
                      onChange={(event) =>
                        update(
                          "fileFormats",
                          event.target.checked
                            ? [...values.fileFormats, format]
                            : values.fileFormats.filter((item) => item !== format)
                        )
                      }
                      className="accent-jam-blue"
                    />
                    {format}
                  </label>
                ))}
              </div>
            </fieldset>
            {values.kind === "product" ? (
              <>
                {!isBeat ? (
                  <>
                    <Field
                      label={tr ? "Lisans adı" : "License name"}
                      htmlFor={inputId("licenseName")}
                      required
                    >
                      <TextInput
                        id={inputId("licenseName")}
                        value={values.licenseName}
                        maxLength={200}
                        onChange={(event) => update("licenseName", event.target.value)}
                      />
                    </Field>
                    <Field
                      label={tr ? "Kullanım şartları" : "Usage terms"}
                      htmlFor={inputId("licenseTerms")}
                      required
                      hint={
                        tr
                          ? "Kullanım, yeniden dağıtım, telif ve kredi koşullarını net belirt."
                          : "State use, redistribution, royalty and credit conditions clearly."
                      }
                    >
                      <TextArea
                        id={inputId("licenseTerms")}
                        value={values.licenseTerms}
                        rows={5}
                        maxLength={10000}
                        onChange={(event) => update("licenseTerms", event.target.value)}
                      />
                    </Field>
                  </>
                ) : null}
                <div className="rounded-lg border border-jam-blue/25 bg-jam-blue/5 p-4">
                  <p className="font-semibold text-white">
                    {tr ? "Özel teslim dosyaları" : "Private delivery files"}
                  </p>
                  <p className="mt-2 text-sm leading-6 text-content-secondary">
                    {tr
                      ? "Bu dosyalar herkese açık URL oluşturulmadan özel depolamaya yüklenir. Mevcut satın alınmış dosyalar değiştirilmez veya silinmez."
                      : "These files upload to private storage without a public URL. Existing purchased files are not overwritten or deleted."}
                  </p>
                  <div className={`mt-4 grid gap-4 ${isBeat ? "lg:grid-cols-3" : ""}`}>
                    {(isBeat ? ["mp3", "unlimited", "exclusive"] : ["product"]).map((kind) => (
                      <AssetField
                        key={kind}
                        kind={kind as ListingAssetKind}
                        file={files[kind as ListingAssetKind]}
                        existing={hasAsset(kind as ListingAssetKind)}
                        language={language}
                        onSelect={(file) => selectFile(kind as ListingAssetKind, file)}
                      />
                    ))}
                  </div>
                </div>
              </>
            ) : (
              <section className="space-y-4 rounded-lg border border-white/12 p-4">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <h3 className="font-semibold text-white">
                    {tr ? "Hizmet paketleri (isteğe bağlı)" : "Service packages (optional)"}
                  </h3>
                  <Button
                    variant="secondary"
                    size="sm"
                    disabled={values.packages.length >= 3}
                    onClick={() =>
                      update("packages", [
                        ...values.packages,
                        {
                          id: crypto.randomUUID(),
                          name: "",
                          description: "",
                          price: "",
                          deliveryDays: values.deliveryDays,
                          revisions: values.revisions,
                          features: ""
                        }
                      ])
                    }
                  >
                    <Plus size={15} />
                    {tr ? "Paket ekle" : "Add package"}
                  </Button>
                </div>
                {values.packages.map((item, index) => (
                  <div key={item.id} className="space-y-4 rounded-md bg-jam-panel p-4">
                    <div className="flex items-center justify-between">
                      <p className="text-sm font-semibold text-white">
                        {tr ? "Paket" : "Package"} {index + 1}
                      </p>
                      <Button
                        variant="ghost"
                        aria-label={tr ? "Paketi kaldır" : "Remove package"}
                        onClick={() =>
                          update(
                            "packages",
                            values.packages.filter((pack) => pack.id !== item.id)
                          )
                        }
                      >
                        <Trash2 size={16} />
                      </Button>
                    </div>
                    <div className="grid gap-4 sm:grid-cols-2">
                      {(["name", "price", "deliveryDays", "revisions"] as const).map((key) => (
                        <Field
                          key={key}
                          label={
                            key === "name"
                              ? tr
                                ? "Paket adı"
                                : "Package name"
                              : key === "price"
                                ? `${tr ? "Fiyat" : "Price"} (${values.priceCurrency})`
                                : key === "deliveryDays"
                                  ? tr
                                    ? "Teslim (gün)"
                                    : "Delivery (days)"
                                  : tr
                                    ? "Revizyon"
                                    : "Revisions"
                          }
                          htmlFor={inputId(`${item.id}-${key}`)}
                        >
                          <TextInput
                            id={inputId(`${item.id}-${key}`)}
                            type={key === "name" ? "text" : "number"}
                            min={
                              key === "name"
                                ? undefined
                                : key === "revisions"
                                  ? 0
                                  : key === "price"
                                    ? 0.01
                                    : 1
                            }
                            max={
                              key === "deliveryDays" ? 365 : key === "revisions" ? 100 : undefined
                            }
                            step={key === "name" ? undefined : key === "price" ? "0.01" : "1"}
                            value={item[key]}
                            onChange={(event) =>
                              update(
                                "packages",
                                values.packages.map((pack) =>
                                  pack.id === item.id
                                    ? { ...pack, [key]: event.target.value }
                                    : pack
                                )
                              )
                            }
                          />
                        </Field>
                      ))}
                    </div>
                    <Field
                      label={tr ? "Paket açıklaması" : "Package description"}
                      htmlFor={inputId(`${item.id}-description`)}
                    >
                      <TextArea
                        id={inputId(`${item.id}-description`)}
                        value={item.description}
                        onChange={(event) =>
                          update(
                            "packages",
                            values.packages.map((pack) =>
                              pack.id === item.id
                                ? { ...pack, description: event.target.value }
                                : pack
                            )
                          )
                        }
                      />
                    </Field>
                    <Field
                      label={
                        tr
                          ? "Dahil özellikler (her satırda bir)"
                          : "Included features (one per line)"
                      }
                      htmlFor={inputId(`${item.id}-features`)}
                    >
                      <TextArea
                        id={inputId(`${item.id}-features`)}
                        value={item.features}
                        onChange={(event) =>
                          update(
                            "packages",
                            values.packages.map((pack) =>
                              pack.id === item.id ? { ...pack, features: event.target.value } : pack
                            )
                          )
                        }
                      />
                    </Field>
                  </div>
                ))}
              </section>
            )}
          </>
        ) : null}
        {step === 3 ? (
          <>
            <section className="rounded-lg border border-white/12 bg-jam-panel p-5">
              <p className="text-xs font-semibold uppercase tracking-[0.16em] text-jam-mint">
                {commerceCategoryLabel(values.category, language)}
              </p>
              <h3 className="mt-2 text-xl font-semibold text-white">
                {values.title || (tr ? "Başlıksız taslak" : "Untitled draft")}
              </h3>
              <p className="mt-3 whitespace-pre-line text-sm leading-7 text-content-secondary">
                {values.description}
              </p>
              <dl className="mt-5 grid gap-4 text-sm sm:grid-cols-3">
                <ReviewItem label={tr ? "Başlangıç" : "Starting at"}>
                  {currency(reviewStartingPrice, language, values.priceCurrency, pricingRate)}
                </ReviewItem>
                <ReviewItem label={tr ? "Teslim" : "Delivery"}>
                  {values.kind === "product"
                    ? tr
                      ? "Hazır dosyalar"
                      : "Ready-made files"
                    : `${values.deliveryDays || "—"} ${tr ? "gün" : "days"}`}
                </ReviewItem>
                <ReviewItem label={tr ? "Biçimler" : "Formats"}>
                  {values.fileFormats.join(", ") || "—"}
                </ReviewItem>
              </dl>
            </section>
            <section className="space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <h3 className="font-semibold text-white">
                  {tr ? "Sık sorulan sorular" : "Frequently asked questions"}
                </h3>
                <Button
                  size="sm"
                  variant="secondary"
                  disabled={values.faq.length >= 12}
                  onClick={() => update("faq", [...values.faq, { question: "", answer: "" }])}
                >
                  <Plus size={15} />
                  {tr ? "Soru ekle" : "Add question"}
                </Button>
              </div>
              {values.faq.map((item, index) => (
                <div key={index} className="space-y-3 rounded-lg border border-white/12 p-4">
                  <div className="flex items-center justify-between">
                    <p className="text-sm text-content-secondary">
                      {tr ? "Soru" : "Question"} {index + 1}
                    </p>
                    <Button
                      variant="ghost"
                      aria-label={tr ? "Soruyu kaldır" : "Remove question"}
                      onClick={() =>
                        update(
                          "faq",
                          values.faq.filter((_, itemIndex) => itemIndex !== index)
                        )
                      }
                    >
                      <Trash2 size={16} />
                    </Button>
                  </div>
                  <Field label={tr ? "Soru" : "Question"} htmlFor={inputId(`faq-${index}-q`)}>
                    <TextInput
                      id={inputId(`faq-${index}-q`)}
                      value={item.question}
                      maxLength={300}
                      onChange={(event) =>
                        update(
                          "faq",
                          values.faq.map((faq, itemIndex) =>
                            itemIndex === index ? { ...faq, question: event.target.value } : faq
                          )
                        )
                      }
                    />
                  </Field>
                  <Field label={tr ? "Yanıt" : "Answer"} htmlFor={inputId(`faq-${index}-a`)}>
                    <TextArea
                      id={inputId(`faq-${index}-a`)}
                      value={item.answer}
                      maxLength={3000}
                      onChange={(event) =>
                        update(
                          "faq",
                          values.faq.map((faq, itemIndex) =>
                            itemIndex === index ? { ...faq, answer: event.target.value } : faq
                          )
                        )
                      }
                    />
                  </Field>
                </div>
              ))}
            </section>
            {listing ? (
              <div className="flex flex-wrap items-center gap-3 rounded-lg border border-white/12 p-4">
                <span className="text-sm text-content-secondary">
                  {tr ? "Durum" : "Status"}:{" "}
                  {status === "published"
                    ? tr
                      ? "Yayında"
                      : "Published"
                    : status === "archived"
                      ? tr
                        ? "Arşivde"
                        : "Archived"
                      : tr
                        ? "Taslak"
                        : "Draft"}
                </span>
                {status === "published" ? (
                  <Button variant="secondary" onClick={() => void changeStatus("draft")}>
                    {tr ? "Yayından kaldır" : "Unpublish"}
                  </Button>
                ) : null}
                {status !== "archived" ? (
                  <Button variant="ghost" onClick={() => void changeStatus("archived")}>
                    {tr ? "Arşivle" : "Archive"}
                  </Button>
                ) : null}
                <p className="w-full text-xs text-content-secondary">
                  {tr
                    ? "Arşivleme mevcut siparişleri ve satın alınan dosyaları silmez."
                    : "Archiving does not delete existing orders or purchased files."}
                </p>
              </div>
            ) : null}
          </>
        ) : null}
      </fieldset>
      {progress ? (
        <div role="status" aria-live="polite" className="space-y-2">
          <p className="break-all text-sm text-content-secondary">
            {progress.fileName} ·{" "}
            {progress.total > 0
              ? Math.min(100, Math.round((progress.loaded / progress.total) * 100))
              : 0}
            %
          </p>
          <progress
            className="h-2 w-full accent-jam-blue"
            max={progress.total || 1}
            value={progress.loaded}
            aria-label={tr ? "Dosya yükleme ilerlemesi" : "File upload progress"}
          />
          <Button variant="ghost" size="sm" onClick={() => uploadController.current?.abort()}>
            {tr ? "Yüklemeyi iptal et" : "Cancel upload"}
          </Button>
        </div>
      ) : null}
      <div className="flex flex-wrap items-center justify-between gap-3 border-t border-white/10 pt-5">
        <Button
          variant="ghost"
          disabled={busy || step === 0}
          onClick={() => {
            setError("");
            setStep(Math.max(0, step - 1));
          }}
        >
          <ArrowLeft size={16} />
          {tr ? "Geri" : "Back"}
        </Button>
        <div className="flex flex-wrap gap-3">
          <Button
            variant="secondary"
            loading={busy}
            disabled={!canPersist}
            onClick={() => void save(listing ? status : "draft")}
          >
            <Save size={16} />
            {listing && status !== "draft"
              ? tr
                ? "Değişiklikleri kaydet"
                : "Save changes"
              : tr
                ? "Hesaba taslak kaydet"
                : "Save account draft"}
          </Button>
          {step < 3 ? (
            <Button type="submit" disabled={busy}>
              {tr ? "Devam" : "Continue"}
              <ArrowRight size={16} />
            </Button>
          ) : (
            <Button
              loading={busy}
              disabled={!canPersist || listing?.exclusiveSold}
              onClick={() => void save("published")}
            >
              <Upload size={16} />
              {status === "published"
                ? tr
                  ? "Yayınlanan ilanı güncelle"
                  : "Update published listing"
                : tr
                  ? "İlanı yayınla"
                  : "Publish listing"}
            </Button>
          )}
        </div>
      </div>
      {savedRemotely ? (
        <Link
          href={`/dashboard/creator/listings/${listingId}`}
          className="focus-ring inline-flex min-h-11 items-center rounded-md text-sm font-semibold text-jam-mint"
        >
          {tr ? "Kaydedilen ilanı aç" : "Open saved listing"}
          <ArrowRight size={16} className="ml-2" />
        </Link>
      ) : null}
    </form>
  );
}

function AssetField({
  kind,
  file,
  existing,
  preview,
  language,
  onSelect
}: {
  kind: ListingAssetKind;
  file?: File;
  existing: boolean;
  preview?: string;
  language: "tr" | "en";
  onSelect: (file: File | null) => void;
}) {
  const id = useId();
  const tr = language === "tr";
  return (
    <div className="min-w-0 space-y-3">
      <label htmlFor={id} className="block text-sm font-semibold text-white">
        {assetNames[kind][tr ? 1 : 0]}
      </label>
      <label
        htmlFor={id}
        className="focus-within:ring-2 focus-within:ring-jam-blue flex min-h-28 cursor-pointer items-start gap-3 rounded-lg border border-dashed border-white/20 bg-jam-panel p-4"
      >
        <input
          id={id}
          type="file"
          accept={listingAssetAccept(kind)}
          aria-label={assetNames[kind][tr ? 1 : 0]}
          className="sr-only"
          onChange={(event) => {
            onSelect(event.target.files?.[0] ?? null);
            event.target.value = "";
          }}
        />
        <span className="mt-1 text-jam-mint">
          {kind === "cover" ? <FileImage size={20} /> : <FileAudio size={20} />}
        </span>
        <span className="min-w-0">
          <span className="block text-sm font-semibold text-white">
            {file
              ? tr
                ? "Dosyayı değiştir"
                : "Replace selected file"
              : existing
                ? tr
                  ? "Kaydedilen dosyayı değiştir"
                  : "Replace saved file"
                : tr
                  ? "Dosya seç"
                  : "Choose file"}
          </span>
          <span className="mt-1 block text-xs leading-5 text-content-secondary">
            {listingAssetAccept(kind)} · {listingAssetMaxMegabytes(kind)} MiB
          </span>
          <span className="mt-2 block break-all text-xs text-content-secondary">
            {file
              ? `${file.name} (${(file.size / 1024 / 1024).toFixed(1)} MiB)`
              : existing
                ? tr
                  ? "Kaydedilen dosya korunacak."
                  : "The saved file will be preserved."
                : tr
                  ? "Henüz dosya seçilmedi."
                  : "No file selected yet."}
          </span>
        </span>
      </label>
      {file ? (
        <Button variant="ghost" size="sm" onClick={() => onSelect(null)}>
          {tr ? "Seçimi kaldır" : "Clear selection"}
        </Button>
      ) : null}
      {kind === "cover" && preview ? (
        <img
          src={preview}
          alt={tr ? "Seçilen kapak önizlemesi" : "Selected cover preview"}
          className="max-h-52 w-full rounded-md object-cover"
        />
      ) : null}
      {kind === "preview" && preview ? (
        <audio
          controls
          src={preview}
          preload="metadata"
          className="w-full"
          aria-label={tr ? "Seçilen ses önizlemesi" : "Selected audio preview"}
        />
      ) : null}
    </div>
  );
}

function ReviewItem({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div>
      <dt className="text-content-secondary">{label}</dt>
      <dd className="mt-1 font-semibold text-white">{children}</dd>
    </div>
  );
}
