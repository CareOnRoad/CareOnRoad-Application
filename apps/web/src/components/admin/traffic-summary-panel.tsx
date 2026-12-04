import type { AdminTrafficResponse } from "@careonroad/api-contract/web-stats";

/**
 * The public-traffic summary panel.
 *
 * Shows the numbers the landing page exposes — the visit counter and the
 * Google Play rating — plus the per-day bars and the busiest paths.
 *
 * Two rules:
 *
 *  - a failed read renders an explicit unavailable chip, never a fake `0`;
 *  - the rating shows "Chưa có đánh giá" until an admin publishes one.
 */
export function TrafficSummaryPanel({
  traffic
}: {
  traffic: AdminTrafficResponse | null;
}) {
  if (!traffic) {
    return (
      <div className="flex flex-col gap-3">
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-4">
          {["Tổng lượt truy cập", "Người truy cập duy nhất", "Hôm nay", "7 ngày gần nhất"].map(
            (label) => (
              <article
                key={label}
                className="flex flex-col gap-2 rounded-2xl bg-admin-surface-card p-5 shadow-sm"
              >
                <span className="text-xs font-semibold uppercase tracking-wider text-admin-ink-muted">
                  {label}
                </span>
                <span className="text-3xl font-bold" style={{ color: "var(--color-admin-ink-quiet)" }}>
                  —
                </span>
              </article>
            )
          )}
        </div>
        <p
          className="rounded-lg px-3 py-2 text-xs font-semibold"
          style={{ background: "var(--color-danger-tint-faint)", color: "var(--color-danger-fg)" }}
        >
          Không tải được số liệu lưu lượng — GET /api/v1/admin/traffic
        </p>
      </div>
    );
  }

  const stats = [
    { label: "Tổng lượt truy cập", value: traffic.total_visits },
    { label: "Người truy cập duy nhất", value: traffic.unique_visitors },
    { label: "Hôm nay", value: traffic.today_visits },
    { label: "7 ngày gần nhất", value: traffic.week_visits }
  ];

  const maxDaily = traffic.daily.reduce(
    (max, day) => Math.max(max, day.view_count),
    0
  );

  return (
    <div className="flex flex-col gap-4">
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

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <section
          className="flex flex-col gap-3 rounded-2xl bg-admin-surface-card p-5 shadow-sm"
          style={{ border: "1px solid var(--color-admin-border)" }}
        >
          <h3 className="text-sm font-bold" style={{ color: "var(--color-admin-ink)" }}>
            Lượt truy cập theo ngày
          </h3>
          {traffic.daily.length === 0 ? (
            <p className="text-xs" style={{ color: "var(--color-admin-ink-tertiary)" }}>
              Chưa có dữ liệu trong khoảng thời gian này.
            </p>
          ) : (
            <ul className="flex flex-col gap-1.5">
              {traffic.daily.map((day) => (
                <li key={day.local_date} className="flex items-center gap-3">
                  <span
                    className="w-20 shrink-0 text-[11px]"
                    style={{ color: "var(--color-admin-ink-tertiary)" }}
                  >
                    {day.local_date}
                  </span>
                  <span
                    className="h-2 rounded-full"
                    style={{
                      width: `${barWidth(day.view_count, maxDaily)}%`,
                      minWidth: day.view_count > 0 ? "4px" : "0",
                      backgroundColor: "var(--color-success-strong)"
                    }}
                  />
                  <span
                    className="ml-auto text-[11px] font-semibold"
                    style={{ color: "var(--color-admin-ink)" }}
                  >
                    {day.view_count}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </section>

        <section
          className="flex flex-col gap-3 rounded-2xl bg-admin-surface-card p-5 shadow-sm"
          style={{ border: "1px solid var(--color-admin-border)" }}
        >
          <h3 className="text-sm font-bold" style={{ color: "var(--color-admin-ink)" }}>
            Đánh giá Google Play
          </h3>
          <div className="flex flex-wrap items-baseline gap-3">
            <span className="text-3xl font-bold" style={{ color: "var(--color-admin-ink)" }}>
              {traffic.rating ? traffic.rating.value.toFixed(1) : "—"}
            </span>
            <span className="text-sm" style={{ color: "var(--color-admin-ink-muted)" }}>
              / 5 điểm
            </span>
            {traffic.rating ? (
              <span className="text-xs" style={{ color: "var(--color-admin-ink-tertiary)" }}>
                {traffic.rating.rating_count} đánh giá
                {traffic.rating.installs_band
                  ? ` · ${traffic.rating.installs_band} lượt cài đặt`
                  : ""}
              </span>
            ) : (
              <span className="text-xs" style={{ color: "var(--color-admin-ink-tertiary)" }}>
                Chưa có đánh giá
              </span>
            )}
          </div>

          <h3 className="mt-2 text-sm font-bold" style={{ color: "var(--color-admin-ink)" }}>
            Đường dẫn phổ biến nhất
          </h3>
          {traffic.top_paths.length === 0 ? (
            <p className="text-xs" style={{ color: "var(--color-admin-ink-tertiary)" }}>
              Chưa có dữ liệu trong khoảng thời gian này.
            </p>
          ) : (
            <ul className="flex flex-col gap-1">
              {traffic.top_paths.map((path) => (
                <li
                  key={path.path_bucket}
                  className="flex items-center justify-between gap-3 text-xs"
                >
                  <span style={{ color: "var(--color-admin-ink-muted)" }}>{path.path_bucket}</span>
                  <span className="font-semibold" style={{ color: "var(--color-admin-ink)" }}>
                    {path.view_count}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>
    </div>
  );
}

/**
 * The bar width of a day, as a percentage of the busiest day.
 *
 * A day with no traffic gets a zero-width bar rather than a fake minimum,
 * so the chart never invents a value.
 */
function barWidth(value: number, max: number): number {
  if (value <= 0 || max <= 0) {
    return 0;
  }
  return Math.max(2, Math.round((value / max) * 100));
}
