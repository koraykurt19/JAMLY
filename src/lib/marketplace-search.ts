import type { Listing } from "@/lib/types";
import type { JamlySupabaseClient } from "@/lib/supabase";
import { hydrateListings } from "@/lib/supabase-data";
import {
  getCommerceSchemaAvailability,
  mapCommerceCatalogueRow,
  setCommerceSchemaAvailability
} from "@/lib/commerce-data";
import {
  getListingCommerce,
  isCommerceCategory,
  legacyCommerceCategory
} from "@/lib/listing-commerce";
import { listingCategories } from "@/lib/marketplace-config";

export const MARKETPLACE_PAGE_SIZE = 24;
export const MARKETPLACE_SORTS = [
  "relevance",
  "popular",
  "newest",
  "price_asc",
  "price_desc",
  "rating"
] as const;
export type MarketplaceSort = (typeof MARKETPLACE_SORTS)[number];
export type MarketplaceFilters = {
  q: string;
  type: "" | "product" | "service";
  category: string;
  genre: string;
  subgenre: string;
  minPrice: number | null;
  maxPrice: number | null;
  minBpm: number | null;
  maxBpm: number | null;
  key: string;
  maxDelivery: number | null;
  minRating: number | null;
  location: string;
  vocalType: string;
  format: string;
  license: string;
  verified: boolean;
  sort: MarketplaceSort;
  view: "grid" | "list";
  page: number;
};
export type MarketplaceResult = {
  items: Listing[];
  total: number;
  page: number;
  pageSize: number;
  legacy: boolean;
  unavailableFilters: boolean;
};

export function marketplaceStartingPrice(listing: Listing) {
  const commerce = getListingCommerce(listing);
  const prices = [listing.price, ...commerce.packages.map((item) => item.price)];
  if (commerce.category === "beats" && listing.licensePrices)
    prices.push(...Object.values(listing.licensePrices));
  return Math.min(...prices.filter((price) => Number.isFinite(price) && price >= 0));
}

export function readMarketplaceFilters(
  params: Pick<URLSearchParams, "get">,
  mode = "discover"
): MarketplaceFilters {
  const text = (key: string, max = 100) => (params.get(key) ?? "").trim().slice(0, max);
  const number = (key: string, max: number) => {
    const raw = params.get(key);
    if (!raw?.trim()) return null;
    const value = Number(raw);
    return Number.isFinite(value) && value >= 0 ? Math.min(value, max) : null;
  };
  const integer = (key: string, max: number) => {
    const value = number(key, max);
    return value === null ? null : Math.floor(value);
  };
  let type: MarketplaceFilters["type"] =
    text("type") === "product" ? "product" : text("type") === "service" ? "service" : "";
  if (mode === "services") type = "service";
  if (mode === "beats") type = "product";
  const rawCategory = mode === "beats" ? "beats" : text("category");
  const category = isCommerceCategory(rawCategory, type || undefined) ? rawCategory : "";
  const sort = MARKETPLACE_SORTS.includes(text("sort") as MarketplaceSort)
    ? (text("sort") as MarketplaceSort)
    : "relevance";
  const result: MarketplaceFilters = {
    q: text("q", 160),
    type,
    category,
    genre: text("genre"),
    subgenre: text("subgenre"),
    minPrice: number("minPrice", 99999999),
    maxPrice: number("maxPrice", 99999999),
    minBpm: integer("minBpm", 240),
    maxBpm: integer("maxBpm", 240),
    key: text("key", 30),
    maxDelivery: integer("maxDelivery", 365),
    minRating: number("minRating", 5),
    location: text("location"),
    vocalType: text("vocalType"),
    format: text("format", 30),
    license: text("license"),
    verified: params.get("verified") === "1",
    sort,
    view: text("view") === "list" ? "list" : "grid",
    page: Math.max(1, Math.min(10000, Math.floor(number("page", 10000) ?? 1)))
  };
  if (result.minPrice !== null && result.maxPrice !== null && result.minPrice > result.maxPrice)
    [result.minPrice, result.maxPrice] = [result.maxPrice, result.minPrice];
  if (result.minBpm !== null && result.maxBpm !== null && result.minBpm > result.maxBpm)
    [result.minBpm, result.maxBpm] = [result.maxBpm, result.minBpm];
  if (type === "service") {
    result.minBpm = null;
    result.maxBpm = null;
    result.key = "";
    result.license = "";
  }
  if (type === "product") result.maxDelivery = null;
  if (category && !["recorded-vocals", "vocal-recording"].includes(category)) result.vocalType = "";
  return result;
}

export function marketplaceSearchParams(filters: MarketplaceFilters) {
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(filters)) {
    if (
      value === "" ||
      value === null ||
      value === false ||
      (key === "page" && value === 1) ||
      (key === "view" && value === "grid") ||
      (key === "sort" && value === "relevance")
    )
      continue;
    params.set(key, value === true ? "1" : String(value));
  }
  return params;
}

export function isMissingCommerceSchema(error: { code?: string; message?: string } | null) {
  return Boolean(
    error &&
    (["PGRST202", "PGRST205", "42883", "42P01"].includes(error.code ?? "") ||
      /search_music_marketplace.*(schema cache|does not exist)/i.test(error.message ?? ""))
  );
}

export async function searchMarketplace(
  client: JamlySupabaseClient,
  filters: MarketplaceFilters
): Promise<MarketplaceResult> {
  if (getCommerceSchemaAvailability(client) === false)
    return searchLegacyMarketplace(client, filters);
  const { page, view: _view, ...queryFilters } = filters;
  void _view;
  const { data, error } = await client.rpc("search_music_marketplace", {
    p_filters: queryFilters,
    p_page: page,
    p_page_size: MARKETPLACE_PAGE_SIZE
  });
  if (error) {
    if (isMissingCommerceSchema(error)) {
      setCommerceSchemaAvailability(client, false);
      return searchLegacyMarketplace(client, filters);
    }
    throw new Error(error.message);
  }
  const result = data as unknown as {
    items: Parameters<typeof mapCommerceCatalogueRow>[0][];
    total: number;
    page: number;
    pageSize: number;
  };
  if (!result || !Array.isArray(result.items) || !Number.isFinite(Number(result.total)))
    throw new Error("The catalogue response could not be read.");
  setCommerceSchemaAvailability(client, true);
  return {
    items: result.items.map(mapCommerceCatalogueRow),
    total: Number(result.total),
    page: Number(result.page) || page,
    pageSize: MARKETPLACE_PAGE_SIZE,
    legacy: false,
    unavailableFilters: false
  };
}

async function searchLegacyMarketplace(
  client: JamlySupabaseClient,
  filters: MarketplaceFilters
): Promise<MarketplaceResult> {
  const unavailableFilters = Boolean(
    filters.subgenre ||
    filters.key ||
    filters.maxDelivery !== null ||
    filters.minRating !== null ||
    filters.location ||
    filters.vocalType ||
    filters.format ||
    filters.license ||
    filters.verified ||
    filters.sort === "popular" ||
    filters.sort === "rating"
  );
  const empty = {
    items: [],
    total: 0,
    page: filters.page,
    pageSize: MARKETPLACE_PAGE_SIZE,
    legacy: true,
    unavailableFilters
  };
  if (unavailableFilters) return empty;
  let query = client
    .from("listings")
    .select("*", { count: "exact" })
    .eq("is_active", true)
    .eq("exclusive_sold", false);
  if (filters.type === "product") query = query.eq("category", "Beat");
  if (filters.type === "service") query = query.neq("category", "Beat");
  if (filters.category) {
    const legacy = listingCategories.filter(
      (category) => legacyCommerceCategory(category) === filters.category
    );
    if (!legacy.length) return empty;
    query = query.in("category", legacy);
  }
  if (filters.genre) query = query.eq("genre", filters.genre);
  if (filters.minPrice !== null) query = query.gte("price", filters.minPrice);
  if (filters.maxPrice !== null) query = query.lte("price", filters.maxPrice);
  if (filters.minBpm !== null) query = query.gte("bpm", filters.minBpm);
  if (filters.maxBpm !== null) query = query.lte("bpm", filters.maxBpm);
  if (filters.q) {
    const term = filters.q.replace(/[,%()_*\\]/g, " ").trim();
    if (term) {
      const { data: creators, error: creatorError } = await client
        .from("profiles")
        .select("id")
        .or(`handle.ilike.%${term}%,full_name.ilike.%${term}%`)
        .limit(100);
      if (creatorError) throw new Error(creatorError.message);
      const creatorIds = (creators ?? [])
        .map((creator) => creator.id)
        .filter((id) => /^[0-9a-f-]{36}$/i.test(id));
      const categories = listingCategories.filter((category) =>
        category.toLowerCase().includes(term.toLowerCase())
      );
      const aliases = categories.map((category) => `category.eq.${JSON.stringify(category)}`);
      if (creatorIds.length) aliases.push(`creator_id.in.(${creatorIds.join(",")})`);
      query = query.or(
        [
          `title.ilike.%${term}%`,
          `description.ilike.%${term}%`,
          `genre.ilike.%${term}%`,
          ...aliases
        ].join(",")
      );
    }
  }
  if (filters.sort === "price_asc" || filters.sort === "price_desc")
    query = query.order("price", { ascending: filters.sort === "price_asc" });
  query = query.order("created_at", { ascending: false }).order("id", { ascending: true });
  const offset = (filters.page - 1) * MARKETPLACE_PAGE_SIZE;
  const { data, error, count } = await query.range(offset, offset + MARKETPLACE_PAGE_SIZE - 1);
  if (error) throw new Error(error.message);
  return { ...empty, items: await hydrateListings(client, data ?? []), total: count ?? 0 };
}

/** Local catalogue mode uses the same filter semantics and never invents trust data. */
export function filterLocalMarketplace(
  items: Listing[],
  filters: MarketplaceFilters
): MarketplaceResult {
  const q = filters.q.toLocaleLowerCase();
  const filtered = items.filter((listing) => {
    const c = getListingCommerce(listing);
    return (
      c.status === "published" &&
      listing.isActive &&
      !listing.exclusiveSold &&
      (!q ||
        `${listing.title} ${listing.description} ${listing.genre} ${listing.creatorHandle} ${listing.creatorName} ${listing.tags.join(" ")}`
          .toLocaleLowerCase()
          .includes(q)) &&
      (!filters.type || c.kind === filters.type) &&
      (!filters.category || c.category === filters.category) &&
      (!filters.genre || listing.genre.toLocaleLowerCase() === filters.genre.toLocaleLowerCase()) &&
      (!filters.subgenre ||
        c.subgenre.toLocaleLowerCase().includes(filters.subgenre.toLocaleLowerCase())) &&
      (filters.minPrice === null || marketplaceStartingPrice(listing) >= filters.minPrice) &&
      (filters.maxPrice === null || marketplaceStartingPrice(listing) <= filters.maxPrice) &&
      (filters.minBpm === null || (listing.bpm !== null && listing.bpm >= filters.minBpm)) &&
      (filters.maxBpm === null || (listing.bpm !== null && listing.bpm <= filters.maxBpm)) &&
      (!filters.key || c.musicalKey === filters.key) &&
      (filters.maxDelivery === null ||
        (c.kind === "service" &&
          c.deliveryDays !== null &&
          c.deliveryDays <= filters.maxDelivery)) &&
      (filters.minRating === null || (c.rating !== null && c.rating >= filters.minRating)) &&
      (!filters.location ||
        c.creatorLocation.toLocaleLowerCase().includes(filters.location.toLocaleLowerCase())) &&
      (!filters.vocalType || c.vocalType === filters.vocalType) &&
      (!filters.format || c.fileFormats.includes(filters.format)) &&
      (!filters.license ||
        c.licenseName.toLocaleLowerCase().includes(filters.license.toLocaleLowerCase()) ||
        listing.licenseType?.toLocaleLowerCase().includes(filters.license.toLocaleLowerCase())) &&
      (!filters.verified || c.creatorVerified)
    );
  });
  filtered.sort((a, b) => {
    const ca = getListingCommerce(a),
      cb = getListingCommerce(b);
    if (filters.sort === "price_asc")
      return marketplaceStartingPrice(a) - marketplaceStartingPrice(b) || a.id.localeCompare(b.id);
    if (filters.sort === "price_desc")
      return marketplaceStartingPrice(b) - marketplaceStartingPrice(a) || a.id.localeCompare(b.id);
    if (filters.sort === "rating")
      return (
        (cb.rating ?? -1) - (ca.rating ?? -1) ||
        cb.reviewCount - ca.reviewCount ||
        a.id.localeCompare(b.id)
      );
    if (filters.sort === "popular")
      return cb.popularity - ca.popularity || a.id.localeCompare(b.id);
    if (filters.sort === "relevance" && q) {
      const score = (listing: Listing) =>
        Number(listing.title.toLocaleLowerCase().includes(q)) * 3 +
        Number(listing.tags.join(" ").toLocaleLowerCase().includes(q));
      const difference = score(b) - score(a);
      if (difference) return difference;
    }
    return (
      new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime() || a.id.localeCompare(b.id)
    );
  });
  const offset = (filters.page - 1) * MARKETPLACE_PAGE_SIZE;
  return {
    items: filtered.slice(offset, offset + MARKETPLACE_PAGE_SIZE),
    total: filtered.length,
    page: filters.page,
    pageSize: MARKETPLACE_PAGE_SIZE,
    legacy: false,
    unavailableFilters: false
  };
}
