import {
  adminErrorResponse,
  assertUuid,
  noStoreHeaders,
  requireCapability
} from "@/lib/server/admin";
import type { Database } from "@/lib/database.types";

export const dynamic = "force-dynamic";

const accountStatuses = new Set(["active", "suspended", "banned"]);

export async function PATCH(
  request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await params;
    assertUuid(id, "user id");
    const { client } = await requireCapability(request, "user.moderate");
    const body = await request.json().catch(() => null);
    const status = typeof body?.status === "string" ? body.status : "";
    const reason = typeof body?.reason === "string" ? body.reason.trim() : "";

    if (!accountStatuses.has(status)) {
      return Response.json(
        { error: "invalid_status", message: "Account status is invalid." },
        { status: 400, headers: noStoreHeaders() }
      );
    }

    if (reason.length > 2000 || (status !== "active" && reason.length < 3)) {
      return Response.json(
        { error: "invalid_reason", message: "Provide a reason of 3–2000 characters when restricting an account." },
        { status: 400, headers: noStoreHeaders() }
      );
    }

    const { error } = await client.rpc("admin_set_profile_status", {
      p_profile_id: id,
      p_status: status as Database["public"]["Enums"]["account_status"],
      // Explicitly select the audited overload instead of the legacy signature.
      p_reason: reason || null
    });

    if (error) throw error;

    return Response.json({ ok: true }, { headers: noStoreHeaders() });
  } catch (error) {
    return adminErrorResponse(error);
  }
}
