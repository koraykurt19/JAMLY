"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import {
  getSupabaseBrowserClient,
  isSupabaseConfigured,
  isSupabaseRecoverableError
} from "@/lib/supabase";
import { ensureCurrentProfile } from "@/lib/supabase-data";
import type { AccountAccessProfile } from "@/lib/account-access";

type AccountState =
  | { status: "demo"; profile: null }
  | { status: "loading"; profile: null }
  | { status: "signed-out"; profile: null }
  | { status: "signed-in"; profile: AccountAccessProfile }
  | { status: "error"; profile: null; message: string };

export function useCurrentAccount() {
  const activeRef = useRef(false);
  const generationRef = useRef(0);
  const refreshInFlightRef = useRef<number | null>(null);
  const authUserIdRef = useRef<string | null | undefined>(undefined);
  const refreshTimerRef = useRef<number | undefined>(undefined);
  const signingOutRef = useRef<{ userId: string | null | undefined } | null>(null);
  const [state, setState] = useState<AccountState>(() =>
    isSupabaseConfigured()
      ? { status: "loading", profile: null }
      : { status: "demo", profile: null }
  );

  const signOutSession = useCallback(async (scope?: "local") => {
    const client = getSupabaseBrowserClient();
    if (!client) return;
    const pendingSignOut = { userId: authUserIdRef.current };
    signingOutRef.current = pendingSignOut;
    generationRef.current += 1;
    refreshInFlightRef.current = null;
    window.clearTimeout(refreshTimerRef.current);
    refreshTimerRef.current = undefined;
    authUserIdRef.current = null;
    if (activeRef.current) setState({ status: "signed-out", profile: null });
    try {
      await client.auth.signOut(scope ? { scope } : undefined);
    } finally {
      if (signingOutRef.current === pendingSignOut) signingOutRef.current = null;
    }
  }, []);

  const refresh = useCallback(async () => {
    if (!activeRef.current || signingOutRef.current) return;
    const generation = generationRef.current;
    if (refreshInFlightRef.current === generation) return;
    const isCurrent = () => activeRef.current && generationRef.current === generation;
    const client = getSupabaseBrowserClient();
    if (!client) {
      setState({ status: "demo", profile: null });
      return;
    }

    refreshInFlightRef.current = generation;
    try {
      const { user } = await ensureCurrentProfile(client);
      if (!isCurrent()) return;
      if (!user) {
        authUserIdRef.current = null;
        setState({ status: "signed-out", profile: null });
        return;
      }

      const { data: sessionData } = await client.auth.getSession();
      if (!isCurrent()) return;
      const session = sessionData.session;
      const token = session?.access_token;
      if (!session || !token) {
        authUserIdRef.current = null;
        setState({ status: "signed-out", profile: null });
        return;
      }
      if (session.user.id !== user.id) throw new Error("Account session changed. Please retry.");
      authUserIdRef.current = user.id;

      const response = await fetch("/api/account/status", {
        headers: { Authorization: `Bearer ${token}` },
        cache: "no-store"
      });
      if (!isCurrent()) return;
      if (response.status === 401) {
        await signOutSession("local").catch(() => undefined);
        return;
      }
      if (!response.ok) throw new Error("Account status could not be loaded.");

      const body = (await response.json()) as { account?: AccountAccessProfile };
      if (!isCurrent()) return;
      if (!body.account) throw new Error("Account status could not be loaded.");
      if (body.account.id !== user.id) throw new Error("Account session changed. Please retry.");

      setState({
        status: "signed-in",
        profile: body.account
      });
    } catch (error) {
      if (!isCurrent()) return;
      if (isInvalidSession(error)) {
        await signOutSession("local").catch(() => undefined);
        return;
      }

      setState({
        status: "error",
        profile: null,
        message: isSupabaseRecoverableError(error)
          ? "Account connection is temporarily unavailable."
          : error instanceof Error
            ? error.message
            : "Account could not be loaded."
      });
    } finally {
      if (refreshInFlightRef.current === generation) refreshInFlightRef.current = null;
    }
  }, [signOutSession]);

  useEffect(() => {
    activeRef.current = true;
    const client = getSupabaseBrowserClient();
    if (!client) {
      return () => {
        activeRef.current = false;
      };
    }

    const { data } = client.auth.onAuthStateChange((event, session) => {
      if (!activeRef.current) return;
      window.clearTimeout(refreshTimerRef.current);
      refreshTimerRef.current = undefined;
      const nextUserId = event === "SIGNED_OUT" ? null : (session?.user.id ?? null);
      const signingOut = signingOutRef.current;
      // Token events from the departing identity must not undo sign-out intent.
      if (nextUserId && signingOut && (!signingOut.userId || signingOut.userId === nextUserId)) {
        return;
      }
      signingOutRef.current = null;
      const identityChanged = authUserIdRef.current !== nextUserId;
      authUserIdRef.current = nextUserId;

      // Even a same-user token refresh makes a previous token's response stale.
      generationRef.current += 1;
      refreshInFlightRef.current = null;
      if (!nextUserId) {
        setState({ status: "signed-out", profile: null });
        return;
      }
      if (identityChanged) setState({ status: "loading", profile: null });

      // Supabase auth calls must run outside its synchronous auth callback.
      refreshTimerRef.current = window.setTimeout(() => {
        refreshTimerRef.current = undefined;
        if (activeRef.current) void refresh();
      }, 0);
    });
    void refresh();

    return () => {
      activeRef.current = false;
      generationRef.current += 1;
      refreshInFlightRef.current = null;
      window.clearTimeout(refreshTimerRef.current);
      refreshTimerRef.current = undefined;
      data.subscription.unsubscribe();
    };
  }, [refresh]);

  const signOut = useCallback(() => signOutSession(), [signOutSession]);

  return { state, refresh, signOut };
}

function isInvalidSession(error: unknown) {
  const message = error instanceof Error ? error.message : String(error ?? "");
  const normalized = message.toLowerCase();
  return (
    normalized.includes("auth session missing") ||
    normalized.includes("jwt") ||
    normalized.includes("refresh token") ||
    normalized.includes("invalid claim")
  );
}
