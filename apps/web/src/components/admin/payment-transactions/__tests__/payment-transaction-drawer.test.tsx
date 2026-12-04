import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";

import type { AdminPaymentTransactionDetail } from "@careonroad/api-contract/admin/payments";

import {
  PaymentTransactionDrawer
} from "@/components/admin/payment-transactions/payment-transaction-drawer";

/**
 * Drawer chi tiết là nơi admin đọc bằng chứng đối soát: thông tin người
 * chuyển, thông tin người mua, tài khoản nhận, mã tham chiếu và payload
 * thô từ payOS.
 *
 * Drawer KHÔNG render khi chưa mở — một drawer "rỗng" chỉ là một màn hình
 * trắng phủ lên trang, và nó phải đóng lại được.
 */
function makeDetail(
  overrides: Partial<AdminPaymentTransactionDetail> = {}
): AdminPaymentTransactionDetail {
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
    transaction_datetime: "2026-12-04T03:00:00.000Z",
    request_id: "request-uuid",
    ...overrides
  };
}

function renderDrawer(
  transaction: AdminPaymentTransactionDetail | null,
  loading = false
): string {
  return renderToStaticMarkup(
    <PaymentTransactionDrawer
      transaction={transaction}
      onClose={() => {}}
      loading={loading}
    />
  );
}

describe("payment transaction drawer", () => {
  it("renders nothing when it is closed", () => {
    expect(renderDrawer(null)).toBe("");
  });

  it("renders nothing when it is closed even while a load is pending", () => {
    expect(renderDrawer(null, false)).toBe("");
  });

  it("shows a waiting state while the detail is loading", () => {
    const html = renderDrawer(null, true);

    expect(html).toContain("Đang tải chi tiết giao dịch");
  });

  it("shows every block FR-055 requires", () => {
    const html = renderDrawer(makeDetail());

    // Mã đơn + mã tham chiếu ngân hàng.
    expect(html).toContain("#12345");
    expect(html).toContain("TF230204212323");
    // Số tiền.
    expect(html).toContain("300.000");
    // Người chuyển.
    expect(html).toContain("0123456789");
    expect(html).toContain("MB Bank");
    // Người mua.
    expect(html).toContain("r***@gmail.com");
    // Người nhận (che mặc định).
    expect(html).toContain("****8888");
    expect(html).not.toContain("99998888");
    // Nội dung chuyển khoản.
    expect(html).toContain("VQRIO12345");
    // Liên kết.
    expect(html).toContain("request-uuid");
  });

  it("renders the raw webhook payload as readable JSON", () => {
    const html = renderDrawer(
      makeDetail({
        raw_webhook_payload: { orderCode: 12345, success: true }
      })
    );

    expect(html).toContain("&quot;orderCode&quot;: 12345");
    expect(html).toContain("&quot;success&quot;: true");
  });

  it("says so when the transaction has no stored payload", () => {
    const html = renderDrawer(makeDetail());

    expect(html).toContain("chưa có payload webhook nào được lưu");
  });

  it("escapes the payload instead of injecting it as HTML", () => {
    const html = renderDrawer(
      makeDetail({
        raw_webhook_payload: { note: "<script>alert(1)</script>" }
      })
    );

    expect(html).not.toContain("<script>alert(1)</script>");
    expect(html).toContain("&lt;script&gt;");
  });

  it("exposes a labelled close button", () => {
    const html = renderDrawer(makeDetail());

    expect(html).toContain('aria-label="Đóng chi tiết giao dịch"');
  });

  it("is a modal dialog for assistive technology", () => {
    const html = renderDrawer(makeDetail());

    expect(html).toContain('role="dialog"');
    expect(html).toContain('aria-modal="true"');
  });

  it("labels the dialog with an id that actually exists", () => {
    const html = renderDrawer(makeDetail());

    const labelledBy = /aria-labelledby="([^"]+)"/.exec(html);
    expect(labelledBy).not.toBeNull();

    // Id được sinh bằng `useId`, nên nó không thể trùng với id cứng.
    expect(labelledBy?.[1]).toMatch(/^[^"]+$/);
    expect(html).toContain(`id="${labelledBy?.[1]}"`);
  });

  it("shows the receiver account name and bank in the detail", () => {
    const html = renderDrawer(
      makeDetail({
        receiver_account_name: "CAREONROAD MOTORCYCLE SERVICE",
        receiver_bank_name: "MB Bank"
      })
    );

    expect(html).toContain("CAREONROAD MOTORCYCLE SERVICE");
    expect(html).toContain("MB Bank");
  });

  it("identifies a legacy order by its CareOnRoad account", () => {
    const html = renderDrawer(
      makeDetail({ sender: {}, buyer: { display_name: "Nguyễn Văn A" } })
    );

    expect(html).toContain("Dữ liệu trước nâng cấp (Chưa có thông tin ngân hàng)");
  });
});
