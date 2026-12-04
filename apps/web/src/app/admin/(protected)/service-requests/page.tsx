import Link from "next/link";

import { getAdminSession } from "@/lib/admin/session";
import {
  HIDDEN_FEATURE_NOTICE_BODY,
  HIDDEN_FEATURE_NOTICE_TITLE
} from "@/lib/admin/hidden-feature";

import { AdminLayout } from "@/components/admin/admin-layout";
import { EmptyState, PageHeader } from "@/components/admin/page-header";

/**
 * /admin/service-requests — the "Yêu cầu dịch vụ" tab.
 *
 * The tab is HIDDEN from the sidebar (Q-01): the mobile app dropped the
 * rider's rescue entry points, so the console must not offer an operator a
 * menu for a flow users can no longer start.
 *
 * The ROUTE is kept, and this page renders an explicit notice instead of a
 * 404, because:
 *
 *  - the backend still serves `GET /api/v1/admin/service-requests`, which
 *    the mechanics and admin supervision flows read;
 *  - an admin with a bookmarked link must get an explanation, not an error.
 *
 * The `request_code` filter that used to live here is still reachable: the
 * COR- lookup on `/admin/quotes` and `/admin/assignments` calls the same
 * backend route (FR-027).
 */
export default async function AdminServiceRequestsPage() {
  const { actor } = await getAdminSession();

  return (
    <AdminLayout
      crumb={["CareOnRoad", "Điều hành", "Yêu cầu dịch vụ"]}
      userName={actor.display_name?.trim() || "Quản trị viên"}
    >
      <div className="flex flex-col gap-6">
        <PageHeader
          title="Yêu cầu dịch vụ"
          description="Giám sát toàn bộ yêu cầu từ lúc gửi đến khi hoàn thành hoặc huỷ."
          endpoint="GET /api/v1/admin/service-requests"
        />

        <EmptyState
          title={HIDDEN_FEATURE_NOTICE_TITLE}
          description={HIDDEN_FEATURE_NOTICE_BODY}
          action={
            <Link
              href="/admin/dashboard"
              className="mt-2 rounded-lg px-4 py-2 text-sm font-semibold text-on-ink"
              style={{ backgroundColor: "var(--color-admin-ink)" }}
            >
              Về trang Tổng quan
            </Link>
          }
        />

        <div className="flex flex-wrap gap-3">
          <Link
            href="/admin/quotes"
            className="rounded-lg px-4 py-2 text-sm font-semibold"
            style={{ border: "1px solid var(--color-admin-border)", color: "var(--color-admin-ink)" }}
          >
            Tra cứu báo giá theo mã COR-…
          </Link>
          <Link
            href="/admin/assignments"
            className="rounded-lg px-4 py-2 text-sm font-semibold"
            style={{ border: "1px solid var(--color-admin-border)", color: "var(--color-admin-ink)" }}
          >
            Tra cứu phân công theo mã COR-…
          </Link>
        </div>
      </div>
    </AdminLayout>
  );
}
