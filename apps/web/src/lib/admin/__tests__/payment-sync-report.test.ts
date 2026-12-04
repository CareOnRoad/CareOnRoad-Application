import { describe, expect, it } from "vitest";

import { formatSyncReport } from "@/lib/admin/payment-sync-report";

/**
 * Báo cáo một lượt đồng bộ là thứ admin duy nhất thấy sau khi bấm nút.
 *
 * Nếu báo cáo chỉ nói "thành công", admin không biết lệnh đã ghi được bao
 * nhiêu đơn, bỏ qua bao nhiêu đơn và hỏng bao nhiêu đơn — và một lượt đồng
 * bộ im lặng bỏ qua 50 đơn trông y hệt một lượt đồng bộ hoàn hảo.
 */
describe("sync report", () => {
  it("states the four counters", () => {
    const message = formatSyncReport({
      scanned: 10,
      updated: 4,
      skipped: 5,
      failed: 1,
      errors: []
    });

    expect(message).toContain("Đã quét 10 đơn");
    expect(message).toContain("đồng bộ 4");
    expect(message).toContain("bỏ qua 5");
    expect(message).toContain("lỗi 1");
  });

  it("lists the failed orders with their sanitized error code", () => {
    const message = formatSyncReport({
      scanned: 2,
      updated: 0,
      skipped: 1,
      failed: 1,
      errors: [{ order_code: 4242, error_code: "provider_unavailable" }]
    });

    expect(message).toContain("#4242");
    expect(message).toContain("provider_unavailable");
  });

  it("caps the error list so a broken provider cannot flood the page", () => {
    const errors = Array.from({ length: 25 }, (_, index) => ({
      order_code: index + 1,
      error_code: "provider_unavailable"
    }));

    const message = formatSyncReport({
      scanned: 25,
      updated: 0,
      skipped: 0,
      failed: 25,
      errors
    });

    expect(message).toContain("#10");
    expect(message).not.toContain("#11");
    expect(message).toContain("15 lỗi khác");
  });

  it("says nothing about errors when there were none", () => {
    const message = formatSyncReport({
      scanned: 3,
      updated: 3,
      skipped: 0,
      failed: 0,
      errors: []
    });

    expect(message).not.toContain("Các đơn lỗi");
  });
});
