import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database, Json } from "@/lib/database.types";
import type { Listing } from "@/lib/types";
import {
  createCommerceDetails,
  getLegacyCategory,
  getListingCommerce,
  isCommerceCategory,
  validateCommerceListing,
  type CommerceDetails,
  type CommerceListingInput,
  type CommerceReview,
  type CommerceStatus,
  type ListingCommerce
} from "@/lib/listing-commerce";

type Client = SupabaseClient<Database> | null;
export const COMMERCE_REVIEW_PAGE_SIZE = 10;
export type CommerceCatalogueRow = Omit<
  Database["public"]["Views"]["music_commerce_catalog"]["Row"],
  "description" | "search_document"
>;
const DEFAULT_AVATAR =
  "https://images.unsplash.com/photo-1516280440614-37939bbacd81?auto=format&fit=crop&w=300&q=80";
const DEFAULT_COVER =
  "https://images.unsplash.com/photo-1511379938547-c1f69419868d?auto=format&fit=crop&w=1400&q=80";
const SCHEMA_AVAILABILITY_TTL_MS = 30_000;
const schemaAvailability = new WeakMap<
  NonNullable<Client>,
  { available: boolean; expiresAt: number }
>();

/** Cache only deployment capability, never account data or permission failures. */
export function setCommerceSchemaAvailability(client: Client, available: boolean) {
  if (client)
    schemaAvailability.set(client, {
      available,
      expiresAt: Date.now() + SCHEMA_AVAILABILITY_TTL_MS
    });
}
export function getCommerceSchemaAvailability(client: Client): boolean | null {
  if (!client) return null;
  const cached = schemaAvailability.get(client);
  return cached && cached.expiresAt > Date.now() ? cached.available : null;
}

export function isCommerceUnavailable(error: unknown) {
  if (!error || typeof error !== "object") return false;
  const code = "code" in error ? String(error.code) : "";
  return ["PGRST202", "PGRST205", "42P01", "42883"].includes(code);
}
function fail(error: { message?: string; code?: string } | null, fallback: string): never {
  if (isCommerceUnavailable(error))
    throw Object.assign(
      new Error(
        "The music commerce migration has not been enabled. Your existing listings are preserved; advanced saves are unavailable until deployment review is complete."
      ),
      { code: error?.code }
    );
  throw new Error(error?.message || fallback);
}
function assertClient(client: Client): asserts client is NonNullable<Client> {
  if (!client) throw new Error("Sign in to a configured JAMLY account to save changes.");
}
export async function commerceSchemaAvailable(client: Client) {
  assertClient(client);
  const cached = getCommerceSchemaAvailability(client);
  if (cached !== null) return cached;
  const { error } = await client
    .from("commerce_listing_details")
    .select("listing_id", { head: true })
    .limit(1);
  if (error && isCommerceUnavailable(error)) {
    setCommerceSchemaAvailability(client, false);
    return false;
  }
  if (error) fail(error, "Commerce availability could not be checked.");
  setCommerceSchemaAvailability(client, true);
  return true;
}
export async function saveCommerceListing(client: Client, input: CommerceListingInput) {
  assertClient(client);
  const errors = validateCommerceListing(input);
  if (errors.length) throw new Error(errors[0]);
  const expectedCreatorId = input.expectedCreatorId || (await client.auth.getUser()).data.user?.id;
  if (!expectedCreatorId) throw new Error("Sign in before saving a listing.");
  const id = input.id || crypto.randomUUID();
  const d = input.commerce;
  // Only editable metadata is serialized. Ratings/verification are DB projections.
  const details: CommerceDetails = {
    version: 1,
    kind: d.kind,
    category: d.category,
    status: d.status,
    subgenre: d.subgenre.trim(),
    musicalKey: d.musicalKey,
    vocalType: d.vocalType,
    fileFormats: d.fileFormats,
    deliveryDays: d.deliveryDays,
    revisions: d.revisions,
    licenseName: d.licenseName.trim(),
    licenseTerms: d.licenseTerms.trim(),
    packages: d.packages,
    faq: d.faq
  };
  const productPath =
    input.productDeliveryPath ||
    (d.kind === "product" && d.category !== "beats" ? input.deliveryFiles?.nonExclusive : null);
  const { data, error } = await client.rpc("save_commerce_listing", {
    p_listing_id: id,
    p_listing: {
      expected_creator_id: expectedCreatorId,
      title: input.title.trim(),
      description: input.description.trim(),
      genre: input.genre.trim(),
      bpm: input.bpm,
      tags: input.tags,
      price: input.price,
      category: getLegacyCategory(d.kind, d.category, input.legacyCategory),
      audio_preview_url: input.audioPreviewUrl,
      cover_image_url: input.coverImageUrl,
      ...(input.licensePrices
        ? {
            price_non_exclusive: input.licensePrices.nonExclusive,
            price_unlimited: input.licensePrices.unlimited,
            price_exclusive: input.licensePrices.exclusive
          }
        : {}),
      ...(input.deliveryFiles
        ? {
            delivery_mp3_path: input.deliveryFiles.nonExclusive,
            delivery_unlimited_path: input.deliveryFiles.unlimited,
            delivery_exclusive_path: input.deliveryFiles.exclusive
          }
        : {}),
      ...(productPath ? { product_delivery_path: productPath } : {})
    } as Json,
    p_commerce: details as unknown as Json
  });
  if (error) fail(error, "Listing could not be saved.");
  if (!data) throw new Error("Listing save did not return an identifier.");
  return data;
}
export async function setCommerceListingStatus(client: Client, id: string, status: CommerceStatus) {
  assertClient(client);
  const { error } = await client.rpc("set_commerce_listing_status", {
    p_listing_id: id,
    p_status: status
  });
  if (error) fail(error, "Listing status could not be changed.");
}
export async function createProductOrder(
  client: Client,
  id: string,
  packageId: string | null = null,
  acceptedTerms = false,
  expectedBuyerId?: string
) {
  assertClient(client);
  if (!acceptedTerms) throw new Error("Please accept the product license terms first.");
  const expectedBuyer = expectedBuyerId || (await client.auth.getUser()).data.user?.id;
  if (!expectedBuyer) throw new Error("Sign in before purchasing a product.");
  const { data, error } = await client.rpc("purchase_commerce_product", {
    p_listing_id: id,
    p_package_id: packageId,
    p_accepted_terms: acceptedTerms,
    p_expected_buyer: expectedBuyer
  });
  if (error) fail(error, "Product order could not be created.");
  if (!data) throw new Error("Product order did not return an identifier.");
  return data;
}
export async function getOrderDeliveryPath(client: Client, orderId: string) {
  assertClient(client);
  const { data, error } = await client.rpc("get_commerce_order_delivery", { p_order_id: orderId });
  if (error) fail(error, "Purchased delivery is not available.");
  if (!data || data.includes("://") || data.includes(".."))
    throw new Error("Invalid private delivery reference.");
  return data;
}
export async function createProductDownloadUrl(client: Client, orderId: string) {
  assertClient(client);
  const path = await getOrderDeliveryPath(client, orderId);
  const { data, error } = await client.storage
    .from("license-deliverables")
    .createSignedUrl(path, 60, { download: true });
  if (error) fail(error, "Purchased delivery could not be signed.");
  return data.signedUrl;
}
export async function fetchListingReviews(
  client: Client,
  listingId: string,
  page = 1
): Promise<{ items: CommerceReview[]; count: number; schemaAvailable: boolean }> {
  assertClient(client);
  const offset = (Math.max(1, Math.floor(page)) - 1) * COMMERCE_REVIEW_PAGE_SIZE;
  const { data, error, count } = await client
    .from("listing_reviews")
    .select("id,listing_id,reviewer_id,rating,body,is_published,created_at", { count: "exact" })
    .eq("listing_id", listingId)
    .eq("is_published", true)
    .order("created_at", { ascending: false })
    .order("id")
    .range(offset, offset + COMMERCE_REVIEW_PAGE_SIZE - 1);
  if (error && isCommerceUnavailable(error)) return { items: [], count: 0, schemaAvailable: false };
  if (error) fail(error, "Reviews could not be loaded.");
  const ids = [...new Set((data || []).map((row) => row.reviewer_id))];
  const profiles = ids.length
    ? await client.from("profiles").select("id, full_name").in("id", ids)
    : { data: [], error: null };
  if (profiles.error) fail(profiles.error, "Review authors could not be loaded.");
  const names = new Map((profiles.data || []).map((row) => [row.id, row.full_name]));
  return {
    items: (data || []).map((row) => ({
      id: row.id,
      listingId: row.listing_id,
      rating: row.rating,
      body: row.body,
      createdAt: row.created_at,
      reviewerName: names.get(row.reviewer_id) || "JAMLY member",
      verifiedPurchase: true
    })),
    count: count || 0,
    schemaAvailable: true
  };
}
export async function fetchReviewEligibility(
  client: Client,
  listingId: string
): Promise<{ orderId: string; listingTitle: string }[]> {
  assertClient(client);
  const { data: auth } = await client.auth.getUser();
  if (!auth.user) return [];
  const { data, error } = await client.rpc("commerce_review_eligibility", {
    p_listing_id: listingId
  });
  if (error && isCommerceUnavailable(error)) return [];
  if (error) fail(error, "Review eligibility could not be loaded.");
  return (data || []).map((row) => ({ orderId: row.order_id, listingTitle: row.listing_title }));
}
export async function submitListingReview(
  client: Client,
  input: { orderId: string; rating: number; body: string }
) {
  assertClient(client);
  if (
    !Number.isInteger(input.rating) ||
    input.rating < 1 ||
    input.rating > 5 ||
    input.body.trim().length < 10 ||
    input.body.trim().length > 5000
  )
    throw new Error("A review needs 1–5 stars and 10–5000 characters.");
  const { error } = await client.rpc("submit_listing_review", {
    p_order_id: input.orderId,
    p_rating: input.rating,
    p_body: input.body.trim()
  });
  if (error) fail(error, "Review could not be submitted.");
}

/** Safe RPC/view row: { base: legacy public listing JSON, commerce: metadata +
 * trusted aggregate stats, creator_handle/name/avatar_url/location, ...indices }.
 * The SQL projection removes every delivery path before this reaches the caller.
 */
export function mapCommerceCatalogueRow(row: CommerceCatalogueRow): Listing {
  const base = record(row.base);
  const category = String(base.category || "Custom Production") as Listing["category"];
  const isBeat = category === "Beat";
  const prices =
    isBeat &&
    number(base.price_non_exclusive) > 0 &&
    number(base.price_unlimited) > 0 &&
    number(base.price_exclusive) > 0
      ? {
          nonExclusive: number(base.price_non_exclusive),
          unlimited: number(base.price_unlimited),
          exclusive: number(base.price_exclusive)
        }
      : null;
  const listing: Listing = {
    id: row.id,
    creatorId: row.creator_id,
    creatorHandle: row.creator_handle,
    creatorName: row.creator_name,
    creatorAvatarUrl: row.creator_avatar_url || DEFAULT_AVATAR,
    title: row.title,
    category,
    genre: row.genre,
    bpm: row.bpm,
    price: Number(row.price),
    description: String(base.description || ""),
    audioPreviewUrl: String(base.audio_preview_url || ""),
    coverImageUrl: String(base.cover_image_url || DEFAULT_COVER),
    licenseType: String(base.license_type || "Service") as Listing["licenseType"],
    turnaround: String(base.turnaround || ""),
    tags: strings(base.tags),
    moods: [],
    useCases: [],
    deliverySpeed: isBeat ? "instant" : "standard",
    deliverables: [],
    filesIncluded: [],
    revisionPolicy: "",
    markers: [],
    licensePrices: prices,
    deliveryFiles: null,
    exclusiveSold: Boolean(base.exclusive_sold),
    isActive: Boolean(base.is_active),
    exclusiveAvailable: isBeat && !base.exclusive_sold,
    commercialUse: isBeat,
    analytics: { views: 0, plays: 0, saves: 0, conversionRate: 0 },
    createdAt: row.created_at
  };
  listing.commerce = normalizeCommerce(row.commerce, listing);
  listing.filesIncluded = listing.commerce.fileFormats;
  listing.revisionPolicy =
    listing.commerce.revisions === null ? "" : String(listing.commerce.revisions);
  listing.deliverySpeed =
    listing.commerce.kind === "product"
      ? "instant"
      : listing.commerce.deliveryDays !== null && listing.commerce.deliveryDays <= 2
        ? "fast"
        : "standard";
  return listing;
}
export function normalizeCommerce(value: unknown, listing: Listing): ListingCommerce {
  const raw = record(value);
  const fallback = getListingCommerce({ ...listing, commerce: undefined });
  const kind = raw.kind === "product" || raw.kind === "service" ? raw.kind : fallback.kind;
  const details = createCommerceDetails(
    kind,
    isCommerceCategory(raw.category, kind) ? raw.category : fallback.category
  );
  const count = Math.max(0, Math.floor(number(raw.reviewCount)));
  const rating = number(raw.rating);
  return {
    ...details,
    status:
      raw.status === "published" || raw.status === "archived" || raw.status === "draft"
        ? raw.status
        : fallback.status,
    subgenre: String(raw.subgenre || ""),
    musicalKey: String(raw.musicalKey || ""),
    vocalType: String(raw.vocalType || ""),
    fileFormats: strings(raw.fileFormats),
    deliveryDays: nullableNumber(raw.deliveryDays),
    revisions: nullableNumber(raw.revisions),
    licenseName: String(raw.licenseName || fallback.licenseName),
    licenseTerms: String(raw.licenseTerms || ""),
    packages: Array.isArray(raw.packages)
      ? raw.packages
          .slice(0, 3)
          .map((item) => {
            const p = record(item);
            return {
              id: String(p.id || ""),
              name: String(p.name || ""),
              description: String(p.description || ""),
              price: number(p.price),
              deliveryDays: nullableNumber(p.deliveryDays),
              revisions: nullableNumber(p.revisions),
              features: strings(p.features)
            };
          })
          .filter((item) => raw.status !== "published" || (item.id && item.name && item.price > 0))
      : [],
    faq: Array.isArray(raw.faq)
      ? raw.faq
          .slice(0, 12)
          .map((item) => {
            const f = record(item);
            return { question: String(f.question || ""), answer: String(f.answer || "") };
          })
          .filter((item) => raw.status !== "published" || (item.question && item.answer))
      : [],
    creatorVerified: raw.creatorVerified === true,
    creatorLocation: String(raw.creatorLocation || ""),
    rating: count > 0 && rating >= 1 && rating <= 5 ? rating : null,
    reviewCount: count,
    popularity: Math.max(0, number(raw.popularity)),
    completedOrders: Math.max(0, Math.floor(number(raw.completedOrders)))
  };
}
export async function enrichCommerceListings(
  client: Client,
  listings: Listing[]
): Promise<Listing[]> {
  assertClient(client);
  if (!listings.length) return listings;
  if (getCommerceSchemaAvailability(client) === false)
    return listings.map((listing) => ({
      ...listing,
      commerce: normalizeCommerce(undefined, listing)
    }));
  const ids = listings.map((listing) => listing.id);
  const [catalogue, metadata] = await Promise.all([
    client.from("music_commerce_catalog").select("id,commerce").in("id", ids),
    client
      .from("commerce_listing_details")
      .select("listing_id,details,status,kind,category")
      .in("listing_id", ids)
  ]);
  if (catalogue.error && !isCommerceUnavailable(catalogue.error))
    fail(catalogue.error, "Commerce listing data could not be loaded.");
  if (metadata.error && !isCommerceUnavailable(metadata.error))
    fail(metadata.error, "Commerce listing details could not be loaded.");
  setCommerceSchemaAvailability(client, !catalogue.error && !metadata.error);
  const publicData = new Map((catalogue.data || []).map((row) => [row.id, row.commerce]));
  const ownData = new Map(
    (metadata.data || []).map((row) => [
      row.listing_id,
      { ...record(row.details), kind: row.kind, category: row.category, status: row.status }
    ])
  );
  return listings.map((listing) => ({
    ...listing,
    commerce: normalizeCommerce(publicData.get(listing.id) || ownData.get(listing.id), listing)
  }));
}
function record(value: unknown): Record<string, unknown> {
  return value && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};
}
function strings(value: unknown): string[] {
  return Array.isArray(value)
    ? value.filter((item): item is string => typeof item === "string")
    : [];
}
function number(value: unknown) {
  const n = Number(value);
  return Number.isFinite(n) ? n : 0;
}
function nullableNumber(value: unknown) {
  return value === null || value === undefined || value === "" ? null : number(value);
}
