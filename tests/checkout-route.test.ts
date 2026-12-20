import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { test } from "node:test";
import ts from "typescript";
import type { Listing } from "../src/lib/types";

// The actual route runs against controlled React, auth and fetch boundaries.
// Assertions cover renders before effects as well as asynchronous completion.
type Element = { type: unknown; props: Record<string, unknown> };
function source<T>(path: string, dependencies: Record<string, unknown>, windowStub?: unknown): T {
  const javascript = ts.transpileModule(readFileSync(resolve(process.cwd(), path), "utf8"), {
    fileName: path,
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2020,
      jsx: ts.JsxEmit.ReactJSX,
      esModuleInterop: true
    }
  }).outputText;
  const loaded = { exports: {} };
  new Function("require", "module", "exports", "window", javascript)(
    (name: string) => {
      if (!(name in dependencies)) throw new Error(`Unexpected dependency: ${name}`);
      return dependencies[name];
    },
    loaded,
    loaded.exports,
    windowStub
  );
  return loaded.exports as T;
}
const commerce = source<typeof import("../src/lib/listing-commerce")>(
  "src/lib/listing-commerce.ts",
  {}
);
const licenses = source<typeof import("../src/lib/beat-licenses")>("src/lib/beat-licenses.ts", {});
const translations = source<{ getMessage: (language: "en", key: string) => string }>(
  "src/lib/i18n.ts",
  { "@/lib/marketplace-config": {} }
);
function elements(value: unknown): Element[] {
  if (Array.isArray(value)) return value.flatMap(elements);
  if (!value || typeof value !== "object" || !("type" in value)) return [];
  const element = value as Element;
  return [element, ...elements(element.props.children)];
}
function text(value: unknown): string {
  if (Array.isArray(value)) return value.map(text).join(" ").replace(/\s+/g, " ").trim();
  if (typeof value === "string" || typeof value === "number") return String(value);
  return value && typeof value === "object" && "props" in value
    ? text((value as Element).props.children)
    : "";
}
const firstId = "b80c5730-5532-4aa6-93a9-e4f056fe1c13";
const secondId = "45288271-38d0-46cb-b059-a28b65af752d";
function listing(id = firstId): Listing {
  return {
    id,
    creatorId: "creator",
    creatorHandle: "maker",
    creatorName: "Maker",
    creatorAvatarUrl: "https://example.test/avatar.jpg",
    title: `Beat ${id}`,
    category: "Beat",
    genre: "Hip-Hop",
    bpm: 92,
    price: 25,
    description: "An original recording.",
    audioPreviewUrl: "https://example.test/preview.mp3",
    coverImageUrl: "https://example.test/cover.jpg",
    licenseType: "Basic Lease",
    turnaround: "Instant",
    tags: [],
    moods: [],
    useCases: [],
    deliverySpeed: "instant",
    deliverables: [],
    filesIncluded: ["MP3"],
    revisionPolicy: "License terms apply.",
    markers: [],
    licensePrices: { nonExclusive: 25, unlimited: 75, exclusive: 300 },
    deliveryFiles: null,
    exclusiveSold: false,
    isActive: true,
    exclusiveAvailable: true,
    commercialUse: true,
    analytics: { views: 0, saves: 0, plays: 0, conversionRate: 0 },
    createdAt: "2026-12-01T12:00:00Z"
  };
}
function route(options: { initialId?: string; demo?: Listing; configured?: boolean } = {}) {
  let id = options.initialId ?? firstId;
  let slot = 0;
  let dirty = false;
  let lookups = 0;
  let subscriptions = 0;
  let unsubscribed = 0;
  let timerId = 0;
  let output: Element[] = [];
  const values: unknown[] = [];
  type Effect = {
    dependencies: unknown[];
    callback: () => void | (() => void);
    cleanup?: () => void;
  };
  const effects = new Map<number, Effect>();
  const pendingEffects = new Map<number, Effect>();
  const timers = new Map<number, () => void>();
  const loads: Array<{
    id: string;
    accept: (value: Listing | null) => void;
    reject: (error: Error) => void;
  }> = [];
  let listener: (event: string, session: { user: { id: string } } | null) => void = () => {};
  const t = (key: string) => translations.getMessage("en", key);
  const client = {
    auth: {
      onAuthStateChange(callback: typeof listener) {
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
  };
  const Page = source<{ default: (props: Record<string, unknown>) => unknown }>(
    "src/app/checkout/[id]/page.tsx",
    {
      "react/jsx-runtime": {
        jsx: (type: unknown, props: Record<string, unknown>) => ({ type, props }),
        jsxs: (type: unknown, props: Record<string, unknown>) => ({ type, props })
      },
      react: {
        Suspense: Symbol("Suspense"),
        use: () => ({ id }),
        useState(initial: unknown) {
          const index = slot++;
          if (!(index in values))
            values[index] = typeof initial === "function" ? (initial as () => unknown)() : initial;
          return [
            values[index],
            (next: unknown) => {
              const value =
                typeof next === "function"
                  ? (next as (previous: unknown) => unknown)(values[index])
                  : next;
              if (!Object.is(value, values[index])) {
                values[index] = value;
                dirty = true;
              }
            }
          ];
        },
        useRef(initial: unknown) {
          const index = slot++;
          if (!(index in values)) values[index] = { current: initial };
          return values[index];
        },
        useEffect(callback: () => void | (() => void), dependencies: unknown[]) {
          const index = slot++;
          const old = effects.get(index);
          if (
            old &&
            old.dependencies.length === dependencies.length &&
            dependencies.every((value, index) => Object.is(value, old.dependencies[index]))
          )
            return;
          pendingEffects.set(index, { callback, dependencies });
        }
      },
      "lucide-react": new Proxy({}, { get: () => "svg" }),
      "@/components/license-checkout": { LicenseCheckout: "beat-checkout" },
      "@/components/product-checkout": { ProductCheckout: "product-checkout" },
      "@/components/language-provider": { useI18n: () => ({ t }) },
      "@/lib/data": {
        getListingById: (requestedId: string) => {
          lookups += 1;
          return options.demo?.id === requestedId ? options.demo : undefined;
        }
      },
      "@/lib/supabase": {
        isSupabaseConfigured: () => options.configured ?? true,
        getSupabaseBrowserClient: () => client,
        isSupabaseRecoverableError: () => false
      },
      "@/lib/supabase-data": {
        fetchListing: (_client: unknown, requestedId: string) =>
          new Promise<Listing | null>((accept, reject) =>
            loads.push({ id: requestedId, accept, reject })
          )
      },
      "@/lib/beat-licenses": licenses,
      "@/lib/listing-commerce": commerce
    },
    {
      setTimeout: (callback: () => void) => {
        const timer = ++timerId;
        timers.set(timer, callback);
        return timer;
      },
      clearTimeout: (timer: number) => timers.delete(timer)
    }
  ).default;
  function render(commit = true) {
    let passes = 0;
    do {
      assert.ok(passes++ < 10, "checkout route effects must settle");
      dirty = false;
      slot = 0;
      output = elements(Page({ params: Promise.resolve({ id }) }));
      if (!commit) break;
      for (const [index, effect] of [...pendingEffects]) {
        pendingEffects.delete(index);
        effects.get(index)?.cleanup?.();
        effects.set(index, effect);
        const cleanup = effect.callback();
        if (typeof cleanup === "function") effect.cleanup = cleanup;
      }
    } while (dirty);
  }
  render();
  return {
    render,
    loads,
    lookups: () => lookups,
    subscriptions: () => subscriptions,
    timers: () => timers.size,
    checkout: () =>
      output.find((node) => ["beat-checkout", "product-checkout"].includes(String(node.type))),
    content: () => text(output),
    navigate(nextId: string, commit = true) {
      id = nextId;
      render(commit);
    },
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
    settle: () => new Promise<void>((resolve) => setImmediate(resolve)),
    unmount() {
      effects.forEach((effect) => effect.cleanup?.());
      assert.equal(subscriptions, unsubscribed);
      assert.equal(timers.size, 0);
    }
  };
}

test("a configured live UUID cannot initially render a bundled example checkout", () => {
  const page = route({ demo: listing() });
  assert.equal(page.lookups(), 0);
  assert.equal(page.checkout(), undefined);
  assert.equal(page.loads[0].id, firstId);
  page.unmount();
});

test("changing checkout IDs hides the previous listing before effects commit", async () => {
  const page = route();
  page.loads[0].accept(listing());
  await page.settle();
  page.render();
  assert.equal((page.checkout()?.props.listing as Listing).id, firstId);
  page.navigate(secondId, false);
  assert.equal(page.checkout(), undefined);
  assert.ok(page.content().includes(translations.getMessage("en", "dashboardLoading")));
  page.render();
  assert.equal(page.loads[1].id, secondId);
  page.loads[1].accept(listing(secondId));
  await page.settle();
  page.render();
  assert.equal((page.checkout()?.props.listing as Listing).id, secondId);
  page.unmount();
});

test("invalid checkout IDs cannot retain a ready listing before or after effects", async () => {
  const page = route();
  page.loads[0].accept(listing());
  await page.settle();
  page.render();
  page.navigate("not-a-listing", false);
  assert.equal(page.checkout(), undefined);
  assert.ok(page.content().includes(translations.getMessage("en", "checkoutUnavailable")));
  page.render();
  assert.equal(page.checkout(), undefined);
  assert.equal(page.loads.length, 1);
  page.unmount();
});

test("an earlier checkout response cannot overwrite the next listing's route", async () => {
  const page = route();
  page.navigate(secondId);
  page.loads[0].accept(listing());
  await page.settle();
  page.render();
  assert.equal(page.checkout(), undefined);
  page.loads[1].accept(listing(secondId));
  await page.settle();
  page.render();
  assert.equal((page.checkout()?.props.listing as Listing).id, secondId);
  page.unmount();
});

test("logout retires a private checkout response and repeated same-user events do not reload", async () => {
  const page = route();
  page.emit("INITIAL_SESSION", "buyer-a");
  page.emit("SIGNED_IN", "buyer-a");
  page.emit("SIGNED_IN", "buyer-a");
  assert.equal(page.loads.length, 1);
  assert.equal(page.timers(), 0);
  page.emit("SIGNED_OUT");
  page.loads[0].accept(listing());
  await page.settle();
  page.render();
  assert.equal(page.checkout(), undefined);
  page.runTimers();
  assert.equal(page.subscriptions(), 1);
  page.loads[1].accept(null);
  await page.settle();
  page.render();
  assert.equal(page.checkout(), undefined);
  assert.ok(page.content().includes(translations.getMessage("en", "checkoutUnavailable")));
  page.unmount();
});

test("a live checkout fetch error never falls back to an example purchase", async () => {
  const page = route({ demo: listing() });
  page.loads[0].reject(new Error("Listing access denied"));
  await page.settle();
  page.render();
  assert.equal(page.checkout(), undefined);
  assert.ok(page.content().includes("Listing access denied"));
  assert.equal(page.lookups(), 0);
  page.unmount();
});

test("explicit unconfigured and illustrative checkout routes retain their existing examples", () => {
  for (const options of [
    { configured: false, demo: listing() },
    { initialId: "example-beat", demo: listing("example-beat") }
  ]) {
    const page = route(options);
    assert.ok(page.checkout());
    assert.equal(page.loads.length, 0);
    page.unmount();
  }
});
