"use server";

import { revalidatePath } from "next/cache";

import { adminAppStoreStatsMutationSchema } from "@careonroad/api-contract/web-stats";

import { adminPublishAppStoreStats } from "@/lib/api/admin-commands";
import { getAdminSession } from "@/lib/admin/session";

import type { CommandFormState } from "@/components/admin/command-form";

/**
 * Server Actions for the "Lưu lượng" tab.
 *
 * The only write here is the Google Play rating. It is a real admin
 * mutation: the backend stores it, appends a version-history entry and
 * writes the audit log, and it requires both an idempotency key and a
 * reason.
 *
 * The landing page reads the same value through
 * `GET /api/v1/public/stats`, so publishing here is what makes the public
 * rating chip appear.
 */

const INSTALL_BANDS = [
  "0",
  "1-10",
  "10-50",
  "50-100",
  "100-500",
  "500-1000",
  "1000+"
] as const;

function readIdempotencyKey(formData: FormData): string {
  const key = String(formData.get("idempotencyKey") ?? "").trim();
  if (key.length < 8 || key.length > 200) {
    throw new Error(
      "Phiên làm việc của biểu mẫu đã hết hạn. Vui lòng tải lại trang."
    );
  }
  return key;
}

export async function publishAppStoreStatsAction(
  _previous: CommandFormState,
  formData: FormData
): Promise<CommandFormState> {
  const { session } = await getAdminSession();

  const ratingRaw = String(formData.get("rating") ?? "").trim();
  const ratingCountRaw = String(formData.get("rating_count") ?? "").trim();
  const installsBand = String(formData.get("installs_band") ?? "").trim();
  const appId = String(formData.get("app_id") ?? "").trim();

  const parsed = adminAppStoreStatsMutationSchema.safeParse({
    reason: String(formData.get("reason") ?? "").trim(),
    rating: ratingRaw === "" ? undefined : Number(ratingRaw),
    rating_count: ratingCountRaw === "" ? undefined : Number(ratingCountRaw),
    ...(INSTALL_BANDS.includes(installsBand as (typeof INSTALL_BANDS)[number])
      ? { installs_band: installsBand }
      : {}),
    ...(appId ? { app_id: appId } : {})
  });

  if (!parsed.success) {
    return {
      ok: false,
      message:
        "Dữ liệu không hợp lệ: điểm đánh giá phải từ 0 đến 5 và số lượt đánh giá phải là số nguyên không âm."
    };
  }

  const result = await adminPublishAppStoreStats(
    session,
    parsed.data,
    readIdempotencyKey(formData)
  );

  if (result.ok) {
    revalidatePath("/admin/traffic");
    revalidatePath("/admin/dashboard");
    return {
      ok: true,
      message: "Đã cập nhật đánh giá Google Play. Landing page sẽ hiển thị số liệu mới."
    };
  }

  return {
    ok: false,
    message: result.message,
    reason:
      result.details &&
      typeof result.details === "object" &&
      "reason" in result.details &&
      typeof (result.details as { reason?: unknown }).reason === "string"
        ? (result.details as { reason: string }).reason
        : undefined
  };
}
