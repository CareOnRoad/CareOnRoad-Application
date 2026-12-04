import Link from "next/link";

import {
  fetchAdminPaymentTransactionDetail,
  fetchAdminPaymentTransactions,
  fetchOperationalQueue
} from "@/lib/api/admin";
import {
  flattenSearchParams,
  getAdminSession,
  readParam,
  settle,
  settleOrNotFound,
  type AdminSearchParams
} from "@/lib/admin/session";
import { paymentDateRange } from "@/lib/admin/payment-transactions";

import { AdminLayout } from "@/components/admin/admin-layout";
import {
  CursorPagination,
  DataTable,
  buildCursorHref,
  formatDateTime,
  type AdminTableColumn
} from "@/components/admin/data-table";
import { ErrorState, PageHeader, Panel } from "@/components/admin/page-header";
import { PaymentTransactionFilters } from "@/components/admin/payment-transactions/payment-transaction-filters";
import { StatusBadge } from "@/components/admin/status-badge";

import { PaymentReviewResolver } from "./payment-review-resolver";
import { PaymentTransactionsPanel } from "./payment-transactions-panel";
import { PayosSyncForm } from "./payos-sync-form";

/**
 * /admin/payments — the "Thanh toán" tab.
 *
 * The tab now has FOUR panels, and they are independent:
 *
 *  1. **Giao dịch** — the unified transaction table read from
 *     `GET /api/v1/admin/payments`. It merges repair payments and plan
 *     purchases, because both tables share the `payment_order_code_seq`
 *     sequence and an admin must see incoming money from BOTH sources in
 *     one table (Q-07).
 *  2. **Đồng bộ từ payOS** — the backfill command for the orders that were
 *     created before the metadata feature existed.
 *  3. **Đơn cần soát xét** — the pre-existing manual resolution queue. It
 *     is KEPT INTACT (FR-058): it is a live operational flow, and moving it
 *     would break it.
 *  4. **Xử lý một đơn thanh toán** — the pre-existing resolve form.
 *
 * Every read goes through `settle()` / `settleOrNotFound()`, so a failed
 * request renders an explicit error panel instead of looking like an empty
 * list (FR-061).
 */
export default async function AdminPaymentsPage({
  searchParams
}: {
  searchParams: Promise<AdminSearchParams>;
}) {
  const { actor, session } = await getAdminSession();
  const params = await searchParams;

  // Trang này có HAI danh sách phân trang độc lập, nên mỗi danh sách phải
  // có cursor riêng: nếu chung một `cursor`, việc phân trang bảng giao dịch
  // sẽ làm hỏng phân trang của bảng "Đơn cần soát xét" (và ngược lại).
  const transactionCursor = readParam(params, "cursor");
  const reviewCursor = readParam(params, "review_cursor");
  const selectedOrderId = readParam(params, "order");
  const selectedTransactionId = readParam(params, "transaction");
  const flatParams = flattenSearchParams(params);

  const status = readParam(params, "status");
  const kind = readParam(params, "kind");
  const planCode = readParam(params, "plan_code");
  const from = readParam(params, "from");
  const to = readParam(params, "to");
  const search = readParam(params, "search");
  // `order_code` chỉ được gửi lên API khi nó là CHỮ SỐ thuần: backend từ
  // chối mọi giá trị khác, nên một ô nhập bậy ("abc") sẽ biến thành lỗi 400
  // thay vì bị bỏ qua.
  const orderCodeParam = readParam(params, "order_code");
  const orderCode = orderCodeParam && /^\d+$/.test(orderCodeParam) ? orderCodeParam : undefined;

  // Ô ngày cho ra `YYYY-MM-DD`; nó phải được đổi thành khoảng trong ngày
  // theo giờ Việt Nam, nếu không mọi giao dịch tạo trong ngày "đến ngày" sẽ
  // bị loại (sai một ngày).
  const dateRange = paymentDateRange(from, to);

  const needsReview = await settle(
    fetchOperationalQueue(session, "payments-needs-review", {
      cursor: reviewCursor,
      limit: 20
    })
  );

  // The unified transaction list. An invalid filter (e.g. a `from` after a
  // `to`) makes the backend answer 400 — that must read as an error, not as
  // "no transactions".
  const transactions = await settle(
    fetchAdminPaymentTransactions(session, {
      cursor: transactionCursor,
      limit: 20,
      ...(status ? { status } : {}),
      ...(kind ? { kind } : {}),
      ...(planCode ? { plan_code: planCode } : {}),
      ...(dateRange.from ? { from: dateRange.from } : {}),
      ...(dateRange.to ? { to: dateRange.to } : {}),
      ...(orderCode ? { order_code: Number(orderCode) } : {}),
      ...(search ? { search } : {})
    })
  );

  // The detail of the opened transaction. It is a SEPARATE request because
  // the raw payOS payload is only exposed here, never in the list (FR-045).
  const detail = selectedTransactionId
    ? await settleOrNotFound(
        fetchAdminPaymentTransactionDetail(session, selectedTransactionId)
      )
    : null;

  return (
    <AdminLayout
      crumb={["CareOnRoad", "Điều hành", "Thanh toán"]}
      userName={actor.display_name?.trim() || "Quản trị viên"}
    >
      <div className="flex flex-col gap-6">
        <PageHeader
          title="Thanh toán"
          description="Đối soát toàn bộ giao dịch tiền vào (thanh toán sửa chữa và mua gói dịch vụ), kèm thông tin người chuyển để đối chiếu sao kê."
          endpoint="GET /api/v1/admin/payments"
        />

        <Panel
          title="Giao dịch"
          description="Bấm mã đơn để xem chi tiết, kể cả payload thô từ payOS."
        >
          <PaymentTransactionFilters
            {...(status ? { status } : {})}
            {...(kind ? { kind } : {})}
            {...(planCode ? { planCode } : {})}
            {...(from ? { from } : {})}
            {...(to ? { to } : {})}
            {...(orderCodeParam ? { orderCode: orderCodeParam } : {})}
            {...(search ? { search } : {})}
          />

          {!transactions.ok ? (
            <ErrorState
              title="Không tải được danh sách giao dịch"
              message={transactions.error.message}
            />
          ) : (
            <>
              <PaymentTransactionsPanel
                transactions={transactions.data.items}
                {...(detail && detail.ok ? { detail: detail.data } : {})}
                {...(selectedTransactionId
                  ? { selectedId: selectedTransactionId }
                  : {})}
              />
              <CursorPagination
                page={transactions.data.page}
                buildHref={(next) =>
                  buildCursorHref(flatParams, next, "cursor")
                }
              />
            </>
          )}
        </Panel>

        <Panel
          title="Đồng bộ dữ liệu từ PayOS"
          description="POST /api/v1/admin/payments/sync-payos — backfill thông tin người chuyển cho các đơn cũ."
        >
          <PayosSyncForm />
        </Panel>

        <Panel
          title="Đơn cần soát xét"
          description="Chỉ các đơn ở trạng thái needs_review mới được xử lý."
        >
          {!needsReview.ok ? (
            <ErrorState
              title="Không tải được danh sách đơn cần soát xét"
              message={needsReview.error.message}
            />
          ) : (
            <>
              <DataTable<Record<string, unknown>>
                caption="Đơn thanh toán cần soát xét"
                rows={needsReview.data.items}
                emptyLabel="Không có đơn nào cần soát xét."
                columns={columns}
                rowKey={(row, index) => String(row.id ?? `row-${index}`)}
              />
              <CursorPagination
                page={needsReview.data.page}
                buildHref={(next) =>
                  buildCursorHref(flatParams, next, "review_cursor")
                }
              />
            </>
          )}
        </Panel>

        <Panel
          title="Xử lý một đơn thanh toán"
          description="POST /api/v1/admin/payments/orders/[paymentOrderId]/resolve"
        >
          <PaymentLookup initialOrderId={selectedOrderId} />
        </Panel>
      </div>
    </AdminLayout>
  );
}

const columns: AdminTableColumn<Record<string, unknown>>[] = [
  {
    key: "request_code",
    header: "Mã yêu cầu",
    render: (row) => (
      <span className="font-mono text-xs" style={{ color: "var(--color-admin-ink)" }}>
        {typeof row.request_code === "string" ? row.request_code : "—"}
      </span>
    )
  },
  {
    key: "id",
    header: "Mã đơn",
    render: (row) => (
      <span className="font-mono text-[11px]" style={{ color: "var(--color-admin-ink-muted)" }}>
        {typeof row.id === "string" ? row.id : "—"}
      </span>
    )
  },
  {
    key: "status",
    header: "Trạng thái",
    render: (row) => (
      <StatusBadge
        status="needs_review"
        tone="warning"
        label={typeof row.status === "string" ? row.status : "needs_review"}
      />
    )
  },
  {
    key: "updated_at",
    header: "Cập nhật",
    render: (row) => (
      <span className="text-xs" style={{ color: "var(--color-admin-ink-muted)" }}>
        {formatDateTime(
          typeof row.updated_at === "string" ? row.updated_at : undefined
        )}
      </span>
    )
  },
  {
    key: "actions",
    header: "",
    render: (row) => {
      const id = typeof row.id === "string" ? row.id : "";
      if (!id) {
        return <span style={{ color: "var(--color-admin-ink-tertiary)" }}>—</span>;
      }
      return (
        <Link
          href={`/admin/payments?order=${encodeURIComponent(id)}`}
          className="text-xs font-semibold underline-offset-2 hover:underline"
          style={{ color: "var(--color-info-fg)" }}
        >
          Xử lý →
        </Link>
      );
    }
  }
];

/**
 * The order lookup + resolver.
 *
 * Kept as a client component so the confirmation phrase can be validated
 * before the Server Action is invoked.
 */
function PaymentLookup({ initialOrderId }: { initialOrderId?: string }) {
  return (
    <div className="flex flex-col gap-4">
      <LookupForm initialOrderId={initialOrderId} />
      {initialOrderId ? (
        <PaymentReviewResolver paymentOrderId={initialOrderId} />
      ) : (
        <p className="text-sm" style={{ color: "var(--color-admin-ink-muted)" }}>
          Chọn một đơn trong bảng trên, hoặc nhập mã đơn để xử lý.
        </p>
      )}
    </div>
  );
}

function LookupForm({ initialOrderId }: { initialOrderId?: string }) {
  return (
    <form className="flex flex-col items-stretch gap-3 sm:flex-row sm:flex-wrap sm:items-end" method="get">
      <label className="flex flex-col gap-1">
        <span
          className="text-[11px] font-semibold uppercase tracking-wider"
          style={{ color: "var(--color-admin-ink-muted)" }}
        >
          Mã đơn thanh toán
        </span>
        <input
          type="text"
          name="order"
          defaultValue={initialOrderId ?? ""}
          placeholder="UUID của payment order"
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
        className="rounded-lg px-4 py-2 text-sm font-semibold text-on-ink"
        style={{ backgroundColor: "var(--color-admin-ink)" }}
      >
        Mở đơn
      </button>
    </form>
  );
}
