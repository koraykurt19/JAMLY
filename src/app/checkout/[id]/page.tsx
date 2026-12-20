"use client";

import { AlertCircle, Loader2 } from "lucide-react";
import { Suspense, use, useEffect, useRef, useState } from "react";
import { LicenseCheckout } from "@/components/license-checkout";
import { useI18n } from "@/components/language-provider";
import { getListingById } from "@/lib/data";
import {
  getSupabaseBrowserClient,
  isSupabaseConfigured,
  isSupabaseRecoverableError
} from "@/lib/supabase";
import { fetchListing } from "@/lib/supabase-data";
import type { Listing } from "@/lib/types";
import { isBeatLicenseListing } from "@/lib/beat-licenses";
import { getListingCommerce } from "@/lib/listing-commerce";
import { ProductCheckout } from "@/components/product-checkout";

type CheckoutPageProps = { params: Promise<{ id: string }> };
type CheckoutState = { id: string } & (
  | { status: "loading" }
  | { status: "not-found" }
  | { status: "error"; message: string }
  | { status: "ready"; listing: Listing }
);

export default function CheckoutPage({ params }: CheckoutPageProps) {
  const { id } = use(params);
  const { t } = useI18n();
  const [storedState, setState] = useState<CheckoutState>(() => getInitialState(id));
  const [reloadKey, setReloadKey] = useState(0);
  const loadGeneration = useRef(0);
  const state = storedState.id === id ? storedState : getInitialState(id);

  useEffect(() => {
    if (!isUuid(id) || !isSupabaseConfigured()) return;
    const client = getSupabaseBrowserClient();
    if (!client) return;

    let active = true;
    let identity: string | null | undefined;
    let authReload: number | undefined;
    const { data: authListener } = client.auth.onAuthStateChange((event, session) => {
      if (!active || !["INITIAL_SESSION", "SIGNED_IN", "SIGNED_OUT"].includes(event)) return;
      const nextIdentity = event === "SIGNED_OUT" ? null : (session?.user.id ?? null);
      const previousIdentity = identity;
      identity = nextIdentity;
      if (
        previousIdentity === nextIdentity ||
        (previousIdentity === undefined && event === "INITIAL_SESSION")
      )
        return;
      loadGeneration.current += 1;
      setState({ id, status: "loading" });
      window.clearTimeout(authReload);
      authReload = window.setTimeout(() => {
        if (active) setReloadKey((value) => value + 1);
      }, 0);
    });
    return () => {
      active = false;
      window.clearTimeout(authReload);
      authListener.subscription.unsubscribe();
    };
  }, [id]);

  useEffect(() => {
    const initial = getInitialState(id);
    setState(initial);
    if (initial.status !== "loading") return;
    const client = getSupabaseBrowserClient();
    if (!client) return;

    let active = true;
    const generation = ++loadGeneration.current;
    const isCurrent = () => active && loadGeneration.current === generation;
    fetchListing(client, id)
      .then((listing) => {
        if (!isCurrent()) return;
        setState(listing ? { id, status: "ready", listing } : { id, status: "not-found" });
      })
      .catch((error: unknown) => {
        if (!isCurrent()) return;
        setState({
          id,
          status: "error",
          message: isSupabaseRecoverableError(error)
            ? t("supabaseInvalidConfig")
            : error instanceof Error
              ? error.message
              : t("unknownError")
        });
      });

    return () => {
      active = false;
    };
  }, [id, reloadKey, t]);

  if (
    state.status === "ready" &&
    getListingCommerce(state.listing).kind === "product" &&
    getListingCommerce(state.listing).category !== "beats"
  ) {
    return (
      <Suspense fallback={<p className="p-8">{t("dashboardLoading")}</p>}>
        <ProductCheckout key={state.listing.id} listing={state.listing} />
      </Suspense>
    );
  }
  if (state.status === "ready" && isBeatLicenseListing(state.listing)) {
    return <LicenseCheckout listing={state.listing} />;
  }

  return (
    <section className="mx-auto flex min-h-[68vh] max-w-2xl items-center justify-center px-4 text-center">
      <div>
        <span className="mx-auto flex h-12 w-12 items-center justify-center rounded-full bg-jam-blue/15 text-jam-blue">
          {state.status === "loading" ? <Loader2 className="animate-spin" /> : <AlertCircle />}
        </span>
        <h1 className="mt-5 text-2xl font-semibold text-white">
          {state.status === "loading"
            ? t("dashboardLoading")
            : state.status === "error"
              ? t("dashboardErrorTitle")
              : t("checkoutUnavailable")}
        </h1>
        {state.status === "error" ? (
          <p className="mt-3 text-sm leading-6 text-white/52">{state.message}</p>
        ) : null}
      </div>
    </section>
  );
}

function getInitialState(id: string): CheckoutState {
  if (isUuid(id) && isSupabaseConfigured()) return { id, status: "loading" };
  const listing = getListingById(id);
  return listing ? { id, status: "ready", listing } : { id, status: "not-found" };
}

function isUuid(value: string) {
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value);
}
