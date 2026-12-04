import { createDefaultAdminPaymentTransactionRouteHandlers } from "@/features/admin/admin-payment-transaction.route-handlers";

export const runtime = "nodejs";

export async function GET(request: Request) {
  return createDefaultAdminPaymentTransactionRouteHandlers().list(request);
}
