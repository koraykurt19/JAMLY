import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { test } from "node:test";
import ts from "typescript";
import { listings } from "../src/lib/data";
import * as commerce from "../src/lib/listing-commerce";
import * as wizard from "../src/lib/listing-wizard";
import * as uploads from "../src/lib/listing-uploads";
import * as licenses from "../src/lib/beat-licenses";
import * as format from "../src/lib/format";
import type { Listing } from "../src/lib/types";

// Execute the actual wizard event handlers and pure payload builder. Only UI,
// authentication, transport and persistence boundaries are controlled here.
// No account, storage object, order, message or SQL is created by these tests.
type Element = { type: unknown; props: Record<string, unknown> };
const owner = "11111111-1111-4111-8111-111111111111";
const Button = Symbol("Button");
const ErrorNotice = Symbol("ErrorNotice");
const SuccessNotice = Symbol("SuccessNotice");

function elements(node: unknown): Element[] {
  if (Array.isArray(node)) return node.flatMap(elements);
  if (!node || typeof node !== "object" || !("props" in node)) return [];
  const element = node as Element;
  return [element, ...elements(element.props.children)];
}
function text(node: unknown): string {
  if (typeof node === "string" || typeof node === "number") return String(node);
  if (Array.isArray(node)) return node.map(text).join("");
  if (node && typeof node === "object" && "props" in node)
    return text((node as Element).props.children);
  return "";
}
async function settle() {
  await new Promise((resolve) => setImmediate(resolve));
  await new Promise((resolve) => setImmediate(resolve));
}

function productValues() {
  return {
    ...wizard.createListingWizardValues("USD", 40),
    category: "loops" as const,
    title: "Percussion loops for production",
    genre: "Afrobeat",
    description: "A recorded percussion loop collection with clearly described musical scope.",
    price: "25",
    fileFormats: ["WAV", "ZIP"],
    licenseName: "Production license",
    licenseTerms: "Use the loops in original tracks. Do not redistribute the source files."
  };
}

function mount(
  options: {
    values?: wizard.ListingWizardValues;
    existing?: Listing;
    creatorId?: string | null;
    persistFailure?: boolean;
    storageFailure?: boolean;
    privatePreflight?: () => Promise<void>;
    step?: number;
    files?: Partial<Record<uploads.ListingAssetKind, File>>;
  } = {}
) {
  const state: unknown[] = [];
  const refs: Array<{ current: unknown }> = [];
  let stateCursor = 0,
    refCursor = 0;
  const effects: Array<() => void | (() => void)> = [];
  let mounted = false;
  const cleanups: Array<() => void> = [];
  const storage = new Map<string, string>();
  const localStorageStub = {
    getItem: (key: string) => storage.get(key) ?? null,
    setItem: (key: string, value: string) => storage.set(key, value),
    removeItem: (key: string) => storage.delete(key)
  };
  const saved: commerce.CommerceListingInput[] = [];
  const statuses: Array<{ id: string; status: string }> = [];
  const transferred: uploads.ListingAssetKind[][] = [];
  let rollbacks = 0,
    privateChecks = 0;
  const client = {
    auth: { getUser: async () => ({ data: { user: { id: owner } }, error: null }) }
  };
  const dependencies: Record<string, unknown> = {
    react: {
      useId: () => "test-wizard",
      useState(initial: unknown) {
        const index = stateCursor++;
        if (!(index in state)) {
          const value = typeof initial === "function" ? (initial as () => unknown)() : initial;
          state[index] =
            index === 0 && options.values
              ? options.values
              : typeof value === "number" && value === 0
                ? (options.step ?? 3)
                : value &&
                    typeof value === "object" &&
                    !Array.isArray(value) &&
                    !Object.keys(value).length &&
                    options.files
                  ? options.files
                  : value;
        }
        return [
          state[index],
          (next: unknown) => {
            state[index] =
              typeof next === "function" ? (next as (old: unknown) => unknown)(state[index]) : next;
          }
        ];
      },
      useRef(initial: unknown) {
        const index = refCursor++;
        if (!refs[index]) refs[index] = { current: initial };
        return refs[index];
      },
      useEffect(callback: () => void | (() => void)) {
        if (!mounted) effects.push(callback);
      }
    },
    "react/jsx-runtime": {
      jsx: (type: unknown, props: Record<string, unknown>) => ({ type, props }),
      jsxs: (type: unknown, props: Record<string, unknown>) => ({ type, props })
    },
    "next/link": { default: Symbol("Link") },
    "lucide-react": new Proxy({}, { get: (_object, key) => Symbol(String(key)) }),
    "@/components/language-provider": {
      useI18n: () => ({ currencyCode: "USD", language: "en", usdTryRate: 40 })
    },
    "@/components/ui/button": { Button },
    "@/components/ui/field": {
      Field: Symbol("Field"),
      NativeSelect: Symbol("NativeSelect"),
      TextArea: Symbol("TextArea"),
      TextInput: Symbol("TextInput")
    },
    "@/components/ui/surface": { ErrorNotice, SuccessNotice },
    "@/lib/supabase": { getSupabaseBrowserClient: () => client },
    "@/lib/commerce-security-client": {
      assertPrivateDeliverables: async () => {
        privateChecks += 1;
        if (options.storageFailure) throw new Error("Private storage unavailable");
        await options.privatePreflight?.();
      }
    },
    "@/lib/commerce-data": {
      saveCommerceListing: async (_client: unknown, input: commerce.CommerceListingInput) => {
        saved.push(input);
        if (options.persistFailure) throw new Error("Save rejected");
        return input.id;
      },
      setCommerceListingStatus: async (_client: unknown, id: string, status: string) => {
        statuses.push({ id, status });
      }
    },
    "@/lib/listing-commerce": commerce,
    "@/lib/beat-licenses": licenses,
    "@/lib/format": format,
    "@/lib/listing-wizard": wizard,
    "@/lib/listing-uploads": {
      ...uploads,
      uploadListingAssets: async (input: { files: uploads.ListingAssetFile[] }) => {
        transferred.push(input.files.map((item) => item.kind));
        const assets = input.files.map(
          ({ kind }) =>
            ({
              kind,
              bucket:
                kind === "cover"
                  ? "listing-covers"
                  : kind === "preview"
                    ? "audio-previews"
                    : "license-deliverables",
              path: `${owner}/fresh/${kind}/immutable`,
              ...(kind === "cover" || kind === "preview"
                ? { publicUrl: `https://preview.example.test/${kind}` }
                : {})
            }) as uploads.UploadedListingAsset
        );
        return {
          assets,
          rollback: async () => {
            rollbacks += 1;
          }
        };
      }
    }
  };
  const source = ts.transpileModule(
    readFileSync(resolve("src/components/commerce-listing-wizard.tsx"), "utf8"),
    {
      compilerOptions: {
        module: ts.ModuleKind.CommonJS,
        target: ts.ScriptTarget.ES2020,
        jsx: ts.JsxEmit.ReactJSX,
        esModuleInterop: true
      }
    }
  ).outputText;
  const loaded = { exports: {} };
  new Function("require", "module", "exports", "window", "localStorage", source)(
    (name: string) => {
      if (!(name in dependencies)) throw new Error(`Unexpected module ${name}`);
      return dependencies[name];
    },
    loaded,
    loaded.exports,
    {
      setTimeout,
      clearTimeout,
      requestAnimationFrame: (callback: () => void) => {
        callback();
        return 1;
      }
    },
    localStorageStub
  );
  const component = (loaded.exports as { CommerceListingWizard: (props: unknown) => unknown })
    .CommerceListingWizard;
  const props = {
    creatorId: options.creatorId === null ? undefined : (options.creatorId ?? owner),
    listing: options.existing
  };
  function render() {
    stateCursor = 0;
    refCursor = 0;
    const result = component(props);
    if (!mounted) {
      mounted = true;
      for (const effect of effects) {
        const cleanup = effect();
        if (cleanup) cleanups.push(cleanup);
      }
    }
    return result;
  }
  render();
  return {
    render,
    saved,
    transferred,
    statuses,
    storage,
    get rollbacks() {
      return rollbacks;
    },
    get privateChecks() {
      return privateChecks;
    },
    click(label: string) {
      const button = elements(render()).find(
        (element) => element.type === Button && text(element.props.children) === label
      );
      assert.ok(button, `Missing button ${label}`);
      assert.notEqual(button.props.disabled, true, `${label} is disabled`);
      (button.props.onClick as () => void)();
    },
    hasNotice(type: unknown, message: string) {
      return elements(render()).some(
        (element) =>
          element.type === type &&
          String(element.props.message ?? element.props.title).includes(message)
      );
    },
    unmount() {
      cleanups.forEach((cleanup) => cleanup());
    }
  };
}

const productFiles = () => ({
  preview: new File(["audio"], "preview.mp3", { type: "audio/mpeg" }),
  cover: new File(["image"], "cover.png", { type: "image/png" }),
  product: new File(["PK"], "bundle.zip", { type: "application/zip" })
});

test("actual create wizard uploads selected assets and persists a complete ready-made product", async () => {
  const view = mount({ values: productValues(), files: productFiles() });
  view.click("Publish listing");
  await settle();
  assert.deepEqual(view.transferred, [["preview", "cover", "product"]]);
  assert.equal(view.privateChecks, 1);
  assert.equal(view.saved.length, 1);
  assert.equal(view.saved[0].commerce.kind, "product");
  assert.equal(view.saved[0].commerce.status, "published");
  assert.equal(view.saved[0].commerce.category, "loops");
  assert.equal(view.saved[0].expectedCreatorId, owner);
  assert.equal(view.saved[0].productDeliveryPath, `${owner}/fresh/product/immutable`);
  assert.equal(view.saved[0].audioPreviewUrl, "https://preview.example.test/preview");
  assert.equal(view.rollbacks, 0);
  assert.ok(view.hasNotice(SuccessNotice, "Listing published"));
  view.unmount();
});

test("fresh Beat publishing validates selected licenses and saves only real uploaded references", async () => {
  const values = {
    ...wizard.createListingWizardValues("USD", 40),
    title: "Midnight session production beat",
    genre: "Hip-Hop",
    description: "An original production beat with three clearly scoped license options.",
    nonExclusive: "49",
    unlimited: "99",
    exclusive: "299"
  };
  const files = {
    ...productFiles(),
    mp3: new File(["audio"], "license.mp3", { type: "audio/mpeg" }),
    unlimited: new File(["PK"], "unlimited.zip", { type: "application/zip" }),
    exclusive: new File(["PK"], "exclusive.zip", { type: "application/zip" })
  };
  const view = mount({ values, files });
  view.click("Publish listing");
  await settle();
  assert.deepEqual(view.transferred, [["preview", "cover", "mp3", "unlimited", "exclusive"]]);
  assert.equal(view.saved.length, 1);
  const input = view.saved[0];
  assert.equal(input.commerce.category, "beats");
  assert.equal(input.commerce.status, "published");
  assert.equal(input.audioPreviewUrl, "https://preview.example.test/preview");
  assert.equal(input.coverImageUrl, "https://preview.example.test/cover");
  assert.deepEqual(input.licensePrices, { nonExclusive: 49, unlimited: 99, exclusive: 299 });
  assert.deepEqual(input.deliveryFiles, {
    nonExclusive: `${owner}/fresh/mp3/immutable`,
    unlimited: `${owner}/fresh/unlimited/immutable`,
    exclusive: `${owner}/fresh/exclusive/immutable`
  });
  assert.equal(input.productDeliveryPath, undefined);
  assert.equal(JSON.stringify(input).includes("pending-"), false);
  assert.equal(view.rollbacks, 0);
  assert.ok(view.hasNotice(SuccessNotice, "Listing published"));
  view.unmount();
});

test("actual wizard rolls back its fresh batch when persistence rejects the listing", async () => {
  const view = mount({ values: productValues(), files: productFiles(), persistFailure: true });
  view.click("Publish listing");
  await settle();
  assert.equal(view.saved.length, 1);
  assert.equal(view.rollbacks, 1);
  assert.ok(view.hasNotice(ErrorNotice, "Save rejected"));
  assert.equal(view.hasNotice(SuccessNotice, "published"), false);
  view.unmount();
});

test("a private-storage failure cannot produce a published record or success notice", async () => {
  const view = mount({ values: productValues(), files: productFiles(), storageFailure: true });
  view.click("Publish listing");
  await settle();
  assert.equal(view.saved.length, 0);
  assert.equal(view.rollbacks, 1);
  assert.ok(view.hasNotice(ErrorNotice, "Private storage unavailable"));
  view.unmount();
});

test("retiring a wizard during private preflight cancels persistence and rolls back fresh uploads", async () => {
  let release: () => void = () => {};
  const privatePreflight = new Promise<void>((resolve) => {
    release = resolve;
  });
  const view = mount({
    values: productValues(),
    files: productFiles(),
    privatePreflight: () => privatePreflight
  });
  view.click("Publish listing");
  await settle();
  assert.equal(view.transferred.length, 1);
  assert.equal(view.privateChecks, 1);
  assert.equal(view.saved.length, 0);
  view.unmount();
  release();
  await settle();
  assert.equal(view.saved.length, 0);
  assert.equal(view.statuses.length, 0);
  assert.equal(view.rollbacks, 1);
});

test("actual editor saves metadata without replacing previously uploaded media", async () => {
  const existing = { ...listings.find((item) => item.category !== "Beat")!, creatorId: owner };
  const values = wizard.createListingWizardValues("USD", 40, existing);
  Object.assign(values, {
    title: "Mixing service with clear scope",
    genre: "Pop",
    description: "A complete mixing service with defined deliverables and revision boundaries.",
    price: "100",
    deliveryDays: "5"
  });
  const view = mount({ existing, values });
  view.click("Save changes");
  await settle();
  assert.equal(view.transferred.length, 0);
  assert.equal(view.saved.length, 1);
  assert.equal(view.saved[0].id, existing.id);
  assert.equal(view.saved[0].audioPreviewUrl, existing.audioPreviewUrl);
  assert.equal(view.saved[0].coverImageUrl, existing.coverImageUrl);
  assert.equal(view.saved[0].commerce.deliveryDays, 5);
  assert.equal(view.saved[0].legacyCategory, existing.category);
  view.unmount();
});

test("draft saving stores only the owning account's text and keeps selected files out of storage", () => {
  const view = mount({ values: productValues(), files: productFiles(), creatorId: null });
  view.click("Save browser draft");
  assert.equal(view.storage.size, 1);
  const [key, raw] = [...view.storage.entries()][0];
  assert.equal(key, wizard.listingDraftKey(undefined));
  const draft = JSON.parse(raw);
  assert.equal(draft.ownerId, "demo");
  assert.equal(draft.values.title, productValues().title);
  assert.equal("files" in draft, false);
  assert.equal(raw.includes("blob:"), false);
  assert.equal(view.saved.length, 0);
  view.unmount();
});

test("incomplete publish validation stops before uploads or RPCs", async () => {
  const values = productValues();
  values.genre = "";
  const view = mount({ values, files: productFiles() });
  view.click("Publish listing");
  await settle();
  assert.equal(view.saved.length, 0);
  assert.equal(view.transferred.length, 0);
  assert.ok(view.hasNotice(ErrorNotice, "genre"));
  view.unmount();
});

test("service package delivery and revision fields accept whole-day values in native forms", () => {
  const values = wizard.createListingWizardValues("USD", 40);
  Object.assign(values, {
    kind: "service",
    category: "mixing-mastering",
    packages: [
      {
        id: "basic",
        name: "Basic",
        description: "",
        price: "50",
        deliveryDays: "5",
        revisions: "2",
        features: "Mix"
      }
    ]
  });
  const view = mount({ values, step: 2 });
  const inputs = elements(view.render());
  const delivery = inputs.find((element) => element.props.id === "test-wizard-basic-deliveryDays");
  const revisions = inputs.find((element) => element.props.id === "test-wizard-basic-revisions");
  assert.ok(delivery);
  assert.ok(revisions);
  for (const [element, min, max] of [
    [delivery, 1, 365],
    [revisions, 0, 100]
  ] as const) {
    assert.equal(element.props.min, min);
    assert.equal(element.props.max, max);
    assert.equal(element.props.step, "1");
    // Native number inputs measure steps from min. A 0.01 minimum with a
    // one-day step rejects every whole day before React's submit handler runs.
    assert.equal((Number(element.props.value) - min) % Number(element.props.step), 0);
  }
  assert.equal(view.saved.length, 0);
  assert.equal(view.transferred.length, 0);
  view.unmount();
});

test("an incomplete FAQ cannot start uploads or publish a listing", async () => {
  const values = {
    ...productValues(),
    faq: [{ question: "Can I redistribute the loops?", answer: "" }]
  };
  const view = mount({ values, files: productFiles() });
  view.click("Publish listing");
  await settle();
  assert.equal(view.saved.length, 0);
  assert.equal(view.transferred.length, 0);
  assert.ok(view.hasNotice(ErrorNotice, "FAQ entries require a question and answer"));
  view.unmount();
});

test("an unnamed service package is rejected before media transfers", async () => {
  const values = {
    ...productValues(),
    kind: "service" as const,
    category: "mixing-mastering" as const,
    deliveryDays: "5",
    packages: [
      {
        id: "basic",
        name: "",
        description: "",
        price: "50",
        deliveryDays: "5",
        revisions: "2",
        features: "Mix"
      }
    ]
  };
  const view = mount({ values, files: productFiles() });
  view.click("Publish listing");
  await settle();
  assert.equal(view.saved.length, 0);
  assert.equal(view.transferred.length, 0);
  assert.ok(view.hasNotice(ErrorNotice, "Check package names, prices, delivery and revisions"));
  view.unmount();
});

test("anonymous preparation disables persistence and its handlers still fail closed", async () => {
  const view = mount({ values: productValues(), files: productFiles(), creatorId: null });
  const buttons = elements(view.render()).filter((element) => element.type === Button);
  for (const label of ["Publish listing", "Save account draft"]) {
    const button = buttons.find((element) => text(element.props.children) === label);
    assert.ok(button);
    assert.equal(button.props.disabled, true);
    // Exercise the handler too: removing disabled in developer tools must not
    // turn an anonymous local draft into an upload or a database write.
    (button.props.onClick as () => void)();
  }
  await settle();
  assert.equal(view.saved.length, 0);
  assert.equal(view.transferred.length, 0);
  assert.equal(view.privateChecks, 0);
  assert.ok(view.hasNotice(ErrorNotice, "Publishing is unavailable"));
  view.unmount();
});

test("signed-out upload page keeps sign-in while offering opt-in local-only preparation", () => {
  const Guard = Symbol("DashboardState");
  const Wizard = Symbol("CommerceListingWizard");
  let prepare = false;
  const dependencies: Record<string, unknown> = {
    react: {
      useState: () => [
        prepare,
        (next: (current: boolean) => boolean) => {
          prepare = next(prepare);
        }
      ]
    },
    "react/jsx-runtime": {
      jsx: (type: unknown, props: Record<string, unknown>) => ({ type, props }),
      jsxs: (type: unknown, props: Record<string, unknown>) => ({ type, props }),
      Fragment: Symbol("Fragment")
    },
    "next/link": { default: Symbol("Link") },
    "@/components/upload-listing-form": { UploadListingForm: Symbol("UploadListingForm") },
    "@/components/commerce-listing-wizard": { CommerceListingWizard: Wizard },
    "@/components/section-heading": { SectionHeading: Symbol("SectionHeading") },
    "@/components/dashboard-state": { DashboardState: Guard },
    "@/components/ui/surface": { ErrorNotice },
    "@/components/ui/button": { Button },
    "@/components/language-provider": {
      useI18n: () => ({ language: "en", t: (key: string) => key })
    },
    "@/lib/use-current-account": {
      useCurrentAccount: () => ({ state: { status: "signed-out", profile: null } })
    }
  };
  const javascript = ts.transpileModule(readFileSync(resolve("src/app/upload/page.tsx"), "utf8"), {
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2020,
      jsx: ts.JsxEmit.ReactJSX,
      esModuleInterop: true
    }
  }).outputText;
  const loaded = { exports: {} };
  new Function("require", "module", "exports", javascript)(
    (name: string) => {
      if (!(name in dependencies)) throw new Error(`Unexpected module ${name}`);
      return dependencies[name];
    },
    loaded,
    loaded.exports
  );
  const Page = (loaded.exports as { default: () => unknown }).default;
  const before = elements(Page());
  assert.ok(
    before.some((element) => element.type === Guard && element.props.status === "signed-out")
  );
  assert.equal(
    before.some((element) => element.type === Wizard),
    false
  );
  const prepareButton = before.find(
    (element) =>
      element.type === Button && text(element.props.children) === "Prepare a browser draft"
  );
  assert.ok(prepareButton);
  (prepareButton.props.onClick as () => void)();
  const after = elements(Page());
  const draft = after.find((element) => element.type === Wizard);
  assert.ok(draft);
  assert.equal(draft.props.creatorId, undefined);
  assert.equal(draft.props.persistenceAvailable, false);
  assert.ok(
    after.some((element) => element.type === Guard && element.props.status === "signed-out")
  );
});

test("archiving an existing listing changes lifecycle only, preserving saved objects", async () => {
  const existing = { ...listings[0], creatorId: owner };
  const view = mount({ existing });
  view.click("Archive");
  await settle();
  assert.deepEqual(view.statuses, [{ id: existing.id, status: "archived" }]);
  assert.equal(view.saved.length, 0);
  assert.equal(view.transferred.length, 0);
  assert.equal(view.rollbacks, 0);
  view.unmount();
});
