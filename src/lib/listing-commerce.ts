import type { BeatDeliveryFiles, BeatLicensePrices, Listing, ListingCategory } from "@/lib/types";

export const PRODUCT_CATEGORIES = [
  { value: "beats", labelEn: "Beats", labelTr: "Beatler" },
  { value: "sample-packs", labelEn: "Sample packs", labelTr: "Sample paketleri" },
  { value: "loops", labelEn: "Loops", labelTr: "Looplar" },
  { value: "instrumentals", labelEn: "Instrumentals", labelTr: "Enstrümantaller" },
  { value: "midi", labelEn: "MIDI files", labelTr: "MIDI dosyaları" },
  { value: "recorded-vocals", labelEn: "Recorded vocals", labelTr: "Kayıtlı vokaller" }
] as const;
export const SERVICE_CATEGORIES = [
  { value: "mixing-mastering", labelEn: "Mixing & mastering", labelTr: "Miks ve mastering" },
  { value: "custom-beats", labelEn: "Custom beat production", labelTr: "Özel beat prodüksiyonu" },
  { value: "vocal-recording", labelEn: "Vocal recording", labelTr: "Vokal kaydı" },
  { value: "songwriting", labelEn: "Songwriting", labelTr: "Şarkı yazımı" },
  { value: "jingles", labelEn: "Jingle production", labelTr: "Jingle prodüksiyonu" },
  { value: "session-musicians", labelEn: "Session musicians", labelTr: "Stüdyo müzisyenleri" },
  { value: "sound-design", labelEn: "Sound design", labelTr: "Ses tasarımı" },
  { value: "music-production", labelEn: "Music production", labelTr: "Müzik prodüksiyonu" }
] as const;
export type CommerceKind = "product" | "service";
export type CommerceStatus = "draft" | "published" | "archived";
export type CommerceCategory =
  (typeof PRODUCT_CATEGORIES)[number]["value"] | (typeof SERVICE_CATEGORIES)[number]["value"];
export type CommercePackage = {
  id: string;
  name: string;
  description: string;
  price: number;
  deliveryDays: number | null;
  revisions: number | null;
  features: string[];
};
export type CommerceFaq = { question: string; answer: string };
export type CommerceDetails = {
  version: 1;
  kind: CommerceKind;
  category: CommerceCategory;
  status: CommerceStatus;
  subgenre: string;
  musicalKey: string;
  vocalType: string;
  fileFormats: string[];
  deliveryDays: number | null;
  revisions: number | null;
  licenseName: string;
  licenseTerms: string;
  packages: CommercePackage[];
  faq: CommerceFaq[];
};
export type ListingCommerce = CommerceDetails & {
  creatorVerified: boolean;
  creatorLocation: string;
  rating: number | null;
  reviewCount: number;
  popularity: number;
  completedOrders: number;
};
export type CommerceListingInput = {
  id?: string;
  expectedCreatorId?: string;
  title: string;
  description: string;
  genre: string;
  bpm: number | null;
  tags: string[];
  price: number;
  audioPreviewUrl: string;
  coverImageUrl: string;
  legacyCategory?: ListingCategory;
  licensePrices?: BeatLicensePrices | null;
  deliveryFiles?: BeatDeliveryFiles | null;
  productDeliveryPath?: string | null;
  commerce: CommerceDetails;
};
export type CommerceReview = {
  id: string;
  listingId: string;
  rating: number;
  body: string;
  createdAt: string;
  reviewerName: string;
  verifiedPurchase: true;
};

export const MUSICAL_KEYS = [
  "C",
  "C#",
  "D",
  "D#",
  "E",
  "F",
  "F#",
  "G",
  "G#",
  "A",
  "A#",
  "B"
].flatMap((key) => [`${key} major`, `${key} minor`]);
export const FILE_FORMATS = ["WAV", "MP3", "FLAC", "AIFF", "MIDI", "ZIP", "Stems"] as const;
export const VOCAL_TYPES = [
  "Soprano",
  "Mezzo-soprano",
  "Alto",
  "Tenor",
  "Baritone",
  "Bass",
  "Rap",
  "Choir",
  "Spoken word"
] as const;

export function commerceCategoryLabel(category: string, language: "tr" | "en") {
  const option = [...PRODUCT_CATEGORIES, ...SERVICE_CATEGORIES].find(
    (item) => item.value === category
  );
  return option ? (language === "tr" ? option.labelTr : option.labelEn) : category;
}
export function isCommerceCategory(value: unknown, kind?: CommerceKind): value is CommerceCategory {
  const options =
    kind === "product"
      ? PRODUCT_CATEGORIES
      : kind === "service"
        ? SERVICE_CATEGORIES
        : [...PRODUCT_CATEGORIES, ...SERVICE_CATEGORIES];
  return options.some((option) => option.value === value);
}
export function legacyCommerceCategory(category: ListingCategory): CommerceCategory {
  const map: Record<ListingCategory, CommerceCategory> = {
    Beat: "beats",
    Mixing: "mixing-mastering",
    Mastering: "mixing-mastering",
    Songwriting: "songwriting",
    "Vocal Feature": "vocal-recording",
    "Custom Production": "music-production",
    Guitar: "session-musicians",
    Lyrics: "songwriting",
    Jingle: "jingles",
    "Cover Art": "music-production"
  };
  return map[category];
}
export function getLegacyCategory(
  kind: CommerceKind,
  category: CommerceCategory,
  existing?: ListingCategory
): ListingCategory {
  if (
    existing &&
    legacyCommerceCategory(existing) === category &&
    (existing === "Beat") === (kind === "product")
  )
    return existing;
  if (kind === "product") return "Beat";
  const map: Partial<Record<CommerceCategory, ListingCategory>> = {
    "mixing-mastering": "Mixing",
    "custom-beats": "Custom Production",
    "vocal-recording": "Vocal Feature",
    songwriting: "Songwriting",
    jingles: "Jingle",
    "session-musicians": "Guitar",
    "sound-design": "Custom Production",
    "music-production": "Custom Production"
  };
  return map[category] ?? "Custom Production";
}
export function createCommerceDetails(
  kind: CommerceKind = "product",
  category: CommerceCategory = kind === "product" ? "beats" : "mixing-mastering"
): CommerceDetails {
  return {
    version: 1,
    kind,
    category,
    status: "draft",
    subgenre: "",
    musicalKey: "",
    vocalType: "",
    fileFormats: [],
    deliveryDays: kind === "product" ? 0 : null,
    revisions: null,
    licenseName: "",
    licenseTerms: "",
    packages: [],
    faq: []
  };
}
export function getListingCommerce(listing: Listing): ListingCommerce {
  if (listing.commerce) return listing.commerce;
  return {
    ...createCommerceDetails(
      listing.category === "Beat" ? "product" : "service",
      legacyCommerceCategory(listing.category)
    ),
    status: listing.isActive ? "published" : "draft",
    licenseName: listing.licenseType,
    fileFormats: listing.filesIncluded.filter((value) =>
      FILE_FORMATS.some((format) => format.toLowerCase() === value.toLowerCase())
    ),
    licenseTerms: "",
    creatorVerified: false,
    creatorLocation: "",
    rating: null,
    reviewCount: 0,
    popularity: 0,
    completedOrders: 0
  };
}
export function validateCommerceListing(input: CommerceListingInput): string[] {
  const errors: string[] = [];
  const details = input.commerce;
  if (!details) return ["Choose a listing type and category."];
  if (!isCommerceCategory(details.category, details.kind))
    errors.push("Choose a category for this listing type.");
  if (!["draft", "published", "archived"].includes(details?.status))
    errors.push("Invalid listing status.");
  if (input.title.trim().length > 160) errors.push("Title must contain at most 160 characters.");
  if (!Number.isFinite(input.price) || input.price < 0 || input.price > 99999999.99)
    errors.push("Price must be a valid USD amount.");
  if (Number.isFinite(input.price) && Number(input.price.toFixed(2)) !== input.price)
    errors.push("Prices must use whole currency minor units (at most two decimal places).");
  if (input.bpm !== null && (!Number.isInteger(input.bpm) || input.bpm < 40 || input.bpm > 240))
    errors.push("BPM must be between 40 and 240.");
  if (details?.musicalKey && !MUSICAL_KEYS.includes(details.musicalKey))
    errors.push("Choose a valid musical key.");
  if (
    details?.fileFormats.some(
      (format) => !FILE_FORMATS.includes(format as (typeof FILE_FORMATS)[number])
    )
  )
    errors.push("Choose supported file formats.");
  if (
    details?.deliveryDays !== null &&
    (!Number.isInteger(details.deliveryDays) ||
      details.deliveryDays < 0 ||
      details.deliveryDays > 365)
  )
    errors.push("Delivery must be 0–365 days.");
  if (
    details?.revisions !== null &&
    (!Number.isInteger(details.revisions) || details.revisions < 0 || details.revisions > 100)
  )
    errors.push("Revisions must be 0–100.");
  if (
    details?.packages.length > 3 ||
    new Set(details?.packages.map((item) => item.id)).size !== details?.packages.length
  )
    errors.push("Use up to three packages with unique IDs.");
  if (
    details?.packages.some(
      (item) =>
        !/^[a-z0-9-]{1,40}$/.test(item.id) ||
        (details.status === "published" && !item.name.trim()) ||
        item.name.length > 100 ||
        item.description.length > 2000 ||
        item.features.length > 30 ||
        item.features.some((feature) => feature.length > 300) ||
        !Number.isFinite(item.price) ||
        item.price < 0 ||
        (details.status === "published" && item.price === 0) ||
        Number(item.price.toFixed(2)) !== item.price ||
        item.price > 99999999.99 ||
        (item.deliveryDays !== null &&
          (!Number.isInteger(item.deliveryDays) ||
            item.deliveryDays < 0 ||
            item.deliveryDays > 365)) ||
        (item.revisions !== null &&
          (!Number.isInteger(item.revisions) || item.revisions < 0 || item.revisions > 100))
    )
  )
    errors.push("Check package names, prices, delivery and revisions.");
  if (
    details?.faq.length > 12 ||
    details?.faq.some(
      (item) =>
        (details.status === "published" && (!item.question.trim() || !item.answer.trim())) ||
        item.question.length > 300 ||
        item.answer.length > 3000
    )
  )
    errors.push("FAQ entries require a question and answer.");
  if (input.description.length > 20000 || input.tags.length > 30)
    errors.push("Description or tags are too long.");
  if (input.genre.length > 100) errors.push("Genre must contain at most 100 characters.");
  if (details?.status === "published") {
    if (
      input.title.trim().length < 5 ||
      input.description.trim().length < 30 ||
      !input.genre.trim()
    )
      errors.push("Publishing requires a title, genre and detailed description.");
    if (input.price <= 0 || !input.audioPreviewUrl || !input.coverImageUrl)
      errors.push("Publishing requires a positive price, audio preview and cover.");
    if (details.kind === "service" && (!details.deliveryDays || details.deliveryDays < 1))
      errors.push("Set a delivery duration for your service.");
    if (
      details.kind === "product" &&
      (!details.licenseName.trim() || !details.licenseTerms.trim() || !details.fileFormats.length)
    )
      errors.push("Products require license terms and file formats.");
    if (
      details.kind === "product" &&
      details.category !== "beats" &&
      !input.productDeliveryPath &&
      !input.deliveryFiles?.nonExclusive
    )
      errors.push("Upload a private product delivery package.");
    if (
      details.kind === "product" &&
      details.category === "beats" &&
      (!input.licensePrices ||
        !input.deliveryFiles ||
        Object.values(input.licensePrices).some(
          (price) => !Number.isFinite(price) || price <= 0 || Number(price.toFixed(2)) !== price
        ) ||
        Object.values(input.deliveryFiles).some((path) => !path))
    )
      errors.push("Beats require all three license prices and private delivery packages.");
  }
  return errors;
}
