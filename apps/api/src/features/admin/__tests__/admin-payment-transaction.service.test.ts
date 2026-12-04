import { randomUUID } from "node:crypto";
import { describe, expect, it } from "vitest";

import type { VerifiedSupabaseIdentity } from "@/features/auth/auth.types";
import type {
  CreateProviderPaymentInput,
  PaymentProviderClient,
  ProviderPaymentLink,
  ProviderPaymentStatus,
  ProviderTransaction
} from "@/features/payments/payment-provider";
import type { PayosReceiverAccount } from "@/features/payments/payos-receiver";
import { InMemoryUnitOfWork } from "@/server/repositories/testing/in-memory-unit-of-work";

import { AdminPaymentTransactionService } from "../admin-payment-transaction.service";

const now = new Date("2026-12-01T00:00:00.000Z");
const admin = randomUUID();
const rider = randomUUID();
const identity = (subject: string): VerifiedSupabaseIdentity => ({
  subject,
  issuer: "test",
  audience: ["authenticated"]
});

const repairOrderId = randomUUID();
const subscriptionId = randomUUID();
const requestId = randomUUID();
const quoteId = randomUUID();
const assignmentId = randomUUID();

function createUnitOfWork() {
  return new InMemoryUnitOfWork({
    users: [
      { id: admin, status: "active", createdAt: now, updatedAt: now },
      {
        id: rider,
        status: "active",
        displayName: "Rider One",
        phoneMasked: "***1234",
        createdAt: now,
        updatedAt: now
      }
    ],
    userRoles: [
      { userId: admin, role: "admin" },
      { userId: rider, role: "rider" }
    ],
    serviceRequests: [
      {
        id: requestId,
        requestCode: "COR-MOB-20261101-1",
        riderId: rider,
        motorcycleId: randomUUID(),
        serviceType: "mobile_repair",
        problemDescription: "Xe hong.",
        status: "awaiting_payment",
        priority: "normal",
        createdAt: now,
        updatedAt: now
      }
    ],
    paymentOrders: [
      {
        id: repairOrderId,
        quoteId,
        requestId,
        assignmentId,
        riderId: rider,
        provider: "payos",
        providerOrderCode: 1001,
        status: "succeeded",
        currency: "VND",
        amount: 250000,
        description: "COR-MOB-20261101-1",
        payerDisplayName: "Rider One",
        payerEmail: "r***@gmail.com",
        createdAt: now,
        updatedAt: now,
        succeededAt: now
      }
    ],
    planSubscriptions: [
      {
        id: subscriptionId,
        userId: rider,
        planCode: "advance",
        source: "self_purchase",
        provider: "payos",
        providerOrderCode: 1002,
        status: "succeeded",
        currency: "VND",
        amount: 10000,
        periodDays: 30,
        nonRefundableAcknowledged: true,
        payerEmail: "r***@gmail.com",
        // Đơn gói đã có metadata người chuyển nên KHÔNG phải ứng viên backfill.
        counterAccountNumber: "0111222333",
        createdAt: now,
        updatedAt: now,
        succeededAt: now
      }
    ]
  });
}

function createService(
  unitOfWork: InMemoryUnitOfWork,
  provider?: PaymentProviderClient,
  receiverAccount?: PayosReceiverAccount
) {
  return new AdminPaymentTransactionService(unitOfWork, {
    now: () => now,
    createId: () => randomUUID(),
    ...(provider ? { providerFactory: () => provider } : {}),
    ...(receiverAccount ? { receiverAccount } : {})
  });
}

class FakeProvider implements PaymentProviderClient {
  readonly calls: number[] = [];
  transactions: ProviderTransaction[] = [];
  failForOrderCodes: number[] = [];

  async createPaymentLink(input: CreateProviderPaymentInput): Promise<ProviderPaymentLink> {
    return {
      paymentLinkId: `link-${input.orderCode}`,
      checkoutUrl: "https://pay.payos.vn/web/1",
      qrCode: "qr",
      status: "PENDING"
    };
  }

  async cancelPaymentLink(input: {
    orderCode: number;
    cancellationReason: string;
  }): Promise<ProviderPaymentStatus> {
    return { orderCode: input.orderCode, amount: 0, currency: "VND", status: "CANCELLED" };
  }

  async getPaymentStatus(orderCode: number): Promise<ProviderPaymentStatus> {
    this.calls.push(orderCode);
    if (this.failForOrderCodes.includes(orderCode)) {
      throw new Error("provider exploded");
    }
    return {
      orderCode,
      amount: 250000,
      amountPaid: 250000,
      currency: "VND",
      status: "PAID",
      ...(this.transactions.length ? { transactions: this.transactions } : {})
    };
  }

  verifyWebhookPayload() {
    return { kind: "invalid" as const, reason: "not_used" };
  }
}

describe("AdminPaymentTransactionService.list", () => {
  it("merges repair payments and plan subscriptions into one list", async () => {
    const unitOfWork = createUnitOfWork();
    const service = createService(unitOfWork);

    const result = await service.list(identity(admin), { limit: 20 });

    expect(result.items).toHaveLength(2);
    const kinds = result.items.map((item) => (item as { kind: string }).kind).sort();
    expect(kinds).toEqual(["plan_subscription", "repair_payment"]);
  });

  it("filters by kind, status and plan code", async () => {
    const unitOfWork = createUnitOfWork();
    const service = createService(unitOfWork);

    const repairs = await service.list(identity(admin), { kind: "repair_payment" });
    expect(repairs.items).toHaveLength(1);
    expect(repairs.items[0]).toMatchObject({ kind: "repair_payment" });

    const succeeded = await service.list(identity(admin), { status: "succeeded" });
    expect(succeeded.items).toHaveLength(2);

    const pending = await service.list(identity(admin), { status: "pending" });
    expect(pending.items).toHaveLength(0);

    const vip = await service.list(identity(admin), { plan_code: "vip" });
    expect(vip.items).toHaveLength(0);

    const advance = await service.list(identity(admin), { plan_code: "advance" });
    expect(advance.items).toHaveLength(1);
  });

  it("searches across order code, request code and masked payer email", async () => {
    const unitOfWork = createUnitOfWork();
    const service = createService(unitOfWork);

    const byOrderCode = await service.list(identity(admin), { search: "1001" });
    expect(byOrderCode.items).toHaveLength(1);

    const byRequestCode = await service.list(identity(admin), { search: "COR-MOB" });
    expect(byRequestCode.items).toHaveLength(1);

    const byEmail = await service.list(identity(admin), { search: "r***@gmail.com" });
    expect(byEmail.items).toHaveLength(2);
  });

  it("paginates with a forward-only cursor", async () => {
    const unitOfWork = createUnitOfWork();
    const service = createService(unitOfWork);

    const first = await service.list(identity(admin), { limit: 1 });
    expect(first.items).toHaveLength(1);
    expect(first.page.has_more).toBe(true);
    expect(first.page.next_cursor).toBeTruthy();

    const second = await service.list(identity(admin), {
      limit: 1,
      cursor: first.page.next_cursor
    });
    expect(second.items).toHaveLength(1);
    expect(second.page.has_more).toBe(false);
    expect(second.items[0]).not.toMatchObject({ id: first.items[0] });
  });

  it("never returns the raw webhook payload at list level", async () => {
    const unitOfWork = createUnitOfWork();
    const service = createService(unitOfWork);
    unitOfWork.execute(async (repositories) =>
      repositories.payments.updateTransactionMetadata({
        id: repairOrderId,
        updatedAt: now,
        metadata: {
          rawWebhookPayload: { data: { orderCode: 1001 } },
          counterAccountNumber: "0123456789"
        }
      })
    );

    const result = await service.list(identity(admin), { kind: "repair_payment" });
    expect(result.items[0]).not.toHaveProperty("raw_webhook_payload");
    expect(result.items[0]).toMatchObject({
      sender: { account_number: "0123456789" }
    });
  });

  it("rejects a non-admin actor", async () => {
    const unitOfWork = createUnitOfWork();
    const service = createService(unitOfWork);

    await expect(service.list(identity(rider), {})).rejects.toMatchObject({ status: 403 });
  });

  it("rejects an invalid cursor", async () => {
    const unitOfWork = createUnitOfWork();
    const service = createService(unitOfWork);

    await expect(service.list(identity(admin), { cursor: "not-a-cursor" })).rejects.toMatchObject({
      status: 400
    });
  });
});

describe("AdminPaymentTransactionService.detail", () => {
  it("returns the raw webhook payload and the full relation keys", async () => {
    const unitOfWork = createUnitOfWork();
    const service = createService(unitOfWork);
    await unitOfWork.execute(async (repositories) =>
      repositories.payments.updateTransactionMetadata({
        id: repairOrderId,
        updatedAt: now,
        metadata: { rawWebhookPayload: { data: { orderCode: 1001 } } }
      })
    );

    const detail = await service.detail(identity(admin), repairOrderId);

    expect(detail).toMatchObject({
      id: repairOrderId,
      kind: "repair_payment",
      request_id: requestId,
      assignment_id: assignmentId,
      quote_id: quoteId,
      rider_id: rider,
      raw_webhook_payload: { data: { orderCode: 1001 } }
    });
  });

  it("finds a plan subscription by id", async () => {
    const unitOfWork = createUnitOfWork();
    const service = createService(unitOfWork);

    const detail = await service.detail(identity(admin), subscriptionId);
    expect(detail).toMatchObject({
      kind: "plan_subscription",
      user_id: rider,
      plan_code: "advance"
    });
  });

  it("returns 404 for an unknown id", async () => {
    const unitOfWork = createUnitOfWork();
    const service = createService(unitOfWork);

    await expect(service.detail(identity(admin), randomUUID())).rejects.toMatchObject({
      status: 404
    });
  });

  it("rejects an invalid id", async () => {
    const unitOfWork = createUnitOfWork();
    const service = createService(unitOfWork);

    await expect(service.detail(identity(admin), "not-a-uuid")).rejects.toMatchObject({
      status: 400
    });
  });
});

describe("AdminPaymentTransactionService — legacy orders (before the upgrade)", () => {
  const receiver: PayosReceiverAccount = {
    accountNumber: "0123456789",
    accountName: "CAREONROAD MOTORCYCLE SERVICE",
    bankName: "MB Bank"
  };

  it("falls back to the environment receiver account when the order has none", async () => {
    // Đơn cũ: `receiver_account_number` NULL trong DB vì lúc tạo đơn env chưa
    // được cấu hình. Cột "Người nhận" phải vẫn hiện đúng tài khoản nhận
    // tiền hiện tại, thay vì một dấu gạch.
    const unitOfWork = createUnitOfWork();
    const service = createService(unitOfWork, undefined, receiver);

    const result = await service.list(identity(admin), { kind: "repair_payment" });

    expect(result.items[0]).toMatchObject({
      receiver_account_number: "0123456789",
      receiver_account_name: "CAREONROAD MOTORCYCLE SERVICE",
      receiver_bank_name: "MB Bank"
    });
  });

  it("prefers the stored snapshot over the environment", async () => {
    // Bản chụp trong DB là lịch sử của đơn đó; env là cấu hình HIỆN TẠI.
    // Khi cả hai có, bản chụp phải thắng — nếu không, một đơn cũ sẽ bị gán
    // nhầm tài khoản nhận của hôm nay.
    const unitOfWork = createUnitOfWork();
    await unitOfWork.execute(async (repositories) =>
      repositories.payments.updateTransactionMetadata({
        id: repairOrderId,
        updatedAt: now,
        metadata: { receiverAccountNumber: "99998888" }
      })
    );
    const service = createService(unitOfWork, undefined, receiver);

    const result = await service.list(identity(admin), { kind: "repair_payment" });

    expect(result.items[0]).toMatchObject({
      receiver_account_number: "99998888"
    });
  });

  it("leaves the receiver empty when neither the row nor the env knows it", async () => {
    const unitOfWork = createUnitOfWork();
    const service = createService(unitOfWork);

    const result = await service.list(identity(admin), { kind: "repair_payment" });

    expect(result.items[0]).not.toHaveProperty("receiver_account_number");
  });

  it("falls back to the linked CareOnRoad account when the payer snapshot is missing", async () => {
    // Đơn cũ: `payer_display_name` NULL (tạo trước khi có cột snapshot).
    // Backend phải lấy `display_name` + `phone_masked` từ `app_users` qua
    // `rider_id` / `user_id` để admin vẫn đối chiếu được.
    const unitOfWork = createUnitOfWork();
    const service = createService(unitOfWork);

    const result = await service.list(identity(admin), { kind: "plan_subscription" });

    expect(result.items[0]).toMatchObject({
      buyer: {
        display_name: "Rider One",
        phone_masked: "***1234"
      }
    });
  });

  it("writes the environment receiver account back during a payOS sync", async () => {
    // Nút "Đồng bộ dữ liệu từ PayOS" phải cập nhật LUÔN các cột người nhận,
    // để đơn cũ tự dần được chuẩn hoá trong DB.
    const unitOfWork = createUnitOfWork();
    const provider = new FakeProvider();
    provider.transactions = [{ counterAccountNumber: "9988776655" }];
    const service = createService(unitOfWork, provider, receiver);

    await service.syncPayos(
      identity(admin),
      { reason: "backfill legacy orders" },
      "sync-key-receiver"
    );

    const stored = unitOfWork.snapshot().paymentOrders[0]!;
    expect(stored.receiverAccountNumber).toBe("0123456789");
    expect(stored.receiverAccountName).toBe("CAREONROAD MOTORCYCLE SERVICE");
    expect(stored.receiverBankName).toBe("MB Bank");
  });

  it("never writes the receiver account into the audit log", async () => {
    const unitOfWork = createUnitOfWork();
    const provider = new FakeProvider();
    provider.transactions = [{ counterAccountNumber: "9988776655" }];
    const service = createService(unitOfWork, provider, receiver);

    await service.syncPayos(
      identity(admin),
      { reason: "backfill legacy orders" },
      "sync-key-receiver-audit"
    );

    const audit = unitOfWork
      .snapshot()
      .auditLogs.find((row) => row.action === "payment.provider.sync");
    const serialized = JSON.stringify(audit);
    expect(serialized).not.toContain("0123456789");
    expect(serialized).not.toContain("CAREONROAD MOTORCYCLE SERVICE");
  });
});

describe("AdminPaymentTransactionService.syncPayos", () => {
  it("backfills sender metadata for orders without a webhook", async () => {
    const unitOfWork = createUnitOfWork();
    const provider = new FakeProvider();
    provider.transactions = [
      {
        counterAccountName: "TRAN VAN B",
        counterAccountNumber: "9988776655",
        counterAccountBankId: "970422",
        counterAccountBankName: "MB BANK",
        reference: "FT20261101001",
        description: "COR-MOB-20261101-1",
        transactionDateTime: "2026-11-01 10:30:00"
      }
    ];
    const service = createService(unitOfWork, provider);

    const report = await service.syncPayos(
      identity(admin),
      { reason: "backfill legacy orders" },
      "sync-key-1"
    );

    expect(report).toMatchObject({ scanned: 1, updated: 1, skipped: 0, failed: 0 });
    expect(provider.calls).toEqual([1001]);

    const stored = unitOfWork.snapshot().paymentOrders[0]!;
    expect(stored.counterAccountName).toBe("TRAN VAN B");
    expect(stored.counterAccountNumber).toBe("9988776655");
    expect(stored.counterAccountBankId).toBe("970422");
    expect(stored.counterAccountBankName).toBe("MB BANK");
    expect(stored.providerReference).toBe("FT20261101001");
    expect(stored.transferDescription).toBe("COR-MOB-20261101-1");
    expect(stored.transactionDatetime).toEqual(new Date("2026-11-01T03:30:00.000Z"));
  });

  it("backfills plan subscriptions as well as repair payments", async () => {
    // Fixture riêng: đơn sửa chữa ĐÃ có metadata (không phải ứng viên), đơn
    // gói thì CHƯA có (ứng viên hợp lệ).
    const unitOfWork = createUnitOfWork();
    await unitOfWork.execute(async (repositories) => {
      await repositories.payments.updateTransactionMetadata({
        id: repairOrderId,
        updatedAt: now,
        metadata: { counterAccountNumber: "0123456789" }
      });
      await repositories.subscriptions.updateTransactionMetadata({
        id: subscriptionId,
        updatedAt: now,
        metadata: { counterAccountNumber: "" }
      });
    });
    const provider = new FakeProvider();
    provider.transactions = [{ counterAccountNumber: "5566778899" }];
    const service = createService(unitOfWork, provider);

    const report = await service.syncPayos(
      identity(admin),
      { reason: "backfill legacy orders" },
      "sync-key-subscription"
    );

    expect(report).toMatchObject({ scanned: 1, updated: 1, failed: 0 });
    expect(provider.calls).toEqual([1002]);
    const subscription = unitOfWork.snapshot().planSubscriptions[0]!;
    expect(subscription.counterAccountNumber).toBe("5566778899");
    // Trạng thái thanh toán KHÔNG đổi khi backfill metadata.
    expect(subscription.status).toBe("succeeded");
  });

  it("never changes the payment status while backfilling", async () => {
    const unitOfWork = createUnitOfWork();
    const provider = new FakeProvider();
    provider.transactions = [{ counterAccountNumber: "9988776655" }];
    const service = createService(unitOfWork, provider);

    await service.syncPayos(
      identity(admin),
      { reason: "backfill legacy orders" },
      "sync-key-status"
    );

    const stored = unitOfWork.snapshot().paymentOrders[0]!;
    expect(stored.status).toBe("succeeded");
  });

  it("is idempotent for the same idempotency key", async () => {
    const unitOfWork = createUnitOfWork();
    const provider = new FakeProvider();
    provider.transactions = [{ counterAccountNumber: "9988776655" }];
    const service = createService(unitOfWork, provider);

    const first = await service.syncPayos(
      identity(admin),
      { reason: "backfill legacy orders" },
      "sync-key-idem"
    );
    const second = await service.syncPayos(
      identity(admin),
      { reason: "backfill legacy orders" },
      "sync-key-idem"
    );

    expect(second).toEqual(first);
    // Đơn đã có metadata không còn là ứng viên nên lần gọi provider lặp lại
    // không xảy ra.
    expect(provider.calls).toHaveLength(1);
  });

  it("isolates a provider failure and reports a sanitized error code", async () => {
    const unitOfWork = createUnitOfWork();
    const provider = new FakeProvider();
    provider.failForOrderCodes = [1001];
    const service = createService(unitOfWork, provider);

    const report = await service.syncPayos(
      identity(admin),
      { reason: "backfill legacy orders" },
      "sync-key-fail"
    );

    expect(report).toMatchObject({ scanned: 1, updated: 0, failed: 1 });
    expect(report.errors).toEqual([{ order_code: 1001, error_code: "provider_unavailable" }]);
    expect(JSON.stringify(report.errors)).not.toContain("provider exploded");
  });

  it("skips orders that already have sender metadata", async () => {
    const unitOfWork = createUnitOfWork();
    const provider = new FakeProvider();
    const service = createService(unitOfWork, provider);

    const report = await service.syncPayos(
      identity(admin),
      { reason: "backfill legacy orders" },
      "sync-key-skip"
    );

    // Chỉ đơn sửa chữa (chưa có metadata) là ứng viên; đơn gói đã có
    // metadata nên KHÔNG được gọi provider.
    expect(report).toMatchObject({ scanned: 1, updated: 0, skipped: 1, failed: 0 });
    expect(provider.calls).toEqual([1001]);
    const subscription = unitOfWork.snapshot().planSubscriptions[0]!;
    expect(subscription.counterAccountNumber).toBe("0111222333");
  });

  it("requires a reason", async () => {
    const unitOfWork = createUnitOfWork();
    const service = createService(unitOfWork, new FakeProvider());

    await expect(
      service.syncPayos(identity(admin), {}, "sync-key-no-reason")
    ).rejects.toMatchObject({ status: 400 });
  });

  it("rejects a non-admin actor", async () => {
    const unitOfWork = createUnitOfWork();
    const service = createService(unitOfWork, new FakeProvider());

    await expect(
      service.syncPayos(identity(rider), { reason: "not allowed here" }, "sync-key-nonadmin")
    ).rejects.toMatchObject({ status: 403 });
  });

  it("records an audit action without account numbers or payloads", async () => {
    const unitOfWork = createUnitOfWork();
    const provider = new FakeProvider();
    provider.transactions = [
      {
        counterAccountNumber: "9988776655",
        counterAccountName: "TRAN VAN B"
      }
    ];
    const service = createService(unitOfWork, provider);

    await service.syncPayos(
      identity(admin),
      { reason: "backfill legacy orders" },
      "sync-key-audit"
    );

    const audit = unitOfWork
      .snapshot()
      .auditLogs.find((row) => row.action === "payment.provider.sync");
    expect(audit).toBeDefined();
    expect(audit?.adminReason).toBe("backfill legacy orders");
    const serialized = JSON.stringify(audit);
    expect(serialized).not.toContain("9988776655");
    expect(serialized).not.toContain("TRAN VAN B");
  });
});
