import { randomUUID } from "node:crypto";

import { z } from "zod";

import {
  ADMIN_PAYOS_SYNC_DEFAULT_LIMIT,
  ADMIN_PAYOS_SYNC_MAX_LIMIT
} from "@careonroad/api-contract/admin/payments";

import type { VerifiedSupabaseIdentity } from "@/features/auth/auth.types";
import type { PaymentProviderClient } from "@/features/payments/payment-provider";
import { parsePayosTransactionDateTime } from "@/features/payments/payos-metadata";
import type { PayosReceiverAccount } from "@/features/payments/payos-receiver";
import { readPayosReceiverAccount } from "@/features/payments/payos-receiver";
import type {
  AdminPaymentSyncCandidate,
  AdminPaymentTransactionKind,
  AdminPaymentTransactionRow
} from "@/server/repositories/contracts/admin-query.repository";
import type { UnitOfWork } from "@/server/repositories/contracts/unit-of-work";

import { loadActiveAdminActor } from "./admin.authorization";
import { prepareAdminCommand, recordAdminAction } from "./admin-command";
import { AdminRouteError } from "./admin-route-helpers";
import { adminReasonSchema, adminUuidSchema } from "./admin.schemas";
import { decodeCursor, encodeCursor } from "@/lib/list-pagination";

const syncInputSchema = adminReasonSchema.extend({
  limit: z.coerce
    .number()
    .int()
    .min(1)
    .max(ADMIN_PAYOS_SYNC_MAX_LIMIT)
    .optional()
});

/**
 * Service cho trang "Quản lý Giao dịch" của Web Admin.
 *
 * Ba nhiệm vụ:
 *
 * 1. `list` — danh sách giao dịch HỢP NHẤT giữa `payment_orders` (sửa
 *    chữa) và `plan_subscriptions` (mua gói). Hai bảng dùng chung sequence
 *    order code nên admin cần xem tiền vào từ cả hai nguồn trong một bảng
 *    (Q-07).
 * 2. `detail` — chi tiết một giao dịch, bao gồm payload payOS gốc đã
 *    verify (FR-046).
 * 3. `syncPayos` — backfill metadata người chuyển cho các đơn cũ chưa từng
 *    nhận webhook (FR-040).
 */
export class AdminPaymentTransactionService {
  constructor(
    private readonly unitOfWork: UnitOfWork,
    private readonly options: {
      now?: () => Date;
      createId?: () => string;
      providerFactory?: () => PaymentProviderClient;
      /**
       * Tài khoản người nhận từ biến môi trường.
       *
       * payOS KHÔNG trả trường này, nên đơn cũ (tạo trước khi env được cấu
       * hình) có cột `receiver_account_*` là NULL. Khi đọc, service fallback
       * về giá trị này để cột "Người nhận" không trống (FR-025).
       *
       * Mặc định đọc từ `process.env`; test truyền vào giá trị cố định.
       */
      receiverAccount?: PayosReceiverAccount;
    } = {}
  ) {}

  /**
   * Tài khoản người nhận dùng làm fallback khi DB chưa có bản chụp.
   */
  private get receiverAccount(): PayosReceiverAccount {
    return this.options.receiverAccount ?? readPayosReceiverAccount();
  }

  /**
   * Danh sách giao dịch hợp nhất (read-only, không cần idempotency key).
   */
  async list(
    identity: VerifiedSupabaseIdentity,
    input: Record<string, unknown>
  ): Promise<{
    items: unknown[];
    page: { limit: number; has_more: boolean; next_cursor?: string };
  }> {
    const query = parseListQuery(input);
    return this.unitOfWork.execute(async (repositories) => {
      await loadActiveAdminActor(identity, repositories.users);
      const page = await repositories.adminQueries.listPaymentTransactions({
        limit: query.limit,
        ...(query.cursor ? { cursor: query.cursor } : {}),
        ...(query.status ? { status: query.status } : {}),
        ...(query.kind ? { kind: query.kind } : {}),
        ...(query.planCode ? { planCode: query.planCode } : {}),
        ...(query.from ? { from: query.from } : {}),
        ...(query.to ? { to: query.to } : {}),
        ...(query.orderCode !== undefined
          ? { orderCode: query.orderCode }
          : {}),
        ...(query.search ? { search: query.search } : {})
      });
      return {
        items: page.items.map((row) => toListItem(row, this.receiverAccount)),
        page: {
          limit: query.limit,
          has_more: Boolean(page.nextCursor),
          ...(page.nextCursor
            ? {
                next_cursor: encodeCursor({
                  timestamp: page.nextCursor.timestamp,
                  id: page.nextCursor.id
                })
              }
            : {})
        }
      };
    });
  }

  /**
   * Chi tiết một giao dịch — tìm trên cả hai bảng.
   */
  async detail(
    identity: VerifiedSupabaseIdentity,
    id: string
  ): Promise<Record<string, unknown>> {
    if (!adminUuidSchema.safeParse(id).success) {
      throw new AdminRouteError("INVALID_INPUT", "Payment transaction id is invalid.", 400);
    }
    return this.unitOfWork.execute(async (repositories) => {
      await loadActiveAdminActor(identity, repositories.users);
      const row = await repositories.adminQueries.getPaymentTransaction(id);
      if (!row) {
        throw new AdminRouteError(
          "NOT_FOUND",
          "Payment transaction not found.",
          404
        );
      }
      return toDetailItem(row, this.receiverAccount);
    });
  }

  /**
   * Backfill metadata người chuyển từ payOS cho các đơn cũ (FR-040).
   *
   * Quy tắc bất di bất dịch của lệnh này:
   *
   * - CHỈ gọi provider cho đơn đã có `provider_order_code` và còn THIẾU
   *   thông tin người chuyển (FR-042) — không gọi vô ích.
   * - KHÔNG đổi trạng thái thanh toán. Đây là đường backfill metadata, không
   *   phải đường đồng bộ trạng thái (FR-042, Q-06).
   * - Lỗi của một đơn KHÔNG làm hỏng cả lượt; lỗi được đếm và trả về đã
   *   sanitize (FR-043).
   * - Mỗi `orderCode` chỉ được gọi provider ĐÚNG MỘT LẦN trong một lượt.
   */
  async syncPayos(
    identity: VerifiedSupabaseIdentity,
    input: unknown,
    key: string
  ): Promise<{
    scanned: number;
    updated: number;
    skipped: number;
    failed: number;
    errors: { order_code: number; error_code: string }[];
  }> {
    const parsed = syncInputSchema.safeParse(input);
    if (!parsed.success) {
      throw new AdminRouteError(
        "INVALID_INPUT",
        "Payment sync request is invalid.",
        400
      );
    }
    const limit = Math.min(
      parsed.data.limit ?? ADMIN_PAYOS_SYNC_DEFAULT_LIMIT,
      ADMIN_PAYOS_SYNC_MAX_LIMIT
    );
    const now = this.options.now?.() ?? new Date();
    const createId = this.options.createId ?? randomUUID;

    const actor = await this.unitOfWork.execute((repositories) =>
      loadActiveAdminActor(identity, repositories.users)
    );
    const scope = "admin.payment.sync_payos";
    const replay = await this.unitOfWork.execute((repositories) =>
      prepareAdminCommand(
        repositories,
        actor.id,
        scope,
        key,
        parsed.data,
        now,
        createId
      )
    );
    if (replay) {
      return replay as {
        scanned: number;
        updated: number;
        skipped: number;
        failed: number;
        errors: { order_code: number; error_code: string }[];
      };
    }

    const candidates = await this.unitOfWork.execute((repositories) =>
      repositories.adminQueries.listPaymentSyncCandidates({ limit })
    );

    const report = {
      scanned: candidates.length,
      updated: 0,
      skipped: 0,
      failed: 0,
      errors: [] as { order_code: number; error_code: string }[]
    };
    const provider = this.options.providerFactory?.();
    const calledOrderCodes = new Set<number>();

    for (const candidate of candidates) {
      if (calledOrderCodes.has(candidate.providerOrderCode)) {
        report.skipped += 1;
        continue;
      }
      calledOrderCodes.add(candidate.providerOrderCode);
      if (!provider) {
        report.skipped += 1;
        continue;
      }
      try {
        const updated = await this.syncOne(candidate, provider, now);
        if (updated) {
          report.updated += 1;
        } else {
          report.skipped += 1;
        }
      } catch {
        // Lỗi provider của một đơn không được làm hỏng cả lượt (FR-043).
        // Chỉ đếm + mã lỗi đã sanitize — KHÔNG ghi message gốc của provider.
        report.failed += 1;
        report.errors.push({
          order_code: candidate.providerOrderCode,
          error_code: "provider_unavailable"
        });
      }
    }

    await this.unitOfWork.execute(async (repositories) => {
      await recordAdminAction(repositories, {
        actorId: actor.id,
        action: "payment.provider.sync",
        entityType: "payment_order",
        entityId: actor.id,
        reason: parsed.data.reason,
        now,
        createId,
        // Metadata đã sanitize: KHÔNG có số tài khoản, tên chủ TK, email đầy
        // đủ hay payload gốc (FR-071).
        metadata: {
          resource_id: actor.id,
          scanned: report.scanned,
          updated: report.updated,
          skipped: report.skipped,
          failed: report.failed
        }
      });
      await repositories.idempotency.complete({
        actorId: actor.id,
        scope,
        idempotencyKey: key,
        responseStatus: 200,
        responseBody: report as unknown as Record<string, unknown>,
        resourceType: "payment_sync",
        resourceId: actor.id,
        completedAt: now
      });
    });

    return report;
  }

  /**
   * Đồng bộ metadata của MỘT đơn.
   *
   * Trả về `false` khi provider không trả về gì để ghi — ví dụ đơn chưa
   * được trả tiền thì không có `transactions`.
   */
  private async syncOne(
    candidate: AdminPaymentSyncCandidate,
    provider: PaymentProviderClient,
    now: Date
  ): Promise<boolean> {
    const status = await provider.getPaymentStatus(candidate.providerOrderCode);
    const transaction = status.transactions?.[0];
    if (!transaction) {
      return false;
    }
    const metadata = {
      ...(transaction.counterAccountName
        ? { counterAccountName: transaction.counterAccountName }
        : {}),
      ...(transaction.counterAccountNumber
        ? { counterAccountNumber: transaction.counterAccountNumber }
        : {}),
      ...(transaction.counterAccountBankId
        ? { counterAccountBankId: transaction.counterAccountBankId }
        : {}),
      ...(transaction.counterAccountBankName
        ? { counterAccountBankName: transaction.counterAccountBankName }
        : {}),
      ...(transaction.reference
        ? { providerReference: transaction.reference }
        : {}),
      ...(transaction.description
        ? { transferDescription: transaction.description }
        : {}),
      ...(transaction.transactionDateTime
        ? {
            transactionDatetime: parsePayosTransactionDateTime(
              transaction.transactionDateTime
            )
          }
        : {}),
      // Tài khoản người nhận KHÔNG đến từ provider — nó đến từ env. Lệnh
      // đồng bộ ghi luôn bản chụp này vào đơn, để đơn cũ tự dần được
      // chuẩn hoá trong DB (không chỉ hiển thị đúng khi đọc).
      ...(this.receiverAccount.accountNumber
        ? { receiverAccountNumber: this.receiverAccount.accountNumber }
        : {}),
      ...(this.receiverAccount.accountName
        ? { receiverAccountName: this.receiverAccount.accountName }
        : {}),
      ...(this.receiverAccount.bankName
        ? { receiverBankName: this.receiverAccount.bankName }
        : {}),
      paidAt: now
    };
    const hasAnyValue = Object.keys(metadata).length > 1;
    if (!hasAnyValue) {
      return false;
    }
    await this.unitOfWork.execute(async (repositories) => {
      if (candidate.kind === "repair_payment") {
        await repositories.payments.updateTransactionMetadata({
          id: candidate.id,
          updatedAt: now,
          metadata
        });
        return;
      }
      await repositories.subscriptions.updateTransactionMetadata({
        id: candidate.id,
        updatedAt: now,
        metadata
      });
    });
    return true;
  }
}

/**
 * Query của trang danh sách, đã chuẩn hoá về dạng mà repository hiểu.
 */
function parseListQuery(input: Record<string, unknown>): {
  limit: number;
  cursor?: { timestamp: Date; id: string };
  status?: string;
  kind?: AdminPaymentTransactionKind;
  planCode?: string;
  from?: Date;
  to?: Date;
  orderCode?: number;
  search?: string;
} {
  const limit = clampLimit(input.limit);
  const status = typeof input.status === "string" ? input.status : undefined;
  const kind =
    input.kind === "repair_payment" || input.kind === "plan_subscription"
      ? input.kind
      : undefined;
  const planCode =
    input.plan_code === "free" ||
    input.plan_code === "advance" ||
    input.plan_code === "vip"
      ? input.plan_code
      : undefined;
  const orderCode =
    typeof input.order_code === "string" && /^\d+$/.test(input.order_code)
      ? Number(input.order_code)
      : undefined;
  const search =
    typeof input.search === "string" && input.search.trim()
      ? input.search.trim().slice(0, 120)
      : undefined;
  const from = parseDateFilter(input.from);
  const to = parseDateFilter(input.to);
  if (from && to && from > to) {
    throw new AdminRouteError(
      "INVALID_INPUT",
      "The payment transaction date range is invalid.",
      400
    );
  }
  let cursor: { timestamp: Date; id: string } | undefined;
  if (typeof input.cursor === "string" && input.cursor.trim()) {
    try {
      cursor = decodeCursor(input.cursor.trim());
    } catch {
      throw new AdminRouteError("INVALID_INPUT", "The cursor is invalid.", 400);
    }
  }
  return {
    limit,
    ...(cursor ? { cursor } : {}),
    ...(status ? { status } : {}),
    ...(kind ? { kind } : {}),
    ...(planCode ? { planCode } : {}),
    ...(from ? { from } : {}),
    ...(to ? { to } : {}),
    ...(orderCode !== undefined ? { orderCode } : {}),
    ...(search ? { search } : {})
  };
}

function clampLimit(value: unknown): number {
  const parsed = Number(value);
  if (!Number.isInteger(parsed) || parsed < 1) return 50;
  return Math.min(parsed, 100);
}

function parseDateFilter(value: unknown): Date | undefined {
  if (typeof value !== "string" || !value.trim()) return undefined;
  const parsed = new Date(value.trim());
  return Number.isNaN(parsed.getTime()) ? undefined : parsed;
}

/**
 * Ánh xạ một dòng giao dịch sang hình dạng của contract.
 *
 * `raw_webhook_payload` KHÔNG được trả ở cấp danh sách (FR-045).
 *
 * Tài khoản người nhận có FALLBACK về biến môi trường: payOS không bao giờ
 * trả nó, nên một đơn tạo trước khi env được cấu hình có cột NULL — và
 * cột "Người nhận" trống khiến admin không biết tiền vào tài khoản nào.
 * Bản chụp trong DB vẫn THẮNG: nó là lịch sử của chính đơn đó.
 */
function toListItem(
  row: AdminPaymentTransactionRow,
  receiverAccount: PayosReceiverAccount
) {
  const receiverAccountNumber =
    row.receiverAccountNumber ?? receiverAccount.accountNumber;
  const receiverAccountName =
    row.receiverAccountName ?? receiverAccount.accountName;
  const receiverBankName = row.receiverBankName ?? receiverAccount.bankName;

  return {
    id: row.id,
    kind: row.kind,
    status: row.status,
    ...(row.providerOrderCode !== undefined
      ? { provider_order_code: row.providerOrderCode }
      : {}),
    ...(row.providerReference
      ? { provider_reference: row.providerReference }
      : {}),
    amount: row.amount,
    currency: "VND" as const,
    ...(row.transferDescription
      ? { transfer_description: row.transferDescription }
      : {}),
    sender: {
      ...(row.counterAccountName
        ? { account_name: row.counterAccountName }
        : {}),
      ...(row.counterAccountNumber
        ? { account_number: row.counterAccountNumber }
        : {}),
      ...(row.counterAccountBankId
        ? { bank_id: row.counterAccountBankId }
        : {}),
      ...(row.counterAccountBankName
        ? { bank_name: row.counterAccountBankName }
        : {}),
    },
    buyer: {
      ...(row.payerDisplayName
        ? { display_name: row.payerDisplayName }
        : {}),
      ...(row.payerEmail ? { email: row.payerEmail } : {}),
      ...(row.payerPhoneMasked ? { phone_masked: row.payerPhoneMasked } : {})
    },
    ...(receiverAccountNumber
      ? { receiver_account_number: receiverAccountNumber }
      : {}),
    ...(receiverAccountName
      ? { receiver_account_name: receiverAccountName }
      : {}),
    ...(receiverBankName ? { receiver_bank_name: receiverBankName } : {}),
    ...(row.transactionDatetime
      ? { transaction_datetime: row.transactionDatetime.toISOString() }
      : {}),
    ...(row.paidAt ? { paid_at: row.paidAt.toISOString() } : {}),
    created_at: row.createdAt.toISOString(),
    ...(row.requestCode ? { request_code: row.requestCode } : {}),
    ...(row.planCode ? { plan_code: row.planCode } : {}),
    ...(row.subscriptionSource
      ? { subscription_source: row.subscriptionSource }
      : {})
  };
}

/**
 * Chi tiết một giao dịch — khác danh sách ở chỗ có `raw_webhook_payload`
 * (FR-046) và các khoá liên kết đầy đủ.
 */
function toDetailItem(
  row: AdminPaymentTransactionRow,
  receiverAccount: PayosReceiverAccount
) {
  return {
    ...toListItem(row, receiverAccount),
    ...(row.rawWebhookPayload !== undefined
      ? { raw_webhook_payload: row.rawWebhookPayload }
      : {}),
    ...(row.requestId ? { request_id: row.requestId } : {}),
    ...(row.assignmentId ? { assignment_id: row.assignmentId } : {}),
    ...(row.quoteId ? { quote_id: row.quoteId } : {}),
    ...(row.riderId ? { rider_id: row.riderId } : {}),
    ...(row.userId ? { user_id: row.userId } : {}),
    ...(row.checkoutUrl ? { checkout_url: row.checkoutUrl } : {}),
    ...(row.qrCode ? { qr_code: row.qrCode } : {}),
    ...(row.failureCode ? { failure_code: row.failureCode } : {}),
    ...(row.reviewReason ? { review_reason: row.reviewReason } : {}),
    ...(row.succeededAt
      ? { succeeded_at: row.succeededAt.toISOString() }
      : {}),
    ...(row.canceledAt ? { canceled_at: row.canceledAt.toISOString() } : {}),
    ...(row.expiresAt ? { expires_at: row.expiresAt.toISOString() } : {})
  };
}
