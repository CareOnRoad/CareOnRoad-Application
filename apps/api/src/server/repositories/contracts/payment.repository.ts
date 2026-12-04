export type PaymentProvider = "payos";
export type PaymentOrderStatus =
  | "created"
  | "pending"
  | "succeeded"
  | "failed"
  | "canceled"
  | "needs_review";

export type PaymentOrder = {
  id: string;
  quoteId: string;
  requestId: string;
  assignmentId: string;
  riderId: string;
  provider: PaymentProvider;
  providerOrderCode: number;
  providerPaymentLinkId?: string;
  status: PaymentOrderStatus;
  currency: "VND";
  amount: number;
  checkoutUrl?: string;
  qrCode?: string;
  description: string;
  failureCode?: string;
  reviewReason?: string;
  createdAt: Date;
  updatedAt: Date;
  expiresAt?: Date;
  succeededAt?: Date;
  canceledAt?: Date;
  /**
   * Metadata của giao dịch ngân hàng, lấy từ webhook payOS đã verify.
   *
   * Mọi trường đều tuỳ chọn: payOS chỉ trả `counterAccount*` cho MB / ACB /
   * KiênlongBank, và một chuỗi rỗng được chuẩn hoá thành `undefined`
   * (FR-034) chứ không phải `""`.
   */
  counterAccountName?: string;
  counterAccountNumber?: string;
  counterAccountBankId?: string;
  counterAccountBankName?: string;
  /**
   * Bản chụp số tài khoản nhận tiền tại thời điểm webhook về.
   *
   * Nguồn chuẩn vẫn là biến môi trường `PAYOS_RECEIVER_ACCOUNT_NUMBER`;
   * trường này chỉ là bản chụp lịch sử và KHÔNG BAO GIỜ được ghi vào
   * audit / outbox / log (FR-026).
   */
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
  /** Thời điểm hệ thống ghi nhận thanh toán. Không thay thế `succeededAt`. */
  paidAt?: Date;
  /** Thời gian giao dịch do ngân hàng báo (đã quy đổi về UTC). */
  transactionDatetime?: Date;
  /** Payload payOS gốc đã verify. Chỉ đọc ở endpoint chi tiết (FR-045). */
  rawWebhookPayload?: Record<string, unknown>;
  payerDisplayName?: string;
  /** Email người mua ĐÃ mask (vd `r***@gmail.com`). Không lưu email đầy đủ. */
  payerEmail?: string;
  payerPhoneMasked?: string;
};

export type PaymentEvent = {
  id: string;
  provider: PaymentProvider;
  eventDedupeKey: string;
  paymentOrderId?: string;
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
 * Metadata ngân hàng ghi vào đơn.
 *
 * Quy tắc quan trọng (FR-033): trường nào đã có giá trị thì KHÔNG bị
 * ghi đè bằng `undefined` bởi một lần đồng bộ sau. Vì vậy mọi trường đều
 * là `undefined` (bỏ qua) thay vì `null` (xoá).
 */
export type PaymentTransactionMetadataUpdate = {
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

export type CreatePaymentOrder = Omit<
  PaymentOrder,
  | "status"
  | "provider"
  | "currency"
  | "providerPaymentLinkId"
  | "checkoutUrl"
  | "qrCode"
  | "failureCode"
  | "reviewReason"
  | "succeededAt"
  | "canceledAt"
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
  provider?: PaymentProvider;
  currency?: "VND";
  status?: PaymentOrderStatus;
  payerDisplayName?: string;
  payerEmail?: string;
  payerPhoneMasked?: string;
};

export type CreatePaymentEvent = PaymentEvent;

export interface PaymentRepository {
  hasUnresolvedForRequest(input: { requestId: string; assignmentId?: string; quoteId?: string }): Promise<boolean>;
  findByProviderOrderCode(provider: PaymentProvider, providerOrderCode: number): Promise<PaymentOrder | undefined>;
  sumSucceededForAssignment(assignmentId: string): Promise<number>;
  allocateProviderOrderCode(): Promise<number>;
  create(input: CreatePaymentOrder): Promise<PaymentOrder>;
  findById(id: string): Promise<PaymentOrder | undefined>;
  findByIdForUpdate(id: string): Promise<PaymentOrder | undefined>;
  findActiveByQuoteForUpdate(quoteId: string, excludingOrderId?: string): Promise<PaymentOrder | undefined>;
  findByProviderOrderCodeForUpdate(
    provider: PaymentProvider,
    providerOrderCode: number
  ): Promise<PaymentOrder | undefined>;
  hasSucceededForAssignment(input: {
    assignmentId: string;
    requestId: string;
    quoteId?: string;
  }): Promise<boolean>;
  listPendingBefore(input: {
    provider: PaymentProvider;
    before: Date;
    limit: number;
  }): Promise<PaymentOrder[]>;
  updateProviderFields(input: {
    id: string;
    status: PaymentOrderStatus;
    providerPaymentLinkId?: string;
    checkoutUrl?: string;
    qrCode?: string;
    updatedAt: Date;
    expiresAt?: Date;
  }): Promise<PaymentOrder | undefined>;
  updateStatus(input: {
    id: string;
    status: PaymentOrderStatus;
    updatedAt: Date;
    failureCode?: string;
    reviewReason?: string;
    succeededAt?: Date;
    canceledAt?: Date;
  }): Promise<PaymentOrder | undefined>;
  /**
   * Ghi metadata ngân hàng vào đơn mà KHÔNG đụng vào state machine.
   *
   * Trường `undefined` được bỏ qua, nên một lần sync sau không xoá dữ liệu
   * đã có (FR-033).
   */
  updateTransactionMetadata(input: {
    id: string;
    updatedAt: Date;
    metadata: PaymentTransactionMetadataUpdate;
  }): Promise<PaymentOrder | undefined>;
  findEventByDedupeKey(
    provider: PaymentProvider,
    eventDedupeKey: string
  ): Promise<PaymentEvent | undefined>;
  createEvent(input: CreatePaymentEvent): Promise<PaymentEvent>;
}
