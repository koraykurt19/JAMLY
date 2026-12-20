import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { test } from "node:test";
import ts from "typescript";
import type { AccountAccessProfile } from "../src/lib/account-access";
import type { AdminRole } from "../src/lib/admin-client";

// Render the actual component sources with deterministic account/router/hook
// boundaries. No effects run; no auth session is created or network contacted.
type Element = { type: unknown; props: Record<string, unknown> };
type Language = "en" | "tr";
const Fragment = Symbol("Fragment");
const compiledSources = new Map<string, string>();
const jsxRuntime = {
  Fragment,
  jsx: (type: unknown, props: Record<string, unknown>): Element => ({ type, props }),
  jsxs: (type: unknown, props: Record<string, unknown>): Element => ({ type, props })
};

function loadSource<T>(path: string, dependencies: Record<string, unknown>): T {
  let javascript = compiledSources.get(path);
  if (!javascript) {
    javascript = ts.transpileModule(readFileSync(resolve(process.cwd(), path), "utf8"), {
      fileName: path,
      compilerOptions: {
        target: ts.ScriptTarget.ES2020,
        module: ts.ModuleKind.CommonJS,
        jsx: ts.JsxEmit.ReactJSX,
        esModuleInterop: true
      }
    }).outputText;
    compiledSources.set(path, javascript);
  }
  const compiledModule = { exports: {} };
  const restrictedRequire = (name: string) => {
    if (!(name in dependencies)) throw new Error(`Unexpected dependency: ${name}`);
    return dependencies[name];
  };
  new Function("require", "module", "exports", javascript)(
    restrictedRequire, compiledModule, compiledModule.exports
  );
  return compiledModule.exports as T;
}

const translations = loadSource<{ getMessage: (language: Language, key: string) => string }>(
  "src/lib/i18n.ts", { "@/lib/marketplace-config": {} }
);
const adminModel = loadSource<{
  roleHas: (role: AdminRole | null, capability: string) => boolean;
  adminRoleLabels: Record<Language, Record<AdminRole, string>>;
}>("src/lib/admin-client.ts", {
  "@/lib/supabase": { getSupabaseBrowserClient() { throw new Error("Auth is not used in role tests"); } }
});

function elements(node: unknown): Element[] {
  if (Array.isArray(node)) return node.flatMap(elements);
  if (!node || typeof node !== "object" || !("type" in node)) return [];
  const element = node as Element;
  if (typeof element.type === "function") return elements(element.type(element.props));
  if (element.type === Fragment) return elements(element.props.children);
  return [element, ...elements(element.props.children)];
}

function text(node: unknown): string {
  if (Array.isArray(node)) return node.map(text).join(" ").replace(/\s+/g, " ").trim();
  if (typeof node === "string" || typeof node === "number") return String(node);
  if (!node || typeof node !== "object" || !("props" in node)) return "";
  return text((node as Element).props.children);
}

function account(mode: "buyer" | "creator", changes: Partial<AccountAccessProfile> = {}): AccountAccessProfile {
  return {
    id: `${mode}-test`, handle: `${mode}-test`, fullName: `${mode} test account`,
    accountStatus: "active", isAdmin: false, adminRole: null,
    isBetaHandleAllowed: false, isBetaDirectAllowed: true, isBetaAllowed: true,
    retentionPlan: "standard", retentionMultiplier: 1, ...changes
  };
}

function renderNavigation(
  surface: "header" | "drawer",
  profile: AccountAccessProfile | null,
  language: Language,
  onSignOut = async () => {}
) {
  let stateIndex = 0;
  const preset = surface === "header" ? [false, false, true] : [true, true, {}];
  const dependencies = {
    react: {
      useState: () => [preset[stateIndex++], () => {}],
      useEffect() {},
      useRef: (current: unknown) => ({ current }),
      useId: () => "navigation-test-menu",
      useCallback: (callback: unknown) => callback
    },
    "react-dom": { createPortal: (children: unknown) => children },
    "react/jsx-runtime": jsxRuntime,
    "next/link": "a",
    "next/dynamic": () => "dynamic-drawer",
    "next/navigation": { usePathname: () => "/marketplace" },
    "lucide-react": new Proxy({}, { get: () => "svg" }),
    "@/components/jamly-logo": { JamlyWordmark: () => "JAMLY" },
    "@/components/language-toggle": { LanguageToggle: () => null },
    "@/components/notification-bell": { NotificationBell: () => null },
    "@/components/client-error-boundary": {
      ClientErrorBoundary: ({ children }: { children: unknown }) => children
    },
    "@/components/language-provider": {
      useI18n: () => ({ language, t: (key: string) => translations.getMessage(language, key) })
    },
    "@/lib/format": { cn: (...values: unknown[]) => values.filter(Boolean).join(" ") },
    "@/lib/use-current-account": {
      useCurrentAccount: () => ({
        state: profile ? { status: "signed-in", profile } : { status: "signed-out", profile: null },
        signOut: onSignOut
      })
    }
  };
  let tree: unknown;
  if (surface === "header") {
    tree = loadSource<{ SiteHeader: () => unknown }>(
      "src/components/site-header.tsx", dependencies
    ).SiteHeader();
  } else {
    tree = loadSource<{ MobileNavigationDrawer: (props: Record<string, unknown>) => unknown }>(
      "src/components/mobile-navigation-drawer.tsx", dependencies
    ).MobileNavigationDrawer({
      open: true, onClose() {}, triggerRef: { current: null }, account: profile, onSignOut,
      navigationItems: [
        { href: "/marketplace", label: language === "tr" ? "Jam Alanı" : "Marketplace" },
        { href: "/discover", label: language === "tr" ? "Keşfet" : "Discover" },
        { href: "/jam-match", label: "JAM Match" }
      ]
    });
  }
  const nodes = elements(tree);
  const links = nodes.filter(node => node.type === "a");
  return {
    nodes,
    hrefs: links.map(node => String(node.props.href)),
    label: (href: string) => {
      const link = links.find(node => node.props.href === href);
      return link ? String(link.props["aria-label"] || text(link.props.children)) : undefined;
    }
  };
}

const workspaceDestinations = [
  "/messages", "/dashboard/buyer#orders", "/dashboard/buyer#favorites",
  "/upload", "/dashboard", "/dashboard/creator", "/collab"
];
const surfaces = ["header", "drawer"] as const;
const languages = ["en", "tr"] as const;

for (const language of languages) {
  for (const mode of ["buyer", "creator"] as const) {
    test(`${language}: ${mode} account receives both existing workspace modes in header and drawer`, () => {
      for (const surface of surfaces) {
        const navigation = renderNavigation(surface, account(mode), language);
        for (const href of [...workspaceDestinations, `/creators/${mode}-test`, "/account/profile", "/account/settings"]) {
          assert.ok(navigation.hrefs.includes(href), `${surface} should include ${href}`);
        }
        assert.equal(navigation.hrefs.includes("/admin"), false);
        assert.equal(navigation.hrefs.includes("/auth/sign-in"), false);
        assert.equal(navigation.label("/dashboard/buyer#orders"), language === "tr" ? "Siparişler" : "Orders");
        assert.equal(navigation.label("/dashboard/buyer#favorites"), language === "tr" ? "Favoriler" : "Favorites");
        assert.equal(navigation.label("/messages"), language === "tr" ? "Mesajlar" : "Messages");
      }
    });
  }

  test(`${language}: anonymous navigation exposes sign-in without workspace or admin links`, () => {
    for (const surface of surfaces) {
      const navigation = renderNavigation(surface, null, language);
      for (const href of ["/marketplace", "/discover", "/jam-match", "/auth/sign-in", "/auth/sign-up"]) {
        assert.ok(navigation.hrefs.includes(href), `${surface} should include ${href}`);
      }
      for (const href of [...workspaceDestinations, "/admin", "/account/profile", "/account/settings"]) {
        assert.equal(navigation.hrefs.includes(href), false, `${surface} should hide ${href}`);
      }
      assert.equal(navigation.label("/auth/sign-in"), language === "tr" ? "Giriş yap" : "Sign in");
      assert.equal(navigation.label("/marketplace"), language === "tr" ? "Jam Alanı" : "Marketplace");
    }
  });
}

test("admin entry follows the server-confirmed admin flag, not an unconfirmed role label", () => {
  for (const surface of surfaces) {
    for (const language of languages) {
      assert.equal(renderNavigation(surface, account("buyer", { adminRole: "super_admin" }), language).hrefs.includes("/admin"), false);
      const navigation = renderNavigation(surface, account("creator", { isAdmin: true, adminRole: "super_admin" }), language);
      assert.equal(navigation.hrefs.includes("/admin"), true);
      assert.equal(navigation.label("/admin"), language === "tr" ? "Yönetim konsolu" : "Admin console");
    }
  }
});

for (const accountStatus of ["suspended", "banned"] as const) {
  test(`${accountStatus} accounts keep account settings/sign-out but lose active workspace destinations`, () => {
    for (const surface of surfaces) {
      const navigation = renderNavigation(surface, account("creator", { accountStatus }), "en");
      for (const href of [...workspaceDestinations, "/creators/creator-test", "/admin"]) {
        assert.equal(navigation.hrefs.includes(href), false, `${surface} should hide ${href}`);
      }
      assert.ok(navigation.hrefs.includes("/account/profile"));
      assert.ok(navigation.hrefs.includes("/account/settings"));
      assert.ok(navigation.nodes.some(node => node.type === "button" && text(node.props.children) === "Sign out"));
    }
  });
}

test("header and drawer sign-out controls call the existing account sign-out handler", async () => {
  for (const surface of surfaces) {
    let calls = 0;
    const navigation = renderNavigation(surface, account("buyer"), "en", async () => { calls += 1; });
    const signOut = navigation.nodes.find(node => node.type === "button" && text(node.props.children) === "Sign out");
    assert.ok(signOut);
    (signOut.props.onClick as () => void)();
    assert.equal(calls, 1);
  }
});

const adminDestinations: Array<[AdminRole | null, string[]]> = [
  ["super_admin", ["/admin", "/admin/waitlist", "/admin/reports", "/admin/badges", "/admin/retention", "/admin/audit"]],
  ["admin", ["/admin", "/admin/waitlist", "/admin/reports", "/admin/badges", "/admin/audit"]],
  ["moderator", ["/admin", "/admin/reports", "/admin/audit"]],
  ["support", ["/admin", "/admin/reports"]],
  ["finance", ["/admin", "/admin/audit"]],
  ["content_reviewer", ["/admin", "/admin/reports"]],
  ["analyst", ["/admin", "/admin/audit"]],
  [null, []]
];

for (const language of languages) {
  test(`${language}: admin section links honor every existing capability model`, () => {
    for (const [role, expected] of adminDestinations) {
      const { AdminNav: component } = loadSource<{ AdminNav: (props: { role: AdminRole | null }) => unknown }>(
        "src/components/admin/admin-nav.tsx", {
          "react/jsx-runtime": jsxRuntime,
          "next/link": "a",
          "next/navigation": { usePathname: () => "/admin/reports" },
          "@/components/language-provider": { useI18n: () => ({ language }) },
          "@/components/ui/surface": { Pill: ({ children }: { children: unknown }) => children },
          "@/lib/admin-client": adminModel,
          "@/lib/format": { cn: (...values: unknown[]) => values.filter(Boolean).join(" ") }
        }
      );
      const nodes = elements(component({ role }));
      const links = nodes.filter(node => node.type === "a");
      assert.deepEqual(links.map(node => node.props.href), expected, String(role));
      const reports = links.find(node => node.props.href === "/admin/reports");
      if (reports) {
        assert.equal(reports.props["aria-current"], "page");
        assert.equal(text(reports.props.children), language === "tr" ? "Raporlar" : "Reports");
      }
    }
  });
}
