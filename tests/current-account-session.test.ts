import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { afterEach, beforeEach, mock, test } from "node:test";
import type { AuthChangeEvent, Session } from "@supabase/supabase-js";
import type { EffectCallback, SetStateAction } from "react";
import * as supabase from "../src/lib/supabase";
import * as data from "../src/lib/supabase-data";
import { useCurrentAccount } from "../src/lib/use-current-account";

// Exercise the real hook's effects, callbacks and state setters with controlled
// React primitives and network/auth boundaries. No credentials or DB are used.
const React = createRequire(__filename)("react") as typeof import("react");
type AccountState = ReturnType<typeof useCurrentAccount>["state"];
type CurrentProfile = Awaited<ReturnType<typeof data.ensureCurrentProfile>>;
type Listener = (event: AuthChangeEvent, session: Session | null) => void;

let userId: string | null;
let tokenVersion: number;
let insideAuthCallback: boolean;
let profileLoad: () => Promise<CurrentProfile>;
let statusLoad: (token: string) => Promise<Response>;
let signOutLoad: () => Promise<void>;
let localSignOuts: number;
const fetchTokens: string[] = [];
const listeners = new Set<Listener>();
const cleanups: Array<() => void> = [];
const originalWindow = Object.getOwnPropertyDescriptor(globalThis, "window");

function profile(owner: string | null): CurrentProfile {
  return {
    user: owner ? { id: owner } : null,
    profile: owner ? { id: owner } : null
  } as CurrentProfile;
}

function response(owner: string, isAdmin = false) {
  return new Response(
    JSON.stringify({
      account: {
        id: owner,
        handle: owner,
        fullName: owner,
        isAdmin,
        adminRole: isAdmin ? "admin" : null,
        accountStatus: "active"
      }
    }),
    { status: 200 }
  );
}

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((accept) => {
    resolve = accept;
  });
  return { promise, resolve };
}

async function settle() {
  await new Promise((resolve) => setTimeout(resolve, 0));
  await new Promise((resolve) => setImmediate(resolve));
}

function auth(event: AuthChangeEvent, nextUserId: string | null) {
  userId = nextUserId;
  tokenVersion += 1;
  const session = nextUserId ? ({ user: { id: nextUserId } } as Session) : null;
  insideAuthCallback = true;
  try {
    for (const listener of listeners) listener(event, session);
  } finally {
    insideAuthCallback = false;
  }
}

function mount() {
  let state: AccountState;
  let updates = 0;
  const effects: EffectCallback[] = [];
  mock.method(React, "useState", function useState<S>(initial: S | (() => S)) {
    state = (typeof initial === "function" ? (initial as () => S)() : initial) as AccountState;
    return [
      state as S,
      (next: SetStateAction<S>) => {
        state = (
          typeof next === "function" ? (next as (previous: S) => S)(state as S) : next
        ) as AccountState;
        updates += 1;
      }
    ] as [S, (next: SetStateAction<S>) => void];
  });
  mock.method(React, "useRef", (<T>(initial: T) => ({ current: initial })) as typeof React.useRef);
  mock.method(React, "useCallback", ((callback: unknown) => callback) as typeof React.useCallback);
  mock.method(React, "useEffect", (effect: EffectCallback) => effects.push(effect));
  // eslint-disable-next-line react-hooks/rules-of-hooks -- Controlled lifecycle dispatcher above.
  const account = useCurrentAccount();
  const stop = effects
    .map((effect) => effect())
    .filter((cleanup): cleanup is () => void => typeof cleanup === "function");
  let mounted = true;
  const unmount = () => {
    if (!mounted) return;
    mounted = false;
    for (const cleanup of stop) cleanup();
  };
  cleanups.push(unmount);
  return {
    state: () => state,
    updates: () => updates,
    refresh: account.refresh,
    signOut: account.signOut,
    unmount
  };
}

function signedIn(account: ReturnType<typeof mount>) {
  const state = account.state();
  assert.equal(state.status, "signed-in");
  if (state.status !== "signed-in") throw new Error("Account did not finish loading.");
  return state.profile;
}

beforeEach(() => {
  userId = "account-a";
  tokenVersion = 1;
  insideAuthCallback = false;
  localSignOuts = 0;
  fetchTokens.length = 0;
  profileLoad = async () => profile(userId);
  statusLoad = async () => response(userId!);
  signOutLoad = async () => undefined;
  Object.defineProperty(globalThis, "window", {
    configurable: true,
    value: { setTimeout, clearTimeout }
  });
  const client = {
    auth: {
      async getSession() {
        assert.equal(insideAuthCallback, false, "Auth work must leave Supabase's callback.");
        return {
          data: {
            session: userId
              ? { user: { id: userId }, access_token: `${userId}:${tokenVersion}` }
              : null
          }
        };
      },
      async signOut() {
        localSignOuts += 1;
        await signOutLoad();
      },
      onAuthStateChange(listener: Listener) {
        listeners.add(listener);
        return { data: { subscription: { unsubscribe: () => listeners.delete(listener) } } };
      }
    }
  } as unknown as NonNullable<ReturnType<typeof supabase.getSupabaseBrowserClient>>;
  mock.method(supabase, "isSupabaseConfigured", () => true);
  mock.method(supabase, "getSupabaseBrowserClient", () => client);
  mock.method(data, "ensureCurrentProfile", async () => {
    assert.equal(insideAuthCallback, false, "Profile work must leave Supabase's callback.");
    return profileLoad();
  });
  mock.method(globalThis, "fetch", async (_input: RequestInfo | URL, init?: RequestInit) => {
    assert.equal(_input, "/api/account/status");
    const token = new Headers(init?.headers).get("Authorization")!.slice("Bearer ".length);
    fetchTokens.push(token);
    return statusLoad(token);
  });
});

afterEach(() => {
  for (const cleanup of cleanups.splice(0)) cleanup();
  listeners.clear();
  mock.restoreAll();
  if (originalWindow) Object.defineProperty(globalThis, "window", originalWindow);
  else Reflect.deleteProperty(globalThis, "window");
});

test("account permissions come from the authenticated status endpoint", async () => {
  statusLoad = async () => response("account-a", true);
  const account = mount();
  await settle();
  assert.equal(signedIn(account).isAdmin, true);
  assert.deepEqual(fetchTokens, ["account-a:1"]);
});

test("sign-out immediately clears an identity and rejects its delayed admin response", async () => {
  const pending = deferred<Response>();
  statusLoad = () => pending.promise;
  const account = mount();
  await settle();
  auth("SIGNED_OUT", null);
  assert.deepEqual(account.state(), { status: "signed-out", profile: null });
  pending.resolve(response("account-a", true));
  await settle();
  assert.deepEqual(account.state(), { status: "signed-out", profile: null });
});

test("switching accounts starts a fresh request while the previous one is still pending", async () => {
  const pending = deferred<Response>();
  statusLoad = async (token) =>
    token.startsWith("account-a:") ? pending.promise : response("account-b");
  const account = mount();
  await settle();
  auth("SIGNED_IN", "account-b");
  assert.deepEqual(account.state(), { status: "loading", profile: null });
  assert.deepEqual(fetchTokens, ["account-a:1"], "Auth calls must be deferred.");
  await settle();
  assert.equal(signedIn(account).id, "account-b");
  pending.resolve(response("account-a", true));
  await settle();
  assert.equal(signedIn(account).id, "account-b");
  assert.equal(signedIn(account).isAdmin, false);
});

test("a stale 401 cannot sign the replacement account out", async () => {
  const pending = deferred<Response>();
  statusLoad = async (token) =>
    token.startsWith("account-a:") ? pending.promise : response("account-b");
  const account = mount();
  await settle();
  auth("SIGNED_IN", "account-b");
  await settle();
  pending.resolve(new Response(null, { status: 401 }));
  await settle();
  assert.equal(signedIn(account).id, "account-b");
  assert.equal(localSignOuts, 0);
});

test("a delayed status body cannot restore the previous account's admin menu", async () => {
  const pendingBody = deferred<unknown>();
  statusLoad = async (token) =>
    token.startsWith("account-a:")
      ? ({ status: 200, ok: true, json: () => pendingBody.promise } as Response)
      : response("account-b");
  const account = mount();
  await settle();
  auth("SIGNED_IN", "account-b");
  await settle();
  assert.equal(signedIn(account).id, "account-b");
  pendingBody.resolve(await response("account-a", true).json());
  await settle();
  assert.equal(signedIn(account).id, "account-b");
  assert.equal(signedIn(account).isAdmin, false);
});

test("a stale profile lookup cannot replace the next account's navigation", async () => {
  const pending = deferred<CurrentProfile>();
  profileLoad = async () => (userId === "account-a" ? pending.promise : profile(userId));
  const account = mount();
  await settle();
  auth("SIGNED_IN", "account-b");
  await settle();
  assert.equal(signedIn(account).id, "account-b");
  pending.resolve(profile("account-a"));
  await settle();
  assert.equal(signedIn(account).id, "account-b");
  assert.deepEqual(fetchTokens, ["account-b:2"]);
});

test("same-user token refresh keeps navigation visible and discards the old token's 401", async () => {
  statusLoad = async () => response("account-a", true);
  const account = mount();
  await settle();
  const pending = deferred<Response>();
  statusLoad = async (token) => (token.endsWith(":1") ? pending.promise : response("account-a"));
  const oldRefresh = account.refresh();
  await settle();
  auth("TOKEN_REFRESHED", "account-a");
  assert.equal(signedIn(account).id, "account-a");
  assert.equal(signedIn(account).isAdmin, true);
  await settle();
  assert.equal(signedIn(account).isAdmin, false);
  pending.resolve(new Response(null, { status: 401 }));
  await oldRefresh;
  assert.equal(signedIn(account).id, "account-a");
  assert.equal(localSignOuts, 0);
  assert.equal(fetchTokens.at(-1), "account-a:2");
});

test("explicit sign-out clears pending identity before its network call finishes", async () => {
  const pendingStatus = deferred<Response>();
  const pendingSignOut = deferred<void>();
  statusLoad = () => pendingStatus.promise;
  signOutLoad = () => pendingSignOut.promise;
  const account = mount();
  await settle();
  const signingOut = account.signOut();
  assert.deepEqual(account.state(), { status: "signed-out", profile: null });
  pendingStatus.resolve(response("account-a", true));
  await settle();
  assert.deepEqual(account.state(), { status: "signed-out", profile: null });
  pendingSignOut.resolve();
  await signingOut;
});

test("queued and newly emitted token refreshes cannot revive navigation during sign-out", async () => {
  const account = mount();
  await settle();
  const pendingSignOut = deferred<void>();
  signOutLoad = () => pendingSignOut.promise;
  auth("TOKEN_REFRESHED", "account-a");
  const signingOut = account.signOut();
  assert.deepEqual(account.state(), { status: "signed-out", profile: null });
  await settle();
  assert.deepEqual(fetchTokens, ["account-a:1"]);

  auth("TOKEN_REFRESHED", "account-a");
  await account.refresh();
  await settle();
  assert.deepEqual(account.state(), { status: "signed-out", profile: null });
  assert.deepEqual(fetchTokens, ["account-a:1"]);
  pendingSignOut.resolve();
  await signingOut;
  assert.deepEqual(account.state(), { status: "signed-out", profile: null });
});

test("a completed old sign-out cannot clear a different identity that has signed in", async () => {
  const account = mount();
  await settle();
  const pendingSignOut = deferred<void>();
  signOutLoad = () => pendingSignOut.promise;
  const signingOut = account.signOut();
  auth("SIGNED_IN", "account-b");
  await settle();
  assert.equal(signedIn(account).id, "account-b");
  pendingSignOut.resolve();
  await signingOut;
  assert.equal(signedIn(account).id, "account-b");
});

test("unmount cancels deferred refresh work and rejects late responses", async () => {
  const pending = deferred<Response>();
  statusLoad = () => pending.promise;
  const account = mount();
  await settle();
  auth("SIGNED_IN", "account-b");
  account.unmount();
  const updates = account.updates();
  pending.resolve(response("account-a", true));
  await settle();
  assert.equal(account.updates(), updates);
  assert.deepEqual(fetchTokens, ["account-a:1"]);
  assert.equal(listeners.size, 0);
});

test("a status body for a different identity never grants its menu permissions", async () => {
  statusLoad = async () => response("account-b", true);
  const account = mount();
  await settle();
  assert.equal(account.state().status, "error");
  assert.equal(account.state().profile, null);
});
