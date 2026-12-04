"use client";

import { useEffect, useId, useRef } from "react";
import type { AdminPaymentTransactionDetail } from "@careonroad/api-contract/admin/payments";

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
import { DetailField, StatusBadge } from "@/components/admin/status-badge";

import { ReceiverAccountCell } from "./receiver-account-cell";

/**
 * Drawer chi tiết một giao dịch thanh toán.
 *
 * FR-055 yêu cầu hiển thị đủ: mã đơn, trạng thái, số tiền, thời gian
 * tạo/sao kê, thông tin người chuyển, thông tin người mua, tài khoản
 * người nhận, nội dung chuyển khoản, mã tham chiếu và `raw_webhook_payload`
 * ở chế độ đọc.
 *
 * FR-056 yêu cầu focus trap + đóng bằng `Esc` + nút đóng rõ ràng — cùng
 * cơ chế với `ConfirmModal`, nhưng đây là một DRAWER (trượt từ bên phải)
 * nên nó có nút đóng riêng và một nhãn `dialog` khác.
 *
 * FR-063: payload thô KHÔNG được render bằng `dangerouslySetInnerHTML` —
 * nó được `JSON.stringify` rồi đặt vào thẻ `<pre>` thuần, nên React tự
 * escape mọi ký tự.
 */
export function PaymentTransactionDrawer({
  transaction,
  onClose,
  loading = false
}: {
  transaction: AdminPaymentTransactionDetail | null;
  onClose: () => void;
  /** Đang tải chi tiết — drawer mở ở trạng thái chờ. */
  loading?: boolean;
}) {
  const closeRef = useRef<HTMLButtonElement>(null);
  const drawerRef = useRef<HTMLDivElement>(null);
  // `useId` thay vì một id cứng: nếu sau này trang render hai drawer, hai
  // `aria-labelledby` sẽ không trùng nhau.
  const titleId = useId();
  const open = transaction !== null || loading;

  // Focus vào drawer khi nó mở.
  useEffect(() => {
    if (!open) return;
    closeRef.current?.focus();
  }, [open]);

  // Đóng bằng `Esc` và trap focus bên trong drawer.
  useEffect(() => {
    if (!open) return;

    function onKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") {
        event.preventDefault();
        onClose();
        return;
      }

      if (event.key !== "Tab") return;

      const focusable = drawerRef.current?.querySelectorAll<HTMLElement>(
        'button:not([disabled]), [href], input:not([disabled]), textarea:not([disabled]), select:not([disabled]), [tabindex]:not([tabindex="-1"])'
      );

      if (!focusable || focusable.length === 0) return;

      const first = focusable[0];
      const last = focusable[focusable.length - 1];

      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first.focus();
      }
    }

    document.addEventListener("keydown", onKeyDown);

    return () => document.removeEventListener("keydown", onKeyDown);
  }, [open, onClose]);

  if (!open) {
    return null;
  }

  return (
    <div
      className="fixed inset-0 z-50 flex justify-end"
      style={{ backgroundColor: "var(--color-admin-overlay)" }}
      role="presentation"
      onMouseDown={(event) => {
        // Bấm ra ngoài đóng drawer; bấm bên trong thì không.
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <div
        ref={drawerRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        className="flex h-full w-full max-w-2xl flex-col gap-4 overflow-y-auto p-5 shadow-lg"
        style={{
          backgroundColor: "var(--color-admin-surface-card)",
          borderLeft: "1px solid var(--color-admin-border)"
        }}
      >
        <header className="flex items-start justify-between gap-3">
          <div className="flex flex-col gap-1">
            <h2
              id={titleId}
              className="text-base font-bold"
              style={{ color: "var(--color-admin-ink)" }}
            >
              Chi tiết giao dịch
            </h2>
            <p
              className="font-mono text-[11px]"
              style={{ color: "var(--color-admin-ink-tertiary)" }}
            >
              {transaction?.id ?? "Đang tải…"}
            </p>
          </div>
          <button
            ref={closeRef}
            type="button"
            onClick={onClose}
            aria-label="Đóng chi tiết giao dịch"
            className="inline-flex min-h-11 items-center rounded-lg px-3 py-2 text-xs font-semibold"
            style={{
              border: "1px solid var(--color-admin-border)",
              color: "var(--color-admin-ink)"
            }}
          >
            Đóng
          </button>
        </header>

        {!transaction ? (
          <p className="text-sm" style={{ color: "var(--color-admin-ink-muted)" }}>
            Đang tải chi tiết giao dịch…
          </p>
        ) : (
          <PaymentTransactionBody transaction={transaction} />
        )}
      </div>
    </div>
  );
}

/**
 * Toàn bộ nội dung chi tiết.
 *
 * Tách riêng khỏi vỏ drawer để vỏ chỉ lo focus trap + đóng, còn nội dung
 * chỉ lo hiển thị.
 */
function PaymentTransactionBody({
  transaction
}: {
  transaction: AdminPaymentTransactionDetail;
}) {
  const sender = paymentSenderDisplay(
    transaction.status,
    transaction.sender,
    transaction.buyer
  );
  const buyer = paymentBuyerDisplay(
    transaction.buyer,
    transaction.subscription_source
  );

  return (
    <>
      <section className="flex flex-col gap-3">
        <h3
          className="text-[11px] font-semibold uppercase tracking-wider"
          style={{ color: "var(--color-admin-ink-muted)" }}
        >
          Tổng quan
        </h3>
        <div className="grid grid-cols-2 gap-3">
          <DetailField label="Loại giao dịch">
            {paymentKindLabel(transaction.kind)}
          </DetailField>
          <DetailField label="Trạng thái">
            <StatusBadge
              status={transaction.status}
              tone={paymentStatusTone(transaction.status)}
              label={paymentStatusLabel(transaction.status)}
            />
          </DetailField>
          <DetailField label="Số tiền">
            {formatVnd(transaction.amount)}
          </DetailField>
          <DetailField label="Gói / Dịch vụ">
            {paymentSubjectLabel(transaction)}
          </DetailField>
          <DetailField label="Mã đơn payOS">
            {transaction.provider_order_code !== undefined
              ? `#${transaction.provider_order_code}`
              : "—"}
          </DetailField>
          <DetailField label="Mã tham chiếu ngân hàng">
            {transaction.provider_reference ?? "—"}
          </DetailField>
          <DetailField label="Thời điểm tạo đơn">
            {formatDateTime(transaction.created_at)}
          </DetailField>
          <DetailField label="Thời điểm sao kê">
            {formatDateTime(paymentTransactionTimestamp(transaction))}
          </DetailField>
          {transaction.succeeded_at ? (
            <DetailField label="Hệ thống ghi nhận thành công">
              {formatDateTime(transaction.succeeded_at)}
            </DetailField>
          ) : null}
          {transaction.canceled_at ? (
            <DetailField label="Huỷ lúc">
              {formatDateTime(transaction.canceled_at)}
            </DetailField>
          ) : null}
          {transaction.expires_at ? (
            <DetailField label="Hết hạn lúc">
              {formatDateTime(transaction.expires_at)}
            </DetailField>
          ) : null}
        </div>
      </section>

      <section className="flex flex-col gap-3">
        <h3
          className="text-[11px] font-semibold uppercase tracking-wider"
          style={{ color: "var(--color-admin-ink-muted)" }}
        >
          Người chuyển
        </h3>
        <div className="grid grid-cols-2 gap-3">
          <DetailField label="Tên chủ tài khoản">
            {transaction.sender.account_name ?? "—"}
          </DetailField>
          <DetailField label="Số tài khoản">
            {transaction.sender.account_number ?? "—"}
          </DetailField>
          <DetailField label="Ngân hàng">
            {transaction.sender.bank_name ?? transaction.sender.bank_id ?? "—"}
          </DetailField>
          <DetailField label="Nội dung chuyển khoản">
            {transaction.transfer_description ?? "—"}
          </DetailField>
        </div>
        <p className="text-xs" style={{ color: "var(--color-admin-ink-muted)" }}>
          {sender.primary}
        </p>
        {sender.note ? (
          <p
            className="text-[11px]"
            style={{ color: "var(--color-admin-ink-tertiary)" }}
          >
            {sender.note}
          </p>
        ) : null}
      </section>

      <section className="flex flex-col gap-3">
        <h3
          className="text-[11px] font-semibold uppercase tracking-wider"
          style={{ color: "var(--color-admin-ink-muted)" }}
        >
          Người mua
        </h3>
        <div className="grid grid-cols-2 gap-3">
          <DetailField label="Tên tài khoản CareOnRoad">
            {transaction.buyer.display_name ?? "—"}
          </DetailField>
          <DetailField label="Email / SĐT (đã mask)">{buyer}</DetailField>
        </div>
      </section>

      <section className="flex flex-col gap-3">
        <h3
          className="text-[11px] font-semibold uppercase tracking-wider"
          style={{ color: "var(--color-admin-ink-muted)" }}
        >
          Người nhận
        </h3>
        <DetailField label="Số tài khoản nhận tiền">
          <ReceiverAccountCell
            accountNumber={transaction.receiver_account_number}
            accountName={transaction.receiver_account_name}
            bankName={transaction.receiver_bank_name}
          />
        </DetailField>
        <DetailField label="Tên chủ tài khoản nhận">
          {transaction.receiver_account_name ?? "—"}
        </DetailField>
        <DetailField label="Ngân hàng nhận">
          {transaction.receiver_bank_name ?? "—"}
        </DetailField>
      </section>

      {transaction.request_id ||
      transaction.assignment_id ||
      transaction.quote_id ||
      transaction.rider_id ||
      transaction.user_id ? (
        <section className="flex flex-col gap-3">
          <h3
            className="text-[11px] font-semibold uppercase tracking-wider"
            style={{ color: "var(--color-admin-ink-muted)" }}
          >
            Liên kết
          </h3>
          <div className="grid grid-cols-2 gap-3">
            {transaction.request_id ? (
              <DetailField label="Yêu cầu">
                {transaction.request_id}
              </DetailField>
            ) : null}
            {transaction.assignment_id ? (
              <DetailField label="Phân công">
                {transaction.assignment_id}
              </DetailField>
            ) : null}
            {transaction.quote_id ? (
              <DetailField label="Báo giá">
                {transaction.quote_id}
              </DetailField>
            ) : null}
            {transaction.rider_id ? (
              <DetailField label="Khách hàng">
                {transaction.rider_id}
              </DetailField>
            ) : null}
            {transaction.user_id ? (
              <DetailField label="Người dùng">
                {transaction.user_id}
              </DetailField>
            ) : null}
          </div>
        </section>
      ) : null}

      <section className="flex flex-col gap-2">
        <h3
          className="text-[11px] font-semibold uppercase tracking-wider"
          style={{ color: "var(--color-admin-ink-muted)" }}
        >
          Payload thô từ payOS
        </h3>
        <p
          className="text-[11px]"
          style={{ color: "var(--color-admin-ink-tertiary)" }}
        >
          Dữ liệu thô do payOS gửi về, chỉ đọc. Có thể chứa thông tin nhạy
          cảm — không sao chép ra ngoài hệ thống.
        </p>
        <pre
          className="max-h-96 overflow-auto rounded-xl p-3 text-[11px] leading-relaxed"
          style={{
            backgroundColor: "var(--color-admin-surface-inset)",
            border: "1px solid var(--color-admin-border)",
            color: "var(--color-admin-ink)"
          }}
        >
          {transaction.raw_webhook_payload !== undefined
            ? JSON.stringify(transaction.raw_webhook_payload, null, 2)
            : "Giao dịch này chưa có payload webhook nào được lưu."}
        </pre>
      </section>
    </>
  );
}
