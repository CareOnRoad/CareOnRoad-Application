import { describe, expect, it } from "vitest";

import {
  maskAccountNumber,
  paymentBuyerDisplay,
  paymentDateRange,
  paymentKindLabel,
  paymentSenderDisplay,
  paymentStatusLabel,
  paymentStatusTone,
  paymentSubjectLabel,
  paymentTransactionTimestamp,
  SENDER_AWAITING_LABEL,
  SENDER_HIDDEN_LABEL,
  SENDER_LEGACY_NOTE,
  SENDER_NONE_LABEL
} from "@/lib/admin/payment-transactions";

/**
 * Trang "Quản lý Giao dịch" chỉ trung thực khi nó phân biệt được ba trạng
 * thái dữ liệu rất khác nhau:
 *
 *  1. giao dịch chưa thanh toán;
 *  2. giao dịch có đủ dữ liệu người chuyển;
 *  3. giao dịch không CÓ THỂ có dữ liệu người chuyển (payOS chỉ trả
 *     `counterAccount*` cho MB/ACB/KiênlongBank, và `GET
 *     /v2/payment-requests/{id}` không trả trường này).
 *
 * Nếu cả ba hiển thị giống nhau, admin không thể biết giao dịch nào cần
 * tra cứu thủ công — và một số tài khoản sai có thể bị ghi vào báo cáo
 * đối soát.
 */
describe("payment sender display", () => {
  it("renders name, number and bank when the payload has all three", () => {
    const display = paymentSenderDisplay("succeeded", {
      account_name: "Nguyễn Văn A",
      account_number: "0123456789",
      bank_name: "MB Bank"
    });

    expect(display.kind).toBe("known");
    expect(display.primary).toBe("Nguyễn Văn A • 0123456789 • MB Bank");
  });

  it("marks an unpaid transaction as waiting instead of showing a dash", () => {
    const display = paymentSenderDisplay("pending", {
      account_name: "Nguyễn Văn A",
      account_number: "0123456789"
    });

    expect(display.kind).toBe("awaiting");
    expect(display.primary).toBe(SENDER_AWAITING_LABEL);
    expect(display.primary).not.toContain("0123456789");
  });

  it("honestly labels a bank that hides the account number", () => {
    const display = paymentSenderDisplay("succeeded", {
      account_name: "Trần Thị B",
      bank_name: "Techcombank"
    });

    expect(display.kind).toBe("hidden");
    expect(display.primary).toBe(SENDER_HIDDEN_LABEL);
    // Phần thông tin còn biết được vẫn phải hiển thị.
    expect(display.secondary).toContain("Trần Thị B");
    expect(display.secondary).toContain("Techcombank");
  });

  it("never renders an empty string for a sender without data", () => {
    const display = paymentSenderDisplay("succeeded", {});

    expect(display.primary).toBe(SENDER_HIDDEN_LABEL);
    expect(display.primary.trim()).not.toBe("");
  });

  it("explains the backfill limit so an admin knows why data is missing", () => {
    const display = paymentSenderDisplay("succeeded", undefined);

    expect(display.note).toBeTruthy();
    expect(display.note).toContain("webhook");
  });

  it("falls back to the bank id when the bank name is missing", () => {
    const display = paymentSenderDisplay("succeeded", {
      account_number: "0123456789",
      bank_id: "970436"
    });

    expect(display.primary).toBe("0123456789 • 970436");
  });

  it("does not blame the bank for a transaction that never happened", () => {
    // Một đơn đã huỷ/hết hạn/thất bại KHÔNG có giao dịch chuyển khoản, nên
    // "Ngân hàng ẩn số TK" là một lời nói dối: nó ám chỉ ngân hàng giấu số.
    for (const status of ["canceled", "expired", "failed"]) {
      const display = paymentSenderDisplay(status, {
        account_name: "Trần Thị B",
        bank_name: "Techcombank"
      });

      expect(display.kind).toBe("none");
      expect(display.primary).toBe(SENDER_NONE_LABEL);
      expect(display.primary).not.toBe(SENDER_HIDDEN_LABEL);
    }
  });

  it("still calls an unpaid transaction waiting, not dead", () => {
    const display = paymentSenderDisplay("created", {});

    expect(display.kind).toBe("awaiting");
    expect(display.primary).toBe(SENDER_AWAITING_LABEL);
  });

  it("identifies a legacy order by its CareOnRoad account", () => {
    // Đơn cũ: KHÔNG có dữ liệu người chuyển, nhưng admin vẫn cần biết đó
    // là ai. Định danh bằng tài khoản CareOnRoad là thông tin thật.
    const display = paymentSenderDisplay(
      "succeeded",
      {},
      { display_name: "Nguyễn Văn A", phone_masked: "09****6789" }
    );

    expect(display.kind).toBe("legacy");
    expect(display.primary).toBe("Nguyễn Văn A · 09****6789");
    expect(display.note).toBe(SENDER_LEGACY_NOTE);
    expect(display.note).toContain("Dữ liệu trước nâng cấp");
  });

  it("does not blame the bank for a legacy order", () => {
    // "Ngân hàng ẩn số TK" ám chỉ ngân hàng giấu số. Đơn cũ thì chưa TỪNG
    // có dữ liệu ngân hàng — nói vậy là nói dối về nguyên nhân.
    const display = paymentSenderDisplay(
      "succeeded",
      {},
      { display_name: "Nguyễn Văn A" }
    );

    expect(display.primary).not.toBe(SENDER_HIDDEN_LABEL);
    expect(display.note).not.toContain("webhook");
  });

  it("still hides the number when a legacy order has a buyer", () => {
    const display = paymentSenderDisplay(
      "succeeded",
      { account_name: "Trần Thị B" },
      { display_name: "Nguyễn Văn A" }
    );

    // Có dữ liệu người chuyển (dù thiếu số) → nhánh "hidden" vẫn thắng.
    expect(display.kind).toBe("hidden");
    expect(display.primary).toBe(SENDER_HIDDEN_LABEL);
  });

  it("falls back to the hidden label when a legacy order has no buyer either", () => {
    const display = paymentSenderDisplay("succeeded", {}, undefined);

    expect(display.kind).toBe("hidden");
    expect(display.primary).toBe(SENDER_HIDDEN_LABEL);
  });
});

describe("payment date range", () => {
  it("covers the whole end day in Vietnam time", () => {
    // `to = 2026-12-04` phải khớp MỌI giao dịch tạo trong ngày 04/12, kể
    // cả lúc 23:00 giờ Việt Nam — nếu không thì admin mất một ngày dữ liệu.
    const range = paymentDateRange(undefined, "2026-12-04");

    expect(range.to).toBe("2026-12-04T23:59:59.999+07:00");
    expect(new Date(range.to as string).getTime()).toBe(
      new Date("2026-12-04T16:59:59.999Z").getTime()
    );
  });

  it("starts the first day at midnight Vietnam time", () => {
    const range = paymentDateRange("2026-12-04", undefined);

    expect(range.from).toBe("2026-12-04T00:00:00+07:00");
    expect(new Date(range.from as string).getTime()).toBe(
      new Date("2026-12-03T17:00:00.000Z").getTime()
    );
  });

  it("keeps a full ISO value untouched", () => {
    const range = paymentDateRange("2026-12-04T02:00:00.000Z", undefined);

    expect(range.from).toBe("2026-12-04T02:00:00.000Z");
  });

  it("omits an absent bound", () => {
    expect(paymentDateRange(undefined, undefined)).toEqual({});
  });
});

describe("payment buyer display", () => {
  it("joins the name, the masked email and the masked phone", () => {
    const display = paymentBuyerDisplay({
      display_name: "Nguyễn Văn A",
      email: "r***@gmail.com",
      phone_masked: "09****6789"
    });

    expect(display).toBe("Nguyễn Văn A · r***@gmail.com · 09****6789");
  });

  it("says an admin grant instead of showing an empty buyer", () => {
    const display = paymentBuyerDisplay({}, "admin_grant");

    expect(display).toBe("Cấp tay quản trị");
  });

  it("falls back to a dash when nothing is known", () => {
    expect(paymentBuyerDisplay(undefined)).toBe("—");
  });
});

describe("mask account number", () => {
  it("keeps only the last four digits", () => {
    expect(maskAccountNumber("0123456789")).toBe("****6789");
  });

  it("hides a short number entirely", () => {
    expect(maskAccountNumber("123")).toBe("***");
  });

  it("renders a dash for a missing number", () => {
    expect(maskAccountNumber(undefined)).toBe("—");
    expect(maskAccountNumber(null)).toBe("—");
    expect(maskAccountNumber("")).toBe("—");
  });

  it("ignores whitespace inside the number", () => {
    expect(maskAccountNumber(" 0123 4567 89 ")).toBe("****6789");
  });
});

describe("status tone and label", () => {
  it("maps the payment statuses to the documented tones", () => {
    expect(paymentStatusTone("succeeded")).toBe("success");
    expect(paymentStatusTone("pending")).toBe("warning");
    expect(paymentStatusTone("needs_review")).toBe("warning");
    expect(paymentStatusTone("failed")).toBe("danger");
    expect(paymentStatusTone("canceled")).toBe("neutral");
  });

  it("falls back to a neutral badge for an unknown status", () => {
    expect(paymentStatusTone("something_new")).toBe("neutral");
    expect(paymentStatusLabel("something_new")).toBe("something_new");
  });
});

describe("transaction subject and timestamp", () => {
  it("labels a plan subscription with the plan name", () => {
    expect(
      paymentSubjectLabel({ kind: "plan_subscription", plan_code: "vip" })
    ).toBe("VIP");
  });

  it("labels a repair payment with the request code", () => {
    expect(
      paymentSubjectLabel({ kind: "repair_payment", request_code: "COR-S-20261204-1" })
    ).toBe("COR-S-20261204-1");
  });

  it("prefers the bank statement time over the system time", () => {
    expect(
      paymentTransactionTimestamp({
        transaction_datetime: "2026-12-04T02:00:00.000Z",
        paid_at: "2026-12-04T03:00:00.000Z",
        created_at: "2026-12-04T01:00:00.000Z"
      })
    ).toBe("2026-12-04T02:00:00.000Z");
  });

  it("falls back to the creation time when nothing else is known", () => {
    expect(
      paymentTransactionTimestamp({ created_at: "2026-12-04T01:00:00.000Z" })
    ).toBe("2026-12-04T01:00:00.000Z");
  });
});

describe("kind label", () => {
  it("translates both transaction kinds", () => {
    expect(paymentKindLabel("repair_payment")).toBe("Sửa chữa");
    expect(paymentKindLabel("plan_subscription")).toBe("Mua gói");
  });
});
