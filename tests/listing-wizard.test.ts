import assert from "node:assert/strict";
import { test } from "node:test";
import { listings } from "../src/lib/data";
import { createCommerceDetails } from "../src/lib/listing-commerce";
import {
  buildListingWizardInput,
  createListingWizardValues,
  listingDraftKey,
  readListingDraft,
  toListingUsd
} from "../src/lib/listing-wizard";

const owner = "11111111-1111-4111-8111-111111111111";
const listingId = "22222222-2222-4222-8222-222222222222";

test("draft keys and restored data stay scoped to the owning account", () => {
  const values = createListingWizardValues("USD", 40);
  values.title = "Unfinished loop pack";
  const raw = JSON.stringify({
    version: 1,
    ownerId: owner,
    listingId,
    updatedAt: "2026-12-10T12:00:00Z",
    values: { ...values, access_token: "must-not-be-restored" },
    unexpected: "ignored"
  });
  const draft = readListingDraft(raw, owner);
  assert.equal(draft?.values.title, values.title);
  assert.equal(JSON.stringify(draft).includes("access_token"), false);
  assert.equal(readListingDraft(raw, "another-account"), null);
  assert.notEqual(listingDraftKey(owner), listingDraftKey("another-account"));
  assert.notEqual(listingDraftKey(owner), listingDraftKey(owner, listingId));
  assert.equal(readListingDraft('{"version":1,"ownerId":"x"}', "x"), null);
  assert.equal(readListingDraft("{broken", owner), null);
});

test("restoring an incomplete or malformed draft cannot create an invalid controlled form", () => {
  const values = createListingWizardValues("USD", 40);
  const draft = { version: 1, ownerId: owner, listingId, values };
  assert.ok(
    readListingDraft(JSON.stringify(draft), owner),
    "valid incomplete text drafts are allowed"
  );
  assert.equal(
    readListingDraft(
      JSON.stringify({ ...draft, values: { ...values, category: "mixing-mastering" } }),
      owner
    ),
    null
  );
  assert.equal(
    readListingDraft(
      JSON.stringify({ ...draft, values: { ...values, faq: [{ question: "Missing answer" }] } }),
      owner
    ),
    null
  );
  assert.equal(
    readListingDraft(
      JSON.stringify({ ...draft, values: { ...values, subgenre: undefined } }),
      owner
    ),
    null
  );
});

test("generic products keep private delivery paths separate from public preview URLs", () => {
  const values = createListingWizardValues("TRY", 40);
  Object.assign(values, {
    category: "sample-packs",
    title: "Drum library",
    price: "800",
    fileFormats: ["WAV", "ZIP"],
    licenseName: "Library license",
    licenseTerms: "Use in music. Do not redistribute source files."
  });
  const input = buildListingWizardInput({
    values,
    status: "published",
    listingId,
    rate: 40,
    assets: [
      {
        kind: "preview",
        bucket: "audio-previews",
        path: "preview.mp3",
        publicUrl: "https://preview.example.test/preview.mp3"
      },
      {
        kind: "cover",
        bucket: "listing-covers",
        path: "cover.png",
        publicUrl: "https://preview.example.test/cover.png"
      },
      {
        kind: "product",
        bucket: "license-deliverables",
        path: `${owner}/${listingId}/product/new.zip`
      }
    ]
  });
  assert.equal(input.price, 20);
  assert.equal(input.commerce.kind, "product");
  assert.equal(input.commerce.category, "sample-packs");
  assert.equal(input.audioPreviewUrl, "https://preview.example.test/preview.mp3");
  assert.equal(input.productDeliveryPath, `${owner}/${listingId}/product/new.zip`);
  assert.equal(input.licensePrices, null);
  assert.equal(input.deliveryFiles, undefined);
});

test("editing a beat retains every existing delivery path unless that tier is replaced", () => {
  const existing = {
    ...listings.find((item) => item.category === "Beat")!,
    deliveryFiles: {
      nonExclusive: "old/mp3/paid.mp3",
      unlimited: "old/unlimited/paid.zip",
      exclusive: "old/exclusive/paid.zip"
    }
  };
  const values = createListingWizardValues("USD", 40, existing);
  const input = buildListingWizardInput({
    values,
    status: "published",
    listingId: existing.id,
    rate: 40,
    existing,
    assets: [
      { kind: "unlimited", bucket: "license-deliverables", path: "new/unlimited/immutable.zip" }
    ]
  });
  assert.deepEqual(input.deliveryFiles, {
    nonExclusive: "old/mp3/paid.mp3",
    unlimited: "new/unlimited/immutable.zip",
    exclusive: "old/exclusive/paid.zip"
  });
  assert.equal(input.audioPreviewUrl, existing.audioPreviewUrl);
  assert.equal(input.coverImageUrl, existing.coverImageUrl);
});

test("service packages convert entered prices to USD and retain delivery/revision scope", () => {
  const values = createListingWizardValues("TRY", 40);
  Object.assign(values, {
    kind: "service",
    category: "mixing-mastering",
    price: "4000",
    deliveryDays: "5",
    revisions: "2",
    packages: [
      {
        id: "mix",
        name: "Stereo mix",
        description: "Mix one song",
        price: "6000",
        deliveryDays: "7",
        revisions: "3",
        features: "WAV master\nMP3 reference"
      }
    ]
  });
  const input = buildListingWizardInput({ values, status: "draft", listingId, rate: 40 });
  assert.equal(input.price, 100);
  assert.equal(input.commerce.deliveryDays, 5);
  assert.equal(input.commerce.revisions, 2);
  assert.equal(input.commerce.packages[0].price, 150);
  assert.deepEqual(input.commerce.packages[0].features, ["WAV master", "MP3 reference"]);
  assert.equal(input.productDeliveryPath, undefined);
  assert.equal(input.licensePrices, null);
  assert.ok(
    Number.isNaN(toListingUsd("500", "TRY", 0)),
    "invalid exchange rates never become a saved zero price"
  );
});

test("editing an existing generic product preserves its private original", () => {
  const existing = {
    ...listings[0],
    commerce: {
      ...createCommerceDetails("product", "loops"),
      creatorVerified: false,
      creatorLocation: "",
      rating: null,
      reviewCount: 0,
      popularity: 0,
      completedOrders: 0
    },
    deliveryFiles: {
      nonExclusive: "owner/listing/product/paid.zip",
      unlimited: "owner/listing/product/paid.zip",
      exclusive: "owner/listing/product/paid.zip"
    }
  };
  const values = createListingWizardValues("USD", 40, existing);
  const input = buildListingWizardInput({
    values,
    status: "draft",
    listingId: existing.id,
    rate: 40,
    existing
  });
  assert.equal(input.productDeliveryPath, "owner/listing/product/paid.zip");
  assert.equal(input.commerce.kind, "product");
  assert.equal(input.commerce.category, "loops");
});

test("category-specific hidden values cannot leak into another listing model", () => {
  const values = createListingWizardValues("USD", 40);
  Object.assign(values, {
    kind: "service",
    category: "mixing-mastering",
    bpm: "128",
    musicalKey: "C minor",
    vocalType: "Alto",
    price: "100"
  });
  const service = buildListingWizardInput({
    values,
    status: "draft",
    listingId,
    ownerId: owner,
    rate: 40
  });
  assert.equal(service.bpm, null);
  assert.equal(service.commerce.musicalKey, "");
  assert.equal(service.commerce.vocalType, "");
  Object.assign(values, {
    kind: "product",
    category: "midi",
    packages: [
      {
        id: "old-service",
        name: "Old service",
        description: "",
        price: "99",
        deliveryDays: "3",
        revisions: "1",
        features: "Mix"
      }
    ]
  });
  const product = buildListingWizardInput({
    values,
    status: "draft",
    listingId,
    ownerId: owner,
    rate: 40
  });
  assert.deepEqual(product.commerce.packages, []);
  assert.equal(product.expectedCreatorId, owner);
});

test("a background FX refresh cannot silently reprice a TRY listing draft", () => {
  const existing = {
    ...listings.find((item) => item.category === "Beat")!,
    price: 100,
    licensePrices: { nonExclusive: 100, unlimited: 200, exclusive: 1000 }
  };
  const values = createListingWizardValues("TRY", 40, existing);
  assert.equal(values.nonExclusive, "4000");
  const input = buildListingWizardInput({
    values,
    status: "draft",
    listingId: existing.id,
    rate: 45,
    existing
  });
  assert.equal(input.price, 100);
  assert.equal(input.licensePrices?.nonExclusive, 100);
  assert.equal(input.licensePrices?.unlimited, 200);
  assert.equal(input.licensePrices?.exclusive, 1000);
  assert.equal(values.priceRate, 40);
});

test("legacy delivery expectations preserve weeks and the upper bound of ranges", () => {
  const service = listings.find((item) => item.category !== "Beat")!;
  for (const [turnaround, expected] of [
    ["1 hafta", "7"],
    ["3–5 days", "5"],
    ["24 saat", "1"],
    ["36 hours", "2"],
    ["Esnek", ""]
  ]) {
    const values = createListingWizardValues("USD", 40, { ...service, turnaround });
    assert.equal(values.deliveryDays, expected);
  }
});
