"use client";

import type { AdminPaymentTransaction } from "@careonroad/api-contract/admin/payments";

import {
  paymentBuyerDisplay,
  paymentKindLabel,
  paymentSenderDisplay,
  paymentStatusLabel,
  paymentStatusTone,
  paymentSubjectLabel,
  paymentTransactionTimestamp
} from "@/lib/admin/payment-transactions";

import { formatDateTime, formatVnd } from "@/components/admin/data-table";
import { StatusBadge } from "@/components/admin/status-badge";

import { ReceiverAccountCell } from "./receiver-account-cell";

/**
 * Bảng giao dịch hợp nhất của trang "Quản lý Giao dịch".
 *
 * Thứ tự cột bám sát FR-051 — thứ tự ĐỌC của một người đối soát:
 *
 *  1. **Giao dịch** — thời gian sao kê, mã đơn payOS, mã tham chiếu ngân hàng.
 *  2. **Người chuyển** — dòng chính là dữ liệu ngân hàng từ payOS, dòng phụ
 *     là tài khoản CareOnRoad đã mua (tên + email/SĐT đã mask).
 *  3. **Người nhận** — số tài khoản nhận tiền, mặc định bị che.
 *  4. **Gói / Dịch vụ & Số tiền**.
 *  5. **Nội dung chuyển khoản & Trạng thái**.
 *
 * Đây là một CLIENT component (khác `DataTable` dùng chung, vốn là server
 * component): bấm một dòng phải mở drawer, và mỗi dòng có một nút bật/tắt
 * số tài khoản — cả hai đều là hành vi cần state phía trình duyệt.
 *
 * Bảng cuộn ngang trong vùng riêng (`overflow-x-auto`) nên một bảng rộng
 * không kéo theo cả trang.
 */
export function PaymentTransactionsTable({
  transactions,
  onSelect
}: {
  transactions: AdminPaymentTransaction[];
  /** Mở drawer chi tiết cho một giao dịch. */
  onSelect: (transaction: AdminPaymentTransaction) => void;
}) {
  if (transactions.length === 0) {
    return (
      <p
        className="rounded-xl p-6 text-center text-sm"
        style={{ color: "var(--color-admin-ink-muted)" }}
      >
        Không có giao dịch nào khớp bộ lọc.
      </p>
    );
  }

  return (
    <div className="overflow-x-auto">
      <table className="w-full border-collapse text-sm">
        <caption className="sr-only">Danh sách giao dịch thanh toán</caption>
        <thead>
          <tr style={{ borderBottom: "1px solid var(--color-admin-border)" }}>
            {[
              "Giao dịch",
              "Người chuyển",
              "Người nhận",
              "Gói / Dịch vụ & Số tiền",
              "Nội dung CK & Trạng thái"
            ].map((header) => (
              <th
                key={header}
                scope="col"
                className="px-3 py-2 text-left text-[11px] font-semibold uppercase tracking-wider"
                style={{ color: "var(--color-admin-ink-muted)" }}
              >
                {header}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {transactions.map((transaction) => (
            <tr
              key={transaction.id}
              style={{ borderBottom: "1px solid var(--color-admin-surface-inset)" }}
            >
              <td className="px-3 py-2.5 align-middle">
                <TransactionCell
                  transaction={transaction}
                  onSelect={onSelect}
                />
              </td>
              <td className="px-3 py-2.5 align-middle">
                <SenderCell transaction={transaction} />
              </td>
              <td className="px-3 py-2.5 align-middle">
                <ReceiverAccountCell
                  accountNumber={transaction.receiver_account_number}
                  accountName={transaction.receiver_account_name}
                  bankName={transaction.receiver_bank_name}
                />
              </td>
              <td className="px-3 py-2.5 align-middle">
                <span className="flex flex-col gap-0.5">
                  <span
                    className="text-xs font-semibold"
                    style={{ color: "var(--color-admin-ink)" }}
                  >
                    {paymentSubjectLabel(transaction)}
                  </span>
                  <span
                    className="text-xs"
                    style={{ color: "var(--color-admin-ink-muted)" }}
                  >
                    {formatVnd(transaction.amount)}
                  </span>
                </span>
              </td>
              <td className="px-3 py-2.5 align-middle">
                <span className="flex flex-col items-start gap-1">
                  <span
                    className="max-w-[18rem] truncate text-xs"
                    style={{ color: "var(--color-admin-ink-muted)" }}
                    title={transaction.transfer_description ?? undefined}
                  >
                    {transaction.transfer_description ?? "—"}
                  </span>
                  <StatusBadge
                    status={transaction.status}
                    tone={paymentStatusTone(transaction.status)}
                    label={paymentStatusLabel(transaction.status)}
                  />
                </span>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/**
 * Cột 1 — thời gian sao kê, mã đơn và mã tham chiếu ngân hàng.
 *
 * Mã đơn là một NÚT thật, không phải một dòng bảng bấm được: đặt
 * `role="button"` lên `<tr>` sẽ phá vỡ ngữ nghĩa hàng/cột của bảng cho
 * trình đọc màn hình. Nút nằm trong ô đầu tiên nên vẫn bấm được bằng
 * chuột, bằng Tab và bằng Enter — và nó không nuốt sự kiện của nút con mắt
 * ở cột "Người nhận".
 */
function TransactionCell({
  transaction,
  onSelect
}: {
  transaction: AdminPaymentTransaction;
  onSelect: (transaction: AdminPaymentTransaction) => void;
}) {
  const timestamp = paymentTransactionTimestamp(transaction);

  return (
    <span className="flex flex-col gap-0.5">
      <span
        className="text-xs font-semibold"
        style={{ color: "var(--color-admin-ink)" }}
      >
        {formatDateTime(timestamp)}
      </span>
      <button
        type="button"
        onClick={() => onSelect(transaction)}
        aria-label={`Xem chi tiết giao dịch ${transaction.id}`}
        className="w-fit rounded font-mono text-[11px] underline-offset-2 hover:underline focus:border-focus-ring"
        style={{ color: "var(--color-info-fg)" }}
      >
        {transaction.provider_order_code !== undefined
          ? `#${transaction.provider_order_code}`
          : "Mã đơn —"}
      </button>
      {transaction.provider_reference ? (
        <span
          className="font-mono text-[11px]"
          style={{ color: "var(--color-admin-ink-tertiary)" }}
        >
          {transaction.provider_reference}
        </span>
      ) : null}
      <span
        className="text-[10px] font-semibold uppercase tracking-wider"
        style={{ color: "var(--color-admin-ink-tertiary)" }}
      >
        {paymentKindLabel(transaction.kind)}
      </span>
    </span>
  );
}

/**
 * Cột 2 — người chuyển.
 *
 * Dòng chính là dữ liệu ngân hàng từ payOS; dòng phụ là tài khoản
 * CareOnRoad đã mua. Khi payOS không có số tài khoản người chuyển, dòng
 * chính nói thật là "Ngân hàng ẩn số TK" chứ không bịa số (Q-03).
 */
function SenderCell({
  transaction
}: {
  transaction: AdminPaymentTransaction;
}) {
  const display = paymentSenderDisplay(
    transaction.status,
    transaction.sender,
    transaction.buyer
  );
  const buyer = paymentBuyerDisplay(
    transaction.buyer,
    transaction.subscription_source
  );

  return (
    <span className="flex flex-col gap-0.5">
      <span
        className="text-xs font-semibold"
        style={{ color: "var(--color-admin-ink)" }}
      >
        {display.primary}
      </span>
      {display.secondary ? (
        <span className="text-xs" style={{ color: "var(--color-admin-ink-muted)" }}>
          {display.secondary}
        </span>
      ) : null}
      <span
        className="text-[11px]"
        style={{ color: "var(--color-admin-ink-tertiary)" }}
      >
        {buyer}
      </span>
      {display.note ? (
        <span
          className="max-w-[22rem] text-[10px]"
          style={{ color: "var(--color-admin-ink-tertiary)" }}
        >
          {display.note}
        </span>
      ) : null}
    </span>
  );
}
