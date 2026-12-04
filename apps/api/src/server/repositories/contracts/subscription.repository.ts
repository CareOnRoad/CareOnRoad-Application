import type { PlanCode } from "@/features/plans/plan";

export type SubscriptionProvider = "payos";

export type PlanSubscriptionStatus =
  | "created"
  | "pending"
  | "succeeded"
  | "failed"
  | "canceled"
  | "expired";

export type PlanSubscriptionSource = "self_purchase" | "admin_grant";

export type PlanSubscription = {
  id: string;
  userId: string;
  planCode: PlanCode;
  source: PlanSubscriptionSource;
  provider: SubscriptionProvider;
  providerOrderCode?: number;
  providerPaymentLinkId?: string;
  status: PlanSubscriptionStatus;
  currency: "VND";
  amount: number;
  periodDays: number;
  nonRefundableAcknowledged: boolean;
  checkoutUrl?: string;
  qrCode?: string;
  failureCode?: string;
  startedAt?: Date;
  expiresAt?: Date;
  createdAt: Date;
  updatedAt: Date;
  succeededAt?: Date;
  canceledAt?: Date;
  /**
   * Metadata của giao dịch ngân hàng, lấy từ webhook payOS đã verify.
   *
   * Xem `PaymentOrder` — cùng bộ trường, cùng quy tắc chuẩn hoá.
   */
  counterAccountName?: string;
  counterAccountNumber?: string;
  counterAccountBankId?: string;
  counterAccountBankName?: string;
  receiverAccountNumber?: string;
  /**
   * Tên chủ tài khoản NHẬN tiền.
   *
   * Nguồn chuẩn là env `PAYOS_RECEIVER_ACCOUNT_NAME`; cột này chỉ giữ bản
   * chụp. Null ở đơn cũ trước nâng cấp — backend fallback về env khi đọc.
   */
  receiverAccountName?: string;
  /**
   * Tên ngân hàng NHẬN tiền.
   *
   * Nguồn chuẩn là env `PAYOS_RECEIVER_BANK_NAME`; cột này chỉ giữ bản chụp.
   */
  receiverBankName?: string;
  transferDescription?: string;
  providerReference?: string;
  paidAt?: Date;
  transactionDatetime?: Date;
  rawWebhookPayload?: Record<string, unknown>;
  payerDisplayName?: string;
  /** Email người mua ĐÃ mask. `admin_grant` thì không có (FR-027). */
  payerEmail?: string;
  payerPhoneMasked?: string;
};

export type PlanSubscriptionEvent = {
  id: string;
  provider: SubscriptionProvider;
  eventDedupeKey: string;
  subscriptionId?: string;
  providerOrderCode?: number;
  providerPaymentLinkId?: string;
  providerReference?: string;
  eventType: string;
  amount?: number;
  currency?: "VND";
  status?: string;
  signatureValid: boolean;
  receivedAt: Date;
  /** Payload payOS gốc đã verify. Không ghi vào audit / outbox / log. */
  rawWebhookPayload?: Record<string, unknown>;
};

/**
 * Metadata ngân hàng ghi vào đơn gói.
 *
 * Quy tắc "không ghi đè bằng rỗng" giống `PaymentTransactionMetadataUpdate`:
 * `undefined` nghĩa là bỏ qua, không phải xoá.
 */
export type SubscriptionTransactionMetadataUpdate = {
  counterAccountName?: string;
  counterAccountNumber?: string;
  counterAccountBankId?: string;
  counterAccountBankName?: string;
  receiverAccountNumber?: string;
  /**
   * Tên chủ tài khoản NHẬN tiền — bản chụp từ env.
   *
   * `undefined` nghĩa là "bỏ qua" (không xoá dữ liệu đã có) — FR-033.
   */
  receiverAccountName?: string;
  /**
   * Tên ngân hàng NHẬN tiền — bản chụp từ env.
   */
  receiverBankName?: string;
  transferDescription?: string;
  providerReference?: string;
  paidAt?: Date;
  transactionDatetime?: Date;
  rawWebhookPayload?: Record<string, unknown>;
};

export type CreatePlanSubscription = Omit<
  PlanSubscription,
  | "status"
  | "provider"
  | "currency"
  | "providerPaymentLinkId"
  | "checkoutUrl"
  | "qrCode"
  | "failureCode"
  | "counterAccountName"
  | "counterAccountNumber"
  | "counterAccountBankId"
  | "counterAccountBankName"
  | "receiverAccountNumber"
  | "transferDescription"
  | "providerReference"
  | "paidAt"
  | "transactionDatetime"
  | "rawWebhookPayload"
  | "payerDisplayName"
  | "payerEmail"
  | "payerPhoneMasked"
> & {
  provider?: SubscriptionProvider;
  currency?: "VND";
  status?: PlanSubscriptionStatus;
  payerDisplayName?: string;
  payerEmail?: string;
  payerPhoneMasked?: string;
};

export type CreatePlanSubscriptionEvent = PlanSubscriptionEvent;

export interface SubscriptionRepository {
  /** Cấp mã order code payOS (dùng chung sequence với payment_orders). */
  allocateProviderOrderCode(): Promise<number>;
  create(input: CreatePlanSubscription): Promise<PlanSubscription>;
  findById(id: string): Promise<PlanSubscription | undefined>;
  findByIdForUpdate(id: string): Promise<PlanSubscription | undefined>;
  findByProviderOrderCode(
    provider: SubscriptionProvider,
    providerOrderCode: number
  ): Promise<PlanSubscription | undefined>;
  findByProviderOrderCodeForUpdate(
    provider: SubscriptionProvider,
    providerOrderCode: number
  ): Promise<PlanSubscription | undefined>;
  listForUser(userId: string, limit: number): Promise<PlanSubscription[]>;
  /** Các đơn đang chờ (`created`/`pending`) cũ hơn `before` — dùng để reconcile với provider. */
  listPendingBefore(input: {
    before: Date;
    limit: number;
  }): Promise<PlanSubscription[]>;
  updateProviderFields(input: {
    id: string;
    status: PlanSubscriptionStatus;
    providerPaymentLinkId?: string;
    checkoutUrl?: string;
    qrCode?: string;
    updatedAt: Date;
  }): Promise<PlanSubscription | undefined>;
  updateStatus(input: {
    id: string;
    status: PlanSubscriptionStatus;
    updatedAt: Date;
    failureCode?: string;
    startedAt?: Date;
    expiresAt?: Date;
    succeededAt?: Date;
    canceledAt?: Date;
  }): Promise<PlanSubscription | undefined>;
  /**
   * Ghi metadata ngân hàng vào đơn gói mà KHÔNG đụng vào state machine.
   *
   * Trường `undefined` được bỏ qua, nên một lần sync sau không xoá dữ liệu
   * đã có (FR-033).
   */
  updateTransactionMetadata(input: {
    id: string;
    updatedAt: Date;
    metadata: SubscriptionTransactionMetadataUpdate;
  }): Promise<PlanSubscription | undefined>;
  findEventByDedupeKey(
    provider: SubscriptionProvider,
    eventDedupeKey: string
  ): Promise<PlanSubscriptionEvent | undefined>;
  createEvent(input: CreatePlanSubscriptionEvent): Promise<PlanSubscriptionEvent>;
}
