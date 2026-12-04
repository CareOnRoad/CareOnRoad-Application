import { createDefaultAdminPaymentTransactionRouteHandlers } from "@/features/admin/admin-payment-transaction.route-handlers";

export const runtime = "nodejs";

export async function GET(
  request: Request,
  context: { params: Promise<{ paymentId: string }> }
) {
  const { paymentId } = await context.params;
  return createDefaultAdminPaymentTransactionRouteHandlers().detail(
    request,
    paymentId
  );
}
