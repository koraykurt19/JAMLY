"use client";

import { useCallback, useEffect, useState } from "react";
import { creators, getCreatorListings, listings, orderRequests } from "@/lib/data";
import {
  getSupabaseBrowserClient,
  isSupabaseConfigured,
  isSupabaseRecoverableError
} from "@/lib/supabase";
import {
  fetchCreatorListings,
  fetchMarketplaceListings,
  fetchOrderSummaries,
  ensureCurrentProfile,
  mapProfileToCreator,
  type OrderSummary
} from "@/lib/supabase-data";
import type { Creator, Listing, Role } from "@/lib/types";

type ReadyDashboard = {
  status: "ready";
  listings: Listing[];
  orders: OrderSummary[];
  isDemo: boolean;
  profile: Creator | null;
};

type DashboardState =
  | ReadyDashboard
  | { status: "loading" }
  | { status: "signed-out" }
  | { status: "error"; message: string };

const DASHBOARD_CACHE_TTL_MS = 45_000;
const dashboardCache = new Map<string, { expiresAt: number; state: ReadyDashboard }>();

export function useDashboardData(role: Role) {
  const [reloadKey, setReloadKey] = useState(0);
  const [state, setState] = useState<DashboardState>(() => getInitialState(role));

  useEffect(() => {
    const client = getSupabaseBrowserClient();
    if (!client) {
      setState(getDemoState(role));
      return;
    }

    let active = true;
    let requestGeneration = 0;
    let sessionUserId: string | null | undefined;
    let pendingAuthLoad: number | undefined;
    setState({ status: "loading" });

    async function load(expectedUserId?: string) {
      const generation = ++requestGeneration;
      const isCurrent = () => active && generation === requestGeneration;
      try {
        const { user, profile } = await ensureCurrentProfile(client);
        if (!isCurrent()) return;
        if (!user) {
          dashboardCache.clear();
          sessionUserId = null;
          setState({ status: "signed-out" });
          return;
        }
        if (expectedUserId && user.id !== expectedUserId) {
          throw new Error("Account changed. Please retry.");
        }
        if (!profile) {
          throw new Error("Profile record is missing.");
        }

        sessionUserId = user.id;
        // Never show a cached workspace until its owner has been authenticated.
        const cachedState = getCachedDashboardState(user.id, role);
        if (cachedState) setState(cachedState);

        const [dashboardListings, orders] = await Promise.all([
          role === "creator"
            ? fetchCreatorListings(client, user.id)
            : fetchMarketplaceListings(client),
          fetchOrderSummaries(client, user.id, role)
        ]);

        if (isCurrent()) {
          const readyState: ReadyDashboard = {
            status: "ready",
            listings: dashboardListings,
            orders,
            isDemo: false,
            profile: role === "creator" ? mapProfileToCreator(profile) : null
          };
          setCachedDashboardState(user.id, role, readyState);
          setState(readyState);
        }
      } catch (error) {
        if (isCurrent()) {
          if (isSupabaseRecoverableError(error)) {
            setState(getDemoState(role));
            return;
          }
          setState({
            status: "error",
            message: error instanceof Error ? error.message : "Unknown error"
          });
        }
      }
    }

    const { data } = client.auth.onAuthStateChange((event, session) => {
      if (!active) return;
      const nextUserId = session?.user.id ?? null;
      if (nextUserId === sessionUserId && event !== "SIGNED_OUT") return;

      const identityChanged = sessionUserId !== undefined && nextUserId !== sessionUserId;
      sessionUserId = nextUserId;
      requestGeneration += 1;
      if (event === "SIGNED_OUT" || identityChanged) dashboardCache.clear();
      window.clearTimeout(pendingAuthLoad);
      setState(nextUserId ? { status: "loading" } : { status: "signed-out" });

      if (nextUserId) {
        // Supabase auth callbacks must return before starting more auth work.
        pendingAuthLoad = window.setTimeout(() => {
          if (active) void load(nextUserId);
        }, 0);
      }
    });

    void load();
    return () => {
      active = false;
      requestGeneration += 1;
      window.clearTimeout(pendingAuthLoad);
      data.subscription.unsubscribe();
    };
  }, [reloadKey, role]);

  const retry = useCallback(() => setReloadKey((value) => value + 1), []);
  return { state, retry };
}

function getInitialState(role: Role): DashboardState {
  return isSupabaseConfigured() ? { status: "loading" } : getDemoState(role);
}

function getCachedDashboardState(userId: string, role: Role) {
  const key = `${userId}:${role}`;
  const cached = dashboardCache.get(key);
  if (!cached || cached.expiresAt < Date.now()) {
    dashboardCache.delete(key);
    return null;
  }

  return cached.state;
}

function setCachedDashboardState(userId: string, role: Role, state: ReadyDashboard) {
  dashboardCache.set(`${userId}:${role}`, {
    state,
    expiresAt: Date.now() + DASHBOARD_CACHE_TTL_MS
  });
}

function getDemoState(role: Role): ReadyDashboard {
  const demoCreator = creators[0];
  const demoListings = role === "creator" ? getCreatorListings(demoCreator.id) : listings;
  const demoOrders = orderRequests
    .filter((order) => role === "buyer" || order.creatorName === demoCreator.name)
    .map((order): OrderSummary => ({
      ...order,
      buyerId: "demo-buyer",
      creatorId: demoCreator.id,
      brief: "",
      statusCode:
        order.status === "Delivered"
          ? "delivered"
          : order.status === "In Review"
            ? "in_review"
            : "requested"
    }));

  return {
    status: "ready",
    listings: demoListings,
    orders: demoOrders,
    isDemo: true,
    profile: role === "creator" ? demoCreator : null
  };
}
