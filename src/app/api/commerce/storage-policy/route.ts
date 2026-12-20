import {
  commerceErrorResponse,
  requireCommerceAccount,
  requirePrivateDeliveryBucket
} from "@/lib/server/commerce-access";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  try {
    await requireCommerceAccount(request);
    await requirePrivateDeliveryBucket();
    return Response.json(
      { privateDeliverables: true },
      { headers: { "Cache-Control": "no-store" } }
    );
  } catch (error) {
    return commerceErrorResponse(error);
  }
}
