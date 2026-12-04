import { NextResponse } from "next/server";

import type { VerifiedSupabaseIdentity } from "@/features/auth/auth.types";
import { PayosClient } from "@/features/payments/payos.client";
import { listQuery } from "@/lib/list-pagination";

import {
  createDefaultAdminRouteDependencies,
  adminRouteError,
  readAdminJson,
  readAdminIdempotencyKey
} from "./admin-route-helpers";
import { AdminPaymentTransactionService } from "./admin-payment-transaction.service";

/**
 * Route handlers cho trang "Quản lý Giao dịch".
 *
 * - `GET /api/v1/admin/payments` — danh sách hợp nhất (read-only).
 * - `GET /api/v1/admin/payments/{id}` — chi tiết một giao dịch.
 * - `POST /api/v1/admin/payments/sync-payos` — backfill metadata.
 */
export function createAdminPaymentTransactionRouteHandlers(dependencies: {
  authenticate(request: Request): Promise<VerifiedSupabaseIdentity>;
  service: AdminPaymentTransactionService;
}) {
  return {
    async list(request: Request) {
      try {
        return NextResponse.json(
          await dependencies.service.list(
            await dependencies.authenticate(request),
            listQuery(request)
          ),
          { headers: { "cache-control": "private, no-store" } }
        );
      } catch (error) {
        return adminRouteError(error);
      }
    },
    async detail(request: Request, id: string) {
      try {
        return NextResponse.json(
          await dependencies.service.detail(
            await dependencies.authenticate(request),
            id
          ),
          { headers: { "cache-control": "private, no-store" } }
        );
      } catch (error) {
        return adminRouteError(error);
      }
    },
    async syncPayos(request: Request) {
      try {
        return NextResponse.json(
          await dependencies.service.syncPayos(
            await dependencies.authenticate(request),
            await readAdminJson(request),
            readAdminIdempotencyKey(request)
          )
        );
      } catch (error) {
        return adminRouteError(error);
      }
    }
  };
}

export function createDefaultAdminPaymentTransactionRouteHandlers() {
  const dependencies = createDefaultAdminRouteDependencies();
  return createAdminPaymentTransactionRouteHandlers({
    authenticate: dependencies.authenticate,
    service: new AdminPaymentTransactionService(dependencies.unitOfWork, {
      // Provider được khởi tạo LAZILY: chỉ lệnh `sync-payos` mới cần payOS.
      // Nếu khởi tạo ở đây thì endpoint đọc danh sách sẽ ném lỗi cấu
      // hình khi `PAYMENTS_ENABLED` tắt.
      providerFactory: () => new PayosClient()
    })
  });
}
