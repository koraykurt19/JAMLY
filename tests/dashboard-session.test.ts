import assert from "node:assert/strict";
import { afterEach, beforeEach, mock, test } from "node:test";
import type { AuthChangeEvent, Session } from "@supabase/supabase-js";
import React, { type EffectCallback, type SetStateAction } from "react";
import * as supabase from "../src/lib/supabase";
import * as data from "../src/lib/supabase-data";
import { useDashboardData } from "../src/lib/use-dashboard-data";
import type { Role } from "../src/lib/types";

// Run the real hook's effects and state setters with network/auth boundaries
// replaced. No browser, credentials, database, mail or SQL is involved.
type DashboardState = ReturnType<typeof useDashboardData>["state"];
type CurrentProfile = Awaited<ReturnType<typeof data.ensureCurrentProfile>>;
type OrderSummary = Awaited<ReturnType<typeof data.fetchOrderSummaries>>[number];
type Listener = (event: AuthChangeEvent, session: Session | null) => void;

let userId: string | null;
let profileGate: Promise<CurrentProfile> | undefined;
let orderLoad: (owner: string, role: Role) => Promise<OrderSummary[]>;
const listeners = new Set<Listener>();
const cleanups: Array<() => void> = [];
const originalWindow = Object.getOwnPropertyDescriptor(globalThis, "window");

function profile(owner: string | null): CurrentProfile {
  return {
    user: owner ? { id: owner } : null,
    profile: owner ? { id: owner } : null
  } as CurrentProfile;
}

function orders(owner: string, role: Role): OrderSummary[] {
  return [{ id: `${owner}-${role}-order` }] as OrderSummary[];
}

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (error: Error) => void;
  const promise = new Promise<T>((accept, deny) => {
    resolve = accept;
    reject = deny;
  });
  return { promise, resolve, reject };
}

async function settle() {
  await new Promise((resolve) => setTimeout(resolve, 0));
  await new Promise((resolve) => setImmediate(resolve));
}

function auth(event: AuthChangeEvent, nextUserId: string | null) {
  userId = nextUserId;
  const session = nextUserId ? ({ user: { id: nextUserId } } as Session) : null;
  for (const listener of listeners) listener(event, session);
}

function MountDashboard(role: Role) {
  const slots: unknown[] = [];
  let index = 0;
  const effects: EffectCallback[] = [];

  mock.method(React, "useState", function state<S>(initial: S | (() => S)) {
    const slot = index++;
    slots[slot] = typeof initial === "function" ? (initial as () => S)() : initial;
    return [
      slots[slot],
      (next: SetStateAction<S>) => {
        slots[slot] =
          typeof next === "function" ? (next as (previous: S) => S)(slots[slot] as S) : next;
      }
    ] as [S, (next: SetStateAction<S>) => void];
  });
  mock.method(React, "useCallback", ((callback: unknown) => callback) as typeof React.useCallback);
  mock.method(React, "useEffect", (effect: EffectCallback) => effects.push(effect));

  useDashboardData(role);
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
    state: () => slots[1] as DashboardState,
    unmount
  };
}

function readyOrders(dashboard: ReturnType<typeof MountDashboard>) {
  const state = dashboard.state();
  assert.equal(state.status, "ready");
  if (state.status !== "ready") throw new Error("Dashboard did not finish loading.");
  return state.orders.map((order) => order.id);
}

beforeEach(() => {
  userId = "account-a";
  profileGate = undefined;
  orderLoad = async (owner, role) => orders(owner, role);
  Object.defineProperty(globalThis, "window", {
    configurable: true,
    value: { setTimeout, clearTimeout }
  });
  const client = {
    auth: {
      onAuthStateChange(listener: Listener) {
        listeners.add(listener);
        return { data: { subscription: { unsubscribe: () => listeners.delete(listener) } } };
      }
    }
  } as unknown as NonNullable<ReturnType<typeof supabase.getSupabaseBrowserClient>>;
  mock.method(supabase, "isSupabaseConfigured", () => true);
  mock.method(supabase, "getSupabaseBrowserClient", () => client);
  mock.method(data, "ensureCurrentProfile", async () => profileGate ?? profile(userId));
  mock.method(data, "fetchMarketplaceListings", async () => []);
  mock.method(data, "fetchCreatorListings", async () => []);
  mock.method(
    data,
    "fetchOrderSummaries",
    async (_client: Parameters<typeof data.fetchOrderSummaries>[0], owner: string, role: Role) =>
      orderLoad(owner, role)
  );
  mock.method(
    data,
    "mapProfileToCreator",
    (record: Parameters<typeof data.mapProfileToCreator>[0]) =>
      ({ id: record.id }) as ReturnType<typeof data.mapProfileToCreator>
  );
});

afterEach(() => {
  auth("SIGNED_OUT", null);
  for (const cleanup of cleanups.splice(0)) cleanup();
  listeners.clear();
  mock.restoreAll();
  if (originalWindow) Object.defineProperty(globalThis, "window", originalWindow);
  else Reflect.deleteProperty(globalThis, "window");
});

test("a cached buyer workspace is never shown before the next account is authenticated", async () => {
  const first = MountDashboard("buyer");
  await settle();
  assert.deepEqual(readyOrders(first), ["account-a-buyer-order"]);
  first.unmount();

  userId = "account-b";
  const pendingProfile = deferred<CurrentProfile>();
  profileGate = pendingProfile.promise;
  const second = MountDashboard("buyer");
  await settle();
  assert.deepEqual(second.state(), { status: "loading" });
  pendingProfile.resolve(profile("account-b"));
  await settle();
  assert.deepEqual(readyOrders(second), ["account-b-buyer-order"]);
});

test("sign-out immediately clears an already rendered private workspace", async () => {
  const dashboard = MountDashboard("buyer");
  await settle();
  assert.deepEqual(readyOrders(dashboard), ["account-a-buyer-order"]);
  auth("SIGNED_OUT", null);
  assert.deepEqual(dashboard.state(), { status: "signed-out" });
});

test("an order response arriving after sign-out cannot revive private dashboard data", async () => {
  const pendingOrders = deferred<OrderSummary[]>();
  orderLoad = () => pendingOrders.promise;
  const dashboard = MountDashboard("buyer");
  await settle();
  auth("SIGNED_OUT", null);
  pendingOrders.resolve(orders("account-a", "buyer"));
  await settle();
  assert.deepEqual(dashboard.state(), { status: "signed-out" });
});

test("switching accounts rejects the old account's late response", async () => {
  const pendingOrders = deferred<OrderSummary[]>();
  orderLoad = async (owner, role) =>
    owner === "account-a" ? pendingOrders.promise : orders(owner, role);
  const dashboard = MountDashboard("creator");
  await settle();
  auth("SIGNED_IN", "account-b");
  assert.deepEqual(dashboard.state(), { status: "loading" });
  await settle();
  assert.deepEqual(readyOrders(dashboard), ["account-b-creator-order"]);
  pendingOrders.resolve(orders("account-a", "creator"));
  await settle();
  assert.deepEqual(readyOrders(dashboard), ["account-b-creator-order"]);
});

test("a delayed profile lookup cannot start the old account's order queries", async () => {
  const pendingProfile = deferred<CurrentProfile>();
  profileGate = pendingProfile.promise;
  const requestedOwners: string[] = [];
  orderLoad = async (owner, role) => {
    requestedOwners.push(owner);
    return orders(owner, role);
  };
  const dashboard = MountDashboard("buyer");
  await settle();
  profileGate = undefined;
  auth("SIGNED_IN", "account-b");
  await settle();
  assert.deepEqual(readyOrders(dashboard), ["account-b-buyer-order"]);
  pendingProfile.resolve(profile("account-a"));
  await settle();
  assert.deepEqual(requestedOwners, ["account-b"]);
  assert.deepEqual(readyOrders(dashboard), ["account-b-buyer-order"]);
});

test("buyer and creator caches stay isolated for the same signed-in account", async () => {
  const buyer = MountDashboard("buyer");
  await settle();
  assert.deepEqual(readyOrders(buyer), ["account-a-buyer-order"]);
  buyer.unmount();
  const creator = MountDashboard("creator");
  await settle();
  assert.deepEqual(readyOrders(creator), ["account-a-creator-order"]);
  const creatorState = creator.state();
  assert.equal(creatorState.status === "ready" ? creatorState.profile?.id : null, "account-a");
  creator.unmount();

  const pendingOrders = deferred<OrderSummary[]>();
  orderLoad = () => pendingOrders.promise;
  const buyerAgain = MountDashboard("buyer");
  await settle();
  assert.deepEqual(readyOrders(buyerAgain), ["account-a-buyer-order"]);
  pendingOrders.resolve(orders("account-a", "buyer"));
  await settle();
});

test("a failed old request cannot replace signed-out state with demo data", async () => {
  const pendingOrders = deferred<OrderSummary[]>();
  orderLoad = () => pendingOrders.promise;
  const dashboard = MountDashboard("buyer");
  await settle();
  auth("SIGNED_OUT", null);
  pendingOrders.reject(new Error("Failed to fetch"));
  await settle();
  assert.deepEqual(dashboard.state(), { status: "signed-out" });
});

test("same-account token refresh does not clear a working dashboard", async () => {
  const dashboard = MountDashboard("buyer");
  await settle();
  const before = dashboard.state();
  auth("TOKEN_REFRESHED", "account-a");
  assert.equal(dashboard.state(), before);
  await settle();
  assert.equal(dashboard.state(), before);
});
