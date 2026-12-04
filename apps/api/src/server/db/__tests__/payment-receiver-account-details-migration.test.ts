import { readFileSync } from "node:fs";
import { resolve } from "node:path";

import { describe, expect, it } from "vitest";

const migrationPath = resolve(
  process.cwd(),
  "..",
  "..",
  "supabase",
  "migrations",
  "202606250054_payment_receiver_account_details.sql"
);
const migrationSql = readFileSync(migrationPath, "utf8");
const sql = migrationSql.toLowerCase();

/**
 * Migration bổ sung tên chủ TK và ngân hàng NGƯỜI NHẬN.
 *
 * Nó tồn tại vì `202606250053` chỉ thêm `receiver_account_number` — chỉ có
 * số tài khoản thì admin không đối chiếu được "tiền vào tài khoản nào, tên
 * gì, ngân hàng nào".
 */
const RECEIVER_COLUMNS = [
  "receiver_account_name",
  "receiver_bank_name"
] as const;

describe("payment receiver account details migration", () => {
  it("adds the receiver name and bank to both order tables", () => {
    for (const table of ["payment_orders", "plan_subscriptions"]) {
      for (const column of RECEIVER_COLUMNS) {
        expect(sql, `${table}.${column}`).toContain(
          `add column if not exists ${column}`
        );
      }
    }
  });

  it("is idempotent — every column is guarded", () => {
    const addColumns = sql.match(/add column if not exists/g) ?? [];

    // 2 cột x 2 bảng đơn = 4.
    expect(addColumns).toHaveLength(4);
    expect(sql).not.toMatch(/add column (?!if not exists)/);
  });

  it("documents every new column", () => {
    const comments = sql.match(/comment on column/g) ?? [];

    // 2 cột x 2 bảng đơn = 4.
    expect(comments).toHaveLength(4);
  });

  it("never hardcodes a receiver account number or any secret", () => {
    // FR-025 / FR-026: số TK nhận đến từ ENV, không nằm trong migration.
    expect(sql).not.toMatch(/payos_receiver_account_number\s*=\s*\S/);
    expect(sql).not.toMatch(/\b\d{6,}\b/);
    expect(sql).not.toMatch(/api[_-]?key/i);
    expect(sql).not.toMatch(/checksum/i);
    expect(sql).not.toMatch(/secret/i);
  });

  it("does not touch the existing constraints or create tables", () => {
    expect(sql).not.toContain("create table");
    expect(sql).not.toContain("drop column");
    expect(sql).not.toContain("drop table");
    expect(sql).not.toContain("drop constraint");
    expect(sql).not.toMatch(/alter column/);
  });

  it("does not add refund, payout, settlement, or card storage", () => {
    expect(sql).not.toMatch(/\brefund(?:s|ed|_|\b)/);
    expect(sql).not.toMatch(/\bpayout(?:s|_|\b)/);
    expect(sql).not.toMatch(/\bsettlement(?:s|_|\b)/);
    expect(sql).not.toMatch(/\b(card_number|cvv|pan|expiry)\b/);
  });
});
