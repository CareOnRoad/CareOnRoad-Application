import { z } from "zod";

import { adminReasonValueSchema, cursorPageSchema } from "./common";

/**
 * Schemas for the admin transaction console (feature 026).
 *
 * Three endpoints live here:
 *
 * - `GET /api/v1/admin/payments` — unified list of repair payments AND plan
 *   subscriptions, distinguished by `kind`.
 * - `GET /api/v1/admin/payments/{id}` — one transaction in full, including
 *   the raw verified payOS payload.
 * - `POST /api/v1/admin/payments/sync-payos` — backfill missing provider
 *   metadata for orders that already have a `provider_order_code`.
 */

/**
 * Loại giao dịch.
 *
 * `repair_payment` = đơn thanh toán sửa chữa (`payment_orders`).
 * `plan_subscription` = đơn mua gói (`plan_subscriptions`).
 */
export const adminPaymentTransactionKinds = [
  "repair_payment",
  "plan_subscription"
] as const;

export type AdminPaymentTransactionKind =
  (typeof adminPaymentTransactionKinds)[number];

/**
 * Trạng thái giao dịch.
 *
 * Gộp trạng thái của hai bảng: `payment_orders` không có `expired`, còn
 * `plan_subscriptions` không có `needs_review`. Trường hợp `expired` chỉ có
 * ở gói; `needs_review` chỉ có ở sửa chữa.
 */
export const adminPaymentTransactionStatuses = [
  "created",
  "pending",
  "succeeded",
  "failed",
  "canceled",
  "expired",
  "needs_review"
] as const;

export type AdminPaymentTransactionStatus =
  (typeof adminPaymentTransactionStatuses)[number];

/** Hồ sơ người chuyển — dữ liệu ngân hàng lấy từ payOS. */
export const adminPaymentSenderSchema = z.object({
  account_name: z.string().optional(),
  account_number: z.string().optional(),
  bank_id: z.string().optional(),
  bank_name: z.string().optional()
});

export type AdminPaymentSender = z.infer<typeof adminPaymentSenderSchema>;

/**
 * Hồ sơ người mua — tài khoản CareOnRoad đã mua.
 *
 * `email` và `phone` đã MASK trước khi lưu, nên chúng không bao giờ chứa
 * dữ liệu đầy đủ (FR-028).
 */
export const adminPaymentBuyerSchema = z.object({
  display_name: z.string().optional(),
  email: z.string().optional(),
  phone_masked: z.string().optional()
});

export type AdminPaymentBuyer = z.infer<typeof adminPaymentBuyerSchema>;

/**
 * Một dòng giao dịch trong danh sách hợp nhất.
 *
 * `raw_webhook_payload` KHÔNG có ở cấp danh sách (FR-045) — chỉ endpoint
 * chi tiết mới trả.
 */
export const adminPaymentTransactionSchema = z.object({
  id: z.string(),
  kind: z.enum(adminPaymentTransactionKinds),
  status: z.enum(adminPaymentTransactionStatuses),
  /** Mã đơn payOS — dùng để tra ngược về provider. */
  provider_order_code: z.number().int().optional(),
  /** Mã tham chiếu ngân hàng (`payOS.reference`). */
  provider_reference: z.string().optional(),
  amount: z.number(),
  currency: z.literal("VND"),
  /** Nội dung chuyển khoản thực tế. */
  transfer_description: z.string().optional(),
  sender: adminPaymentSenderSchema,
  buyer: adminPaymentBuyerSchema,
  /** Số tài khoản nhận tiền của CareOnRoad. */
  receiver_account_number: z.string().optional(),
  /**
   * Tên chủ tài khoản nhận tiền của CareOnRoad.
   *
   * Nguồn: env `PAYOS_RECEIVER_ACCOUNT_NAME` (fallback) hoặc bản chụp trong DB.
   */
  receiver_account_name: z.string().optional(),
  /**
   * Tên ngân hàng nhận tiền của CareOnRoad.
   *
   * Nguồn: env `PAYOS_RECEIVER_BANK_NAME` (fallback) hoặc bản chụp trong DB.
   */
  receiver_bank_name: z.string().optional(),
  /** Thời điểm ngân hàng báo giao dịch xảy ra. */
  transaction_datetime: z.string().optional(),
  /** Thời điểm hệ thống ghi nhận thanh toán. */
  paid_at: z.string().optional(),
  created_at: z.string(),
  /** Mã yêu cầu sửa chữa (chỉ có ở `repair_payment`). */
  request_code: z.string().optional(),
  /** Gói dịch vụ (chỉ có ở `plan_subscription`). */
  plan_code: z.string().optional(),
  /** Nguồn của đơn gói: `self_purchase` | `admin_grant`. */
  subscription_source: z.string().optional()
});

export type AdminPaymentTransaction = z.infer<
  typeof adminPaymentTransactionSchema
>;

/**
 * Chi tiết một giao dịch.
 *
 * Khác với danh sách ở chỗ có `raw_webhook_payload` — payload payOS gốc đã
 * verify chữ ký (FR-046).
 */
export const adminPaymentTransactionDetailSchema =
  adminPaymentTransactionSchema.extend({
    raw_webhook_payload: z.unknown().optional(),
    request_id: z.string().optional(),
    assignment_id: z.string().optional(),
    quote_id: z.string().optional(),
    rider_id: z.string().optional(),
    user_id: z.string().optional(),
    checkout_url: z.string().optional(),
    qr_code: z.string().optional(),
    failure_code: z.string().optional(),
    review_reason: z.string().optional(),
    succeeded_at: z.string().optional(),
    canceled_at: z.string().optional(),
    expires_at: z.string().optional()
  });

export type AdminPaymentTransactionDetail = z.infer<
  typeof adminPaymentTransactionDetailSchema
>;

/** Query của trang danh sách giao dịch. */
export const adminPaymentTransactionQuerySchema = z.object({
  cursor: z.string().trim().min(1).max(200).optional(),
  limit: z.coerce.number().int().min(1).max(100).optional(),
  status: z.enum(adminPaymentTransactionStatuses).optional(),
  kind: z.enum(adminPaymentTransactionKinds).optional(),
  plan_code: z.enum(["free", "advance", "vip"]).optional(),
  /** Khoảng thời gian lọc theo thời điểm tạo đơn (ISO-8601). */
  from: z.string().trim().min(1).max(64).optional(),
  to: z.string().trim().min(1).max(64).optional(),
  /** Lọc theo mã đơn payOS. */
  order_code: z.coerce.number().int().positive().optional(),
  /** Tìm theo mã đơn, email đã mask, tên người mua hoặc tên người chuyển. */
  search: z.string().trim().min(1).max(120).optional()
});

export type AdminPaymentTransactionQuery = z.infer<
  typeof adminPaymentTransactionQuerySchema
>;

/** Trang danh sách giao dịch hợp nhất. */
export const adminPaymentTransactionListSchema = cursorPageSchema(
  adminPaymentTransactionSchema
);

export type AdminPaymentTransactionList = z.infer<
  typeof adminPaymentTransactionListSchema
>;

/** Số lô đơn tối đa một lượt `sync-payos` được quét. */
export const ADMIN_PAYOS_SYNC_DEFAULT_LIMIT = 50;
export const ADMIN_PAYOS_SYNC_MAX_LIMIT = 200;

/**
 * Body của `POST /api/v1/admin/payments/sync-payos`.
 *
 * `reason` bắt buộc (như mọi admin mutation khác) và `limit` là tùy chọn.
 */
export const adminPaymentSyncPayosSchema = z
  .object({
    reason: adminReasonValueSchema,
    limit: z.coerce
      .number()
      .int()
      .min(1)
      .max(ADMIN_PAYOS_SYNC_MAX_LIMIT)
      .optional()
  })
  .strict();

export type AdminPaymentSyncPayosInput = z.infer<
  typeof adminPaymentSyncPayosSchema
>;

/** Một lỗi đơn lẻ trong báo cáo đồng bộ — đã sanitize. */
export const adminPaymentSyncErrorSchema = z.object({
  /** Mã đơn payOS của đơn lỗi. */
  order_code: z.number().int(),
  /** Mã lỗi đã sanitize — KHÔNG chứa message gốc của provider. */
  error_code: z.string()
});

export type AdminPaymentSyncError = z.infer<
  typeof adminPaymentSyncErrorSchema
>;

/**
 * Báo cáo một lượt đồng bộ metadata từ payOS.
 *
 * `scanned` = số đơn được xét; `updated` = số đơn đã ghi metadata;
 * `skipped` = số đơn đã có đủ metadata nên không gọi provider; `failed` =
 * số đơn lỗi provider (đơn lỗi không làm hỏng cả lượt).
 */
export const adminPaymentSyncPayosResponseSchema = z.object({
  scanned: z.number().int().nonnegative(),
  updated: z.number().int().nonnegative(),
  skipped: z.number().int().nonnegative(),
  failed: z.number().int().nonnegative(),
  errors: z.array(adminPaymentSyncErrorSchema)
});

export type AdminPaymentSyncPayosResponse = z.infer<
  typeof adminPaymentSyncPayosResponseSchema
>;

/**
 * Response and request schemas for
 * `POST /api/v1/admin/payments/orders/[paymentOrderId]/resolve`.
 *
 * Shapes mirror `PaymentService.resolvePaymentReview` in
 * `apps/api/src/features/payments/payment.service.ts` (line 388) and
 * `resolvePaymentReviewInputSchema` in `payment.schemas.ts` (line 9).
 *
 * IMPORTANT — this command is the only administrative action that talks to
 * the real payment provider: the service calls `getPaymentStatus` against
 * payOS before deciding (service line 407) and then confirms or closes a
 * real money order. The frontend MUST require an explicit two-step
 * confirmation for it.
 *
 * The response body is provider-specific and is intentionally permissive.
 */

export const adminPaymentReviewActions = [
  "confirm_received",
  "close_unpaid"
] as const;

export type AdminPaymentReviewAction = (typeof adminPaymentReviewActions)[number];

/**
 * Body of the payment review resolution. `action` is required in addition to
 * `reason` — this is NOT a plain reason-only command.
 */
export const adminPaymentReviewResolveSchema = z
  .object({
    action: z.enum(adminPaymentReviewActions),
    reason: adminReasonValueSchema
  })
  .strict();

export type AdminPaymentReviewResolveInput = z.infer<
  typeof adminPaymentReviewResolveSchema
>;

/**
 * The resolution response is provider-derived. It is intentionally permissive
 * so a provider field addition never breaks the admin UI.
 */
export const adminPaymentReviewResolveResponseSchema = z.record(z.unknown());

export type AdminPaymentReviewResolveResponse = z.infer<
  typeof adminPaymentReviewResolveResponseSchema
>;
