import { fetchAdminAppStoreStats, fetchAdminTraffic } from "@/lib/api/admin";
import { getAdminSession, settle } from "@/lib/admin/session";

import { AdminLayout } from "@/components/admin/admin-layout";
import { formatDateTime } from "@/components/admin/data-table";
import { ErrorState, PageHeader, Panel } from "@/components/admin/page-header";
import { StatusBadge } from "@/components/admin/status-badge";

import { AppStoreRatingForm } from "./app-store-rating-form";

import type {
  AdminAppStoreStatsResponse,
  AdminTrafficResponse
} from "@careonroad/api-contract/web-stats";

/**
 * /admin/traffic — the "Lưu lượng" tab.
 *
 * Two independent reads:
 *
 *  - `GET /api/v1/admin/traffic` — the web visit counter, broken down per
 *    day and per path.
 *  - `GET /api/v1/admin/traffic/app-store` — the Google Play rating and its
 *    append-only history.
 *
 * The rating is what the landing page shows. Publishing it here is the only
 * way it changes, and every publication is audited.
 */
export default async function AdminTrafficPage() {
  const { actor, session } = await getAdminSession();

  const [traffic, appStore] = await Promise.all([
    settle(fetchAdminTraffic(session)),
    settle(fetchAdminAppStoreStats(session))
  ]);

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
            description="GET /api/v1/admin/traffic/app-store"
          >
            {!appStore.ok ? (
              <ErrorState
                title="Không tải được đánh giá CH Play"
                message={appStore.error.message}
              />
            ) : (
              <AppStoreSection data={appStore.data} />
            )}
          </Panel>

          <Panel
            title="Cập nhật đánh giá CH Play"
            description="POST /api/v1/admin/traffic/app-store"
          >
            {appStore.ok ? (
              <AppStoreRatingForm
                current={{
                  rating: appStore.data.rating,
                  rating_count: appStore.data.rating_count,
                  installs_band: appStore.data.installs_band,
                  app_id: appStore.data.app_id
                }}
              />
            ) : (
              <p className="text-sm" style={{ color: "#3d4d63" }}>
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
    <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
      {stats.map((stat) => (
        <article
          key={stat.label}
          className="flex flex-col gap-2 rounded-2xl bg-white p-5 shadow-sm"
        >
          <span className="text-xs font-semibold uppercase tracking-wider text-ink-muted">
            {stat.label}
          </span>
          <span className="text-3xl font-bold" style={{ color: "#162130" }}>
            {new Intl.NumberFormat("vi-VN").format(stat.value)}
          </span>
        </article>
      ))}
    </div>
  );
}

/** The Google Play rating card plus its append-only history. */
function AppStoreSection({ data }: { data: AdminAppStoreStatsResponse }) {
  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-baseline gap-3">
        <span className="text-3xl font-bold" style={{ color: "#162130" }}>
          {data.rating === null ? "—" : data.rating.toFixed(1)}
        </span>
        <span className="text-sm" style={{ color: "#3d4d63" }}>
          / 5 điểm
        </span>
        <StatusBadge
          status={data.rating === null ? "chua_co_danh_gia" : "da_publish"}
          tone={data.rating === null ? "neutral" : "success"}
          label={
            data.rating === null
              ? "Chưa có đánh giá"
              : `${data.rating_count ?? 0} đánh giá`
          }
        />
        {data.installs_band ? (
          <StatusBadge
            status={data.installs_band}
            tone="info"
            label={`${data.installs_band} lượt cài đặt`}
          />
        ) : null}
      </div>

      {data.updated_at ? (
        <p className="text-xs" style={{ color: "#6b7a8d" }}>
          Cập nhật lần cuối: {formatDateTime(data.updated_at)}
        </p>
      ) : (
        <p className="text-xs" style={{ color: "#6b7a8d" }}>
          Chưa có đánh giá nào được công bố. Landing page hiển thị “Chưa có
          đánh giá”.
        </p>
      )}

      <div className="flex flex-col gap-2">
        <span
          className="text-[11px] font-semibold uppercase tracking-wider"
          style={{ color: "#3d4d63" }}
        >
          Lịch sử (chỉ đọc)
        </span>
        {data.history.length === 0 ? (
          <p className="text-xs" style={{ color: "#6b7a8d" }}>
            Chưa có lịch sử cập nhật.
          </p>
        ) : (
          <ul className="flex flex-col gap-2">
            {data.history.map((entry) => (
              <li
                key={entry.id}
                className="flex flex-wrap items-center gap-2 rounded-lg px-3 py-2 text-xs"
                style={{ backgroundColor: "#f8fafc" }}
              >
                <span className="font-semibold" style={{ color: "#162130" }}>
                  {entry.rating === null ? "—" : entry.rating.toFixed(1)}
                </span>
                <span style={{ color: "#6b7a8d" }}>
                  {entry.rating_count ?? 0} đánh giá
                </span>
                <span style={{ color: "#6b7a8d" }}>
                  {formatDateTime(entry.created_at)}
                </span>
                <span className="w-full" style={{ color: "#3d4d63" }}>
                  {entry.reason}
                </span>
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}
