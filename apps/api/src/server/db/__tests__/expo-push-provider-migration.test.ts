import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";

const sql = readFileSync(
  resolve(process.cwd(), "../../supabase/migrations/202606250052_expo_push_provider.sql"),
  "utf8"
).toLowerCase();

describe("expo push provider migration", () => {
  it("allows the expo provider on credentials and receipts", () => {
    expect(sql).toContain("device_delivery_credentials_provider_check");
    expect(sql).toContain("notification_delivery_receipts_provider_check");
    expect(sql).toContain("'fcm', 'apns', 'webpush', 'expo'");
  });

  it("drops the previous provider constraints before re-adding them", () => {
    expect(sql).toContain("drop constraint device_delivery_credentials_provider_check");
    expect(sql).toContain("drop constraint device_delivery_credentials_disabled_reason_check");
    expect(sql).toContain("drop constraint notification_delivery_receipts_provider_check");
  });

  it("keeps a dedicated disabled reason for expo provider rejection", () => {
    expect(sql).toContain("device_delivery_credentials_disabled_reason_check");
    expect(sql).toContain("'provider_invalid_expo'");
    expect(sql).toContain("'provider_invalid'");
    expect(sql).toContain("'rotated'");
    expect(sql).toContain("'user_revoked'");
    expect(sql).toContain("'device_limit'");
    expect(sql).toContain("'admin_revoked'");
  });

  it("never stores a raw push token", () => {
    expect(sql).not.toContain("push_token");
    expect(sql).not.toContain("credential_ciphertext text");
    expect(sql).not.toContain("exponentpushtoken");
  });

  it("does not create new tables or drop existing columns", () => {
    expect(sql).not.toContain("create table");
    expect(sql).not.toContain("drop column");
    expect(sql).not.toContain("drop table");
  });
});
