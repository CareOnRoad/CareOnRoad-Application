import { readFileSync } from "node:fs";
import { resolve } from "node:path";

import { describe, expect, it } from "vitest";

const migrationPath = resolve(
  process.cwd(),
  "..",
  "..",
  "supabase",
  "migrations",
  "202606250053_payos_transaction_metadata.sql"
);
const migrationSql = readFileSync(migrationPath, "utf8");
const sql = migrationSql.toLowerCase();

/** 12 cột metadata ngân hàng/người mua thêm vào BẢNG ĐƠN (FR-020). */
const ORDER_COLUMNS = [
  "counter_account_name",
  "counter_account_number",
  "counter_account_bank_id",
  "counter_account_bank_name",
  "receiver_account_number",
  "transfer_description",
  "provider_reference",
  "paid_at",
  "transaction_datetime",
  "raw_webhook_payload",
  "payer_display_name",
  "payer_email",
  "payer_phone_masked"
] as const;

describe("payOS transaction metadata migration", () => {
  it("adds every metadata column to both order tables", () => {
    for (const table of ["payment_orders", "plan_subscriptions"]) {
      for (const column of ORDER_COLUMNS) {
        expect(sql, `${table}.${column}`).toContain(
          `add column if not exists ${column}`
        );
      }
    }
  });

  it("adds the raw payload snapshot to both event tables", () => {
    expect(sql).toContain("alter table payment_events");
    expect(sql).toContain("alter table plan_subscription_events");
    expect(sql.match(/add column if not exists raw_webhook_payload jsonb/g)).toHaveLength(4);
  });

  it("is idempotent — every column and index is guarded", () => {
    const addColumns = sql.match(/add column if not exists/g) ?? [];
    const addIndexes =
      sql.match(/^create index if not exists/gm) ?? [];

    // 13 cột x 2 bảng đơn + 1 cột x 2 bảng event = 28.
    expect(addColumns).toHaveLength(28);
    // 2 index payment_orders + 2 index plan_subscriptions.
    expect(addIndexes).toHaveLength(4);

    // Không câu ALTER/CREATE nào được bỏ trống guard.
    expect(sql).not.toMatch(/add column (?!if not exists)/);
    expect(sql).not.toMatch(/create index (?!if not exists)/);
  });

  it("creates the list-page indexes for the admin transaction table", () => {
    expect(sql).toContain(
      "create index if not exists payment_orders_status_created_idx"
    );
    expect(sql).toContain(
      "create index if not exists payment_orders_paid_at_idx"
    );
    expect(sql).toContain(
      "create index if not exists plan_subscriptions_status_created_idx"
    );
    expect(sql).toContain(
      "create index if not exists plan_subscriptions_paid_at_idx"
    );
  });

  it("documents every new column", () => {
    const comments = sql.match(/comment on column/g) ?? [];
    // 13 cột x 2 bảng đơn + 1 cột x 2 bảng event = 28.
    expect(comments).toHaveLength(28);
  });

  it("never hardcodes a receiver account number or any secret", () => {
    // FR-025: số tài khoản nhận đến từ ENV, không nằm trong migration.
    expect(sql).not.toMatch(/payos_receiver_account_number\s*=\s*\S/);
    expect(sql).not.toMatch(/\b\d{6,}\b/);
    expect(sql).not.toMatch(/api[_-]?key/i);
    expect(sql).not.toMatch(/checksum/i);
    expect(sql).not.toMatch(/secret/i);
  });

  it("does not add refund, payout, settlement, or card storage", () => {
    expect(sql).not.toMatch(/\brefund(?:s|ed|_|\b)/);
    expect(sql).not.toMatch(/\bpayout(?:s|_|\b)/);
    expect(sql).not.toMatch(/\bsettlement(?:s|_|\b)/);
    expect(sql).not.toMatch(/\b(card_number|cvv|pan|expiry)\b/);
  });

  it("does not create tables or drop existing columns", () => {
    expect(sql).not.toContain("create table");
    expect(sql).not.toContain("drop column");
    expect(sql).not.toContain("drop table");
  });

  it("does not tighten or loosen the existing description checks", () => {
    expect(sql).not.toContain("description ~");
    expect(sql).not.toContain("drop constraint");
  });
});
