import { describe, expect, it } from "vitest";

import {
  hasPayosReceiverAccount,
  readPayosReceiverAccount
} from "../payos-receiver";

/**
 * Tài khoản người nhận là dữ liệu đến TỪ BIẾN MÔI TRƯỜNG — payOS không bao
 * giờ trả nó (FR-025). Vì vậy hàm đọc biến môi trường là nơi quyết định
 * "cột Người nhận" có hiển thị được hay không.
 */
describe("readPayosReceiverAccount", () => {
  it("reads the number, the name and the bank from the environment", () => {
    const receiver = readPayosReceiverAccount({
      PAYOS_RECEIVER_ACCOUNT_NUMBER: "0123456789",
      PAYOS_RECEIVER_ACCOUNT_NAME: "CAREONROAD MOTORCYCLE SERVICE",
      PAYOS_RECEIVER_BANK_NAME: "MB Bank"
    });

    expect(receiver).toEqual({
      accountNumber: "0123456789",
      accountName: "CAREONROAD MOTORCYCLE SERVICE",
      bankName: "MB Bank"
    });
  });

  it("omits a blank value instead of storing an empty string", () => {
    // Một chuỗi rỗng KHÔNG phải dữ liệu (FR-034): nó phải biến mất, vì
    // nếu giữ lại thì "chưa cấu hình" và "đã cấu hình rỗng" trông giống nhau.
    const receiver = readPayosReceiverAccount({
      PAYOS_RECEIVER_ACCOUNT_NUMBER: "   ",
      PAYOS_RECEIVER_ACCOUNT_NAME: "",
      PAYOS_RECEIVER_BANK_NAME: "  MB Bank  "
    });

    expect(receiver.accountNumber).toBeUndefined();
    expect(receiver.accountName).toBeUndefined();
    expect(receiver.bankName).toBe("MB Bank");
  });

  it("returns an empty snapshot when nothing is configured", () => {
    expect(readPayosReceiverAccount({})).toEqual({});
  });
});

describe("hasPayosReceiverAccount", () => {
  it("is true only when the account number is known", () => {
    // Chỉ số TK mới đủ để hiển thị cột "Người nhận"; tên/ngân hàng là
    // dữ liệu bổ sung.
    expect(hasPayosReceiverAccount({ accountNumber: "0123456789" })).toBe(true);
    expect(hasPayosReceiverAccount({ accountName: "CareOnRoad" })).toBe(false);
    expect(hasPayosReceiverAccount({})).toBe(false);
    expect(hasPayosReceiverAccount(undefined)).toBe(false);
  });
});
