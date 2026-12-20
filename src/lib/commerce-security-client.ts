import type { JamlySupabaseClient } from "@/lib/supabase";

async function commerceRead(client: JamlySupabaseClient, path: string) {
  const {
    data: { session }
  } = await client.auth.getSession();
  if (!session) throw new Error("Sign in to access private delivery files.");
  const response = await fetch(path, {
    headers: { Authorization: `Bearer ${session.access_token}` },
    cache: "no-store"
  });
  const body = (await response.json()) as {
    privateDeliverables?: boolean;
    url?: string;
    error?: string;
  };
  if (!response.ok)
    throw new Error(
      body.error === "private_storage_unverified"
        ? "Private delivery storage could not be verified. No paid file was uploaded or exposed. Please contact support."
        : body.error === "delivery_snapshot_unavailable"
          ? "This order does not have a delivery snapshot. Please contact the creator."
          : body.error || "Private delivery access failed."
    );
  return body;
}

export async function assertPrivateDeliverables(client: JamlySupabaseClient) {
  const body = await commerceRead(client, "/api/commerce/storage-policy");
  if (body.privateDeliverables !== true)
    throw new Error("Private delivery storage is unavailable.");
}

export async function purchasedDeliveryUrl(client: JamlySupabaseClient, orderId: string) {
  const body = await commerceRead(
    client,
    `/api/commerce/orders/${encodeURIComponent(orderId)}/download`
  );
  if (!body.url) throw new Error("The download could not be prepared.");
  return body.url;
}
