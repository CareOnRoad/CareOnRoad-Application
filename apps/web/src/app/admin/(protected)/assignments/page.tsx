import {
  fetchAdminAssignment,
  fetchAdminAssignmentTimeline,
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
  type AdminTableColumn
} from "@/components/admin/data-table";
import { ErrorState, PageHeader, Panel } from "@/components/admin/page-header";
import { DetailField, StatusBadge } from "@/components/admin/status-badge";

import type {
  AdminAssignmentDetail,
  AdminAssignmentTimelineItem
} from "@careonroad/api-contract/admin/assignments";

/**
 * /admin/assignments — the "Điều phối" tab.
 *
 * The backend has NO global assignment list endpoint: assignments are only
 * reachable per id, through their request, or through the dispatch views of
 * a request.
 *
 * This tab therefore lists the assignments OF ONE REQUEST. The admin enters
 * the request id, and the page reads:
 *  - `GET /api/v1/admin/service-requests/{id}`           → the assignment
 *  - `GET /api/v1/admin/assignments/{id}`               → the assignment detail
 *  - `GET /api/v1/admin/assignments/{id}/timeline`      → the history
 *
 * A dispatch round view is offered alongside, since the round list is what
 * an admin actually browses when investigating a stuck dispatch.
 *
 * The request can be given as a human-readable COR- code or as a raw UUID.
 * The COR- code is resolved through
 * `GET /api/v1/admin/service-requests?request_code=COR-…`, because the
 * rescue menu was hidden (Q-01) and the code is now one of the only entries
 * an admin has to this tab (FR-027).
 */
export default async function AdminAssignmentsPage({
  searchParams
}: {
  searchParams: Promise<AdminSearchParams>;
}) {
  const { actor, session } = await getAdminSession();
  const params = await searchParams;

  const requestId = readParam(params, "request_id");
  const requestCode = readParam(params, "request_code");
  const flatParams = flattenSearchParams(params);

  const assignmentId = readParam(params, "assignment_id");

  // --- Resolve the COR- code to a request id ---
  let lookupError: string | undefined;
  let resolvedRequestId = requestId;

  if (requestCode && !requestId) {
    let lookupQuery;
    try {
      lookupQuery = buildRequestCodeLookupQuery(requestCode);
    } catch (error) {
      lookupError =
        error instanceof Error ? error.message : "Mã yêu cầu không hợp lệ.";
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
      }
    }
  }

  const [detailResult, timelineResult] = assignmentId
    ? await Promise.all([
        settle(fetchAdminAssignment(session, assignmentId)),
        settle(
          fetchAdminAssignmentTimeline(session, assignmentId, {
            cursor: readParam(params, "cursor"),
            limit: 50
          })
        )
      ])
    : [null, null];

  return (
    <AdminLayout
      crumb={["CareOnRoad", "Điều hành", "Điều phối"]}
      userName={actor.display_name?.trim() || "Quản trị viên"}
    >
      <div className="flex flex-col gap-6">
        <PageHeader
          title="Điều phối"
          description="Backend không có danh sách phân công toàn cục. Tra cứu theo mã yêu cầu (COR-…), mã phân công hoặc mở từ trang chi tiết yêu cầu."
          endpoint="GET /api/v1/admin/assignments/{id}"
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
                Mã phân công
              </span>
              <input
                type="text"
                name="assignment_id"
                defaultValue={assignmentId ?? ""}
                placeholder="UUID của phân công"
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
              Tra cứu
            </button>
          </form>
          <p className="text-[11px]" style={{ color: "var(--color-admin-ink-tertiary)" }}>
            Nhập mã dạng COR-… để tra cứu nhanh, hoặc dán UUID. Mã COR-… tối
            đa {REQUEST_CODE_MAX_LENGTH} ký tự.
          </p>
        </Panel>

        {lookupError ? (
          <ErrorState
            title="Không tra cứu được yêu cầu"
            message={lookupError}
          />
        ) : null}

        {resolvedRequestId && !assignmentId ? (
          <Panel
            title="Yêu cầu đã tra cứu"
            description={`Mã yêu cầu: ${resolvedRequestId}`}
          >
            <p className="text-sm" style={{ color: "var(--color-admin-ink-muted)" }}>
              Yêu cầu đã được tra cứu. Nhập mã phân công để xem chi tiết phân
              công và dòng thời gian của nó.
            </p>
          </Panel>
        ) : null}

        {!assignmentId ? (
          <Panel title="Phân công">
            <p className="text-sm" style={{ color: "var(--color-admin-ink-muted)" }}>
              Nhập mã phân công ở trên để xem chi tiết.
            </p>
          </Panel>
        ) : !detailResult ? null : !detailResult.ok ? (
          <ErrorState
            title="Không tải được thông tin phân công"
            message={detailResult.error.message}
          />
        ) : (
          <>
            <Panel
              title="Phân công"
              description={`GET /api/v1/admin/assignments/${assignmentId}`}
            >
              <AssignmentSummary assignment={detailResult.data} />
            </Panel>

            <Panel title="Dòng thời gian">
              {!timelineResult || !timelineResult.ok ? (
                <ErrorState
                  title="Không tải được dòng thời gian"
                  message={
                    timelineResult && !timelineResult.ok
                      ? timelineResult.error.message
                      : "Không tải được dữ liệu."
                  }
                />
              ) : (
                <>
                  <DataTable<AdminAssignmentTimelineItem>
                    caption="Dòng thời gian phân công"
                    rows={timelineResult.data.items}
                    emptyLabel="Chưa có sự kiện nào trên phân công này."
                    columns={timelineColumns}
                    rowKey={(row) => row.id}
                  />
                  <CursorPagination
                    page={timelineResult.data.page}
                    buildHref={(next) => buildCursorHref(flatParams, next)}
                  />
                </>
              )}
            </Panel>
          </>
        )}
      </div>
    </AdminLayout>
  );
}

function AssignmentSummary({
  assignment
}: {
  assignment: AdminAssignmentDetail;
}) {
  return (
    <div className="grid grid-cols-1 gap-5 md:grid-cols-4">
      <DetailField label="Trạng thái">
        <StatusBadge status={assignment.status} />
      </DetailField>
      <DetailField label="Trạng thái yêu cầu">
        <StatusBadge status={assignment.request_status} />
      </DetailField>
      <DetailField label="Kỹ thuật viên">
        <span className="font-mono text-xs">{assignment.mechanic_id}</span>
      </DetailField>
      <DetailField label="Nguồn">
        {assignment.source}
      </DetailField>
      <DetailField label="Nhận việc lúc">
        {formatDateTime(assignment.accepted_at)}
      </DetailField>
      <DetailField label="Bắt đầu lúc">
        {assignment.started_at ? formatDateTime(assignment.started_at) : "—"}
      </DetailField>
      <DetailField label="Hoàn thành lúc">
        {assignment.completed_at ? formatDateTime(assignment.completed_at) : "—"}
      </DetailField>
      <DetailField label="Loại việc">
        {assignment.work_slot}
      </DetailField>
      <DetailField label="Hành động được phép">
        <span className="flex flex-wrap gap-1">
          {assignment.next_action_codes.map((code) => (
            <StatusBadge key={code} status={code} tone="info" label={code} />
          ))}
        </span>
      </DetailField>
      <DetailField label="Lý do chặn thao tác">
        <span className="flex flex-wrap gap-1">
          {assignment.commitment_reason_codes.length === 0
            ? "—"
            : assignment.commitment_reason_codes.map((code) => (
                <StatusBadge key={code} status={code} tone="warning" label={code} />
              ))}
        </span>
      </DetailField>
    </div>
  );
}

const timelineColumns: AdminTableColumn<AdminAssignmentTimelineItem>[] = [
  {
    key: "type",
    header: "Loại",
    render: (row) => (
      <StatusBadge
        status={row.type}
        tone={row.type === "status" ? "info" : "neutral"}
        label={row.type === "status" ? "Chuyển trạng thái" : "Hành động quản trị"}
      />
    )
  },
  {
    key: "transition",
    header: "Nội dung",
    render: (row) => (
      <span className="text-xs" style={{ color: "var(--color-admin-ink-muted)" }}>
        {row.type === "status"
          ? `${row.from_status ?? "—"} → ${row.to_status}`
          : (row.action ?? "—")}
      </span>
    )
  },
  {
    key: "actor_id",
    header: "Người thực hiện",
    render: (row) => (
      <span className="font-mono text-xs" style={{ color: "var(--color-admin-ink-tertiary)" }}>
        {row.actor_id ?? "—"}
      </span>
    )
  },
  {
    key: "created_at",
    header: "Thời điểm",
    render: (row) => (
      <span className="text-xs" style={{ color: "var(--color-admin-ink-muted)" }}>
        {formatDateTime(row.created_at)}
      </span>
    )
  }
];
