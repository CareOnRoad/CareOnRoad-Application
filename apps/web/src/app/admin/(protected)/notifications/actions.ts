"use server";

import { revalidatePath } from "next/cache";

import { adminTestNotificationSchema } from "@careonroad/api-contract/admin/delivery";

import { adminSendTestNotification } from "@/lib/api/admin-commands";
import { getAdminSession } from "@/lib/admin/session";

import type { CommandFormState } from "@/components/admin/command-form";

/**
 * Server Action cho nút "Gửi thông báo thử nghiệm".
 *
 * Dùng để chứng minh đường gửi thật (backend → nhà cung cấp → thiết bị)
 * mà không cần sinh sự kiện nghiệp vụ. Backend giới hạn 1 thông báo cho mỗi
 * người dùng mỗi 60 giây và yêu cầu `reason`.
 */
function readIdempotencyKey(formData: FormData): string {
  const key = String(formData.get("idempotencyKey") ?? "").trim();
  if (key.length < 8 || key.length > 200) {
    throw new Error(
      "Phiên làm việc của biểu mẫu đã hết hạn. Vui lòng tải lại trang."
    );
  }
  return key;
}

export async function sendTestNotificationAction(
  _previous: CommandFormState,
  formData: FormData
): Promise<CommandFormState> {
  const { session } = await getAdminSession();

  const parsed = adminTestNotificationSchema.safeParse({
    user_id: String(formData.get("user_id") ?? "").trim(),
    title: String(formData.get("title") ?? "").trim(),
    body: String(formData.get("body") ?? "").trim(),
    reason: String(formData.get("reason") ?? "").trim()
  });

  if (!parsed.success) {
    return {
      ok: false,
      message:
        "Dữ liệu không hợp lệ: cần UUID người dùng, tiêu đề, nội dung và lý do (tối thiểu 10 ký tự)."
    };
  }

  const result = await adminSendTestNotification(
    session,
    parsed.data,
    readIdempotencyKey(formData)
  );

  if (result.ok) {
    revalidatePath("/admin/notifications");
    return {
      ok: true,
      message: `Đã tạo thông báo thử nghiệm ${result.data.notification_id}. Chạy worker outbox để gửi.`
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
