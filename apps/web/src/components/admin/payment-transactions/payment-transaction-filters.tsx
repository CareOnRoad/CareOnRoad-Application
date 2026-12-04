import {
  PAYMENT_KIND_OPTIONS,
  PAYMENT_PLAN_OPTIONS,
  PAYMENT_STATUS_OPTIONS
} from "@/lib/admin/payment-transactions";

/**
 * Bộ lọc và ô tìm kiếm của bảng giao dịch.
 *
 * FR-057: mọi bộ lọc nằm TRÊN URL, nên một lần lọc có thể chia sẻ, đánh
 * dấu trang và giữ nguyên khi phân trang (`buildCursorHref` mang theo mọi
 * param hiện có).
 *
 * Vì vậy đây là một form `method="get"` — không cần JavaScript để áp dụng
 * bộ lọc.
 *
 * Một form `get` chỉ gửi các field CÓ trong nó, nên khi bấm "Lọc":
 *
 *  - `cursor` và `review_cursor` bị bỏ đi — cursor của tập kết quả cũ không
 *    có nghĩa với tập kết quả đã lọc (và hai danh sách có cursor riêng);
 *  - `transaction` bị bỏ đi — drawer đang mở đóng lại, vì bộ lọc đã đổi
 *    ngữ cảnh của trang.
 *
 * Đây là hành vi CỐ Ý: một bộ lọc mới luôn bắt đầu từ trang đầu tiên.
 */
export function PaymentTransactionFilters({
  status,
  kind,
  planCode,
  from,
  to,
  orderCode,
  search
}: {
  status?: string | undefined;
  kind?: string | undefined;
  planCode?: string | undefined;
  from?: string | undefined;
  to?: string | undefined;
  /** Lọc chính xác theo mã đơn payOS (FR-044). */
  orderCode?: string | undefined;
  search?: string | undefined;
}) {
  return (
    <form
      method="get"
      className="flex flex-col items-stretch gap-3 sm:flex-row sm:flex-wrap sm:items-end"
    >
      <label className="flex flex-col gap-1">
        <span
          className="text-[11px] font-semibold uppercase tracking-wider"
          style={{ color: "var(--color-admin-ink-muted)" }}
        >
          Trạng thái
        </span>
        <select
          name="status"
          defaultValue={status ?? ""}
          className="min-h-11 rounded-lg px-3 py-2 text-sm focus:border-focus-ring"
          style={{
            border: "1px solid var(--color-admin-border-strong)",
            backgroundColor: "var(--color-admin-surface-card)",
            color: "var(--color-admin-ink)"
          }}
        >
          <option value="">Tất cả</option>
          {PAYMENT_STATUS_OPTIONS.map((option) => (
            <option key={option.value} value={option.value}>
              {option.label}
            </option>
          ))}
        </select>
      </label>

      <label className="flex flex-col gap-1">
        <span
          className="text-[11px] font-semibold uppercase tracking-wider"
          style={{ color: "var(--color-admin-ink-muted)" }}
        >
          Loại giao dịch
        </span>
        <select
          name="kind"
          defaultValue={kind ?? ""}
          className="min-h-11 rounded-lg px-3 py-2 text-sm focus:border-focus-ring"
          style={{
            border: "1px solid var(--color-admin-border-strong)",
            backgroundColor: "var(--color-admin-surface-card)",
            color: "var(--color-admin-ink)"
          }}
        >
          <option value="">Tất cả</option>
          {PAYMENT_KIND_OPTIONS.map((option) => (
            <option key={option.value} value={option.value}>
              {option.label}
            </option>
          ))}
        </select>
      </label>

      <label className="flex flex-col gap-1">
        <span
          className="text-[11px] font-semibold uppercase tracking-wider"
          style={{ color: "var(--color-admin-ink-muted)" }}
        >
          Gói dịch vụ
        </span>
        <select
          name="plan_code"
          defaultValue={planCode ?? ""}
          className="min-h-11 rounded-lg px-3 py-2 text-sm focus:border-focus-ring"
          style={{
            border: "1px solid var(--color-admin-border-strong)",
            backgroundColor: "var(--color-admin-surface-card)",
            color: "var(--color-admin-ink)"
          }}
        >
          <option value="">Tất cả</option>
          {PAYMENT_PLAN_OPTIONS.map((option) => (
            <option key={option.value} value={option.value}>
              {option.label}
            </option>
          ))}
        </select>
      </label>

      <label className="flex flex-col gap-1">
        <span
          className="text-[11px] font-semibold uppercase tracking-wider"
          style={{ color: "var(--color-admin-ink-muted)" }}
        >
          Từ ngày
        </span>
        <input
          type="date"
          name="from"
          defaultValue={from ?? ""}
          className="min-h-11 rounded-lg px-3 py-2 text-sm focus:border-focus-ring"
          style={{
            border: "1px solid var(--color-admin-border-strong)",
            backgroundColor: "var(--color-admin-surface-card)",
            color: "var(--color-admin-ink)"
          }}
        />
      </label>

      <label className="flex flex-col gap-1">
        <span
          className="text-[11px] font-semibold uppercase tracking-wider"
          style={{ color: "var(--color-admin-ink-muted)" }}
        >
          Đến ngày
        </span>
        <input
          type="date"
          name="to"
          defaultValue={to ?? ""}
          className="min-h-11 rounded-lg px-3 py-2 text-sm focus:border-focus-ring"
          style={{
            border: "1px solid var(--color-admin-border-strong)",
            backgroundColor: "var(--color-admin-surface-card)",
            color: "var(--color-admin-ink)"
          }}
        />
      </label>

      <label className="flex flex-col gap-1">
        <span
          className="text-[11px] font-semibold uppercase tracking-wider"
          style={{ color: "var(--color-admin-ink-muted)" }}
        >
          Mã đơn payOS
        </span>
        <input
          type="text"
          name="order_code"
          inputMode="numeric"
          defaultValue={orderCode ?? ""}
          placeholder="VD: 12345"
          maxLength={20}
          className="min-h-11 rounded-lg px-3 py-2 text-sm focus:border-focus-ring"
          style={{
            border: "1px solid var(--color-admin-border-strong)",
            backgroundColor: "var(--color-admin-surface-card)",
            color: "var(--color-admin-ink)"
          }}
        />
      </label>

      <label className="flex min-w-0 flex-1 flex-col gap-1">
        <span
          className="text-[11px] font-semibold uppercase tracking-wider"
          style={{ color: "var(--color-admin-ink-muted)" }}
        >
          Tìm theo mã đơn / tên / nội dung CK
        </span>
        <input
          type="search"
          name="search"
          defaultValue={search ?? ""}
          placeholder="Ví dụ: 12345 hoặc COR-S-20261204-1"
          maxLength={120}
          className="w-full min-w-0 rounded-lg px-3 py-2 text-sm focus:border-focus-ring"
          style={{
            border: "1px solid var(--color-admin-border-strong)",
            backgroundColor: "var(--color-admin-surface-card)",
            color: "var(--color-admin-ink)"
          }}
        />
      </label>

      <button
        type="submit"
        className="min-h-11 rounded-lg px-4 py-2 text-sm font-semibold text-on-ink"
        style={{ backgroundColor: "var(--color-admin-ink)" }}
      >
        Lọc
      </button>
    </form>
  );
}
