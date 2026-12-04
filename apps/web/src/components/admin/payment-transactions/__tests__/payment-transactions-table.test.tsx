import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";

import type { AdminPaymentTransaction } from "@careonroad/api-contract/admin/payments";

import {
  PaymentTransactionsTable
} from "@/components/admin/payment-transactions/payment-transactions-table";
import {
  ReceiverAccountText
} from "@/components/admin/payment-transactions/receiver-account-cell";

/**
 * Bảng giao dịch là bề mặt đối soát tiền: một cột bị lệch là một đối soát
 * bị sai.
 *
 * Các test này render bảng ra HTML tĩnh (không cần DOM, không cần network)
 * rồi kiểm tra ĐÚNG NHỮNG GÌ admin đọc được trên màn hình.
 */
function makeTransaction(
  overrides: Partial<AdminPaymentTransaction> = {}
): AdminPaymentTransaction {
  return {
    id: "11111111-1111-4111-8111-111111111111",
    kind: "repair_payment",
    status: "succeeded",
    provider_order_code: 12345,
    provider_reference: "TF230204212323",
    amount: 300000,
    currency: "VND",
    transfer_description: "VQRIO12345",
    sender: {
      account_name: "Nguyễn Văn A",
      account_number: "0123456789",
      bank_name: "MB Bank"
    },
    buyer: {
      display_name: "Nguyễn Văn A",
      email: "r***@gmail.com",
      phone_masked: "09****6789"
    },
    receiver_account_number: "99998888",
    created_at: "2026-12-04T02:00:00.000Z",
    ...overrides
  };
}

function renderTable(transactions: AdminPaymentTransaction[]): string {
  return renderToStaticMarkup(
    <PaymentTransactionsTable transactions={transactions} onSelect={() => {}} />
  );
}

describe("payment transactions table", () => {
  it("renders the five columns in the order an admin reads them", () => {
    const html = renderTable([makeTransaction()]);

    const headers = [
      "Giao dịch",
      "Người chuyển",
      "Người nhận",
      "Gói / Dịch vụ &amp; Số tiền",
      "Nội dung CK &amp; Trạng thái"
    ];

    let cursor = -1;
    for (const header of headers) {
      const index = html.indexOf(header);
      expect(index, `thiếu cột ${header}`).toBeGreaterThan(-1);
      expect(index, `cột ${header} sai thứ tự`).toBeGreaterThan(cursor);
      cursor = index;
    }
  });

  it("shows the bank sender data on the primary line", () => {
    const html = renderTable([makeTransaction()]);

    expect(html).toContain("Nguyễn Văn A • 0123456789 • MB Bank");
  });

  it("shows the masked CareOnRoad account on the secondary line", () => {
    const html = renderTable([makeTransaction()]);

    expect(html).toContain("r***@gmail.com");
    expect(html).toContain("09****6789");
  });

  it("masks the receiver account number by default", () => {
    const html = renderTable([makeTransaction()]);

    expect(html).toContain("****8888");
    expect(html).not.toContain("99998888");
  });

  it("renders the amount in the Vietnamese locale without rounding", () => {
    const html = renderTable([makeTransaction({ amount: 300000 })]);

    // `vi-VN` dùng dấu chấm làm dấu phân tách nghìn.
    expect(html).toContain("300.000");
  });

  it("shows the transfer description and the status", () => {
    const html = renderTable([makeTransaction()]);

    expect(html).toContain("VQRIO12345");
    expect(html).toContain("Thành công");
  });

  it("labels an unpaid transaction as waiting for payment", () => {
    const html = renderTable([
      makeTransaction({ status: "pending", sender: {} })
    ]);

    expect(html).toContain("Chờ thanh toán");
  });

  it("honestly labels a bank that hides the account number", () => {
    const html = renderTable([
      makeTransaction({
        sender: { account_name: "Trần Thị B", bank_name: "Techcombank" }
      })
    ]);

    expect(html).toContain("Ngân hàng ẩn số TK");
    expect(html).not.toContain("•  •");
  });

  it("distinguishes a plan purchase from a repair payment", () => {
    const html = renderTable([
      makeTransaction({
        kind: "plan_subscription",
        plan_code: "vip",
        request_code: undefined
      })
    ]);

    expect(html).toContain("Mua gói");
    expect(html).toContain("VIP");
  });

  it("shows the repair request code for a repair payment", () => {
    const html = renderTable([
      makeTransaction({ request_code: "COR-S-20261204-1" })
    ]);

    expect(html).toContain("COR-S-20261204-1");
    expect(html).toContain("Sửa chữa");
  });

  it("renders an explicit empty state instead of a bare table", () => {
    const html = renderTable([]);

    expect(html).toContain("Không có giao dịch nào khớp bộ lọc.");
    expect(html).not.toContain("<table");
  });

  it("keeps the row as a table row and opens the detail from a real button", () => {
    const html = renderTable([makeTransaction()]);

    // `role="button"` trên `<tr>` sẽ phá vỡ ngữ nghĩa hàng/cột của bảng.
    expect(html).not.toContain('role="button"');
    expect(html).toContain("<th scope=\"col\"");
    // Mã đơn là một nút thật nên bấm bằng chuột, Tab và Enter đều được.
    expect(html).toContain("<button");
    expect(html).toContain("Xem chi tiết giao dịch");
  });

  it("does not blame the bank for a canceled transaction", () => {
    const html = renderTable([
      makeTransaction({ status: "canceled", sender: { bank_name: "MB Bank" } })
    ]);

    expect(html).toContain("Không có giao dịch chuyển khoản");
    expect(html).not.toContain("Ngân hàng ẩn số TK");
  });

  it("identifies a legacy order by its CareOnRoad account", () => {
    const html = renderTable([
      makeTransaction({ sender: {}, buyer: { display_name: "Nguyễn Văn A" } })
    ]);

    expect(html).toContain("Nguyễn Văn A");
    expect(html).toContain("Dữ liệu trước nâng cấp (Chưa có thông tin ngân hàng)");
    expect(html).not.toContain("Ngân hàng ẩn số TK");
  });

  it("shows the receiver account name and bank next to the number", () => {
    const html = renderTable([
      makeTransaction({
        receiver_account_number: "99998888",
        receiver_account_name: "CAREONROAD MOTORCYCLE SERVICE",
        receiver_bank_name: "MB Bank"
      })
    ]);

    expect(html).toContain("CAREONROAD MOTORCYCLE SERVICE • MB Bank");
    expect(html).toContain("****8888");
  });
});

describe("receiver account visibility", () => {
  it("hides the number when it is not revealed", () => {
    const html = renderToStaticMarkup(
      <ReceiverAccountText accountNumber="99998888" revealed={false} />
    );

    expect(html).toContain("****8888");
    expect(html).not.toContain("99998888");
  });

  it("shows the full number when it is revealed", () => {
    const html = renderToStaticMarkup(
      <ReceiverAccountText accountNumber="99998888" revealed={true} />
    );

    expect(html).toContain("99998888");
    expect(html).not.toContain("****8888");
  });
});
