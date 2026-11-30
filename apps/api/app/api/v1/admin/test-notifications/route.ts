import { createDefaultAdminTestNotificationRouteHandlers } from "@/features/admin/admin-test-notification.route-handlers";

export async function POST(request: Request) {
  return createDefaultAdminTestNotificationRouteHandlers().create(request);
}
