import { randomUUID } from "node:crypto";
import { describe, expect, it } from "vitest";

import type {
  CreateProviderPaymentInput,
  PaymentProviderClient,
  ProviderPaymentLink,
  ProviderPaymentStatus,
  ProviderTransaction
} from "@/features/payments/payment-provider";

import { AdminPaymentTransactionService } from "../admin-payment-transaction.service";
import { createAdminPaymentTransactionRouteHandlers } from "../admin-payment-transaction.route-handlers";

import {
  ADMIN_USER_ID,
  createAdminRequest,
  createAdminRouteDependencies,
  expectApiError,
  RIDER_USER_ID
} from "./admin-route-test-helpers";

const now = new Date("2026-12-01T00:00:00.000Z");
const reason = { reason: "Administrator reconciles payOS transactions" };

function createHandlers(actorId: string = ADMIN_USER_ID, provider?: PaymentProviderClient) {
  const isAdmin = actorId === ADMIN_USER_ID;
  const dependencies = createAdminRouteDependencies({
    actor: {
      id: actorId,
      display_name: isAdmin ? "Admin" : "Rider",
      roles: isAdmin ? ["admin"] : ["rider"],
      status: "active"
    }
  });
  return createAdminPaymentTransactionRouteHandlers({
    authenticate: dependencies.authenticate,
    service: new AdminPaymentTransactionService(dependencies.unitOfWork, {
      now: () => now,
      createId: () => randomUUID(),
      ...(provider ? { providerFactory: () => provider } : {})
    })
  });
}

describe("admin payment transaction route handlers", () => {
  it("requires authentication on the list route", async () => {
    const handlers = createHandlers();
    await expectApiError(
      await handlers.list(createAdminRequest("/api/v1/admin/payments")),
      401,
      "UNAUTHORIZED"
    );
  });

  it("rejects a non-admin actor on the list route", async () => {
    const handlers = createHandlers(RIDER_USER_ID);
    await expectApiError(
      await handlers.list(
        createAdminRequest("/api/v1/admin/payments", { token: "valid-token" })
      ),
      403,
      "FORBIDDEN"
    );
  });

  it("rejects a missing idempotency key on the sync route", async () => {
    const handlers = createHandlers();
    await expectApiError(
      await handlers.syncPayos(
        createAdminRequest("/api/v1/admin/payments/sync-payos", {
          method: "POST",
          token: "valid-token",
          body: reason
        })
      ),
      400,
      "INVALID_INPUT"
    );
  });

  it("rejects a missing reason on the sync route", async () => {
    const handlers = createHandlers();
    await expectApiError(
      await handlers.syncPayos(
        createAdminRequest("/api/v1/admin/payments/sync-payos", {
          method: "POST",
          token: "valid-token",
          idempotencyKey: "sync-route-missing-reason",
          body: {}
        })
      ),
      400,
      "INVALID_INPUT"
    );
  });

  it("rejects a non-admin actor on the sync route", async () => {
    const handlers = createHandlers(RIDER_USER_ID);
    await expectApiError(
      await handlers.syncPayos(
        createAdminRequest("/api/v1/admin/payments/sync-payos", {
          method: "POST",
          token: "valid-token",
          idempotencyKey: "sync-route-nonadmin",
          body: reason
        })
      ),
      403,
      "FORBIDDEN"
    );
  });

  it("lists transactions with the shared page envelope", async () => {
    const handlers = createHandlers();
    const response = await handlers.list(
      createAdminRequest("/api/v1/admin/payments?limit=20", { token: "valid-token" })
    );

    expect(response.status).toBe(200);
    const body = await response.json();
    expect(body).toMatchObject({
      page: { limit: 20, has_more: false }
    });
    expect(Array.isArray(body.items)).toBe(true);
  });

  it("returns 404 for an unknown transaction id", async () => {
    const handlers = createHandlers();
    await expectApiError(
      await handlers.detail(
        createAdminRequest(`/api/v1/admin/payments/${randomUUID()}`, { token: "valid-token" }),
        randomUUID()
      ),
      404,
      "NOT_FOUND"
    );
  });

  it("runs the sync against a fake provider without touching the network", async () => {
    const provider = new FakeProvider();
    const handlers = createHandlers(ADMIN_USER_ID, provider);
    const response = await handlers.syncPayos(
      createAdminRequest("/api/v1/admin/payments/sync-payos", {
        method: "POST",
        token: "valid-token",
        idempotencyKey: "sync-route-ok",
        body: reason
      })
    );

    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toMatchObject({
      scanned: 0,
      updated: 0,
      skipped: 0,
      failed: 0,
      errors: []
    });
  });
});

class FakeProvider implements PaymentProviderClient {
  readonly calls: number[] = [];
  transactions: ProviderTransaction[] = [];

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
