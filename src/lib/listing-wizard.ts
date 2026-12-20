import type { Listing } from "@/lib/types";
import { beatLicenseTiers, getBeatLicenseCopy } from "@/lib/beat-licenses";
import {
  createCommerceDetails,
  getListingCommerce,
  getLegacyCategory,
  isCommerceCategory,
  type CommerceCategory,
  type CommerceKind,
  type CommerceListingInput,
  type CommerceStatus
} from "@/lib/listing-commerce";
import type { UploadedListingAsset } from "@/lib/listing-uploads";

export type WizardPackage = {
  id: string;
  name: string;
  description: string;
  price: string;
  deliveryDays: string;
  revisions: string;
  features: string;
};
export type ListingWizardValues = {
  kind: CommerceKind;
  category: CommerceCategory;
  title: string;
  genre: string;
  subgenre: string;
  bpm: string;
  musicalKey: string;
  vocalType: string;
  description: string;
  tags: string;
  priceCurrency: "USD" | "TRY";
  priceRate: number;
  price: string;
  nonExclusive: string;
  unlimited: string;
  exclusive: string;
  deliveryDays: string;
  revisions: string;
  fileFormats: string[];
  licenseName: string;
  licenseTerms: string;
  packages: WizardPackage[];
  faq: Array<{ question: string; answer: string }>;
};
export type ListingWizardDraft = {
  version: 1;
  ownerId: string;
  listingId: string;
  updatedAt: string;
  values: ListingWizardValues;
};

export function listingHasMusicalFields(kind: CommerceKind, category: CommerceCategory) {
  return (
    kind === "product" ||
    [
      "custom-beats",
      "songwriting",
      "session-musicians",
      "music-production",
      "sound-design"
    ].includes(category)
  );
}

export function listingHasVocalFields(category: CommerceCategory) {
  return category === "recorded-vocals" || category === "vocal-recording";
}

const wizardErrorTranslations: Record<string, string> = {
  "Choose a category for this listing type.": "Bu ilan türü için bir kategori seç.",
  "Invalid listing status.": "İlan durumu geçersiz.",
  "Title must contain 1–160 characters.": "Başlık 1–160 karakter arasında olmalıdır.",
  "Title must contain at most 160 characters.": "Başlık en fazla 160 karakter olabilir.",
  "Price must be a valid USD amount.": "Geçerli bir USD fiyatı belirle.",
  "BPM must be between 40 and 240.": "BPM, 40–240 arasında tam sayı olmalıdır.",
  "Choose a valid musical key.": "Geçerli bir müzikal ton seç.",
  "Choose supported file formats.": "Desteklenen dosya biçimlerini seç.",
  "Delivery must be 0–365 days.": "Teslim süresi 0–365 gün arasında olmalıdır.",
  "Revisions must be 0–100.": "Revizyon sayısı 0–100 arasında olmalıdır.",
  "Use up to three packages with unique IDs.": "En fazla üç farklı paket ekleyebilirsin.",
  "Check package names, prices, delivery and revisions.":
    "Paket adlarını, fiyatlarını, teslim sürelerini ve revizyon sayılarını kontrol et.",
  "FAQ entries require a question and answer.": "Her sık sorulan soru için soru ve yanıt ekle.",
  "Description or tags are too long.": "Açıklama veya etiketler çok uzun.",
  "Publishing requires a title, genre and detailed description.":
    "Yayınlamak için başlık, tür ve ayrıntılı açıklama gereklidir.",
  "Publishing requires a positive price, audio preview and cover.":
    "Yayınlamak için pozitif fiyat, ses önizlemesi ve kapak gereklidir.",
  "Set a delivery duration for your service.": "Hizmetinin teslim süresini belirle.",
  "Products require license terms and file formats.":
    "Ürünler için lisans şartları ve dosya biçimleri gereklidir.",
  "Upload a private product delivery package.": "Özel ürün teslim paketini yükle.",
  "Beats require all three license prices and private delivery packages.":
    "Beatler için üç lisansın fiyatı ve özel teslim paketleri gereklidir.",
  "File upload connection failed.": "Dosya yükleme bağlantısı kurulamadı.",
  "File upload timed out.": "Dosya yükleme zaman aşımına uğradı.",
  "Upload cancelled.": "Yükleme iptal edildi.",
  "Please sign in again before uploading.": "Yüklemeden önce yeniden giriş yap.",
  "The current account does not own this upload.": "Geçerli hesap bu yüklemenin sahibi değil."
};

export function localizeListingWizardError(message: string, language: "en" | "tr") {
  if (language !== "tr") return message;
  if (message.startsWith("The music commerce migration has not been enabled."))
    return "Genişletilmiş yayınlama bu çalışma alanında henüz etkin değil. Mevcut ilanların korunuyor; tarayıcı taslağını kaydedebilirsin.";
  if (message.startsWith("File upload failed (HTTP"))
    return "Dosya yüklenemedi. Hesabını ve bağlantını kontrol edip tekrar dene.";
  return wizardErrorTranslations[message] ?? message;
}

export function listingDraftKey(ownerId: string | undefined, listingId?: string) {
  return `jamly:listing-draft:v1:${ownerId ?? "demo"}:${listingId ?? "new"}`;
}

/** Drafts contain text/metadata only: never File/blob URLs, credentials or tokens. */
export function readListingDraft(
  raw: string | null,
  ownerId: string | undefined
): ListingWizardDraft | null {
  if (!raw || raw.length > 100_000) return null;
  try {
    const draft = JSON.parse(raw) as ListingWizardDraft;
    if (
      draft.version !== 1 ||
      draft.ownerId !== (ownerId ?? "demo") ||
      typeof draft.listingId !== "string" ||
      !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(draft.listingId) ||
      typeof draft.values !== "object" ||
      !draft.values
    )
      return null;
    const values = draft.values;
    const stringKeys = [
      "title",
      "genre",
      "subgenre",
      "bpm",
      "musicalKey",
      "vocalType",
      "description",
      "tags",
      "price",
      "nonExclusive",
      "unlimited",
      "exclusive",
      "deliveryDays",
      "revisions",
      "licenseName",
      "licenseTerms"
    ] as const;
    if (
      !["product", "service"].includes(values.kind) ||
      !isCommerceCategory(values.category, values.kind) ||
      !["USD", "TRY"].includes(values.priceCurrency) ||
      !Number.isFinite(values.priceRate) ||
      values.priceRate <= 0 ||
      stringKeys.some((key) => typeof values[key] !== "string") ||
      !Array.isArray(values.fileFormats) ||
      values.fileFormats.some((format) => typeof format !== "string") ||
      !Array.isArray(values.packages) ||
      values.packages.length > 3 ||
      !Array.isArray(values.faq) ||
      values.faq.length > 12
    )
      return null;
    if (
      values.packages.some(
        (item) =>
          !item ||
          ["id", "name", "description", "price", "deliveryDays", "revisions", "features"].some(
            (key) => typeof item[key as keyof WizardPackage] !== "string"
          )
      )
    )
      return null;
    if (
      values.faq.some(
        (item) => !item || typeof item.question !== "string" || typeof item.answer !== "string"
      )
    )
      return null;
    return {
      version: 1,
      ownerId: draft.ownerId,
      listingId: draft.listingId,
      updatedAt: typeof draft.updatedAt === "string" ? draft.updatedAt : "",
      values: {
        ...Object.fromEntries(stringKeys.map((key) => [key, values[key]])),
        kind: values.kind,
        category: values.category,
        priceCurrency: values.priceCurrency,
        priceRate: values.priceRate,
        fileFormats: values.fileFormats,
        packages: values.packages.map(
          ({ id, name, description, price, deliveryDays, revisions, features }) => ({
            id,
            name,
            description,
            price,
            deliveryDays,
            revisions,
            features
          })
        ),
        faq: values.faq.map(({ question, answer }) => ({ question, answer }))
      } as ListingWizardValues
    };
  } catch {
    return null;
  }
}

export function toListingUsd(value: string, currency: "USD" | "TRY", rate: number) {
  const amount = Number(value);
  if (!Number.isFinite(amount)) return Number.NaN;
  if (currency === "TRY" && (!Number.isFinite(rate) || rate <= 0)) return Number.NaN;
  return Math.round((currency === "TRY" ? amount / rate : amount) * 100) / 100;
}

export function displayListingPrice(value: number, currency: "USD" | "TRY", rate: number) {
  return Number.isFinite(value) && (currency !== "TRY" || (Number.isFinite(rate) && rate > 0))
    ? (Math.round(value * (currency === "TRY" ? rate : 1) * 100) / 100).toString()
    : "";
}

export function createListingWizardValues(
  currency: "USD" | "TRY",
  rate: number,
  listing?: Listing
): ListingWizardValues {
  const details = listing ? getListingCommerce(listing) : createCommerceDetails();
  const standardBeatTerms = beatLicenseTiers
    .map((tier) => {
      const copy = getBeatLicenseCopy(tier, "en");
      return `${copy.name}: ${copy.terms.join("; ")}`;
    })
    .join("\n\n");
  return {
    kind: details.kind,
    category: details.category,
    title: listing?.title ?? "",
    genre: listing?.genre ?? "",
    subgenre: details.subgenre,
    bpm: listing?.bpm?.toString() ?? "",
    musicalKey: details.musicalKey,
    vocalType: details.vocalType,
    description: listing?.description ?? "",
    tags: listing?.tags.join(", ") ?? "",
    priceCurrency: currency,
    priceRate: rate,
    price: listing ? displayListingPrice(listing.price, currency, rate) : "",
    nonExclusive: listing?.licensePrices
      ? displayListingPrice(listing.licensePrices.nonExclusive, currency, rate)
      : "",
    unlimited: listing?.licensePrices
      ? displayListingPrice(listing.licensePrices.unlimited, currency, rate)
      : "",
    exclusive: listing?.licensePrices
      ? displayListingPrice(listing.licensePrices.exclusive, currency, rate)
      : "",
    deliveryDays:
      details.deliveryDays?.toString() ?? inferLegacyDeliveryDays(listing?.turnaround ?? ""),
    revisions: details.revisions?.toString() ?? "",
    fileFormats: details.fileFormats.length
      ? [...details.fileFormats]
      : details.category === "beats"
        ? ["MP3", "WAV", "ZIP"]
        : [],
    licenseName: details.licenseName || (details.category === "beats" ? "JAMLY Beat Licenses" : ""),
    licenseTerms: details.licenseTerms || (details.category === "beats" ? standardBeatTerms : ""),
    packages: details.packages.map((item) => ({
      ...item,
      price: displayListingPrice(item.price, currency, rate),
      deliveryDays: item.deliveryDays?.toString() ?? "",
      revisions: item.revisions?.toString() ?? "",
      features: item.features.join("\n")
    })),
    faq: details.faq.map((item) => ({ ...item }))
  };
}

export function buildListingWizardInput({
  values,
  status,
  listingId,
  ownerId,
  rate,
  existing,
  assets = []
}: {
  values: ListingWizardValues;
  status: CommerceStatus;
  listingId: string;
  ownerId?: string;
  rate: number;
  existing?: Listing;
  assets?: UploadedListingAsset[];
}): CommerceListingInput {
  const uploaded = new Map(assets.map((asset) => [asset.kind, asset]));
  const pricingRate = Number.isFinite(values.priceRate) ? values.priceRate : rate;
  const isBeat = values.kind === "product" && values.category === "beats";
  const price = toListingUsd(
    isBeat ? values.nonExclusive : values.price,
    values.priceCurrency,
    pricingRate
  );
  const existingProductPath =
    existing &&
    getListingCommerce(existing).kind === "product" &&
    getListingCommerce(existing).category !== "beats"
      ? existing.deliveryFiles?.nonExclusive
      : undefined;
  const details = {
    ...createCommerceDetails(values.kind, values.category),
    status,
    subgenre: values.subgenre.trim(),
    musicalKey: listingHasMusicalFields(values.kind, values.category) ? values.musicalKey : "",
    vocalType: listingHasVocalFields(values.category) ? values.vocalType : "",
    fileFormats: values.fileFormats,
    deliveryDays: values.kind === "product" ? 0 : optionalNumber(values.deliveryDays),
    revisions: values.kind === "product" ? null : optionalNumber(values.revisions),
    licenseName: values.licenseName.trim(),
    licenseTerms: values.licenseTerms.trim(),
    packages: (values.kind === "service" ? values.packages : []).map((item) => ({
      id: item.id,
      name: item.name.trim(),
      description: item.description.trim(),
      price: toListingUsd(item.price, values.priceCurrency, pricingRate),
      deliveryDays: optionalNumber(item.deliveryDays),
      revisions: optionalNumber(item.revisions),
      features: item.features
        .split("\n")
        .map((value) => value.trim())
        .filter(Boolean)
    })),
    faq: values.faq.map((item) => ({ question: item.question.trim(), answer: item.answer.trim() }))
  };
  return {
    id: listingId,
    expectedCreatorId: ownerId ?? existing?.creatorId,
    title: values.title.trim(),
    description: values.description.trim(),
    genre: values.genre.trim(),
    bpm: listingHasMusicalFields(values.kind, values.category) ? optionalNumber(values.bpm) : null,
    tags: values.tags
      .split(",")
      .map((value) => value.trim())
      .filter(Boolean),
    price,
    audioPreviewUrl: uploaded.get("preview")?.publicUrl ?? existing?.audioPreviewUrl ?? "",
    coverImageUrl: uploaded.get("cover")?.publicUrl ?? existing?.coverImageUrl ?? "",
    legacyCategory: getLegacyCategory(values.kind, values.category, existing?.category),
    licensePrices: isBeat
      ? {
          nonExclusive: toListingUsd(values.nonExclusive, values.priceCurrency, pricingRate),
          unlimited: toListingUsd(values.unlimited, values.priceCurrency, pricingRate),
          exclusive: toListingUsd(values.exclusive, values.priceCurrency, pricingRate)
        }
      : null,
    deliveryFiles: isBeat
      ? {
          nonExclusive: uploaded.get("mp3")?.path ?? existing?.deliveryFiles?.nonExclusive ?? null,
          unlimited: uploaded.get("unlimited")?.path ?? existing?.deliveryFiles?.unlimited ?? null,
          exclusive: uploaded.get("exclusive")?.path ?? existing?.deliveryFiles?.exclusive ?? null
        }
      : undefined,
    productDeliveryPath:
      values.kind === "product" && !isBeat
        ? (uploaded.get("product")?.path ?? existingProductPath ?? undefined)
        : undefined,
    commerce: details
  };
}

function optionalNumber(value: string) {
  return value.trim() ? Number(value) : null;
}

function inferLegacyDeliveryDays(turnaround: string) {
  const numbers = turnaround.match(/\d+(?:[.,]\d+)?/g);
  const value = numbers
    ? Math.max(...numbers.map((number) => Number(number.replace(",", "."))))
    : 0;
  if (!value || !Number.isFinite(value)) return "";
  const days = /week|hafta/i.test(turnaround)
    ? value * 7
    : /hour|saat|\dh\b/i.test(turnaround)
      ? value / 24
      : value;
  return Math.max(1, Math.ceil(days)).toString();
}
