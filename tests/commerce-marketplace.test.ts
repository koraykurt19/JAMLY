import assert from "node:assert/strict";
import { afterEach, mock, test } from "node:test";
import { audioPeaks } from "../src/lib/audio-waveform";
import { createCommerceDetails } from "../src/lib/listing-commerce";
import {
  filterLocalMarketplace,
  marketplaceSearchParams,
  marketplaceStartingPrice,
  readMarketplaceFilters,
  searchMarketplace
} from "../src/lib/marketplace-search";
import * as data from "../src/lib/supabase-data";
import type { Listing } from "../src/lib/types";
import type { JamlySupabaseClient } from "../src/lib/supabase";
import { purchasedLicensePresentation } from "../src/lib/purchased-license";
import { buildLicenseSnapshot } from "../src/lib/beat-licenses";

afterEach(() => mock.restoreAll());
const filters = (query = "") => readMarketplaceFilters(new URLSearchParams(query));
function listing(id: string, price: number, overrides: Partial<Listing> = {}): Listing {
  return {
    id,
    title: id,
    creatorId: "creator-a",
    creatorName: "Test fixture",
    creatorHandle: "fixture",
    category: "Beat",
    genre: "Trap",
    bpm: 140,
    price,
    description: "Music fixture for isolated filter tests",
    tags: [],
    filesIncluded: [],
    isActive: true,
    exclusiveSold: false,
    licensePrices: null,
    createdAt: "2026-12-01",
    ...overrides
  } as Listing;
}
function commerce(overrides = {}) {
  return {
    ...createCommerceDetails("product", "sample-packs"),
    status: "published" as const,
    creatorVerified: false,
    creatorLocation: "Istanbul",
    rating: null,
    reviewCount: 0,
    popularity: 0,
    completedOrders: 0,
    ...overrides
  };
}

test("marketplace query filters round-trip every supported dimension without a fixed price ceiling", () => {
  const query =
    "q=warm&type=product&category=recorded-vocals&genre=Soul&subgenre=Neo+Soul&minPrice=20&maxPrice=2500&minBpm=80&maxBpm=100&key=C%23+minor&minRating=4.5&location=London&vocalType=Alto&format=WAV&license=Royalty-free&verified=1&sort=rating&view=list&page=3";
  const parsed = filters(query);
  assert.equal(parsed.maxPrice, 2500);
  assert.equal(parsed.key, "C# minor");
  assert.equal(parsed.category, "recorded-vocals");
  assert.deepEqual(filters(marketplaceSearchParams(parsed).toString()), parsed);
});
test("invalid query values are bounded and category-specific fields cannot leak across models", () => {
  const service = filters(
    "type=service&category=sample-packs&minBpm=100&key=C+major&license=Exclusive&maxDelivery=7&page=-2&minRating=99"
  );
  assert.equal(service.category, "");
  assert.equal(service.minBpm, null);
  assert.equal(service.key, "");
  assert.equal(service.license, "");
  assert.equal(service.page, 1);
  assert.equal(service.minRating, 5);
  assert.equal(service.maxDelivery, 7);
  const product = filters(
    "type=product&category=loops&maxDelivery=3&vocalType=Tenor&sort=spoofed&maxPrice=NaN"
  );
  assert.equal(product.maxDelivery, null);
  assert.equal(product.vocalType, "");
  assert.equal(product.sort, "relevance");
  assert.equal(product.maxPrice, null);
});
test("fixed catalogue routes preserve their product/service scope", () => {
  assert.equal(
    readMarketplaceFilters(new URLSearchParams("type=product"), "services").type,
    "service"
  );
  assert.equal(
    readMarketplaceFilters(new URLSearchParams("category=midi"), "beats").category,
    "beats"
  );
});
test("integer-only filter dimensions cannot produce invalid SQL integer casts", () => {
  const value = filters("minBpm=120.5&maxBpm=149.8&maxDelivery=2.5");
  assert.deepEqual([value.minBpm, value.maxBpm, value.maxDelivery], [120, 149, 2]);
});
test("price/BPM bounds normalize reversed ranges and clearing q stays cleared", () => {
  const value = filters("minPrice=1000&maxPrice=20&minBpm=180&maxBpm=80&q=");
  assert.deepEqual(
    [value.minPrice, value.maxPrice, value.minBpm, value.maxBpm],
    [20, 1000, 80, 180]
  );
  assert.equal(marketplaceSearchParams(value).has("q"), false);
});
test("local filtering uses real package starting prices, ratings and verification", () => {
  const first = listing("package", 500, {
    commerce: commerce({
      packages: [
        {
          id: "basic",
          name: "Basic",
          price: 50,
          description: "",
          deliveryDays: 0,
          revisions: 0,
          features: []
        }
      ],
      creatorVerified: true,
      rating: 4.7,
      reviewCount: 3,
      fileFormats: ["WAV"]
    })
  });
  const second = listing("no-review", 10);
  const result = filterLocalMarketplace(
    [first, second],
    filters("maxPrice=100&minRating=4&verified=1&format=WAV")
  );
  assert.equal(marketplaceStartingPrice(first), 50);
  assert.deepEqual(
    result.items.map((item) => item.id),
    ["package"]
  );
});
test("drafts, archives and sold listings never appear in discovery", () => {
  const result = filterLocalMarketplace(
    [
      listing("draft", 10, { commerce: commerce({ status: "draft" }) }),
      listing("archive", 10, { commerce: commerce({ status: "archived" }) }),
      listing("sold", 10, { exclusiveSold: true }),
      listing("live", 10)
    ],
    filters()
  );
  assert.deepEqual(
    result.items.map((item) => item.id),
    ["live"]
  );
});
test("typed genre and descriptive filters have consistent case-insensitive semantics", () => {
  const item = listing("partial", 25, {
    commerce: commerce({ subgenre: "Melodic Trap", licenseName: "Royalty-free sample license" })
  });
  const result = filterLocalMarketplace(
    [item],
    filters("genre=trap&subgenre=melodic&license=royalty-free")
  );
  assert.deepEqual(
    result.items.map((value) => value.id),
    ["partial"]
  );
});
test("discovery pages are bounded and sorted using genuine popularity and reviews", () => {
  const items = Array.from({ length: 53 }, (_, index) =>
    listing(`item-${String(index).padStart(2, "0")}`, index + 1, {
      commerce: commerce({ popularity: index, reviewCount: index, rating: index ? 4 : null })
    })
  );
  const first = filterLocalMarketplace(items, filters("sort=popular"));
  const second = filterLocalMarketplace(items, filters("sort=popular&page=2"));
  assert.equal(first.items.length, 24);
  assert.equal(second.items.length, 24);
  assert.equal(second.total, 53);
  assert.equal(first.items[0].id, "item-52");
  assert.equal(new Set([...first.items, ...second.items].map((item) => item.id)).size, 48);
});
test("catalogue RPC receives normalized filters and bounded pagination, never display state", async () => {
  const client = {
    rpc: async (name: string, args: Record<string, unknown>) => {
      assert.equal(name, "search_music_marketplace");
      assert.equal(args.p_page_size, 24);
      assert.equal(args.p_page, 4);
      assert.equal((args.p_filters as Record<string, unknown>).maxPrice, 5000);
      assert.equal("view" in (args.p_filters as object), false);
      return { data: { items: [], total: 0, page: 4, pageSize: 24 }, error: null };
    }
  } as unknown as JamlySupabaseClient;
  const result = await searchMarketplace(client, filters("page=4&view=list&maxPrice=5000"));
  assert.equal(result.legacy, false);
});
test("legacy compatibility search is still server-paginated and sanitizes PostgREST text", async () => {
  const calls: Array<[string, ...unknown[]]> = [];
  const chain = new Proxy(
    {},
    {
      get(_target, name) {
        return (...args: unknown[]) => {
          calls.push([String(name), ...args]);
          return name === "range" ? Promise.resolve({ data: [], count: 50, error: null }) : chain;
        };
      }
    }
  );
  mock.method(data, "hydrateListings", async () => []);
  const client = {
    rpc: async () => ({ error: { code: "PGRST202" }, data: null }),
    from: (table: string) =>
      table === "profiles"
        ? {
            select: () => ({
              or: () => ({
                limit: async () => ({
                  data: [{ id: "10000000-0000-4000-8000-000000000001" }],
                  error: null
                })
              })
            })
          }
        : chain
  } as unknown as JamlySupabaseClient;
  const result = await searchMarketplace(client, filters("q=x%2Cor%28y%29%25&page=2&sort=newest"));
  assert.equal(result.total, 50);
  assert.equal(result.legacy, true);
  assert.deepEqual(
    calls.find((call) => call[0] === "range"),
    ["range", 24, 47]
  );
  assert.equal(String(calls.find((call) => call[0] === "or")?.[1]).includes("or(y)"), false);
  assert.match(
    String(calls.find((call) => call[0] === "or")?.[1]),
    /creator_id.in.\(10000000-0000-4000-8000-000000000001\)/
  );
});
test("missing metadata never silently ignores a requested trust filter", async () => {
  const client = {
    rpc: async () => ({ error: { code: "PGRST202" }, data: null }),
    from: () => {
      throw new Error("Must not broaden this query");
    }
  } as unknown as JamlySupabaseClient;
  const result = await searchMarketplace(client, filters("verified=1"));
  assert.equal(result.unavailableFilters, true);
  assert.equal(result.total, 0);
});
test("real catalogue errors do not fall back to demo records", async () => {
  const client = {
    rpc: async () => ({ error: { code: "42501", message: "Permission denied" }, data: null })
  } as unknown as JamlySupabaseClient;
  await assert.rejects(() => searchMarketplace(client, filters()), /Permission denied/);
});
test("waveforms use decoded amplitudes, retain silence and include both channels", () => {
  assert.deepEqual(audioPeaks([new Float32Array(8)], 4), [0, 0, 0, 0]);
  assert.deepEqual(
    audioPeaks([new Float32Array([0, 0, 0, 0]), new Float32Array([0, 0.5, 0, -1])], 4),
    [0, 0.5, 0, 1]
  );
  assert.throws(() => audioPeaks([], 999), /resolution/);
});
test("archiving or recategorizing a product cannot relabel its purchased license", () => {
  const archivedLegacy = listing("archived", 25, { category: "Beat", commerce: undefined });
  const snapshot = {
    version: "music-commerce-v1",
    kind: "product",
    category: "sample-packs",
    licenseName: "Original sample license",
    licenseTerms: "Captured terms",
    fileFormats: ["WAV", "MIDI"]
  };
  const presentation = purchasedLicensePresentation(snapshot, archivedLegacy, "nonExclusive", "en");
  assert.equal(presentation.tieredBeat, false);
  assert.equal(presentation.name, "Original sample license");
  assert.equal(presentation.terms, "Captured terms");
  assert.deepEqual(presentation.files, ["WAV", "MIDI"]);
});
test("legacy beat deliveries retain the captured localized license copy", () => {
  const item = listing("beat", 25);
  const snapshot = buildLicenseSnapshot(item, "nonExclusive");
  const changed = {
    ...snapshot,
    copy: {
      ...snapshot.copy,
      en: { ...snapshot.copy.en, name: "Captured name", files: ["Captured MP3"] }
    }
  };
  const result = purchasedLicensePresentation(changed, item, "nonExclusive", "en");
  assert.equal(result.name, "Captured name");
  assert.deepEqual(result.files, ["Captured MP3"]);
});
