import { createHmac } from "node:crypto";

import { expect, it } from "vitest";

import { PayosClient } from "../payos.client";
import {
  maskEmail,
  parsePayosTransactionDateTime,
  readPayosTransactionMetadata,
  readPayosTransactions
} from "../payos-metadata";

const CHECKSUM_KEY = "test-checksum";

function sign(data: Record<string, unknown>): string {
  return createHmac("sha256", CHECKSUM_KEY)
    .update(
      Object.keys(data)
        .sort()
        .map((key) => `${key}=${data[key] ?? ""}`)
        .join("&")
    )
    .digest("hex");
}

function clientWith(overrides: Record<string, string> = {}, fetcher?: typeof fetch) {
  return new PayosClient(
    {
      PAYMENTS_ENABLED: "true",
      PAYOS_CLIENT_ID: "test",
      PAYOS_API_KEY: "test",
      PAYOS_CHECKSUM_KEY: CHECKSUM_KEY,
      ...overrides
    },
    fetcher
  );
}

it("extracts every bank field from a verified webhook payload", () => {
  const data = {
    orderCode: 100001,
    amount: 160000,
    currency: "VND",
    code: "00",
    reference: "FT20261204001",
    paymentLinkId: "link-1",
    counterAccountName: "NGUYEN VAN A",
    counterAccountNumber: "0123456789",
    counterAccountBankId: "970422",
    counterAccountBankName: "MB BANK",
    description: "COR100001",
    transactionDateTime: "2026-12-04 10:30:00"
  };
  const client = clientWith();
  const event = client.verifyWebhookPayload({
    success: true,
    data,
    signature: sign(data)
  });

  expect(event.kind).toBe("valid");
  if (event.kind !== "valid") return;
  expect(event.transactionMetadata).toMatchObject({
    counterAccountName: "NGUYEN VAN A",
    counterAccountNumber: "0123456789",
    counterAccountBankId: "970422",
    counterAccountBankName: "MB BANK",
    transferDescription: "COR100001",
    providerReference: "FT20261204001"
  });
  // "2026-12-04 10:30:00" Asia/Ho_Chi_Minh === "2026-12-04T03:30:00.000Z"
  expect(event.transactionMetadata?.transactionDatetime?.toISOString()).toBe(
    "2026-12-04T03:30:00.000Z"
  );
  expect(event.rawPayload).toBeDefined();
});

it("normalises empty provider strings to undefined instead of storing them", () => {
  const data = {
    orderCode: 100002,
    amount: 1000,
    currency: "VND",
    code: "00",
    counterAccountName: "",
    counterAccountNumber: "   ",
    counterAccountBankId: "",
    counterAccountBankName: ""
  };
  const client = clientWith();
  const event = client.verifyWebhookPayload({
    success: true,
    data,
    signature: sign(data)
  });

  expect(event.kind).toBe("valid");
  if (event.kind !== "valid") return;
  expect(event.transactionMetadata?.counterAccountName).toBeUndefined();
  expect(event.transactionMetadata?.counterAccountNumber).toBeUndefined();
  expect(event.transactionMetadata?.counterAccountBankId).toBeUndefined();
  expect(event.transactionMetadata?.counterAccountBankName).toBeUndefined();
});

it("carries the configured receiver account number into the webhook metadata", () => {
  const data = { orderCode: 100003, amount: 1000, currency: "VND", code: "00" };
  const client = clientWith({ PAYOS_RECEIVER_ACCOUNT_NUMBER: "1900 2026 8888" });
  const event = client.verifyWebhookPayload({
    success: true,
    data,
    signature: sign(data)
  });

  expect(event.kind).toBe("valid");
  if (event.kind !== "valid") return;
  expect(event.transactionMetadata?.receiverAccountNumber).toBe("1900 2026 8888");
});

it("omits the receiver account number when it is not configured", () => {
  const data = { orderCode: 100004, amount: 1000, currency: "VND", code: "00" };
  const client = clientWith();
  const event = client.verifyWebhookPayload({
    success: true,
    data,
    signature: sign(data)
  });

  expect(event.kind).toBe("valid");
  if (event.kind !== "valid") return;
  expect(event.transactionMetadata?.receiverAccountNumber).toBeUndefined();
});

it("rejects a webhook whose signature does not match", () => {
  const client = clientWith();
  const event = client.verifyWebhookPayload({
    success: true,
    data: { orderCode: 100005, amount: 1000, currency: "VND", code: "00" },
    signature: "not-a-signature"
  });
  expect(event).toEqual({ kind: "invalid", reason: "invalid_signature" });
});

it("reads provider transactions from the object map payOS actually returns", async () => {
  const client = clientWith({}, async () =>
    Response.json({
      code: "00",
      data: {
        id: "link-2",
        orderCode: 100006,
        amount: 160000,
        amountPaid: 160000,
        status: "PAID",
        transactions: {
          "0": {
            reference: "FT-2",
            accountNumber: "190020268888",
            counterAccountName: "TRAN THI B",
            counterAccountNumber: "0123456789",
            counterAccountBankId: "970422",
            counterAccountBankName: "MB BANK",
            transactionDateTime: "2026-12-04 11:00:00",
            amount: 160000,
            description: "COR100006"
          }
        }
      }
    })
  );

  const status = await client.getPaymentStatus(100006);
  expect(status.transactions).toHaveLength(1);
  expect(status.transactions?.[0]).toMatchObject({
    reference: "FT-2",
    accountNumber: "190020268888",
    counterAccountName: "TRAN THI B",
    counterAccountBankName: "MB BANK",
    amount: 160000
  });
});

it("returns no transactions when payOS reports an unpaid order", async () => {
  const client = clientWith({}, async () =>
    Response.json({
      code: "00",
      data: { id: "link-3", orderCode: 100007, amount: 160000, status: "PENDING", transactions: {} }
    })
  );

  const status = await client.getPaymentStatus(100007);
  expect(status.transactions).toBeUndefined();
});

it("parses a Vietnam-time transaction timestamp into UTC", () => {
  expect(
    parsePayosTransactionDateTime("2026-12-04 10:30:00")?.toISOString()
  ).toBe("2026-12-04T03:30:00.000Z");
  expect(
    parsePayosTransactionDateTime("2026-12-04 10:30")?.toISOString()
  ).toBe("2026-12-04T03:30:00.000Z");
});

it("returns undefined for a malformed transaction timestamp", () => {
  expect(parsePayosTransactionDateTime("not-a-date")).toBeUndefined();
  expect(parsePayosTransactionDateTime("")).toBeUndefined();
  expect(parsePayosTransactionDateTime(undefined)).toBeUndefined();
  expect(parsePayosTransactionDateTime("2026-13-45 99:99:99")).toBeUndefined();
});

it("masks an email address for the payer_email column", () => {
  expect(maskEmail("rider1@gmail.com")).toBe("r***@gmail.com");
  expect(maskEmail("a.b@careonroad.vn")).toBe("a***@careonroad.vn");
  expect(maskEmail("")).toBeUndefined();
  expect(maskEmail("not-an-email")).toBeUndefined();
  expect(maskEmail("@gmail.com")).toBeUndefined();
});

it("reads metadata from an arbitrary payload object", () => {
  const metadata = readPayosTransactionMetadata(
    { counterAccountNumber: "0123456789" },
    { receiverAccountNumber: "190020268888", receivedAt: new Date("2026-12-04T00:00:00Z") }
  );
  expect(metadata.counterAccountNumber).toBe("0123456789");
  expect(metadata.receiverAccountNumber).toBe("190020268888");
  expect(metadata.paidAt?.toISOString()).toBe("2026-12-04T00:00:00.000Z");
});

it("normalises an array-shaped transactions payload too", () => {
  expect(readPayosTransactions([{ reference: "FT-3" }])).toHaveLength(1);
  expect(readPayosTransactions(undefined)).toEqual([]);
  expect(readPayosTransactions({})).toEqual([]);
});
