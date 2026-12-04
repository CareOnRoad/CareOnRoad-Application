import { fetchAdminTraffic } from "@/lib/api/admin";
import { getAdminSession, settle } from "@/lib/admin/session";

import { AdminLayout } from "@/components/admin/admin-layout";
import { ErrorState, PageHeader, Panel } from "@/components/admin/page-header";
import { StatusBadge } from "@/components/admin/status-badge";

import { AppStoreRatingForm } from "./app-store-rating-form";

import type { AdminTrafficResponse } from "@careonroad/api-contract/web-stats";

/**
 * /admin/traffic — the "Lưu lượng" tab.
 *
 * Two independent reads:
 *
 *  - `GET /api/v1/admin/traffic` — the web visit counter, broken down per
 *    day and per path. It ALSO carries the published Google Play rating.
 *  - `POST /api/v1/admin/traffic/app-store` — publishing a new rating.
 *
 * Why the rating is read from `/admin/traffic` and not from
 * `/admin/traffic/app-store`:
 *
 * The backend route file `app/api/v1/admin/traffic/app-store/route.ts`
 * exports ONLY `POST`. A `GET` on it returns **405 Method Not Allowed**.
 * The read handler exists in the backend service layer, but it is not wired
 * to the HTTP route, and the backend is out of scope for this change.
 *
 * The fix therefore stays on the web side: `/admin/traffic` already returns
 * the CURRENT rating (`rating: { value, rating_count, installs_band,
 * has_rating }`), so that is the source of truth for the values shown here.
 * The append-only version HISTORY is not served by any GET route, so it is
 * not rendered — see the note in the "Lịch sử" panel below.
 */
export default async function AdminTrafficPage() {
  const { actor, session } = await getAdminSession();

  const traffic = await settle(fetchAdminTraffic(session));

  return (
    <AdminLayout
      crumb={["CareOnRoad", "Điều hành", "Lưu lượng"]}
      userName={actor.display_name?.trim() || "Quản trị viên"}
    >
      <div className="flex flex-col gap-6">
        <PageHeader
          title="Lưu lượng & đánh giá"
          description="Lượt truy cập landing page và điểm đánh giá Google Play hiển thị công khai."
          endpoint="GET /api/v1/admin/traffic"
        />

        {!traffic.ok ? (
          <ErrorState
            title="Không tải được số liệu lưu lượng"
            message={traffic.error.message}
          />
        ) : (
          <TrafficSummary traffic={traffic.data} />
        )}

        <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
          <Panel
            title="Đánh giá Google Play"
            description="GET /api/v1/admin/traffic"
          >
            {!traffic.ok ? (
              <ErrorState
                title="Không tải được đánh giá CH Play"
                message={traffic.error.message}
              />
            ) : (
              <AppStoreSection traffic={traffic.data} />
            )}
          </Panel>

          <Panel
            title="Cập nhật đánh giá CH Play"
            description="POST /api/v1/admin/traffic/app-store"
          >
            {traffic.ok ? (
              <AppStoreRatingForm
                current={{
                  rating: traffic.data.rating?.value ?? null,
                  rating_count: traffic.data.rating?.rating_count ?? null,
                  installs_band: traffic.data.rating?.installs_band ?? null,
                  app_id: null
                }}
              />
            ) : (
              <p className="text-sm" style={{ color: "var(--color-admin-ink-muted)" }}>
                Không tải được số liệu hiện tại nên chưa thể mở biểu mẫu cập
                nhật. Vui lòng tải lại trang.
              </p>
            )}
          </Panel>
        </div>
      </div>
    </AdminLayout>
  );
}

/** The KPI row: total visits, unique visitors, today, this week. */
function TrafficSummary({ traffic }: { traffic: AdminTrafficResponse }) {
  const stats = [
    { label: "Tổng lượt truy cập", value: traffic.total_visits },
    { label: "Người truy cập duy nhất", value: traffic.unique_visitors },
    { label: "Hôm nay", value: traffic.today_visits },
    { label: "7 ngày gần nhất", value: traffic.week_visits }
  ];

  return (
    <div className="grid grid-cols-1 gap-4 lg:grid-cols-4">
      {stats.map((stat) => (
        <article
          key={stat.label}
          className="flex flex-col gap-2 rounded-2xl bg-admin-surface-card p-5 shadow-sm"
        >
          <span className="text-xs font-semibold uppercase tracking-wider text-admin-ink-muted">
            {stat.label}
          </span>
          <span className="text-3xl font-bold" style={{ color: "var(--color-admin-ink)" }}>
            {new Intl.NumberFormat("vi-VN").format(stat.value)}
          </span>
        </article>
      ))}
    </div>
  );
}

/**
 * The Google Play rating card.
 *
 * A missing rating renders "—", never `0`: "we have no rating yet" and "the
 * app is rated 0 stars" are very different statements.
 */
function AppStoreSection({ traffic }: { traffic: AdminTrafficResponse }) {
  const rating = traffic.rating;

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-baseline gap-3">
        <span className="text-3xl font-bold" style={{ color: "var(--color-admin-ink)" }}>
          {rating ? rating.value.toFixed(1) : "—"}
        </span>
        <span className="text-sm" style={{ color: "var(--color-admin-ink-muted)" }}>
          / 5 điểm
        </span>
        <StatusBadge
          status={rating ? "da_publish" : "chua_co_danh_gia"}
          tone={rating ? "success" : "neutral"}
          label={rating ? `${rating.rating_count} đánh giá` : "Chưa có đánh giá"}
        />
        {rating?.installs_band ? (
          <StatusBadge
            status={rating.installs_band}
            tone="info"
            label={`${rating.installs_band} lượt cài đặt`}
          />
        ) : null}
      </div>

      {rating ? (
        <p className="text-xs" style={{ color: "var(--color-admin-ink-tertiary)" }}>
          Điểm đánh giá hiện đang hiển thị công khai trên landing page.
        </p>
      ) : (
        <p className="text-xs" style={{ color: "var(--color-admin-ink-tertiary)" }}>
          Chưa có đánh giá nào được công bố. Landing page hiển thị “Chưa có
          đánh giá”.
        </p>
      )}

      <div className="flex flex-col gap-2">
        <span
          className="text-[11px] font-semibold uppercase tracking-wider"
          style={{ color: "var(--color-admin-ink-muted)" }}
        >
          Lịch sử (chỉ đọc)
        </span>
        <p
          className="rounded-lg px-3 py-2 text-xs"
          style={{ backgroundColor: "var(--color-admin-surface-row)", color: "var(--color-admin-ink-tertiary)" }}
        >
          Lịch sử phiên bản đánh giá chưa được backend phục vụ qua GET. Mỗi
          lần cập nhật vẫn được ghi vào nhật ký kiểm toán tại{" "}
          <span className="font-mono">/admin/audit</span>.
        </p>
      </div>
    </div>
  );
}
