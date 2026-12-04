import { describe, expect, it } from "vitest";

import type { VerifiedSupabaseIdentity } from "@/features/auth/auth.types";
import { InMemoryUnitOfWork } from "@/server/repositories/testing/in-memory-unit-of-work";

import type {
  CreateProviderPaymentInput,
  PaymentProviderClient,
  ProviderPaymentLink,
  ProviderPaymentStatus,
  VerifiedPaymentEvent
} from "../payment-provider";
import { PaymentService } from "../payment.service";

const riderId = "11111111-1111-4111-8111-111111111111";
const mechanicId = "22222222-2222-4222-8222-222222222222";
const motorcycleId = "44444444-4444-4444-8444-444444444444";
const requestId = "55555555-5555-4555-8555-555555555555";
const assignmentId = "66666666-6666-4666-8666-666666666666";
const quoteId = "77777777-7777-4777-8777-777777777777";
const now = new Date("2026-07-08T03:00:00.000Z");

describe("payOS transaction metadata on webhook", () => {
  it("writes every bank field onto the payment order", async () => {
    const provider = new FakeProvider();
    const unitOfWork = createUnitOfWork();
    const service = createPaymentService(unitOfWork, provider);
    const order = await service.createPaymentOrder(identity(riderId), { quote_id: quoteId }, "metadata-order-key");
    provider.nextWebhook = {
      kind: "valid",
      eventDedupeKey: "metadata-webhook",
      success: true,
      orderCode: order.provider_order_code,
      amount: order.amount,
      currency: "VND",
      status: "00",
      providerReference: "FT20260708001",
      transactionMetadata: {
        counterAccountName: "NGUYEN VAN A",
        counterAccountNumber: "0123456789",
        counterAccountBankId: "970422",
        counterAccountBankName: "MB BANK",
        receiverAccountNumber: "190020268888",
        receiverAccountName: "CAREONROAD MOTORCYCLE SERVICE",
        receiverBankName: "MB Bank",
        transferDescription: "COR100001",
        providerReference: "FT20260708001",
        paidAt: now,
        transactionDatetime: new Date("2026-07-08T03:30:00.000Z")
      },
      rawPayload: { data: { orderCode: order.provider_order_code } }
    };

    expect(await service.handlePayosWebhook({})).toMatchObject({ status: "succeeded" });

    const stored = unitOfWork.snapshot().paymentOrders[0]!;
    expect(stored.counterAccountName).toBe("NGUYEN VAN A");
    expect(stored.counterAccountNumber).toBe("0123456789");
    expect(stored.counterAccountBankId).toBe("970422");
    expect(stored.counterAccountBankName).toBe("MB BANK");
    expect(stored.receiverAccountNumber).toBe("190020268888");
    expect(stored.receiverAccountName).toBe("CAREONROAD MOTORCYCLE SERVICE");
    expect(stored.receiverBankName).toBe("MB Bank");
    expect(stored.transferDescription).toBe("COR100001");
    expect(stored.providerReference).toBe("FT20260708001");
    expect(stored.paidAt).toEqual(now);
    expect(stored.transactionDatetime).toEqual(new Date("2026-07-08T03:30:00.000Z"));
    expect(stored.rawWebhookPayload).toMatchObject({ data: { orderCode: order.provider_order_code } });
    // Trạng thái thanh toán không đổi vì việc ghi metadata (FR-032).
    expect(stored.status).toBe("succeeded");
  });

  it("never writes bank metadata when the signature is invalid", async () => {
    const provider = new FakeProvider();
    const unitOfWork = createUnitOfWork();
    const service = createPaymentService(unitOfWork, provider);
    await service.createPaymentOrder(identity(riderId), { quote_id: quoteId }, "invalid-signature-key");
    provider.nextWebhook = { kind: "invalid", reason: "invalid_signature" };

    await expect(service.handlePayosWebhook({})).rejects.toMatchObject({
      errorCode: "UNAUTHORIZED"
    });

    const stored = unitOfWork.snapshot().paymentOrders[0]!;
    expect(stored.counterAccountName).toBeUndefined();
    expect(stored.counterAccountNumber).toBeUndefined();
    expect(stored.receiverAccountNumber).toBeUndefined();
    expect(stored.rawWebhookPayload).toBeUndefined();
    expect(stored.status).toBe("pending");
  });

  it("captures the masked payer identity when the order is created", async () => {
    const provider = new FakeProvider();
    const unitOfWork = createUnitOfWork();
    const service = createPaymentService(unitOfWork, provider);

    await service.createPaymentOrder(
      { ...identity(riderId), email: "rider1@gmail.com" },
      { quote_id: quoteId },
      "payer-identity-key"
    );

    const stored = unitOfWork.snapshot().paymentOrders[0]!;
    expect(stored.payerEmail).toBe("r***@gmail.com");
    expect(stored.payerDisplayName).toBe("Rider One");
    expect(stored.payerPhoneMasked).toBe("***1234");
    // Email đầy đủ KHÔNG bao giờ chạm database (FR-028).
    expect(JSON.stringify(unitOfWork.snapshot().paymentOrders)).not.toContain(
      "rider1@gmail.com"
    );
  });

  it("does not overwrite existing metadata with empty values on a later sync", async () => {
    const provider = new FakeProvider();
    const unitOfWork = createUnitOfWork();
    const service = createPaymentService(unitOfWork, provider);
    const order = await service.createPaymentOrder(identity(riderId), { quote_id: quoteId }, "no-overwrite-key");
    provider.nextWebhook = {
      kind: "valid",
      eventDedupeKey: "first-webhook",
      success: true,
      orderCode: order.provider_order_code,
      amount: order.amount,
      currency: "VND",
      status: "00",
      transactionMetadata: {
        counterAccountNumber: "0123456789",
        counterAccountBankName: "MB BANK"
      }
    };
    await service.handlePayosWebhook({});

    // Lần đồng bộ sau KHÔNG có trường nào có giá trị.
    provider.nextWebhook = {
      kind: "valid",
      eventDedupeKey: "second-webhook",
      success: true,
      orderCode: order.provider_order_code,
      amount: order.amount,
      currency: "VND",
      status: "00",
      transactionMetadata: {}
    };
    await service.handlePayosWebhook({});

    const stored = unitOfWork.snapshot().paymentOrders[0]!;
    expect(stored.counterAccountNumber).toBe("0123456789");
    expect(stored.counterAccountBankName).toBe("MB BANK");
  });

  it("never writes the receiver account number or the raw payload to audit or outbox", async () => {
    const provider = new FakeProvider();
    const unitOfWork = createUnitOfWork();
    const service = createPaymentService(unitOfWork, provider);
    const order = await service.createPaymentOrder(identity(riderId), { quote_id: quoteId }, "no-audit-leak-key");
    provider.nextWebhook = {
      kind: "valid",
      eventDedupeKey: "audit-leak-webhook",
      success: true,
      orderCode: order.provider_order_code,
      amount: order.amount,
      currency: "VND",
      status: "00",
      transactionMetadata: {
        counterAccountNumber: "0123456789",
        receiverAccountNumber: "190020268888",
        receiverAccountName: "CAREONROAD MOTORCYCLE SERVICE",
        receiverBankName: "MB Bank"
      },
      rawPayload: { data: { orderCode: order.provider_order_code } }
    };
    await service.handlePayosWebhook({});

    const snapshot = unitOfWork.snapshot();
    const audit = JSON.stringify(snapshot.auditLogs);
    const outbox = JSON.stringify(snapshot.outboxEvents);
    expect(audit).not.toContain("190020268888");
    expect(audit).not.toContain("0123456789");
    expect(audit).not.toContain("CAREONROAD MOTORCYCLE SERVICE");
    expect(outbox).not.toContain("190020268888");
    expect(outbox).not.toContain("0123456789");
    expect(outbox).not.toContain("CAREONROAD MOTORCYCLE SERVICE");
  });
});

class FakeProvider implements PaymentProviderClient {
  nextWebhook?: VerifiedPaymentEvent;

  async createPaymentLink(input: CreateProviderPaymentInput): Promise<ProviderPaymentLink> {
    return {
      paymentLinkId: `link-${input.orderCode}`,
      checkoutUrl: `https://pay.payos.vn/web/link-${input.orderCode}`,
      qrCode: `qr-${input.orderCode}`,
      status: "PENDING"
    };
  }

  async cancelPaymentLink(input: {
    orderCode: number;
    cancellationReason: string;
  }): Promise<ProviderPaymentStatus> {
    return { orderCode: input.orderCode, amount: 150000, currency: "VND", status: "CANCELLED" };
  }

  async getPaymentStatus(orderCode: number): Promise<ProviderPaymentStatus> {
    return { orderCode, amount: 150000, amountPaid: 150000, currency: "VND", status: "PAID" };
  }

  verifyWebhookPayload(): VerifiedPaymentEvent {
    return this.nextWebhook ?? { kind: "invalid", reason: "missing_fixture" };
  }
}

function createPaymentService(unitOfWork: InMemoryUnitOfWork, provider: FakeProvider) {
  return new PaymentService(unitOfWork, {
    now: () => now,
    providerFactory: () => provider,
    returnUrl: () => "https://example.test/payment/return",
    cancelUrl: () => "https://example.test/payment/cancel"
  });
}

function createUnitOfWork() {
  return new InMemoryUnitOfWork({
    users: [
      { id: riderId, status: "active" as const, displayName: "Rider One", phoneMasked: "***1234", createdAt: now, updatedAt: now },
      { id: mechanicId, status: "active" as const, createdAt: now, updatedAt: now }
    ],
    userRoles: [
      { userId: riderId, role: "rider" },
      { userId: mechanicId, role: "mechanic" }
    ],
    motorcycles: [
      { id: motorcycleId, riderId, brandText: "Honda", modelText: "Wave", createdAt: now, updatedAt: now }
    ],
    serviceRequests: [
      {
        id: requestId,
        requestCode: "COR-MOB-20260708-1",
        riderId,
        motorcycleId,
        serviceType: "mobile_repair",
        problemDescription: "Xe hong.",
        status: "awaiting_payment",
        priority: "normal",
        createdAt: now,
        updatedAt: now
      }
    ],
    assignments: [
      {
        id: assignmentId,
        requestId,
        mechanicId,
        acceptedCandidateId: "88888888-8888-4888-8888-888888888888",
        status: "awaiting_payment",
        acceptedAt: now,
        createdAt: now,
        updatedAt: now
      }
    ],
    quotes: [
      {
        id: quoteId,
        requestId,
        assignmentId,
        version: 1,
        status: "approved",
        currency: "VND",
        subtotalAmount: 150000,
        discountAmount: 0,
        totalAmount: 150000,
        createdBy: mechanicId,
        createdAt: now,
        respondedAt: now,
        lines: []
      }
    ]
  });
}

function identity(subject: string): VerifiedSupabaseIdentity {
  return {
    subject,
    issuer: "https://example.test",
    audience: ["authenticated"]
  };
}
