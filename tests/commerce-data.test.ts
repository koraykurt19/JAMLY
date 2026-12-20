import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { listings } from "../src/lib/data";
import {
  beatLicenses,
  STANDARD_LICENSE_VERSION,
  licenseLegalNotice
} from "../src/lib/beat-licenses";
import {
  commerceSchemaAvailable,
  createProductDownloadUrl,
  createProductOrder,
  enrichCommerceListings,
  fetchListingReviews,
  getOrderDeliveryPath,
  isCommerceUnavailable,
  mapCommerceCatalogueRow,
  normalizeCommerce,
  saveCommerceListing,
  setCommerceSchemaAvailability,
  submitListingReview,
  type CommerceCatalogueRow
} from "../src/lib/commerce-data";
import {
  createCommerceDetails,
  getLegacyCategory,
  getListingCommerce,
  validateCommerceListing,
  type CommerceListingInput
} from "../src/lib/listing-commerce";

// Controlled persistence boundaries only: no environment files, network,
// credentials, database mutations or SQL execution are used by these tests.
type Client = NonNullable<Parameters<typeof saveCommerceListing>[0]>;
const id = "b80c5730-5532-4aa6-93a9-e4f056fe1c13";
const privatePath = `owner/${id}/product/immutable-package.zip`;
function input(): CommerceListingInput {
  return {
    id,
    expectedCreatorId: "owner",
    title: "Original drum loops",
    description: "An original collection of recorded drum loops for music production.",
    genre: "Hip-Hop",
    bpm: 120,
    tags: ["drums"],
    price: 39,
    audioPreviewUrl:
      "https://project.supabase.co/storage/v1/object/public/audio-previews/owner/preview.mp3",
    coverImageUrl:
      "https://project.supabase.co/storage/v1/object/public/listing-covers/owner/cover.jpg",
    productDeliveryPath: privatePath,
    commerce: {
      ...createCommerceDetails("product", "loops"),
      status: "published",
      licenseName: "Royalty-free loop license",
      licenseTerms: "Use in your own music. Do not redistribute the source loops.",
      fileFormats: ["WAV", "ZIP"]
    }
  };
}
function rpcClient(run: (name: string, args: Record<string, unknown>) => unknown): Client {
  return {
    rpc: async (name: string, args: Record<string, unknown>) => run(name, args)
  } as unknown as Client;
}

test("legacy categories remain stable while commercial models are distinct", () => {
  assert.equal(
    getListingCommerce({ ...listings[0], commerce: undefined, category: "Beat" }).kind,
    "product"
  );
  assert.equal(
    getListingCommerce({ ...listings[0], commerce: undefined, category: "Vocal Feature" }).category,
    "vocal-recording"
  );
  assert.equal(getLegacyCategory("service", "mixing-mastering", "Mastering"), "Mastering");
  assert.equal(getLegacyCategory("product", "sample-packs"), "Beat");
  assert.equal(getLegacyCategory("service", "custom-beats"), "Custom Production");
});

test("drafts retain incomplete fields while published products require real packages and terms", () => {
  const draft = {
    ...input(),
    title: "",
    genre: "",
    description: "",
    price: 0,
    audioPreviewUrl: "",
    coverImageUrl: "",
    productDeliveryPath: null,
    commerce: createCommerceDetails("product", "loops")
  };
  assert.deepEqual(validateCommerceListing(draft), []);
  const errors = validateCommerceListing({
    ...draft,
    commerce: { ...draft.commerce, status: "published" }
  });
  assert.ok(errors.some((error) => error.includes("Publishing requires")));
  assert.ok(errors.some((error) => error.includes("license terms")));
  assert.ok(errors.some((error) => error.includes("private product")));
  assert.deepEqual(validateCommerceListing(input()), []);
});

test("server drafts preserve unfinished package and FAQ fields without publishing them", () => {
  const value = input();
  value.commerce.status = "draft";
  value.commerce.packages = [
    {
      id: "basic",
      name: "",
      description: "Work in progress",
      price: 0,
      deliveryDays: null,
      revisions: null,
      features: []
    }
  ];
  value.commerce.faq = [{ question: "", answer: "An unfinished answer" }];
  assert.deepEqual(validateCommerceListing(value), []);
  const normalized = normalizeCommerce(value.commerce, listings[0]);
  assert.equal(normalized.packages[0].name, "");
  assert.equal(normalized.packages[0].price, 0);
  assert.equal(normalized.faq[0].answer, "An unfinished answer");
  value.commerce.status = "published";
  assert.ok(validateCommerceListing(value).some((error) => error.includes("package")));
});

test("category-specific values and package prices are validated before persistence", () => {
  const invalid = input();
  invalid.commerce.kind = "service";
  invalid.commerce.deliveryDays = 0;
  invalid.commerce.packages = [
    {
      id: "basic",
      name: "Basic",
      description: "",
      price: -1,
      deliveryDays: 3,
      revisions: 1,
      features: []
    }
  ];
  const errors = validateCommerceListing(invalid);
  assert.ok(errors.some((error) => error.includes("category")));
  assert.ok(errors.some((error) => error.includes("delivery duration")));
  assert.ok(errors.some((error) => error.includes("package")));
});

test("fractional minor-unit prices cannot enter a quote that rounds to another charge", () => {
  const value = input();
  value.price = 0.0001;
  assert.ok(validateCommerceListing(value).some((error) => error.includes("minor units")));
  value.price = 19.99;
  value.commerce.packages = [
    {
      id: "basic",
      name: "Basic",
      description: "",
      price: 0.0001,
      deliveryDays: 0,
      revisions: 0,
      features: []
    }
  ];
  assert.ok(validateCommerceListing(value).some((error) => error.includes("package")));
  value.commerce.packages[0].price = 19.99;
  assert.deepEqual(validateCommerceListing(value), []);
});

test("atomic save serializes editable fields but drops fabricated trust and sales values", async () => {
  const value = input();
  Object.assign(value.commerce, {
    creatorVerified: true,
    rating: 5,
    reviewCount: 500,
    popularity: 9000
  });
  let calls = 0;
  const client = rpcClient((name, args) => {
    calls += 1;
    assert.equal(name, "save_commerce_listing");
    assert.equal(args.p_listing_id, id);
    const details = args.p_commerce as Record<string, unknown>;
    assert.equal(details.category, "loops");
    for (const key of ["creatorVerified", "rating", "reviewCount", "popularity"])
      assert.equal(key in details, false);
    const base = args.p_listing as Record<string, unknown>;
    assert.equal(base.product_delivery_path, privatePath);
    assert.equal(base.price, 39);
    return { data: id, error: null };
  });
  assert.equal(await saveCommerceListing(client, value), id);
  assert.equal(calls, 1);
});

test("edit save omits unchanged private object fields so the RPC can preserve their references", async () => {
  const value = input();
  value.commerce.status = "draft";
  delete value.productDeliveryPath;
  const client = rpcClient((_name, args) => {
    const base = args.p_listing as Record<string, unknown>;
    assert.equal("delivery_mp3_path" in base, false);
    assert.equal("product_delivery_path" in base, false);
    return { data: id, error: null };
  });
  await saveCommerceListing(client, value);
});

test("missing deployment is distinct from permission or connection failures", async () => {
  assert.equal(isCommerceUnavailable({ code: "PGRST202" }), true);
  assert.equal(isCommerceUnavailable({ code: "42501", message: "permission denied" }), false);
  assert.equal(isCommerceUnavailable(new Error("Failed to fetch")), false);
  const client = rpcClient(() => ({
    data: null,
    error: { code: "PGRST202", message: "RPC unavailable" }
  }));
  await assert.rejects(saveCommerceListing(client, input()), (error) =>
    isCommerceUnavailable(error)
  );
  const probe = {
    from: () => ({ select: () => ({ limit: async () => ({ error: { code: "PGRST205" } }) }) })
  } as unknown as Client;
  assert.equal(await commerceSchemaAvailable(probe), false);
});

test("product purchase sends license acceptance and package identity, never a client price", async () => {
  let calls = 0;
  const client = rpcClient((name, args) => {
    calls += 1;
    assert.equal(name, "purchase_commerce_product");
    assert.deepEqual(args, {
      p_listing_id: id,
      p_package_id: "studio",
      p_accepted_terms: true,
      p_expected_buyer: "buyer"
    });
    return { data: "order-id", error: null };
  });
  await assert.rejects(createProductOrder(client, id, "studio", false), /accept/);
  assert.equal(calls, 0);
  assert.equal(await createProductOrder(client, id, "studio", true, "buyer"), "order-id");
  assert.equal(calls, 1);
});

test("download signing follows order entitlement and signs only a short-lived private URL", async () => {
  const client = {
    rpc: async (name: string, args: unknown) => {
      assert.equal(name, "get_commerce_order_delivery");
      assert.deepEqual(args, { p_order_id: "order-id" });
      return { data: privatePath, error: null };
    },
    storage: {
      from: (bucket: string) => ({
        createSignedUrl: async (path: string, ttl: number, options: unknown) => {
          assert.equal(bucket, "license-deliverables");
          assert.equal(path, privatePath);
          assert.equal(ttl, 60);
          assert.deepEqual(options, { download: true });
          return { data: { signedUrl: "https://storage.test/private-signed" }, error: null };
        }
      })
    }
  } as unknown as Client;
  assert.equal(
    await createProductDownloadUrl(client, "order-id"),
    "https://storage.test/private-signed"
  );
});

test("denied or malformed delivery references never become signed URLs", async () => {
  await assert.rejects(
    getOrderDeliveryPath(
      rpcClient(() => ({ data: null, error: { code: "42501", message: "Not entitled" } })),
      "order-id"
    ),
    /Not entitled/
  );
  for (const path of ["https://public.test/file.zip", "owner/../file.zip", ""]) {
    await assert.rejects(
      getOrderDeliveryPath(
        rpcClient(() => ({ data: path, error: null })),
        "order-id"
      ),
      /Invalid private/
    );
  }
});

test("review submissions validate body and rating before the trusted own-order RPC", async () => {
  let calls = 0;
  const client = rpcClient((name, args) => {
    calls += 1;
    assert.equal(name, "submit_listing_review");
    assert.deepEqual(args, {
      p_order_id: "order-id",
      p_rating: 4,
      p_body: "A detailed review from a real purchase."
    });
    return { data: null, error: null };
  });
  await assert.rejects(
    submitListingReview(client, { orderId: "order-id", rating: 6, body: "Too short" })
  );
  assert.equal(calls, 0);
  await submitListingReview(client, {
    orderId: "order-id",
    rating: 4,
    body: " A detailed review from a real purchase. "
  });
  assert.equal(calls, 1);
});

test("unavailable reviews are labeled unavailable instead of fabricated as real data", async () => {
  const builder = {
    select: () => builder,
    eq: () => builder,
    order: () => builder,
    range: async () => ({ data: null, count: null, error: { code: "PGRST205" } })
  };
  const result = await fetchListingReviews({ from: () => builder } as unknown as Client, id);
  assert.deepEqual(result, { items: [], count: 0, schemaAvailable: false });
});

test("catalogue mapper never publishes a private delivery path or invents reviews", () => {
  const row = {
    id,
    creator_id: "owner",
    title: "Drum loops",
    genre: "Hip-Hop",
    bpm: 120,
    price: 39,
    created_at: "2026-12-10",
    creator_handle: "creator",
    creator_name: "Creator",
    creator_avatar_url: null,
    creator_location: "London",
    kind: "product",
    category: "loops",
    status: "published",
    base: {
      category: "Beat",
      price_non_exclusive: 39,
      price_unlimited: 39,
      price_exclusive: 39,
      license_type: "Basic Lease",
      is_active: true,
      delivery_mp3_path: privatePath
    },
    commerce: {
      ...input().commerce,
      creatorVerified: true,
      creatorLocation: "London",
      rating: 4.5,
      reviewCount: 2,
      completedOrders: 3,
      popularity: 3
    }
  } as unknown as CommerceCatalogueRow;
  const listing = mapCommerceCatalogueRow(row);
  assert.equal(listing.deliveryFiles, null);
  assert.equal(JSON.stringify(listing).includes(privatePath), false);
  assert.equal(listing.commerce?.category, "loops");
  assert.equal(listing.commerce?.rating, 4.5);
  assert.equal(listing.commerce?.creatorVerified, true);
  const emptyStats = normalizeCommerce({ rating: 5, reviewCount: 0 }, listing);
  assert.equal(emptyStats.rating, null);
  assert.equal(emptyStats.creatorVerified, false);
  assert.equal(emptyStats.popularity, 0);
});

test("metadata-missing legacy hydration preserves working listings and reports no fabricated trust", async () => {
  const builder = {
    select: () => builder,
    in: async () => ({ data: null, error: { code: "PGRST205" } })
  };
  const original = { ...listings[0], commerce: undefined };
  const [listing] = await enrichCommerceListings({ from: () => builder } as unknown as Client, [
    original
  ]);
  assert.equal(listing.id, original.id);
  assert.equal(listing.category, original.category);
  assert.equal(listing.price, original.price);
  assert.deepEqual(listing.deliveryFiles, original.deliveryFiles);
  assert.equal(listing.commerce?.creatorVerified, false);
  assert.equal(listing.commerce?.rating, null);
});

test("known missing schema is cached per client without caching identity or permission failures", async () => {
  let requests = 0;
  const client = {
    from: () => {
      requests += 1;
      throw new Error("A known missing deployment must not be probed again immediately.");
    }
  } as unknown as Client;
  setCommerceSchemaAvailability(client, false);
  assert.equal(await commerceSchemaAvailable(client), false);
  const [legacy] = await enrichCommerceListings(client, [listings[0]]);
  assert.equal(legacy.id, listings[0].id);
  assert.equal(requests, 0);
  const denied = {
    from: () => ({
      select: () => ({
        limit: async () => ({ error: { code: "42501", message: "Permission denied" } })
      })
    })
  } as unknown as Client;
  await assert.rejects(commerceSchemaAvailable(denied), /Permission denied/);
});

test("review migration contains non-destructive, owner-scoped and paid-snapshot authorization boundaries", () => {
  const sql = readFileSync("supabase/migrations/20261210000400_music_commerce.sql", "utf8");
  assert.doesNotMatch(sql, /drop\s+(?:table|column|schema)\b/i);
  assert.doesNotMatch(sql, /delete\s+from\s+public\./i);
  assert.match(sql, /as restrictive for select[\s\S]*can_read_commerce_delivery/);
  assert.match(sql, /as restrictive for update[\s\S]*bucket_id<>'license-deliverables'/);
  assert.match(sql, /delivery_path_snapshot=p_name/);
  assert.match(
    sql,
    /p\.amount_minor=round\(o\.license_price\*100\)::bigint and p\.currency=o\.currency/
  );
  assert.match(sql, /path:=o\.delivery_path_snapshot/);
  assert.doesNotMatch(sql, /if path is null then select \* into l/);
  assert.match(sql, /p_expected_buyer is distinct from auth\.uid\(\)/);
  assert.match(sql, /expected_creator_id'\)::uuid is distinct from actor/);
  assert.match(sql, /license_price = resolved_price[\s\S]*delivery_path_snapshot = delivery_path/);
  assert.match(
    sql,
    /o\.buyer_id<>auth\.uid\(\)[\s\S]*o\.payment_status<>'paid'[\s\S]*o\.status<>'delivered'/
  );
  assert.match(sql, /where public\.listings\.creator_id=actor/);
  assert.match(sql, /version','music-commerce-v1'/);
  assert.match(sql, /Use this product’s commerce checkout/);
  assert.match(sql, /update storage\.buckets set public=false/);
  assert.match(sql, /to_jsonb\(l\) - array\['delivery_mp3_path'/);
  assert.match(
    sql,
    /revoke all on public\.commerce_listing_details, public\.listing_reviews from public, anon, authenticated/
  );
});

test("server-owned beat license templates exactly match the existing accepted EN/TR contracts", () => {
  const sql = readFileSync("supabase/migrations/20261210000400_music_commerce.sql", "utf8");
  const match = sql.match(/\$music_license_templates\$([\s\S]+?)\$music_license_templates\$/);
  assert.ok(match, "The migration must contain versioned canonical license templates.");
  const templates = JSON.parse(match[1]);
  for (const definition of Object.values(beatLicenses)) {
    assert.deepEqual(templates[definition.databaseValue], {
      version: STANDARD_LICENSE_VERSION,
      tier: definition.id,
      databaseTier: definition.databaseValue,
      removesFromMarket: definition.removesFromMarket,
      copy: definition.copy,
      legalNotice: licenseLegalNotice
    });
  }
  assert.match(sql, /p_license_snapshot->'copy' is distinct from standard_template->'copy'/);
  assert.match(
    sql,
    /p_license_snapshot->'legalNotice' is distinct from standard_template->'legalNotice'/
  );
  assert.match(sql, /canonical_snapshot, delivery_path, selected_listing.title/);
  assert.doesNotMatch(sql, /p_license_snapshot, delivery_path, selected_listing.title/);
});
