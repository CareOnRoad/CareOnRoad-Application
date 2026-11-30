import { NextResponse } from "next/server";

import type { VerifiedSupabaseIdentity } from "@/features/auth/auth.types";

import {
  createDefaultAdminRouteDependencies,
  adminRouteError,
  readAdminIdempotencyKey,
  readAdminJson
} from "./admin-route-helpers";
import { AdminTestNotificationService } from "./admin-test-notification.service";

export type AdminTestNotificationRouteDependencies = {
  authenticate(request: Request): Promise<VerifiedSupabaseIdentity>;
  service: AdminTestNotificationService;
};

export function createAdminTestNotificationRouteHandlers(
  dependencies: AdminTestNotificationRouteDependencies
) {
  return {
    async create(request: Request) {
      try {
        const body = await readAdminJson(request);
        const result = await dependencies.service.create(
          await dependencies.authenticate(request),
          body,
          readAdminIdempotencyKey(request)
        );
        return NextResponse.json(result, { status: 202 });
      } catch (error) {
        return adminRouteError(error);
      }
    }
  };
}

export function createDefaultAdminTestNotificationRouteHandlers() {
  const dependencies = createDefaultAdminRouteDependencies();
  return createAdminTestNotificationRouteHandlers({
    authenticate: dependencies.authenticate,
    service: new AdminTestNotificationService(dependencies.unitOfWork)
  });
}
