import { describe, expect, it } from "vitest";

import { buildCursorHref } from "@/components/admin/data-table";

/**
 * Trang `/admin/payments` có HAI danh sách phân trang: bảng giao dịch hợp
 * nhất và hàng đợi "Đơn cần soát xét".
 *
 * Nếu chúng dùng chung một tham số `cursor`, thì phân trang bảng giao dịch
 * sẽ gửi cursor của bảng đó sang hàng đợi (và ngược lại) — mỗi bảng
 * nhảy sang một trang không liên quan. Đây là lỗi âm thầm: HTTP 200, dữ
 * liệu vẫn hiện, nhưng sai trang.
 */
describe("buildCursorHref", () => {
  it("keeps every active filter", () => {
    const href = buildCursorHref(
      { status: "succeeded", kind: "repair_payment", search: "COR-S-1" },
      "NEXT"
    );

    expect(href).toContain("status=succeeded");
    expect(href).toContain("kind=repair_payment");
    expect(href).toContain("search=COR-S-1");
  });

  it("replaces the cursor of its own list only", () => {
    const href = buildCursorHref(
      { cursor: "OLD", review_cursor: "REVIEW", status: "succeeded" },
      "NEXT",
      "review_cursor"
    );

    expect(href).toContain("review_cursor=NEXT");
    expect(href).not.toContain("REVIEW");
    // Cursor của bảng KHÁC phải được giữ nguyên.
    expect(href).toContain("cursor=OLD");
  });

  it("does not leak a cursor of the other list into the default param", () => {
    const href = buildCursorHref(
      { cursor: "OLD", review_cursor: "REVIEW" },
      "NEXT",
      "cursor"
    );

    expect(href).toContain("cursor=NEXT");
    expect(href).toContain("review_cursor=REVIEW");
    expect(href).not.toContain("OLD");
  });

  it("drops an empty filter value instead of sending a blank param", () => {
    const href = buildCursorHref({ status: "", search: "COR-S-1" }, "NEXT");

    expect(href).not.toContain("status=");
    expect(href).toContain("search=COR-S-1");
  });
});
