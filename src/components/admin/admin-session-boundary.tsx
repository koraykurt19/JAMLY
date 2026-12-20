"use client";

import { useEffect, useState, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import { DashboardState } from "@/components/dashboard-state";
import { getSupabaseBrowserClient } from "@/lib/supabase";

/** Retire server-authorized content when the browser's account changes. */
export function AdminSessionBoundary({
  userId,
  children
}: {
  userId: string;
  children: ReactNode;
}) {
  const router = useRouter();
  const [validSession, setValidSession] = useState(true);

  useEffect(() => {
    const client = getSupabaseBrowserClient();
    if (!client) return;

    let active = true;
    let invalidated = false;
    let refreshTimer: number | undefined;
    const { data } = client.auth.onAuthStateChange((_event, session) => {
      if (!active || invalidated || session?.user.id === userId) return;

      invalidated = true;
      setValidSession(false);
      // Leave the auth callback before requesting a fresh server-side gate.
      refreshTimer = window.setTimeout(() => {
        if (active) router.refresh();
      }, 0);
    });

    return () => {
      active = false;
      window.clearTimeout(refreshTimer);
      data.subscription.unsubscribe();
    };
  }, [router, userId]);

  return validSession ? children : <DashboardState status="loading" />;
}
