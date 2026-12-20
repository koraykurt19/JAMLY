import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { test } from "node:test";
import ts from "typescript";
import type { Listing } from "../src/lib/types";

// Run the actual checkout and its keyed component lifecycle with controlled
// React/auth/RPC boundaries. These checks never connect to a live database.
type Element = { type: unknown; props: Record<string, unknown>; key?: string };
const jsxRuntime = {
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
const licenses = source<typeof import("../src/lib/beat-licenses")>("src/lib/beat-licenses.ts", {});
const translations = source<{ getMessage: (language: "tr" | "en", key: string) => string }>(
  "src/lib/i18n.ts",
  { "@/lib/marketplace-config": {} }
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
  let reject!: (error: Error) => void;
  const promise = new Promise<T>((resolve, fail) => {
    accept = resolve;
    reject = fail;
  });
  return { promise, accept, reject };
}
function listing(changes: Partial<Listing> = {}): Listing {
  return {
    id: "b80c5730-5532-4aa6-93a9-e4f056fe1c13",
    creatorId: "creator",
    creatorHandle: "maker",
    creatorName: "Maker",
    creatorAvatarUrl: "https://example.test/avatar.jpg",
    title: "Original beat",
    category: "Beat",
    genre: "Hip-Hop",
    bpm: 92,
    price: 25,
    description: "Original studio recording.",
    audioPreviewUrl: "https://example.test/preview.mp3",
    coverImageUrl: "https://example.test/cover.jpg",
    licenseType: "Basic Lease",
    turnaround: "Instant",
    tags: [],
    moods: [],
    useCases: [],
    deliverySpeed: "instant",
    deliverables: [],
    filesIncluded: [],
    revisionPolicy: "License terms apply.",
    markers: [],
    licensePrices: { nonExclusive: 25, unlimited: 75, exclusive: 300 },
    deliveryFiles: {
      nonExclusive: "private/mp3",
      unlimited: "private/wav",
      exclusive: "private/all"
    },
    exclusiveSold: false,
    isActive: true,
    exclusiveAvailable: true,
    commercialUse: true,
    analytics: { views: 0, saves: 0, plays: 0, conversionRate: 0 },
    createdAt: "2026-12-01T12:00:00Z",
    ...changes
  };
}
type Account =
  | { status: "signed-in"; profile: { id: string; accountStatus: string } }
  | { status: "loading" | "signed-out" | "error" | "demo"; profile: null };
const buyer = (id = "buyer-a", accountStatus = "active"): Account => ({
  status: "signed-in",
  profile: { id, accountStatus }
});
type Request = { listingId: string; tier: string; snapshot: Record<string, unknown> };
function checkout(
  options: {
    account?: Account;
    configured?: boolean;
    language?: "tr" | "en";
    item?: Listing;
    save?: (request: Request) => Promise<string>;
    verify?: () => Promise<{ data: { user: { id: string } | null }; error: Error | null }>;
  } = {}
) {
  let account = options.account ?? buyer();
  let actor: string | null = account.status === "signed-in" ? account.profile.id : null;
  const item = options.item ?? listing();
  const requests: Request[] = [];
  const prefetched: string[] = [];
  let refreshed = 0;
  let state: unknown[] = [];
  let slot = 0;
  let key: string | undefined;
  let output: Element[] = [];
  const effects = new Map<
    number,
    { dependencies: unknown[]; callback: () => void | (() => void); cleanup?: () => void }
  >();
  const pendingEffects: number[] = [];
  const client = {
    auth: {
      getUser:
        options.verify ??
        (async () => ({ data: { user: actor ? { id: actor } : null }, error: null }))
    }
  };
  const language = options.language ?? "en";
  const Checkout = source<{ LicenseCheckout: (props: { listing: Listing }) => Element }>(
    "src/components/license-checkout.tsx",
    {
      "react/jsx-runtime": jsxRuntime,
      react: {
        useState(initial: unknown) {
          const index = slot++;
          if (!(index in state))
            state[index] = typeof initial === "function" ? (initial as () => unknown)() : initial;
          const owner = state;
          return [
            state[index],
            (next: unknown) => {
              owner[index] =
                typeof next === "function"
                  ? (next as (value: unknown) => unknown)(owner[index])
                  : next;
            }
          ];
        },
        useRef(initial: unknown) {
          const index = slot++;
          if (!(index in state)) state[index] = { current: initial };
          return state[index];
        },
        useEffect(callback: () => void | (() => void), dependencies: unknown[]) {
          const index = slot++;
          const previous = effects.get(index);
          if (
            previous &&
            dependencies.every((value, index) => Object.is(value, previous.dependencies[index]))
          )
            return;
          previous?.cleanup?.();
          effects.set(index, { callback, dependencies });
          pendingEffects.push(index);
        }
      },
      "next/image": "img",
      "next/link": "a",
      "next/navigation": {
        useRouter: () => ({ prefetch: (path: string) => prefetched.push(path) })
      },
      "lucide-react": new Proxy({}, { get: () => "svg" }),
      "@/components/language-provider": {
        useI18n: () => ({
          language,
          currencyCode: "USD",
          usdTryRate: 40,
          t: (name: string) => translations.getMessage(language, name)
        })
      },
      "@/components/sandbox-payment-panel": { SandboxPaymentPanel: "sandbox-payment" },
      "@/lib/beat-licenses": licenses,
      "@/lib/format": { currency: (value: number) => `USD ${value}` },
      "@/lib/supabase": {
        isSupabaseConfigured: () => options.configured ?? true,
        getSupabaseBrowserClient: () => client
      },
      "@/lib/supabase-data": {
        purchaseBeatLicense: async (
          _client: unknown,
          listingId: string,
          tier: string,
          snapshot: Record<string, unknown>
        ) => {
          assert.equal(_client, client);
          const request = { listingId, tier, snapshot };
          requests.push(request);
          return options.save ? options.save(request) : "new-order";
        }
      },
      "@/lib/use-current-account": {
        useCurrentAccount: () => ({
          state: account,
          refresh: async () => {
            refreshed += 1;
          }
        })
      }
    }
  ).LicenseCheckout;
  function unmount() {
    for (const effect of effects.values()) effect.cleanup?.();
    effects.clear();
  }
  function render() {
    const session = Checkout({ listing: item });
    if (key !== session.key) {
      unmount();
      state = [];
      key = session.key;
    }
    slot = 0;
    assert.equal(typeof session.type, "function");
    output = elements((session.type as (props: Record<string, unknown>) => unknown)(session.props));
    for (const index of pendingEffects.splice(0)) {
      const effect = effects.get(index)!;
      const cleanup = effect.callback();
      if (typeof cleanup === "function") effect.cleanup = cleanup;
    }
    return output;
  }
  render();
  return {
    render,
    unmount,
    requests,
    prefetched,
    setAccount(next: Account) {
      account = next;
      actor = next.status === "signed-in" ? next.profile.id : null;
    },
    setActor(id: string | null) {
      actor = id;
    },
    nodes: () => output,
    content: () => text(output),
    refreshed: () => refreshed,
    purchase() {
      const action = output.find(
        (node) =>
          node.type === "button" &&
          text(node.props.children).includes(translations.getMessage(language, "purchaseLicense"))
      );
      assert.ok(action, "checkout must expose its purchase action");
      return (action.props.onClick as () => Promise<void>)();
    }
  };
}

test("legacy beat checkout preserves all three licenses and binds captured buyer identity to the RPC snapshot", async () => {
  const view = checkout();
  assert.ok(view.content().includes("MP3 License"));
  assert.ok(view.content().includes("WAV + Trackout License"));
  assert.ok(view.content().includes("Exclusive License"));
  assert.ok(view.content().includes("USD 25"));
  assert.ok(view.content().includes("USD 75"));
  assert.ok(view.content().includes("USD 300"));
  const unlimited = view
    .nodes()
    .find(
      (node) =>
        node.type === "button" && text(node.props.children).includes("WAV + Trackout License")
    );
  assert.ok(unlimited);
  (unlimited.props.onClick as () => void)();
  view.render();
  await view.purchase();
  view.render();
  assert.equal(view.requests.length, 1);
  assert.equal(view.requests[0].tier, "unlimited");
  assert.equal(view.requests[0].snapshot.expectedBuyerId, "buyer-a");
  assert.equal(view.requests[0].snapshot.price, 75);
  assert.equal(view.requests[0].snapshot.version, licenses.STANDARD_LICENSE_VERSION);
  assert.deepEqual(view.prefetched, ["/orders/new-order"]);
  assert.equal(
    view.nodes().find((node) => node.type === "sandbox-payment")?.props.orderId,
    "new-order"
  );
  view.unmount();
});

test("switching buyers clears the old order/payment panel and retires a late payment acknowledgement", async () => {
  const view = checkout();
  await view.purchase();
  view.render();
  const previousPanel = view.nodes().find((node) => node.type === "sandbox-payment");
  assert.ok(previousPanel);
  view.setAccount(buyer("buyer-b"));
  view.render();
  assert.equal(
    view.nodes().some((node) => node.type === "sandbox-payment"),
    false
  );
  (previousPanel.props.onPaid as () => void)();
  view.render();
  assert.equal(
    view.nodes().some((node) => node.type === "a" && node.props.href === "/orders/new-order"),
    false
  );
  await view.purchase();
  assert.equal(view.requests[1].snapshot.expectedBuyerId, "buyer-b");
  view.unmount();
});

test("a stale order response cannot restore a payment panel or prefetch the retired buyer order", async () => {
  const pending = deferred<string>();
  const view = checkout({ save: () => pending.promise });
  const submission = view.purchase();
  await Promise.resolve();
  assert.equal(view.requests.length, 1);
  view.setAccount(buyer("buyer-b"));
  view.render();
  pending.accept("private-buyer-a-order");
  await submission;
  view.render();
  assert.equal(
    view.nodes().some((node) => node.type === "sandbox-payment"),
    false
  );
  assert.deepEqual(view.prefetched, []);
  assert.ok(!view.content().includes("private-buyer-a-order"));
  view.unmount();
});

test("legacy license selection stays locked while its captured tier order is pending", async () => {
  const pending = deferred<string>();
  const view = checkout({ save: () => pending.promise });
  const submission = view.purchase();
  await Promise.resolve();
  view.render();
  const cards = view
    .nodes()
    .filter((node) => node.type === "button" && "aria-pressed" in node.props);
  assert.equal(cards.length, 3);
  assert.ok(cards.every((card) => card.props.disabled === true));
  assert.equal(view.requests[0].tier, "nonExclusive");
  pending.accept("original-tier-order");
  await submission;
  view.render();
  assert.equal(
    view.nodes().find((node) => node.type === "sandbox-payment")?.props.orderId,
    "original-tier-order"
  );
  assert.ok(
    view.nodes().find((node) => node.type === "aside") && view.content().includes("USD 25")
  );
  view.unmount();
});

test("sign-out hides an existing order immediately and suppresses a late purchase response", async () => {
  const completed = checkout();
  await completed.purchase();
  completed.render();
  completed.setAccount({ status: "signed-out", profile: null });
  completed.render();
  assert.ok(
    completed.nodes().some((node) => node.type === "a" && node.props.href === "/auth/sign-in")
  );
  assert.equal(
    completed.nodes().some((node) => node.type === "sandbox-payment"),
    false
  );
  completed.unmount();

  const pending = deferred<string>();
  const view = checkout({ save: () => pending.promise });
  const submission = view.purchase();
  await Promise.resolve();
  view.setAccount({ status: "signed-out", profile: null });
  view.render();
  pending.accept("signed-out-order");
  await submission;
  view.render();
  assert.deepEqual(view.prefetched, []);
  assert.equal(
    view.nodes().some((node) => node.type === "sandbox-payment"),
    false
  );
  view.unmount();
});

test("an account change during auth verification prevents the order mutation", async () => {
  const verified = deferred<{ data: { user: { id: string } }; error: null }>();
  const view = checkout({ verify: () => verified.promise });
  const submission = view.purchase();
  view.setAccount(buyer("buyer-b"));
  view.render();
  verified.accept({ data: { user: { id: "buyer-a" } }, error: null });
  await submission;
  assert.equal(view.requests.length, 0);
  view.unmount();
});

test("the mutation boundary rejects a different or missing actual session without demo success", async () => {
  for (const id of ["buyer-b", null]) {
    const view = checkout();
    view.setActor(id);
    await view.purchase();
    view.render();
    assert.equal(view.requests.length, 0);
    assert.ok(view.content().includes(translations.getMessage("en", "purchaseFailed")));
    assert.ok(!view.content().includes(translations.getMessage("en", "mockPurchaseCopy")));
    view.unmount();
  }
});

test("signed-out, checking, owner and restricted states cannot dispatch an order", () => {
  const cases = [
    { status: "signed-out", profile: null } as Account,
    { status: "loading", profile: null } as Account,
    buyer("creator"),
    buyer("buyer-a", "suspended"),
    buyer("buyer-a", "banned")
  ];
  for (const account of cases) {
    const view = checkout({ account });
    const action = view
      .nodes()
      .find(
        (node) =>
          node.type === "button" &&
          text(node.props.children).includes(translations.getMessage("en", "purchaseLicense"))
      );
    assert.ok(!action || action.props.disabled === true);
    assert.equal(
      view.nodes().some((node) => node.type === "sandbox-payment"),
      false
    );
    assert.equal(view.requests.length, 0);
    view.unmount();
  }
});

test("losing active permissions discards an existing payment panel for the same buyer", async () => {
  const view = checkout();
  await view.purchase();
  view.render();
  view.setAccount(buyer("buyer-a", "suspended"));
  view.render();
  assert.equal(
    view.nodes().some((node) => node.type === "sandbox-payment"),
    false
  );
  assert.ok(view.content().includes("This account cannot make purchases"));
  view.unmount();
});

test("a configured live account error fails closed with retry instead of becoming a demo purchase", () => {
  for (const status of ["error", "demo"] as const) {
    const view = checkout({ account: { status, profile: null } });
    assert.ok(view.content().includes("Account status could not be verified"));
    assert.ok(!view.content().includes(translations.getMessage("en", "demoCheckoutNotice")));
    const retry = view
      .nodes()
      .find((node) => node.type === "button" && text(node.props.children) === "Retry");
    assert.ok(retry);
    (retry.props.onClick as () => void)();
    assert.equal(view.refreshed(), 1);
    assert.equal(view.requests.length, 0);
    view.unmount();
  }
});

test("an RPC failure stays a purchase error and cannot fabricate a successful order", async () => {
  const view = checkout({
    save: async () => {
      throw new Error("Authorization denied");
    }
  });
  await view.purchase();
  view.render();
  assert.ok(view.content().includes("Authorization denied"));
  assert.ok(view.content().includes(translations.getMessage("en", "purchaseFailed")));
  assert.ok(!view.content().includes(translations.getMessage("en", "mockPurchaseCopy")));
  assert.equal(
    view.nodes().some((node) => node.type === "sandbox-payment"),
    false
  );
  assert.deepEqual(view.prefetched, []);
  view.unmount();
});

test("only an explicitly unconfigured or illustrative checkout retains the existing demo behavior", async () => {
  for (const options of [{ configured: false }, { item: listing({ id: "illustrative-beat" }) }]) {
    const view = checkout(options);
    assert.ok(view.content().includes(translations.getMessage("en", "demoCheckoutNotice")));
    await view.purchase();
    view.render();
    assert.ok(view.content().includes(translations.getMessage("en", "mockPurchaseCopy")));
    assert.equal(view.requests.length, 0);
    assert.equal(
      view.nodes().some((node) => node.type === "sandbox-payment"),
      false
    );
    view.unmount();
  }
});

test("Turkish permission and account-error notices remain localized", () => {
  const restricted = checkout({ account: buyer("buyer-a", "banned"), language: "tr" });
  assert.ok(restricted.content().includes("Bu hesap şu anda satın alma yapamaz."));
  restricted.unmount();
  const unavailable = checkout({ account: { status: "error", profile: null }, language: "tr" });
  assert.ok(unavailable.content().includes("Hesap durumu doğrulanamadı."));
  unavailable.unmount();
});
