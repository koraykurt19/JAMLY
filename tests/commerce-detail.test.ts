import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { test } from "node:test";
import ts from "typescript";
import type { Listing } from "../src/lib/types";
import type { ListingCommerce } from "../src/lib/listing-commerce";

// Render actual detail/review source and run actual route lifecycle logic with
// controlled framework/auth/data boundaries. No live account or DB is used.
type Element = { type: unknown; props: Record<string, unknown> };
const Fragment = Symbol("Fragment");
const jsxRuntime = {
  Fragment,
  jsx: (type: unknown, props: Record<string, unknown>): Element => ({ type, props }),
  jsxs: (type: unknown, props: Record<string, unknown>): Element => ({ type, props })
};
const compiled = new Map<string, string>();
function source<T>(path: string, dependencies: Record<string, unknown>, windowStub?: unknown): T {
  let javascript = compiled.get(path);
  if (!javascript) {
    javascript = ts.transpileModule(readFileSync(resolve(process.cwd(), path), "utf8"), {
      fileName: path,
      compilerOptions: {
        module: ts.ModuleKind.CommonJS,
        target: ts.ScriptTarget.ES2020,
        jsx: ts.JsxEmit.ReactJSX,
        esModuleInterop: true
      }
    }).outputText;
    compiled.set(path, javascript);
  }
  const compiledModule = { exports: {} };
  new Function("require", "module", "exports", "window", javascript)(
    (name: string) => {
      if (!(name in dependencies)) throw new Error(`Unexpected dependency: ${name}`);
      return dependencies[name];
    },
    compiledModule,
    compiledModule.exports,
    windowStub
  );
  return compiledModule.exports as T;
}
const commerce = source<typeof import("../src/lib/listing-commerce")>(
  "src/lib/listing-commerce.ts",
  {}
);
const licenses = source<typeof import("../src/lib/beat-licenses")>("src/lib/beat-licenses.ts", {});
const translations = source<{ getMessage: (language: "tr" | "en", key: string) => string }>(
  "src/lib/i18n.ts",
  { "@/lib/marketplace-config": {} }
);
function elements(node: unknown): Element[] {
  if (Array.isArray(node)) return node.flatMap(elements);
  if (!node || typeof node !== "object" || !("type" in node)) return [];
  const el = node as Element;
  if (typeof el.type === "function") return elements(el.type(el.props));
  return [el, ...elements(el.props.children)];
}
function text(node: unknown): string {
  if (Array.isArray(node)) return node.map(text).join(" ").replace(/\s+/g, " ").trim();
  if (typeof node === "string" || typeof node === "number") return String(node);
  if (!node || typeof node !== "object" || !("props" in node)) return "";
  return text((node as Element).props.children);
}
function metadata(changes: Partial<ListingCommerce> = {}): ListingCommerce {
  return {
    ...commerce.createCommerceDetails("product", "sample-packs"),
    status: "published",
    fileFormats: ["WAV", "ZIP"],
    licenseName: "Royalty-free sample license",
    licenseTerms: "Use these sounds in your own compositions; do not resell the source files.",
    creatorVerified: false,
    creatorLocation: "Berlin",
    rating: null,
    reviewCount: 0,
    popularity: 0,
    completedOrders: 0,
    ...changes
  };
}
function listing(changes: Partial<Listing> = {}): Listing {
  return {
    id: "b80c5730-5532-4aa6-93a9-e4f056fe1c13",
    creatorId: "0fda80da-9439-4f22-b6be-9b43bb597d12",
    creatorHandle: "real-maker",
    creatorName: "Real Maker",
    creatorAvatarUrl: "https://example.test/avatar.jpg",
    title: "Studio sample collection",
    category: "Beat",
    genre: "Hip-Hop",
    bpm: 92,
    price: 40,
    description: "A collection of original recordings with a clear delivery scope.",
    audioPreviewUrl: "https://example.test/previews/sample.mp3",
    coverImageUrl: "https://example.test/covers/sample.jpg",
    licenseType: "Basic Lease",
    turnaround: "Instant",
    tags: [],
    moods: [],
    useCases: [],
    deliverySpeed: "instant",
    deliverables: ["WAV samples"],
    filesIncluded: ["WAV"],
    revisionPolicy: "Confirm revision scope before ordering.",
    markers: [],
    licensePrices: { nonExclusive: 40, unlimited: 40, exclusive: 40 },
    deliveryFiles: {
      nonExclusive: "private/paid/original.zip",
      unlimited: "private/paid/original.zip",
      exclusive: "private/paid/original.zip"
    },
    exclusiveSold: false,
    isActive: true,
    exclusiveAvailable: false,
    commercialUse: true,
    analytics: { views: 0, saves: 0, plays: 0, conversionRate: 0 },
    createdAt: "2026-12-01T12:00:00Z",
    commerce: metadata(),
    ...changes
  };
}
function baseDependencies(language: "en" | "tr" = "en") {
  return {
    "react/jsx-runtime": jsxRuntime,
    "next/link": "a",
    "lucide-react": new Proxy({}, { get: () => "svg" }),
    "@/components/language-provider": {
      useI18n: () => ({
        language,
        currencyCode: "USD",
        usdTryRate: 40,
        t: (key: string) => translations.getMessage(language, key)
      })
    },
    "@/lib/format": {
      currency: (value: number) => `USD ${value}`,
      shortDate: (value: string) => value.slice(0, 10)
    },
    "@/lib/i18n": {
      localizeListing: (value: unknown) => value,
      localizeCreator: (value: unknown) => value
    },
    "@/lib/beat-licenses": licenses,
    "@/lib/listing-commerce": commerce
  };
}
function detail(item: Listing, related: Listing[] = [], language: "en" | "tr" = "en") {
  const view = source<{ ListingDetailView: (props: Record<string, unknown>) => unknown }>(
    "src/components/listing-detail-view.tsx",
    {
      ...baseDependencies(language),
      "@/components/audio-preview": { AudioPreview: "audio-preview" },
      "@/components/creative-brief-builder": { CreativeBriefBuilder: "brief-builder" },
      "@/components/listing-card": { ListingCard: "listing-card" },
      "@/components/listing-reviews": { ListingReviews: "listing-reviews" },
      "@/components/order-request-button": { OrderRequestButton: "order-request" },
      "@/components/report-button": { ReportButton: "report" },
      "@/components/safe-image": { SafeImage: "safe-image" },
      "@/components/shortlist-button": { ShortlistButton: "favorite" },
      "@/components/start-conversation-button": { StartConversationButton: "conversation" }
    }
  ).ListingDetailView;
  const nodes = elements(view({ listing: item, creator: null, relatedListings: related }));
  return {
    nodes,
    content: nodes.map((node) => text(node.props.children)).join(" "),
    hrefs: nodes.filter((node) => node.type === "a").map((node) => String(node.props.href))
  };
}

test("a non-beat product uses product checkout and explicit package IDs, not beat licenses", () => {
  const item = listing({
    commerce: metadata({
      packages: [
        {
          id: "complete",
          name: "Complete collection",
          description: "All source recordings.",
          price: 65,
          deliveryDays: 0,
          revisions: 0,
          features: ["32 WAV files"]
        }
      ]
    })
  });
  const rendered = detail(item);
  assert.ok(rendered.content.includes("Ready-made product"));
  assert.ok(rendered.content.includes("Royalty-free sample license"));
  assert.ok(
    rendered.content.includes("USD 40"),
    "starting price includes the available base product"
  );
  assert.ok(rendered.hrefs.includes(`/checkout/${item.id}?package=complete`));
  assert.ok(!rendered.content.includes("MP3 License"));
  assert.equal(rendered.nodes.filter((node) => node.type === "order-request").length, 0);
  assert.equal(
    rendered.nodes.find((node) => node.type === "audio-preview")?.props.src,
    item.audioPreviewUrl
  );
  assert.ok(!rendered.hrefs.some((href) => href.includes("private/paid")));
});

test("legacy beats retain the three existing license prices and checkout route", () => {
  const item = listing({
    commerce: undefined,
    licensePrices: { nonExclusive: 20, unlimited: 50, exclusive: 200 }
  });
  const rendered = detail(item);
  assert.ok(rendered.content.includes("MP3 License"));
  assert.ok(rendered.content.includes("WAV + Trackout License"));
  assert.ok(rendered.content.includes("Exclusive License"));
  assert.ok(rendered.content.includes("USD 20"));
  assert.ok(rendered.hrefs.includes(`/checkout/${item.id}`));
});

test("custom services show delivery/revisions and custom-offer actions without product checkout", () => {
  const item = listing({
    category: "Mixing",
    licenseType: "Service",
    licensePrices: null,
    deliveryFiles: null,
    commerce: metadata({
      kind: "service",
      category: "mixing-mastering",
      deliveryDays: 4,
      revisions: 2,
      packages: [
        {
          id: "mix",
          name: "Full mix",
          description: "A stereo mix.",
          price: 100,
          deliveryDays: 4,
          revisions: 2,
          features: ["Stereo WAV"]
        }
      ]
    })
  });
  const rendered = detail(item);
  assert.ok(rendered.content.includes("Custom service"));
  assert.ok(rendered.content.includes("4 days"));
  assert.ok(rendered.content.includes("2 revisions included"));
  assert.equal(rendered.nodes.filter((node) => node.type === "order-request").length, 1);
  assert.ok(
    rendered.nodes.some((node) => node.type === "conversation" && node.props.label === "offer")
  );
  assert.ok(!rendered.hrefs.some((href) => href.startsWith("/checkout/")));
});

test("draft, archived and exclusively sold products expose no purchase or order request controls", () => {
  for (const item of [
    listing({ commerce: metadata({ status: "draft" }) }),
    listing({ commerce: metadata({ status: "archived" }) }),
    listing({ commerce: undefined, isActive: false, exclusiveSold: true })
  ]) {
    const rendered = detail(item);
    assert.ok(!rendered.hrefs.some((href) => href.startsWith("/checkout/")));
    assert.equal(rendered.nodes.filter((node) => node.type === "order-request").length, 0);
  }
});

test("related listings exclude private, sold, inactive, duplicate and current records, with a four-item cap", () => {
  const current = listing();
  const published = Array.from({ length: 6 }, (_, index) => listing({ id: `public-${index}` }));
  const related = [
    current,
    listing({ id: "draft", commerce: metadata({ status: "draft" }) }),
    listing({ id: "archived", commerce: metadata({ status: "archived" }) }),
    listing({ id: "inactive", isActive: false }),
    listing({ id: "sold", exclusiveSold: true }),
    published[0],
    ...published
  ];
  const cards = detail(current, related).nodes.filter((node) => node.type === "listing-card");
  assert.deepEqual(
    cards.map((card) => (card.props.listing as Listing).id),
    published.slice(0, 4).map((item) => item.id)
  );
});

test("ratings and verification are rendered only from actual commerce aggregates", () => {
  const empty = detail(listing({ commerce: metadata({ rating: 5, reviewCount: 0 }) }));
  assert.ok(empty.content.includes("No reviews yet"));
  assert.equal(
    empty.nodes.filter((node) => node.props["aria-label"] === "Verified creator").length,
    0
  );
  const reviewed = detail(
    listing({ commerce: metadata({ rating: 4.5, reviewCount: 2, creatorVerified: true }) })
  );
  assert.ok(reviewed.content.includes("4.5"));
  assert.ok(reviewed.content.includes("2 reviews"));
  assert.ok(reviewed.nodes.some((node) => node.props["aria-label"] === "Verified creator"));
});

test("Turkish product metadata, FAQs and package actions retain localized UI", () => {
  const rendered = detail(
    listing({
      commerce: metadata({
        faq: [
          {
            question: "Dosyalar nasıl teslim edilir?",
            answer: "Sipariş tamamlandığında özel dosya erişimi sağlanır."
          }
        ],
        packages: [
          {
            id: "standard",
            name: "Standart",
            description: "Temel paket",
            price: 40,
            deliveryDays: 0,
            revisions: 0,
            features: ["WAV"]
          }
        ]
      })
    }),
    [],
    "tr"
  );
  assert.ok(rendered.content.includes("Hazır ürün"));
  assert.ok(rendered.content.includes("Bu paketi seç"));
  assert.ok(rendered.content.includes("Dosyalar nasıl teslim edilir?"));
});

test("invalid artwork schemes fall back to the existing local brand asset", () => {
  const rendered = detail(listing({ coverImageUrl: "javascript:alert(1)" }));
  const cover = rendered.nodes.find(
    (node) => node.type === "safe-image" && node.props.fill === true
  );
  assert.equal(cover?.props.src, "/brand/jamly-logo-20260730.png");
});

test("review eligibility from a retired account never exposes its review composer", () => {
  const stateValues = [
    1,
    0,
    { status: "ready", schemaAvailable: true, items: [], count: 0 },
    {
      ownerId: "previous-buyer",
      status: "ready",
      orders: [{ orderId: "old-order", listingTitle: "Private prior order" }]
    }
  ];
  let stateIndex = 0;
  const ReviewPanel = source<{ ListingReviews: (props: Record<string, unknown>) => unknown }>(
    "src/components/listing-reviews.tsx",
    {
      ...baseDependencies(),
      react: {
        useState: () => [stateValues[stateIndex++], () => {}],
        useEffect() {},
        useRef: () => ({ current: true })
      },
      "@/components/ui/button": { Button: "button" },
      "@/components/ui/field": { Field: "field", NativeSelect: "select", TextArea: "textarea" },
      "@/lib/use-current-account": {
        useCurrentAccount: () => ({
          state: { status: "signed-in", profile: { id: "new-buyer", accountStatus: "active" } }
        })
      },
      "@/lib/supabase": {},
      "@/lib/commerce-data": { COMMERCE_REVIEW_PAGE_SIZE: 10 }
    }
  ).ListingReviews;
  const nodes = elements(ReviewPanel({ listingId: listing().id }));
  assert.equal(nodes.filter((node) => node.type === "form").length, 0);
  assert.ok(!nodes.some((node) => text(node.props.children).includes("Private prior order")));
});

test("live UUID detail loading cannot be shadowed by an illustrative listing", () => {
  const slots: unknown[] = [];
  let lookupCalls = 0;
  const id = listing().id;
  const Route = source<{ default: (props: Record<string, unknown>) => unknown }>(
    "src/app/listing/[id]/page.tsx",
    {
      ...baseDependencies(),
      react: {
        use: () => ({ id }),
        useState: (initial: unknown) => {
          const value = typeof initial === "function" ? (initial as () => unknown)() : initial;
          slots.push(value);
          return [value, () => {}];
        },
        useRef: (initial: unknown) => ({ current: initial }),
        useEffect() {}
      },
      "@/components/listing-detail-view": { ListingDetailView: "detail-view" },
      "@/lib/data": {
        getListingById: () => {
          lookupCalls += 1;
          return listing();
        }
      },
      "@/lib/supabase": { isSupabaseConfigured: () => true },
      "@/lib/supabase-data": {}
    }
  ).default;
  Route({ params: Promise.resolve({ id }) });
  assert.equal(lookupCalls, 0);
  assert.deepEqual(slots[1], { id, status: "loading" });
});

test("an owner-only listing response arriving after sign-out cannot revive detail content", async () => {
  const id = listing().id;
  let resolveListing!: (value: Listing) => void;
  const pending = new Promise<Listing>((accept) => {
    resolveListing = accept;
  });
  const slots: unknown[] = [];
  const effects: Array<() => void | (() => void)> = [];
  let listener: (event: string) => void = () => {};
  let unsubscribed = false;
  const timers = new Map<number, () => void>();
  const client = {
    auth: {
      onAuthStateChange(callback: typeof listener) {
        listener = callback;
        return {
          data: {
            subscription: {
              unsubscribe: () => {
                unsubscribed = true;
              }
            }
          }
        };
      }
    }
  };
  const Route = source<{ default: (props: Record<string, unknown>) => unknown }>(
    "src/app/listing/[id]/page.tsx",
    {
      ...baseDependencies(),
      react: {
        use: () => ({ id }),
        useState: (initial: unknown) => {
          const index = slots.length;
          const value = typeof initial === "function" ? (initial as () => unknown)() : initial;
          slots.push(value);
          return [
            value,
            (next: unknown) => {
              slots[index] =
                typeof next === "function"
                  ? (next as (value: unknown) => unknown)(slots[index])
                  : next;
            }
          ];
        },
        useEffect: (callback: () => void | (() => void)) => effects.push(callback),
        useRef: (initial: unknown) => ({ current: initial })
      },
      "@/components/listing-detail-view": { ListingDetailView: "detail-view" },
      "@/lib/data": {},
      "@/lib/supabase": {
        isSupabaseConfigured: () => true,
        getSupabaseBrowserClient: () => client
      },
      "@/lib/supabase-data": {
        fetchListing: () => pending,
        fetchCreator: async () => null,
        fetchCreatorListings: async () => []
      }
    },
    {
      setTimeout: (callback: () => void) => {
        timers.set(1, callback);
        return 1;
      },
      clearTimeout: (timer: number) => timers.delete(timer)
    }
  ).default;
  Route({ params: Promise.resolve({ id }) });
  const cleanups = effects.map((effect) => effect());
  listener("SIGNED_OUT");
  resolveListing(listing({ commerce: metadata({ status: "draft" }) }));
  await new Promise((resolve) => setImmediate(resolve));
  assert.deepEqual(slots[1], { id, status: "loading" });
  assert.equal(timers.size, 1);
  cleanups.forEach((cleanup) => {
    if (typeof cleanup === "function") cleanup();
  });
  assert.equal(unsubscribed, true);
  assert.equal(timers.size, 0);
});

function detailRouteLifecycle() {
  const id = listing().id;
  const values: unknown[] = [];
  const effects = new Map<
    number,
    { dependencies: unknown[]; callback: () => void | (() => void); cleanup?: () => void }
  >();
  const pendingEffects: number[] = [];
  const pendingLoads: Array<{ accept: (value: Listing) => void }> = [];
  const timers = new Map<number, () => void>();
  let nextTimer = 0;
  let hook = 0;
  let dirty = false;
  let output: Element[] = [];
  let subscriptions = 0;
  let unsubscribed = 0;
  let listener: (event: string, session: { user: { id: string } } | null) => void = () => {};
  const t = (key: string) => translations.getMessage("en", key);
  const Route = source<{ default: (props: Record<string, unknown>) => unknown }>(
    "src/app/listing/[id]/page.tsx",
    {
      ...baseDependencies(),
      "@/components/language-provider": { useI18n: () => ({ t }) },
      react: {
        use: () => ({ id }),
        useState: (initial: unknown) => {
          const index = hook++;
          if (!(index in values))
            values[index] = typeof initial === "function" ? (initial as () => unknown)() : initial;
          return [
            values[index],
            (next: unknown) => {
              const value =
                typeof next === "function"
                  ? (next as (previous: unknown) => unknown)(values[index])
                  : next;
              if (!Object.is(values[index], value)) {
                values[index] = value;
                dirty = true;
              }
            }
          ];
        },
        useRef: (initial: unknown) => {
          const index = hook++;
          if (!(index in values)) values[index] = { current: initial };
          return values[index];
        },
        useEffect: (callback: () => void | (() => void), dependencies: unknown[]) => {
          const index = hook++;
          const old = effects.get(index);
          if (
            old &&
            old.dependencies.length === dependencies.length &&
            dependencies.every((value, index) => Object.is(value, old.dependencies[index]))
          )
            return;
          old?.cleanup?.();
          effects.set(index, { callback, dependencies });
          pendingEffects.push(index);
        }
      },
      "@/components/listing-detail-view": { ListingDetailView: "detail-view" },
      "@/lib/data": {},
      "@/lib/supabase": {
        isSupabaseConfigured: () => true,
        getSupabaseBrowserClient: () => ({
          auth: {
            onAuthStateChange: (callback: typeof listener) => {
              subscriptions += 1;
              listener = callback;
              return {
                data: {
                  subscription: {
                    unsubscribe: () => {
                      unsubscribed += 1;
                    }
                  }
                }
              };
            }
          }
        })
      },
      "@/lib/supabase-data": {
        fetchListing: () => new Promise<Listing>((accept) => pendingLoads.push({ accept })),
        fetchCreator: async () => null,
        fetchCreatorListings: async () => []
      }
    },
    {
      setTimeout: (callback: () => void) => {
        const timer = ++nextTimer;
        timers.set(timer, callback);
        return timer;
      },
      clearTimeout: (timer: number) => timers.delete(timer)
    }
  ).default;
  function render() {
    let passes = 0;
    do {
      assert.ok(passes++ < 10, "detail lifecycle must settle without a render loop");
      dirty = false;
      hook = 0;
      output = elements(Route({ params: Promise.resolve({ id }) }));
      for (const index of pendingEffects.splice(0)) {
        const effect = effects.get(index)!;
        const cleanup = effect.callback();
        if (typeof cleanup === "function") effect.cleanup = cleanup;
      }
    } while (dirty);
  }
  render();
  return {
    render,
    emit(event: string, userId: string | null = null) {
      listener(event, userId ? { user: { id: userId } } : null);
      render();
    },
    runTimers() {
      const callbacks = [...timers.values()];
      timers.clear();
      callbacks.forEach((callback) => callback());
      render();
    },
    resolveLoad(index: number, item = listing()) {
      pendingLoads[index].accept(item);
    },
    settle: () => new Promise<void>((resolve) => setImmediate(resolve)),
    loads: () => pendingLoads.length,
    timers: () => timers.size,
    subscriptions: () => subscriptions,
    detail: () => output.find((node) => node.type === "detail-view"),
    unmount() {
      effects.forEach((effect) => effect.cleanup?.());
      assert.equal(subscriptions, unsubscribed);
      assert.equal(timers.size, 0);
    }
  };
}

test("an initial null session and repeated signed-out events do not restart anonymous detail loading", async () => {
  const page = detailRouteLifecycle();
  page.emit("INITIAL_SESSION");
  page.emit("SIGNED_OUT");
  page.emit("SIGNED_OUT");
  assert.equal(page.loads(), 1);
  assert.equal(page.timers(), 0);
  page.resolveLoad(0);
  await page.settle();
  page.render();
  assert.ok(page.detail());
  page.unmount();
});

test("same-user SIGNED_IN events retain one listener and cannot restart detail loading across reloads", async () => {
  const page = detailRouteLifecycle();
  page.emit("SIGNED_IN", "buyer-a");
  assert.equal(page.timers(), 1);
  page.runTimers();
  assert.equal(page.loads(), 2);
  for (let index = 0; index < 5; index += 1) page.emit("SIGNED_IN", "buyer-a");
  assert.equal(page.timers(), 0);
  assert.equal(page.loads(), 2);
  assert.equal(page.subscriptions(), 1);
  page.resolveLoad(0, listing({ title: "Retired response" }));
  await page.settle();
  page.render();
  assert.equal(page.detail(), undefined);
  page.resolveLoad(1);
  await page.settle();
  page.render();
  const detail = page.detail();
  assert.ok(detail);
  (detail.props.onRefresh as () => void)();
  page.render();
  assert.equal(page.loads(), 3);
  page.emit("SIGNED_IN", "buyer-a");
  assert.equal(page.timers(), 0);
  assert.equal(page.subscriptions(), 1);
  page.resolveLoad(2);
  await page.settle();
  page.render();
  assert.ok(page.detail());
  page.unmount();
});

test("actual buyer changes and logout invalidate private detail responses before deferred reloads", async () => {
  const page = detailRouteLifecycle();
  page.emit("INITIAL_SESSION", "buyer-a");
  page.resolveLoad(0);
  await page.settle();
  page.render();
  assert.ok(page.detail());
  page.emit("SIGNED_IN", "buyer-b");
  assert.equal(page.detail(), undefined);
  page.runTimers();
  assert.equal(page.loads(), 2);
  page.emit("SIGNED_OUT");
  page.resolveLoad(
    1,
    listing({ title: "Private buyer-b draft", commerce: metadata({ status: "draft" }) })
  );
  await page.settle();
  page.render();
  assert.equal(page.detail(), undefined);
  page.runTimers();
  assert.equal(page.loads(), 3);
  page.resolveLoad(2);
  await page.settle();
  page.render();
  assert.ok(page.detail());
  assert.equal(page.subscriptions(), 1);
  page.unmount();
});

function reviewComposerHarness(save: (value: unknown) => Promise<void>, accountStatus = "active") {
  const values: unknown[] = [
    1,
    0,
    { status: "ready", schemaAvailable: true, items: [], count: 0 },
    {
      ownerId: "buyer-a",
      status: "ready",
      orders: [{ orderId: "paid-delivered-order", listingTitle: "Original recordings" }]
    },
    "paid-delivered-order",
    "4",
    "The delivered recordings matched the described scope.",
    "idle",
    ""
  ];
  let index = 0;
  let submitted = 0;
  const effects: Array<() => void | (() => void)> = [];
  const ReviewPanel = source<{ ListingReviews: (props: Record<string, unknown>) => unknown }>(
    "src/components/listing-reviews.tsx",
    {
      ...baseDependencies(),
      react: {
        useState: () => {
          const slot = index++;
          return [
            values[slot],
            (next: unknown) => {
              values[slot] =
                typeof next === "function"
                  ? (next as (value: unknown) => unknown)(values[slot])
                  : next;
            }
          ];
        },
        useEffect: (callback: () => void | (() => void)) => effects.push(callback),
        useRef: () => ({ current: true })
      },
      "@/components/ui/button": { Button: "button" },
      "@/components/ui/field": { Field: "field", NativeSelect: "select", TextArea: "textarea" },
      "@/lib/use-current-account": {
        useCurrentAccount: () => ({
          state: { status: "signed-in", profile: { id: "buyer-a", accountStatus } }
        })
      },
      "@/lib/supabase": { getSupabaseBrowserClient: () => ({}) },
      "@/lib/commerce-data": {
        COMMERCE_REVIEW_PAGE_SIZE: 10,
        submitListingReview: (_client: unknown, value: unknown) => save(value)
      }
    }
  ).ListingReviews;
  const nodes = elements(
    ReviewPanel({
      listingId: listing().id,
      onSubmitted: () => {
        submitted += 1;
      }
    })
  );
  const form = nodes.find((node) => node.type === "form");
  const cleanup = effects.at(-1)?.();
  return {
    values,
    nodes,
    submit: () => {
      assert.ok(form);
      return (form.props.onSubmit as (event: { preventDefault(): void }) => Promise<void>)({
        preventDefault() {}
      });
    },
    unmount: () => {
      if (typeof cleanup === "function") cleanup();
    },
    submitted: () => submitted
  };
}

test("eligible buyers submit their selected order and authored review through the trusted review helper", async () => {
  const requests: unknown[] = [];
  const composer = reviewComposerHarness(async (value) => {
    requests.push(value);
  });
  await composer.submit();
  assert.deepEqual(requests, [
    {
      orderId: "paid-delivered-order",
      rating: 4,
      body: "The delivered recordings matched the described scope."
    }
  ]);
  assert.equal(composer.submitted(), 1);
  assert.equal(composer.values[6], "");
  assert.equal(composer.values[7], "success");
  composer.unmount();
});

test("a review acknowledgement after account-specific composer unmount cannot update the next session", async () => {
  let accept!: () => void;
  const pending = new Promise<void>((resolve) => {
    accept = resolve;
  });
  const composer = reviewComposerHarness(() => pending);
  const submission = composer.submit();
  assert.equal(composer.values[7], "saving");
  composer.unmount();
  accept();
  await submission;
  assert.equal(composer.submitted(), 0);
  assert.equal(composer.values[7], "saving");
});

test("a restricted account cannot retain a review composer even when old eligibility matches its ID", () => {
  for (const status of ["suspended", "banned"]) {
    const composer = reviewComposerHarness(async () => {
      throw new Error("Restricted accounts must not submit");
    }, status);
    assert.equal(composer.nodes.filter((node) => node.type === "form").length, 0);
    composer.unmount();
  }
});
