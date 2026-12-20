import {
  CommerceAccessError,
  commerceErrorResponse,
  requireCommerceAccount,
  requirePrivateDeliveryBucket
} from "@/lib/server/commerce-access";
import { isCommerceUnavailable } from "@/lib/commerce-data";

export const dynamic = "force-dynamic";

export async function GET(request: Request, context: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await context.params;
    if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(id))
      throw new CommerceAccessError(400, "invalid_order");
    const { client, user } = await requireCommerceAccount(request);
    await requirePrivateDeliveryBucket();
    // The row check also protects the pre-migration fallback. Never resolve a
    // purchased file through today's listing: that can change after purchase.
    const { data: order, error: orderError } = await client
      .from("order_requests")
      .select(
        "id,buyer_id,creator_id,listing_id,payment_status,status,delivery_path_snapshot,license_tier,license_price,currency"
      )
      .eq("id", id)
      .maybeSingle();
    if (orderError) throw new CommerceAccessError(503, "order_lookup_failed");
    if (!order || (order.buyer_id !== user.id && order.creator_id !== user.id))
      throw new CommerceAccessError(404, "order_not_found");
    if (
      order.payment_status !== "paid" ||
      order.status === "cancelled" ||
      order.license_tier === "service"
    )
      throw new CommerceAccessError(403, "paid_product_required");
    const { data: payments, error: paymentError } = await client
      .from("payments")
      .select("amount_minor,currency")
      .eq("order_id", id)
      .eq("status", "paid")
      .limit(10);
    if (
      paymentError ||
      !payments?.some(
        (payment) =>
          payment.currency === order.currency &&
          Number(payment.amount_minor) === Math.round(Number(order.license_price) * 100)
      )
    )
      throw new CommerceAccessError(403, "settled_payment_required");
    const { data: reference, error } = await client.rpc("get_commerce_order_delivery", {
      p_order_id: id
    });
    if (error && !isCommerceUnavailable(error))
      throw new CommerceAccessError(403, "delivery_not_authorized");
    const path = error ? order.delivery_path_snapshot : reference;
    if (
      !path ||
      !path.startsWith(`${order.creator_id}/${order.listing_id}/`) ||
      path.includes("://") ||
      path.includes("..") ||
      path.includes("\\")
    )
      throw new CommerceAccessError(409, "delivery_snapshot_unavailable");
    const { data: signed, error: signingError } = await client.storage
      .from("license-deliverables")
      .createSignedUrl(path, 60, { download: true });
    if (signingError || !signed?.signedUrl)
      throw new CommerceAccessError(403, "delivery_not_authorized");
    return Response.json(
      { url: signed.signedUrl, expiresIn: 60 },
      { headers: { "Cache-Control": "no-store", "Referrer-Policy": "no-referrer" } }
    );
  } catch (error) {
    return commerceErrorResponse(error);
  }
}
