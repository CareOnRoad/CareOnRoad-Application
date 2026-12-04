import { createDefaultAdminPaymentTransactionRouteHandlers } from "@/features/admin/admin-payment-transaction.route-handlers";

export const runtime = "nodejs";

export async function POST(request: Request) {
  return createDefaultAdminPaymentTransactionRouteHandlers().syncPayos(request);
}
