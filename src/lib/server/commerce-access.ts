import { createClient } from "@supabase/supabase-js";
import type { Database } from "@/lib/database.types";
import { getSupabaseServerClient } from "@/lib/supabase-server";
import { createServiceRoleClient } from "@/lib/server/supabase-service";

export class CommerceAccessError extends Error {
  constructor(
    public status: number,
    public code: string
  ) {
    super(code);
  }
}

export async function requireCommerceAccount(request: Request) {
  const bearer = request.headers
    .get("authorization")
    ?.match(/^Bearer\s+(.+)$/i)?.[1]
    ?.trim();
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL?.trim();
  const key = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY?.trim();
  const client =
    bearer && url && key
      ? createClient<Database>(url, key, {
          auth: { persistSession: false, autoRefreshToken: false },
          global: { headers: { Authorization: `Bearer ${bearer}` } }
        })
      : await getSupabaseServerClient();
  if (!client) throw new CommerceAccessError(503, "commerce_not_configured");
  const {
    data: { user },
    error
  } = await client.auth.getUser();
  if (error || !user) throw new CommerceAccessError(401, "authentication_required");
  const { data: profile, error: profileError } = await client
    .from("profiles")
    .select("account_status")
    .eq("id", user.id)
    .maybeSingle();
  if (profileError) throw new CommerceAccessError(503, "account_check_unavailable");
  if (!profile || profile.account_status !== "active")
    throw new CommerceAccessError(403, "active_account_required");
  return { client, user };
}

/** Read only: never repair a deployed bucket silently during a request. */
export async function requirePrivateDeliveryBucket() {
  const service = createServiceRoleClient();
  if (!service) throw new CommerceAccessError(503, "private_storage_unverified");
  const { data, error } = await service.storage.getBucket("license-deliverables");
  if (error || !data || data.public !== false)
    throw new CommerceAccessError(503, "private_storage_unverified");
}

export function commerceErrorResponse(error: unknown) {
  const known = error instanceof CommerceAccessError;
  return Response.json(
    { error: known ? error.code : "commerce_request_failed" },
    { status: known ? error.status : 500, headers: { "Cache-Control": "no-store" } }
  );
}
