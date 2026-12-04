"use client";

import { useRouter } from "next/navigation";
import type {
  AdminPaymentTransaction,
  AdminPaymentTransactionDetail
} from "@careonroad/api-contract/admin/payments";

import { PaymentTransactionDrawer } from "@/components/admin/payment-transactions/payment-transaction-drawer";
import { PaymentTransactionsTable } from "@/components/admin/payment-transactions/payment-transactions-table";

/**
 * Vùng tương tác của bảng giao dịch: bảng + drawer chi tiết.
 *
 * Giao dịch đang xem nằm TRÊN URL (`?transaction=<id>`), nên:
 *
 *  - một giao dịch đang mở có thể chia sẻ/bookmark được;
 *  - `Esc` hoặc nút đóng chỉ cần bỏ param đi — không phải state riêng;
 *  - chi tiết đầy đủ (kể cả `raw_webhook_payload`, vốn KHÔNG có ở cấp
 *    danh sách — FR-045) được tải ở tầng server khi URL đổi, nên drawer
 *    không bao giờ hiển thị payload cũ của giao dịch trước đó.
 */
export function PaymentTransactionsPanel({
  transactions,
  detail = null,
  selectedId = null
}: {
  transactions: AdminPaymentTransaction[];
  /** Chi tiết của giao dịch đang mở, nếu có. */
  detail?: AdminPaymentTransactionDetail | null;
  /** Id của giao dịch đang mở (theo URL). */
  selectedId?: string | null;
}) {
  const router = useRouter();

  // Drawer đang tải khi URL đã trỏ tới một giao dịch nhưng chi tiết chưa
  // về. Suy ra trực tiếp từ props nên không cần state riêng — và không
  // cần effect để đồng bộ.
  const loading = selectedId !== null && detail === null;

  function open(transaction: AdminPaymentTransaction) {
    const params = new URLSearchParams(window.location.search);
    params.set("transaction", transaction.id);
    router.push(`/admin/payments?${params.toString()}`);
  }

  function close() {
    const params = new URLSearchParams(window.location.search);
    params.delete("transaction");
    const query = params.toString();
    router.push(query ? `/admin/payments?${query}` : "/admin/payments");
  }

  return (
    <>
      <PaymentTransactionsTable transactions={transactions} onSelect={open} />
      <PaymentTransactionDrawer
        transaction={detail}
        onClose={close}
        loading={loading}
      />
    </>
  );
}
