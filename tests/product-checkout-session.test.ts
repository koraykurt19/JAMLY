import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { test } from "node:test";
import ts from "typescript";
import type { Listing } from "../src/lib/types";
import type { ListingCommerce } from "../src/lib/listing-commerce";

// Exercise the actual component, state updates and effect cleanups. Framework,
// auth and storage/RPC boundaries are controlled; no live database is used.
type Element = { type: unknown; props: Record<string, unknown>; key?: string };
const jsxRuntime = {
  Fragment: Symbol("Fragment"),
  jsx: (type: unknown, props: Record<string, unknown>, key?: string) => ({ type, props, key }),
  jsxs: (type: unknown, props: Record<string, unknown>, key?: string) => ({ type, props, key })
};
const compiled = new Map<string, string>();
function source<T>(path: string, dependencies: Record<string, unknown>): T {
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
  const loaded = { exports: {} };
  new Function("require", "module", "exports", javascript)(
    (name: string) => {
      if (!(name in dependencies)) throw new Error(`Unexpected dependency: ${name}`);
      return dependencies[name];
    },
    loaded,
    loaded.exports
  );
  return loaded.exports as T;
}
const commerce = source<typeof import("../src/lib/listing-commerce")>(
  "src/lib/listing-commerce.ts",
  {}
);
function elements(node: unknown): Element[] {
  if (Array.isArray(node)) return node.flatMap(elements);
  if (!node || typeof node !== "object" || !("type" in node)) return [];
  const element = node as Element;
  if (typeof element.type === "function") return elements(element.type(element.props));
  return [element, ...elements(element.props.children)];
}
function text(node: unknown): string {
  if (Array.isArray(node)) return node.map(text).join(" ").replace(/\s+/g, " ").trim();
  if (typeof node === "string" || typeof node === "number") return String(node);
  return node && typeof node === "object" && "props" in node
    ? text((node as Element).props.children)
    : "";
}
function deferred<T>() {
  let accept!: (value: T) => void;
  let reject!: (reason: Error) => void;
  const promise = new Promise<T>((resolve, fail) => {
    accept = resolve;
    reject = fail;
  });
  return { promise, accept, reject };
}
function metadata(changes: Partial<ListingCommerce> = {}): ListingCommerce {
  return {
    ...commerce.createCommerceDetails("product", "sample-packs"),
    status: "published",
    fileFormats: ["WAV", "ZIP"],
    licenseName: "Royalty-free sample license",
    licenseTerms: "Use in original compositions; do not resell the source files.",
    packages: [
      {
        id: "complete",
        name: "Complete collection",
        description: "All recordings.",
        price: 65,
        deliveryDays: 0,
        revisions: 0,
        features: ["32 WAV files"]
      },
      {
        id: "studio",
        name: "Studio edition",
        description: "Full session recordings.",
        price: 100,
        deliveryDays: 0,
        revisions: 0,
        features: ["48 WAV files"]
      }
    ],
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
    creatorId: "creator",
    creatorHandle: "maker",
    creatorName: "Maker",
    creatorAvatarUrl: "https://example.test/avatar.jpg",
    title: "Original sample collection",
    category: "Beat",
    genre: "Hip-Hop",
    bpm: 92,
    price: 40,
    description: "Original studio recordings.",
    audioPreviewUrl: "https://example.test/preview.mp3",
    coverImageUrl: "https://example.test/cover.jpg",
    licenseType: "Basic Lease",
    turnaround: "Instant",
    tags: [],
    moods: [],
    useCases: [],
    deliverySpeed: "instant",
    deliverables: [],
    filesIncluded: ["WAV", "ZIP"],
    revisionPolicy: "License terms apply.",
    markers: [],
    licensePrices: null,
    deliveryFiles: null,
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
type Account =
  | { status: "signed-in"; profile: { id: string; accountStatus: string } }
  | { status: "loading" | "signed-out" | "error"; profile: null };
const buyer = (id = "buyer-a", accountStatus = "active"): Account => ({
  status: "signed-in",
  profile: { id, accountStatus }
});
type PurchaseRequest = {
  listingId: string;
  packageId: string | null;
  accepted: boolean;
  expectedBuyer: string;
};
function checkout(
  options: {
    account?: Account;
    item?: Listing;
    packageId?: string;
    language?: "tr" | "en";
    preflight?: () => Promise<void>;
    save?: (request: PurchaseRequest) => Promise<string>;
  } = {}
) {
  let account = options.account ?? buyer();
  const item = options.item ?? listing();
  const params = new URLSearchParams(options.packageId ? { package: options.packageId } : {});
  let values: unknown[] = [];
  const requests: PurchaseRequest[] = [];
  const pendingEffects: number[] = [];
  const effects = new Map<
    number,
    { callback: () => void | (() => void); dependencies: unknown[]; cleanup?: () => void }
  >();
  let slot = 0;
  let dirty = false;
  let output: Element[] = [];
  let preflights = 0;
  let refreshed = 0;
  let sessionKey: string | undefined;
  const client = {};
  const Checkout = source<{ ProductCheckout: (props: { listing: Listing }) => Element }>(
    "src/components/product-checkout.tsx",
    {
      "react/jsx-runtime": jsxRuntime,
      react: {
        useState(initial: unknown) {
          const index = slot++;
          if (!(index in values))
            values[index] = typeof initial === "function" ? (initial as () => unknown)() : initial;
          const ownerValues = values;
          return [
            values[index],
            (next: unknown) => {
              const value =
                typeof next === "function"
                  ? (next as (value: unknown) => unknown)(ownerValues[index])
                  : next;
              if (!Object.is(value, ownerValues[index])) {
                ownerValues[index] = value;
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
            dependencies.length === old.dependencies.length &&
            dependencies.every((value, index) => Object.is(value, old.dependencies[index]))
          )
            return;
          old?.cleanup?.();
          effects.set(index, { callback, dependencies });
          pendingEffects.push(index);
        }
      },
      "next/link": "a",
      "next/navigation": { useSearchParams: () => params },
      "lucide-react": new Proxy({}, { get: () => "svg" }),
      "@/components/language-provider": {
        useI18n: () => ({ language: options.language ?? "en", currencyCode: "USD", usdTryRate: 40 })
      },
      "@/components/sandbox-payment-panel": { SandboxPaymentPanel: "sandbox-payment" },
      "@/components/safe-image": { SafeImage: "safe-image" },
      "@/components/ui/button": { Button: "button" },
      "@/components/ui/field": { CheckboxField: "checkbox" },
      "@/components/ui/surface": { ErrorNotice: "error-notice" },
      "@/lib/listing-commerce": commerce,
      "@/lib/commerce-data": {
        createProductOrder: async (
          _client: unknown,
          listingId: string,
          packageId: string | null,
          accepted: boolean,
          expectedBuyer: string
        ) => {
          assert.equal(_client, client);
          const request = { listingId, packageId, accepted, expectedBuyer };
          requests.push(request);
          return options.save ? options.save(request) : `order-${expectedBuyer}`;
        }
      },
      "@/lib/commerce-security-client": {
        assertPrivateDeliverables: async (_client: unknown) => {
          assert.equal(_client, client);
          preflights += 1;
          await options.preflight?.();
        }
      },
      "@/lib/format": { currency: (value: number) => `USD ${value}` },
      "@/lib/supabase": { getSupabaseBrowserClient: () => client },
      "@/lib/use-current-account": {
        useCurrentAccount: () => ({
          state: account,
          refresh: async () => {
            refreshed += 1;
          }
        })
      }
    }
  ).ProductCheckout;
  function render() {
    let passes = 0;
    do {
      assert.ok(passes++ < 10, "component must settle without an effect render loop");
      dirty = false;
      slot = 0;
      const session = Checkout({ listing: item });
      if (sessionKey !== session.key) {
        effects.forEach((effect) => effect.cleanup?.());
        effects.clear();
        values = [];
        sessionKey = session.key;
      }
      assert.equal(typeof session.type, "function");
      output = elements(
        (session.type as (props: Record<string, unknown>) => unknown)(session.props)
      );
      for (const index of pendingEffects.splice(0)) {
        const effect = effects.get(index)!;
        const cleanup = effect.callback();
        if (typeof cleanup === "function") effect.cleanup = cleanup;
      }
    } while (dirty);
    return output;
  }
  render();
  return {
    render,
    requests,
    nodes: () => output,
    content: () => text(output),
    preflights: () => preflights,
    refreshed: () => refreshed,
    navigatePackage(id: string | null) {
      if (id === null) params.delete("package");
      else params.set("package", id);
      render();
    },
    setAccount(next: Account) {
      account = next;
    },
    accept() {
      const checkbox = output.find((node) => node.type === "checkbox");
      assert.ok(checkbox, "license acceptance must be present");
      (checkbox.props.onChange as (checked: boolean) => void)(true);
      render();
    },
    selectPackage(id: string | null) {
      const radio = output.find(
        (node) =>
          node.type === "input" &&
          node.props.type === "radio" &&
          (id === null ? node.props.value === undefined : node.props.value === id)
      );
      assert.ok(radio);
      (radio.props.onChange as () => void)();
      render();
    },
    purchase() {
      const action = output.find(
        (node) =>
          node.type === "button" &&
          ["Create order", "Siparişi oluştur"].includes(text(node.props.children))
      );
      assert.ok(action, "order creation action must be present");
      (action.props.onClick as () => void)();
    },
    settle: () => new Promise<void>((resolve) => setImmediate(resolve)),
    unmount() {
      for (const effect of effects.values()) effect.cleanup?.();
      effects.clear();
    }
  };
}

test("product checkout passes the captured buyer, explicit package and license acceptance to the order helper", async () => {
  const view = checkout({ packageId: "complete" });
  assert.ok(
    view
      .nodes()
      .some(
        (node) => node.type === "input" && node.props.value === "complete" && node.props.checked
      )
  );
  view.accept();
  view.purchase();
  await view.settle();
  view.render();
  assert.deepEqual(view.requests, [
    { listingId: listing().id, packageId: "complete", accepted: true, expectedBuyer: "buyer-a" }
  ]);
  assert.equal(view.preflights(), 1);
  assert.equal(
    view.nodes().find((node) => node.type === "sandbox-payment")?.props.orderId,
    "order-buyer-a"
  );
  view.unmount();
});

test("an account switch during private storage preflight retires the mutation and resets acceptance", async () => {
  const storage = deferred<void>();
  const view = checkout({ preflight: () => storage.promise });
  view.accept();
  view.purchase();
  assert.equal(view.preflights(), 1);
  view.setAccount(buyer("buyer-b"));
  view.render();
  storage.accept();
  await view.settle();
  view.render();
  assert.deepEqual(view.requests, []);
  assert.equal(view.nodes().find((node) => node.type === "checkbox")?.props.checked, false);
  assert.equal(
    view.nodes().some((node) => node.type === "sandbox-payment"),
    false
  );
  view.unmount();
});

test("sign-out during private storage preflight cannot create an order", async () => {
  const storage = deferred<void>();
  const view = checkout({ preflight: () => storage.promise });
  view.accept();
  view.purchase();
  view.setAccount({ status: "signed-out", profile: null });
  view.render();
  storage.accept();
  await view.settle();
  view.render();
  assert.deepEqual(view.requests, []);
  assert.equal(
    view.nodes().some((node) => node.type === "sandbox-payment"),
    false
  );
  assert.ok(
    view
      .nodes()
      .some(
        (node) => node.type === "a" && String(node.props.href).startsWith("/auth/sign-in?next=")
      )
  );
  view.unmount();
});

test("a retired buyer's late order response cannot populate the new buyer's payment controls", async () => {
  const pending = deferred<string>();
  const view = checkout({ save: () => pending.promise });
  view.accept();
  view.purchase();
  await view.settle();
  assert.equal(view.requests.length, 1);
  view.setAccount(buyer("buyer-b"));
  view.render();
  pending.accept("buyer-a-private-order");
  await view.settle();
  view.render();
  assert.equal(
    view.nodes().some((node) => node.type === "sandbox-payment"),
    false
  );
  assert.ok(!view.content().includes("buyer-a-private-order"));
  view.unmount();
});

test("existing payment controls and paid-order links are isolated by their buyer identity", async () => {
  const view = checkout();
  view.accept();
  view.purchase();
  await view.settle();
  view.render();
  const payment = view.nodes().find((node) => node.type === "sandbox-payment");
  assert.equal(payment?.props.orderId, "order-buyer-a");
  view.setAccount(buyer("buyer-b"));
  view.render();
  assert.equal(
    view.nodes().some((node) => node.type === "sandbox-payment"),
    false
  );
  assert.ok(
    !view.nodes().some((node) => node.type === "a" && node.props.href === "/orders/order-buyer-a")
  );
  view.accept();
  view.purchase();
  await view.settle();
  view.render();
  assert.equal(
    view.nodes().find((node) => node.type === "sandbox-payment")?.props.orderId,
    "order-buyer-b"
  );
  (payment?.props.onPaid as () => void)();
  view.render();
  assert.equal(
    view.nodes().find((node) => node.type === "sandbox-payment")?.props.orderId,
    "order-buyer-b"
  );
  assert.ok(
    !view.nodes().some((node) => node.type === "a" && node.props.href === "/orders/order-buyer-a")
  );
  view.unmount();
});

test("the base option remains available with packages and changing selection requires fresh acceptance", async () => {
  const view = checkout({ packageId: "complete" });
  view.accept();
  view.selectPackage(null);
  assert.equal(view.nodes().find((node) => node.type === "checkbox")?.props.checked, false);
  assert.ok(
    view
      .nodes()
      .some(
        (node) =>
          node.type === "input" &&
          node.props.type === "radio" &&
          node.props.value === undefined &&
          node.props.checked
      )
  );
  const total = view.nodes().find((node) => node.type === "aside");
  assert.ok(text(total).includes("USD 40"));
  view.accept();
  view.purchase();
  await view.settle();
  assert.equal(view.requests[0].packageId, null);
  view.unmount();
});

test("query-only package navigation updates the price, selection and consent on the same listing", async () => {
  const view = checkout({ packageId: "complete" });
  view.accept();
  view.navigatePackage("studio");
  assert.equal(view.nodes().find((node) => node.type === "checkbox")?.props.checked, false);
  assert.ok(
    view
      .nodes()
      .some((node) => node.type === "input" && node.props.value === "studio" && node.props.checked)
  );
  assert.ok(text(view.nodes().find((node) => node.type === "aside")).includes("USD 100"));
  view.accept();
  view.purchase();
  await view.settle();
  assert.equal(view.requests[0].packageId, "studio");
  view.render();
  view.navigatePackage(null);
  assert.equal(
    view.nodes().some((node) => node.type === "sandbox-payment"),
    false
  );
  assert.equal(view.nodes().find((node) => node.type === "checkbox")?.props.checked, false);
  assert.ok(text(view.nodes().find((node) => node.type === "aside")).includes("USD 40"));
  view.unmount();
});

test("package navigation retires both pending storage checks and old order responses", async () => {
  const storage = deferred<void>();
  const pendingStorage = checkout({ packageId: "complete", preflight: () => storage.promise });
  pendingStorage.accept();
  pendingStorage.purchase();
  pendingStorage.navigatePackage("studio");
  storage.accept();
  await pendingStorage.settle();
  assert.equal(pendingStorage.requests.length, 0);
  pendingStorage.unmount();

  const saved = deferred<string>();
  const pendingOrder = checkout({ packageId: "complete", save: () => saved.promise });
  pendingOrder.accept();
  pendingOrder.purchase();
  await pendingOrder.settle();
  pendingOrder.navigatePackage("studio");
  saved.accept("retired-complete-package-order");
  await pendingOrder.settle();
  pendingOrder.render();
  assert.equal(
    pendingOrder.nodes().some((node) => node.type === "sandbox-payment"),
    false
  );
  pendingOrder.unmount();
});

test("a late payment acknowledgement from A1 cannot mark a later order A2 paid after A to B to A", async () => {
  let orderNumber = 0;
  const view = checkout({ save: async () => `order-${++orderNumber}` });
  view.accept();
  view.purchase();
  await view.settle();
  view.render();
  const first = view.nodes().find((node) => node.type === "sandbox-payment");
  assert.equal(first?.props.orderId, "order-1");
  view.setAccount(buyer("buyer-b"));
  view.render();
  view.setAccount(buyer("buyer-a"));
  view.render();
  view.accept();
  view.purchase();
  await view.settle();
  view.render();
  assert.equal(
    view.nodes().find((node) => node.type === "sandbox-payment")?.props.orderId,
    "order-2"
  );
  (first?.props.onPaid as () => void)();
  view.render();
  assert.equal(
    view.nodes().find((node) => node.type === "sandbox-payment")?.props.orderId,
    "order-2"
  );
  assert.ok(
    !view.nodes().some((node) => node.type === "a" && node.props.href === "/orders/order-2")
  );
  view.unmount();
});

test("product checkout distinguishes restricted and unverified accounts from sign-out in both languages", () => {
  for (const language of ["en", "tr"] as const) {
    const restricted = checkout({ account: buyer("buyer-a", "suspended"), language });
    assert.ok(
      restricted
        .content()
        .includes(
          language === "tr"
            ? "Bu hesap şu anda satın alma yapamaz."
            : "This account cannot make purchases"
        )
    );
    assert.ok(
      !restricted
        .nodes()
        .some((node) => node.type === "a" && String(node.props.href).startsWith("/auth/sign-in"))
    );
    restricted.unmount();
    const unavailable = checkout({ account: { status: "error", profile: null }, language });
    assert.ok(
      unavailable
        .content()
        .includes(
          language === "tr"
            ? "Hesap durumu doğrulanamadı."
            : "Account status could not be verified."
        )
    );
    const retry = unavailable.nodes().find((node) => node.type === "button");
    assert.ok(retry);
    (retry.props.onClick as () => void)();
    assert.equal(unavailable.refreshed(), 1);
    unavailable.unmount();
  }
});

test("an unknown package query fails closed instead of purchasing the base product silently", async () => {
  const view = checkout({ packageId: "removed-package" });
  assert.ok(view.content().includes("This package no longer exists"));
  view.accept();
  const action = view.nodes().find((node) => node.type === "button");
  assert.equal(action?.props.disabled, true);
  view.purchase();
  await view.settle();
  assert.equal(view.requests.length, 0);
  assert.equal(view.preflights(), 0);
  view.selectPackage("studio");
  view.accept();
  view.purchase();
  await view.settle();
  assert.equal(view.requests[0].packageId, "studio");
  view.unmount();
});

test("a private-storage preflight failure exposes an error and never dispatches an order", async () => {
  const view = checkout({
    preflight: async () => {
      throw new Error("private_storage_unverified");
    }
  });
  view.accept();
  view.purchase();
  await view.settle();
  view.render();
  assert.deepEqual(view.requests, []);
  assert.equal(
    view.nodes().find((node) => node.type === "error-notice")?.props.message,
    "private_storage_unverified"
  );
  assert.equal(
    view.nodes().some((node) => node.type === "sandbox-payment"),
    false
  );
  view.unmount();
});

test("an old storage error cannot replace the next buyer's clean checkout state", async () => {
  const storage = deferred<void>();
  const view = checkout({ preflight: () => storage.promise });
  view.accept();
  view.purchase();
  view.setAccount(buyer("buyer-b"));
  view.render();
  storage.reject(new Error("private error for buyer-a"));
  await view.settle();
  view.render();
  assert.equal(
    view.nodes().some((node) => node.type === "error-notice"),
    false
  );
  assert.deepEqual(view.requests, []);
  view.unmount();
});

test("unmounting during storage preflight prevents a detached order mutation", async () => {
  const storage = deferred<void>();
  const view = checkout({ preflight: () => storage.promise });
  view.accept();
  view.purchase();
  view.unmount();
  storage.accept();
  await view.settle();
  assert.deepEqual(view.requests, []);
});

test("same-buyer permission loss removes payment controls and invalidates storage preflight", async () => {
  for (const status of ["suspended", "banned"]) {
    const paidFlow = checkout();
    paidFlow.accept();
    paidFlow.purchase();
    await paidFlow.settle();
    paidFlow.render();
    assert.ok(paidFlow.nodes().some((node) => node.type === "sandbox-payment"));
    paidFlow.setAccount(buyer("buyer-a", status));
    paidFlow.render();
    assert.equal(
      paidFlow.nodes().some((node) => node.type === "sandbox-payment"),
      false
    );
    paidFlow.unmount();

    const storage = deferred<void>();
    const pending = checkout({ preflight: () => storage.promise });
    pending.accept();
    pending.purchase();
    pending.setAccount(buyer("buyer-a", status));
    pending.render();
    storage.accept();
    await pending.settle();
    assert.deepEqual(pending.requests, []);
    pending.unmount();
  }
});

test("inactive, archived, draft, sold and service listings cannot create product orders", async () => {
  for (const item of [
    listing({ isActive: false }),
    listing({ exclusiveSold: true }),
    listing({ commerce: metadata({ status: "draft" }) }),
    listing({ commerce: metadata({ status: "archived" }) }),
    listing({ commerce: metadata({ kind: "service", category: "mixing-mastering" }) })
  ]) {
    const view = checkout({ item });
    view.accept();
    view.purchase();
    await view.settle();
    assert.deepEqual(view.requests, []);
    view.unmount();
  }
});
