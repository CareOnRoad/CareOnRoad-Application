import {
  fetchAdminServiceRequestQuoteHistory,
  fetchAdminServiceRequests
} from "@/lib/api/admin";
import {
  flattenSearchParams,
  getAdminSession,
  readParam,
  settle,
  type AdminSearchParams
} from "@/lib/admin/session";
import {
  buildRequestCodeLookupQuery,
  REQUEST_CODE_MAX_LENGTH
} from "@/lib/admin/request-code-lookup";

import { AdminLayout } from "@/components/admin/admin-layout";
import {
  CursorPagination,
  DataTable,
  buildCursorHref,
  formatDateTime,
  formatVnd,
  type AdminTableColumn
} from "@/components/admin/data-table";
import { ErrorState, PageHeader, Panel } from "@/components/admin/page-header";
import { StatusBadge } from "@/components/admin/status-badge";
import type { AdminQuote } from "@careonroad/api-contract/admin/quotes";

/**
 * /admin/quotes — the "Báo giá" tab.
 *
 * The backend exposes quotes only through two routes: the supervision list
 * per request (`/service-requests/{id}/quotes/history`) and the single quote
 * detail (`/quotes/{quoteId}`). There is NO global quote list endpoint, so
 * this tab is driven by the REQUEST CODE: the admin enters a request code
 * and the page resolves the request's quote history.
 *
 * The tab therefore never invents a global list the API cannot produce.
 *
 * The resolution is two steps:
 *  1. `GET /api/v1/admin/service-requests?request_code=COR-…` → the request
 *     id (the backend parses the human-readable code under `request_code`);
 *  2. `GET /api/v1/admin/service-requests/{id}/quotes/history` → the quotes.
 *
 * An admin can still paste a raw UUID, which skips step 1.
 */
export default async function AdminQuotesPage({
  searchParams
}: {
  searchParams: Promise<AdminSearchParams>;
}) {
  const { actor, session } = await getAdminSession();
  const params = await searchParams;

  const requestCode = readParam(params, "request_code");
  const cursor = readParam(params, "cursor");
  const flatParams = flattenSearchParams(params);

  // The quote history is served per request, so a request id is required.
  // The admin supplies it through the `request_id` parameter.
  const requestId = readParam(params, "request_id");

  // --- Step 1: resolve the COR- code to a request id ---
  //
  // The lookup only runs when a code was given AND no id was given, so an
  // admin who already knows the UUID pays nothing for the extra request.
  let lookupError: string | undefined;
  let resolvedRequestId = requestId;
  let lookupResult: { count: number; code: string } | undefined;

  if (requestCode && !requestId) {
    let lookupQuery;
    try {
      lookupQuery = buildRequestCodeLookupQuery(requestCode);
    } catch (error) {
      lookupError =
        error instanceof Error
          ? error.message
          : "Mã yêu cầu không hợp lệ.";
    }

    if (!lookupError) {
      const search = await settle(
        fetchAdminServiceRequests(session, lookupQuery)
      );

      if (!search.ok) {
        lookupError = search.error.message;
      } else if (search.data.items.length === 0) {
        lookupError = `Không tìm thấy yêu cầu nào với mã "${requestCode}".`;
      } else if (search.data.items.length > 1) {
        lookupError =
          `Mã "${requestCode}" khớp ${search.data.items.length} yêu cầu. ` +
          "Hãy dùng mã yêu cầu (UUID) để tra cứu chính xác.";
      } else {
        resolvedRequestId = search.data.items[0].id;
        lookupResult = {
          count: search.data.items.length,
          code: requestCode
        };
      }
    }
  }

  // --- Step 2: load the quote history of the resolved request ---
  const historyResult = resolvedRequestId
    ? await settle(
        fetchAdminServiceRequestQuoteHistory(session, resolvedRequestId, {
          cursor,
          limit: 20
        })
      )
    : null;

  return (
    <AdminLayout
      crumb={["CareOnRoad", "Điều hành", "Báo giá"]}
      userName={actor.display_name?.trim() || "Quản trị viên"}
    >
      <div className="flex flex-col gap-6">
        <PageHeader
          title="Báo giá"
          description="Backend chỉ phục vụ báo giá theo từng yêu cầu. Nhập mã yêu cầu để xem lịch sử báo giá của yêu cầu đó."
          endpoint="GET /api/v1/admin/service-requests/{id}/quotes/history"
        />

        <Panel title="Tra cứu">
          <form className="flex flex-col items-stretch gap-3 sm:flex-row sm:flex-wrap sm:items-end" method="get">
            <label className="flex flex-col gap-1">
              <span
                className="text-[11px] font-semibold uppercase tracking-wider"
                style={{ color: "var(--color-admin-ink-muted)" }}
              >
                Mã yêu cầu
              </span>
              <input
                type="text"
                name="request_code"
                defaultValue={requestCode ?? ""}
                placeholder="COR-..."
                maxLength={REQUEST_CODE_MAX_LENGTH}
                className="w-full min-w-0 rounded-lg px-3 py-2 text-sm focus:border-focus-ring"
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
                Mã yêu cầu (UUID)
              </span>
              <input
                type="text"
                name="request_id"
                defaultValue={requestId ?? ""}
                placeholder="UUID của yêu cầu"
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
              Xem lịch sử
            </button>
          </form>
          <p className="text-[11px]" style={{ color: "var(--color-admin-ink-tertiary)" }}>
            Nhập mã dạng COR-… để tra cứu nhanh, hoặc dán UUID lấy từ trang chi
            tiết yêu cầu. Mã COR-… tối đa {REQUEST_CODE_MAX_LENGTH} ký tự.
          </p>
        </Panel>

        {lookupError ? (
          <ErrorState
            title="Không tra cứu được yêu cầu"
            message={lookupError}
          />
        ) : null}

        {!resolvedRequestId ? (
          <Panel title="Lịch sử báo giá">
            <p className="text-sm" style={{ color: "var(--color-admin-ink-muted)" }}>
              Nhập mã yêu cầu (COR-… hoặc UUID) ở trên để xem lịch sử báo giá.
            </p>
          </Panel>
        ) : !historyResult ? null : !historyResult.ok ? (
          <ErrorState
            title="Không tải được lịch sử báo giá"
            message={historyResult.error.message}
          />
        ) : (
          <Panel
            title="Lịch sử báo giá"
            description={
              lookupResult
                ? `Đã tra cứu theo mã ${lookupResult.code}`
                : undefined
            }
          >
            <DataTable<AdminQuote>
              caption="Lịch sử báo giá"
              rows={historyResult.data.items}
              emptyLabel="Yêu cầu chưa có báo giá nào."
              columns={columns}
              rowKey={(row) => row.id}
            />
            <CursorPagination
              page={historyResult.data.page}
              buildHref={(next) => buildCursorHref(flatParams, next)}
            />
          </Panel>
        )}
      </div>
    </AdminLayout>
  );
}

const columns: AdminTableColumn<AdminQuote>[] = [
  {
    key: "id",
    header: "Mã báo giá",
    render: (row) => (
      <a
        href={`/admin/quotes/${row.id}`}
        className="font-mono text-xs underline-offset-2 hover:underline"
        style={{ color: "var(--color-info-fg)" }}
      >
        {row.id}
      </a>
    )
  },
  {
    key: "purpose",
    header: "Mục đích",
    render: (row) => (
      <StatusBadge status={row.purpose} tone="info" label={row.purpose} />
    )
  },
  {
    key: "version",
    header: "Phiên bản",
    render: (row) => (
      <span className="text-xs" style={{ color: "var(--color-admin-ink)" }}>
        v{row.version}
      </span>
    )
  },
  {
    key: "status",
    header: "Trạng thái",
    render: (row) => <StatusBadge status={row.status} />
  },
  {
    key: "total_amount",
    header: "Tổng tiền",
    render: (row) => (
      <span className="text-xs font-semibold" style={{ color: "var(--color-admin-ink)" }}>
        {formatVnd(row.total_amount)}
      </span>
    )
  },
  {
    key: "line_count",
    header: "Số dòng",
    render: (row) => (
      <span className="text-xs" style={{ color: "var(--color-admin-ink-muted)" }}>
        {row.line_count}
      </span>
    )
  },
  {
    key: "expires_at",
    header: "Hết hạn",
    render: (row) => (
      <span className="text-xs" style={{ color: "var(--color-admin-ink-muted)" }}>
        {row.expires_at ? formatDateTime(row.expires_at) : "—"}
      </span>
    )
  },
  {
    key: "created_at",
    header: "Tạo lúc",
    render: (row) => (
      <span className="text-xs" style={{ color: "var(--color-admin-ink-tertiary)" }}>
        {formatDateTime(row.created_at)}
      </span>
    )
  }
];
