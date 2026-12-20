"use client";

import { AlertCircle, Loader2 } from "lucide-react";
import { use, useEffect, useRef, useState, type ReactNode } from "react";
import { ListingDetailView } from "@/components/listing-detail-view";
import { useI18n } from "@/components/language-provider";
import { creators, getCreatorByHandle, getCreatorListings, getListingById } from "@/lib/data";
import { getSupabaseBrowserClient, isSupabaseConfigured } from "@/lib/supabase";
import { fetchCreator, fetchCreatorListings, fetchListing } from "@/lib/supabase-data";
import type { Creator, Listing } from "@/lib/types";

type ListingState = { id: string } & (
  | { status: "loading" }
  | { status: "not-found" }
  | { status: "error"; message: string }
  | {
      status: "ready";
      listing: Listing;
      creator: Creator | null;
      related: Listing[];
      isDemo: boolean;
    }
);

export default function ListingDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  const { t } = useI18n();
  const [reloadKey, setReloadKey] = useState(0);
  const [state, setState] = useState<ListingState>(() => getInitialState(id));
  const loadGeneration = useRef(0);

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
      // INITIAL_SESSION establishes the identity used by the initial request.
      // Supabase also emits SIGNED_IN on tab focus for an unchanged session.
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
    async function load() {
      try {
        const listing = await fetchListing(client, id);
        if (!isCurrent()) return;
        if (!listing) {
          setState({ id, status: "not-found" });
          return;
        }
        const [creator, related] = await Promise.all([
          fetchCreator(client, listing.creatorId),
          fetchCreatorListings(client, listing.creatorId)
        ]);
        if (isCurrent())
          setState({ id, status: "ready", listing, creator, related, isDemo: false });
      } catch (error) {
        if (isCurrent()) {
          setState({
            id,
            status: "error",
            message: error instanceof Error ? error.message : t("unknownError")
          });
        }
      }
    }
    void load();
    return () => {
      active = false;
    };
  }, [id, reloadKey, t]);

  if (state.id !== id || state.status === "loading") {
    return <PageNotice icon={<Loader2 className="animate-spin" />} title={t("dashboardLoading")} />;
  }
  if (state.status === "not-found") {
    return (
      <PageNotice
        icon={<AlertCircle />}
        title={t("notFoundTitle")}
        description={t("notFoundCopy")}
      />
    );
  }
  if (state.status === "error") {
    return (
      <PageNotice
        icon={<AlertCircle />}
        title={t("dashboardErrorTitle")}
        description={state.message}
        onRetry={() => setReloadKey((value) => value + 1)}
        retryLabel={t("dashboardRetry")}
      />
    );
  }

  return (
    <ListingDetailView
      listing={state.listing}
      creator={state.creator}
      relatedListings={state.related}
      isDemo={state.isDemo}
      onRefresh={() => setReloadKey((value) => value + 1)}
    />
  );
}

function getInitialState(id: string): ListingState {
  // A live UUID must never be shadowed by a bundled example with the same ID.
  if (isUuid(id) && isSupabaseConfigured()) return { id, status: "loading" };
  const listing = getListingById(id);
  if (!listing) return { id, status: "not-found" };
  const creator =
    getCreatorByHandle(listing.creatorHandle) ??
    creators.find((item) => item.id === listing.creatorId) ??
    null;
  return {
    id,
    status: "ready",
    listing,
    creator,
    related: getCreatorListings(listing.creatorId),
    isDemo: true
  };
}

function PageNotice({
  icon,
  title,
  description,
  onRetry,
  retryLabel
}: {
  icon: ReactNode;
  title: string;
  description?: string;
  onRetry?: () => void;
  retryLabel?: string;
}) {
  return (
    <section
      className="mx-auto flex min-h-[68vh] max-w-2xl items-center justify-center px-4 text-center"
      aria-live="polite"
    >
      <div>
        <span className="mx-auto flex h-12 w-12 items-center justify-center rounded-full bg-jam-blue/15 text-jam-blue">
          {icon}
        </span>
        <h1 className="mt-5 text-2xl font-semibold text-white">{title}</h1>
        {description ? (
          <p className="mt-3 text-sm leading-6 text-content-secondary">{description}</p>
        ) : null}
        {onRetry ? (
          <button
            type="button"
            onClick={onRetry}
            className="focus-ring mt-5 min-h-11 rounded-md border border-white/15 px-5 text-sm font-semibold text-white hover:bg-white/5"
          >
            {retryLabel}
          </button>
        ) : null}
      </div>
    </section>
  );
}

function isUuid(value: string) {
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value);
}
