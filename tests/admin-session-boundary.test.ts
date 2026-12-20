import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { test } from "node:test";
import ts from "typescript";

// Execute the actual TSX with only React lifecycle, routing and auth boundaries
// replaced. These tests never load environment files or connect to Supabase.
type Element = { type: unknown; props: Record<string, unknown>; key?: string };
type Session = { user: { id: string } } | null;
type AuthListener = (event: string, session: Session) => void;
const privateContent = { sensitive: "server-authorized test content" };
const LoadingState = Symbol("DashboardState");
const Boundary = Symbol("AdminSessionBoundary");
const AdminNav = Symbol("AdminNav");
const jsxRuntime = {
  jsx: (type: unknown, props: Record<string, unknown>, key?: string): Element => ({ type, props, key }),
  jsxs: (type: unknown, props: Record<string, unknown>, key?: string): Element => ({ type, props, key })
};

function loadSource<T>(path: string, dependencies: Record<string, unknown>, windowStub?: unknown): T {
  const source = readFileSync(resolve(process.cwd(), path), "utf8");
  const javascript = ts.transpileModule(source, {
    compilerOptions: {
      target: ts.ScriptTarget.ES2020,
      module: ts.ModuleKind.CommonJS,
      jsx: ts.JsxEmit.ReactJSX,
      esModuleInterop: true
    },
    fileName: path
  }).outputText;
  const compiledModule = { exports: {} };
  const restrictedRequire = (name: string) => {
    if (!(name in dependencies)) throw new Error(`Unexpected dependency: ${name}`);
    return dependencies[name];
  };
  const execute = new Function("require", "module", "exports", "window", javascript);
  execute(restrictedRequire, compiledModule, compiledModule.exports, windowStub);
  return compiledModule.exports as T;
}

function mountBoundary(userId = "admin-a") {
  const stateSlots: unknown[] = [];
  let stateCursor = 0;
  let effectInitialized = false;
  let effect: (() => void | (() => void)) | undefined;
  let cleanup: (() => void) | undefined;
  let listener: AuthListener | undefined;
  let unsubscribed = 0;
  let refreshes = 0;
  let inAuthCallback = false;
  let nextTimer = 0;
  const timers = new Map<number, () => void>();
  const router = {
    refresh() {
      assert.equal(inAuthCallback, false, "server refresh must leave the auth callback first");
      refreshes += 1;
    }
  };
  const client = {
    auth: {
      onAuthStateChange(callback: AuthListener) {
        listener = callback;
        return { data: { subscription: { unsubscribe() { unsubscribed += 1; } } } };
      }
    }
  };
  const component = loadSource<{
    AdminSessionBoundary: (props: { userId: string; children: unknown }) => unknown;
  }>("src/components/admin/admin-session-boundary.tsx", {
    react: {
      useState(initial: unknown) {
        const index = stateCursor++;
        if (!(index in stateSlots)) stateSlots[index] = initial;
        return [stateSlots[index], (next: unknown) => { stateSlots[index] = next; }];
      },
      useEffect(callback: () => void | (() => void)) {
        if (!effectInitialized) effect = callback;
      }
    },
    "react/jsx-runtime": jsxRuntime,
    "next/navigation": { useRouter: () => router },
    "@/components/dashboard-state": { DashboardState: LoadingState },
    "@/lib/supabase": { getSupabaseBrowserClient: () => client }
  }, {
    setTimeout(callback: () => void) {
      const id = ++nextTimer;
      timers.set(id, callback);
      return id;
    },
    clearTimeout(id: number) { timers.delete(id); }
  }).AdminSessionBoundary;

  function render() {
    stateCursor = 0;
    const result = component({ userId, children: privateContent });
    if (!effectInitialized && effect) {
      effectInitialized = true;
      cleanup = effect() || undefined;
    }
    return result;
  }

  render();
  return {
    render,
    emit(event: string, session: Session) {
      assert.ok(listener);
      inAuthCallback = true;
      try { listener(event, session); } finally { inAuthCallback = false; }
    },
    flushTimers() {
      const pending = [...timers.values()];
      timers.clear();
      pending.forEach(callback => callback());
    },
    unmount() { cleanup?.(); },
    get refreshes() { return refreshes; },
    get pendingTimers() { return timers.size; },
    get unsubscribed() { return unsubscribed; }
  };
}

function assertHidden(view: unknown) {
  assert.notEqual(view, privateContent);
  assert.equal((view as Element).type, LoadingState);
  assert.equal((view as Element).props.status, "loading");
}

test("admin session keeps content through initial validation and same-user token refresh", () => {
  const boundary = mountBoundary();
  for (const event of ["INITIAL_SESSION", "SIGNED_IN", "TOKEN_REFRESHED", "USER_UPDATED"]) {
    boundary.emit(event, { user: { id: "admin-a" } });
    assert.equal(boundary.render(), privateContent);
  }
  assert.equal(boundary.pendingTimers, 0);
  assert.equal(boundary.refreshes, 0);
  boundary.unmount();
});

test("admin sign-out hides private content before the deferred server gate refresh", () => {
  const boundary = mountBoundary();
  boundary.emit("SIGNED_OUT", null);
  assertHidden(boundary.render());
  assert.equal(boundary.refreshes, 0);
  assert.equal(boundary.pendingTimers, 1);
  boundary.flushTimers();
  assert.equal(boundary.refreshes, 1);
  boundary.unmount();
});

test("a different signed-in account cannot inherit the previous admin content", () => {
  const boundary = mountBoundary();
  boundary.emit("SIGNED_IN", { user: { id: "buyer-b" } });
  assertHidden(boundary.render());
  boundary.flushTimers();
  assert.equal(boundary.refreshes, 1);
  boundary.unmount();
});

test("missing initial browser session retires server-authorized content", () => {
  const boundary = mountBoundary();
  boundary.emit("INITIAL_SESSION", null);
  assertHidden(boundary.render());
  boundary.flushTimers();
  assert.equal(boundary.refreshes, 1);
  boundary.unmount();
});

test("repeated auth events schedule one refresh and cannot revive invalidated content", () => {
  const boundary = mountBoundary();
  boundary.emit("SIGNED_OUT", null);
  boundary.emit("SIGNED_IN", { user: { id: "buyer-b" } });
  boundary.emit("TOKEN_REFRESHED", { user: { id: "admin-a" } });
  assertHidden(boundary.render());
  assert.equal(boundary.pendingTimers, 1);
  boundary.flushTimers();
  boundary.emit("SIGNED_OUT", null);
  boundary.flushTimers();
  assert.equal(boundary.refreshes, 1);
  boundary.unmount();
});

test("unmount unsubscribes, cancels refresh, and ignores a late auth callback", () => {
  const boundary = mountBoundary();
  boundary.emit("SIGNED_OUT", null);
  assert.equal(boundary.pendingTimers, 1);
  boundary.unmount();
  assert.equal(boundary.unsubscribed, 1);
  assert.equal(boundary.pendingTimers, 0);
  boundary.emit("SIGNED_IN", { user: { id: "buyer-b" } });
  boundary.flushTimers();
  assert.equal(boundary.refreshes, 0);
});

class Redirect extends Error {
  constructor(readonly path: string) { super(path); }
}

function loadAdminLayout(userId: string | null, isAdmin: boolean) {
  const rpcCalls: string[] = [];
  const { default: layout } = loadSource<{
    default: (props: { children: unknown }) => Promise<Element>;
  }>("src/app/admin/layout.tsx", {
    "react/jsx-runtime": jsxRuntime,
    "next/navigation": { redirect(path: string): never { throw new Redirect(path); } },
    "@/components/admin/admin-nav": { AdminNav },
    "@/components/admin/admin-session-boundary": { AdminSessionBoundary: Boundary },
    "@/lib/supabase-server": {
      getSupabaseServerClient: async () => ({
        auth: { getUser: async () => ({ data: { user: userId ? { id: userId } : null } }) },
        rpc: async (name: string) => {
          rpcCalls.push(name);
          return { data: name === "is_current_user_admin" ? isAdmin : "analyst" };
        }
      })
    }
  });
  return { layout, rpcCalls };
}

test("admin layout still redirects anonymous visitors before role or content rendering", async () => {
  const { layout, rpcCalls } = loadAdminLayout(null, false);
  await assert.rejects(layout({ children: privateContent }), (error: unknown) =>
    error instanceof Redirect && error.path === "/auth/sign-in?next=%2Fadmin"
  );
  assert.deepEqual(rpcCalls, []);
});

test("admin layout rejects a signed-in non-admin before loading the admin role", async () => {
  const { layout, rpcCalls } = loadAdminLayout("buyer-b", false);
  await assert.rejects(layout({ children: privateContent }), (error: unknown) =>
    error instanceof Redirect && error.path === "/"
  );
  assert.deepEqual(rpcCalls, ["is_current_user_admin"]);
});

test("admin layout wraps gated navigation and children in an identity-keyed boundary", async () => {
  for (const userId of ["admin-a", "admin-b"]) {
    const { layout, rpcCalls } = loadAdminLayout(userId, true);
    const result = await layout({ children: privateContent });
    assert.deepEqual(rpcCalls, ["is_current_user_admin", "current_admin_role"]);
    assert.equal(result.type, Boundary);
    assert.equal(result.key, userId);
    assert.equal(result.props.userId, userId);
    const container = result.props.children as Element;
    const [navigation, body] = container.props.children as Element[];
    assert.equal(navigation.type, AdminNav);
    assert.equal(navigation.props.role, "analyst");
    assert.equal(body.props.children, privateContent);
  }
});
