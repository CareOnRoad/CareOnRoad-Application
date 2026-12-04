export type CreateProviderPaymentInput = {
  orderCode: number;
  amount: number;
  description: string;
  returnUrl: string;
  cancelUrl: string;
  expiredAt?: number;
};

export type ProviderPaymentLink = {
  paymentLinkId: string;
  checkoutUrl: string;
  qrCode?: string;
  status: "PENDING" | "PAID" | "CANCELLED" | "EXPIRED" | "FAILED";
};

export type ProviderPaymentStatus = {
  paymentLinkId?: string;
  orderCode: number;
  amount: number;
  amountPaid?: number;
  currency: "VND";
  status: "PENDING" | "PAID" | "CANCELLED" | "EXPIRED" | "FAILED";
  /**
   * Transactions the provider reported for the order.
   *
   * `GET /v2/payment-requests/{id}` returns `data.transactions` as an
   * OBJECT MAP, not an array, so the client normalises it before it reaches
   * this type. Empty when the order has not been paid yet.
   */
  transactions?: ProviderTransaction[];
};

/**
 * A single provider-side transaction row.
 *
 * The provider fills only some of these fields, and it never fills
 * `counterAccount*` for banks outside MB / ACB / KienlongBank.
 */
export type ProviderTransaction = {
  reference?: string;
  accountNumber?: string;
  counterAccountName?: string;
  counterAccountNumber?: string;
  counterAccountBankId?: string;
  counterAccountBankName?: string;
  transactionDateTime?: string;
  amount?: number;
  description?: string;
};

export type VerifiedPaymentEvent =
  | {
      kind: "invalid";
      reason: string;
    }
  | {
      kind: "valid";
      eventDedupeKey: string;
      success: boolean;
      orderCode: number;
      amount: number;
      currency: string;
      paymentLinkId?: string;
      providerReference?: string;
      status: string;
      /**
       * Bank / payer metadata carried by the verified webhook.
       *
       * Empty strings are normalised to `undefined` so "the provider did not
       * send this" is never confused with "the provider sent an empty
       * value" (FR-034).
       */
      transactionMetadata?: ProviderTransactionMetadata;
      /**
       * The raw verified payload.
       *
       * Stored on the order so the admin console can show exactly what payOS
       * sent. It is NEVER written to audit, outbox, or server logs (FR-071).
       */
      rawPayload?: Record<string, unknown>;
    };

/**
 * Metadata a verified payOS event carries about the transfer itself.
 */
export type ProviderTransactionMetadata = {
  counterAccountName?: string;
  counterAccountNumber?: string;
  counterAccountBankId?: string;
  counterAccountBankName?: string;
  receiverAccountNumber?: string;
  receiverAccountName?: string;
  receiverBankName?: string;
  transferDescription?: string;
  providerReference?: string;
  paidAt?: Date;
  transactionDatetime?: Date;
};

export interface PaymentProviderClient {
  createPaymentLink(input: CreateProviderPaymentInput): Promise<ProviderPaymentLink>;
  cancelPaymentLink(input: {
    orderCode: number;
    cancellationReason: string;
  }): Promise<ProviderPaymentStatus>;
  getPaymentStatus(orderCode: number): Promise<ProviderPaymentStatus>;
  verifyWebhookPayload(payload: unknown): VerifiedPaymentEvent;
}
