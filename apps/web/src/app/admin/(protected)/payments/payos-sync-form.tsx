"use client";

import { CommandForm } from "@/components/admin/command-form";

import { syncPayosPaymentsAction } from "./actions";

/**
 * Nút "Đồng bộ dữ liệu từ PayOS".
 *
 * FR-054 yêu cầu xác nhận 2 BƯỚC nêu rõ hậu quả: lệnh này sẽ gọi payOS
 * cho các đơn cũ. `CommandForm` với `variant="danger"` đã hiện thực đúng
 * cơ chế đó — nút bấm lần đầu mở modal xác nhận, chỉ lần bấm thứ hai mới
 * gửi lệnh.
 *
 * Lệnh KHÔNG đổi trạng thái thanh toán: nó chỉ backfill những gì provider
 * trả về cho các đơn còn thiếu thông tin người chuyển.
 */
export function PayosSyncForm() {
  return (
    <CommandForm
      action={async (previous, formData) =>
        syncPayosPaymentsAction(previous, formData)
      }
      label="Đồng bộ dữ liệu từ PayOS"
      confirmText="Đồng bộ từ PayOS"
      variant="danger"
      description="Hệ thống sẽ gọi payOS cho các đơn cũ còn thiếu thông tin người chuyển (mặc định tối đa 50 đơn/lượt). Lệnh KHÔNG thay đổi trạng thái thanh toán — nó chỉ ghi lại những gì payOS trả về. Giao dịch chưa từng nhận webhook không thể khôi phục được dữ liệu người chuyển."
    >
      <p
        className="rounded-lg px-3 py-2 text-[11px]"
        style={{
          background: "var(--color-warning-tint)",
          color: "var(--color-warning-fg)"
        }}
      >
        Giới hạn: payOS chỉ trả thông tin người chuyển cho MB Bank, ACB và
        KiênlongBank. Với ngân hàng khác, hệ thống sẽ hiển thị “Ngân hàng ẩn
        số TK”.
      </p>
    </CommandForm>
  );
}
