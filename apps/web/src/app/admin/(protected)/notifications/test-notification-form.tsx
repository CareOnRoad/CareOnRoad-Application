"use client";

import { CommandForm } from "@/components/admin/command-form";

import { sendTestNotificationAction } from "./actions";

/**
 * Form gửi thông báo thử nghiệm tới một người dùng.
 *
 * Dùng khi cần chứng minh đường gửi thật hoạt động (smoke test trên thiết
 * bị thật) mà không muốn sinh sự kiện nghiệp vụ.
 */
export function TestNotificationForm({
  defaultUserId
}: {
  defaultUserId?: string;
}) {
  return (
    <CommandForm
      action={sendTestNotificationAction}
      label="Gửi thông báo thử nghiệm"
      confirmText="Gửi thử"
      description="Tạo một thông báo thật cho một người dùng để kiểm tra đường gửi tới thiết bị. Hệ thống giới hạn 1 lần mỗi người dùng mỗi 60 giây."
    >
      <div className="grid gap-3 md:grid-cols-2">
        <label className="flex flex-col gap-1">
          <span
            className="text-[11px] font-semibold uppercase tracking-wider"
            style={{ color: "var(--color-admin-ink-muted)" }}
          >
            Người nhận (UUID) <span style={{ color: "var(--color-danger-fg)" }}>*</span>
          </span>
          <input
            type="text"
            name="user_id"
            required
            defaultValue={defaultUserId ?? ""}
            placeholder="00000000-0000-4000-8000-000000000000"
            className="w-full min-w-0 rounded-lg px-3 py-2 text-sm focus:border-focus-ring"
            style={{ border: "1px solid var(--color-admin-border-strong)", color: "var(--color-admin-ink)" }}
          />
        </label>

        <label className="flex flex-col gap-1">
          <span
            className="text-[11px] font-semibold uppercase tracking-wider"
            style={{ color: "var(--color-admin-ink-muted)" }}
          >
            Tiêu đề <span style={{ color: "var(--color-danger-fg)" }}>*</span>
          </span>
          <input
            type="text"
            name="title"
            required
            maxLength={200}
            defaultValue="Kiểm tra thông báo"
            className="w-full min-w-0 rounded-lg px-3 py-2 text-sm focus:border-focus-ring"
            style={{ border: "1px solid var(--color-admin-border-strong)", color: "var(--color-admin-ink)" }}
          />
        </label>
      </div>

      <label className="flex flex-col gap-1">
        <span
          className="text-[11px] font-semibold uppercase tracking-wider"
          style={{ color: "var(--color-admin-ink-muted)" }}
        >
          Nội dung <span style={{ color: "var(--color-danger-fg)" }}>*</span>
        </span>
        <textarea
          name="body"
          required
          rows={2}
          maxLength={1000}
          defaultValue="Đây là thông báo thử nghiệm từ bảng quản trị."
          className="w-full min-w-0 rounded-lg px-3 py-2 text-sm focus:border-focus-ring"
          style={{ border: "1px solid var(--color-admin-border-strong)", color: "var(--color-admin-ink)", resize: "vertical" }}
        />
      </label>
    </CommandForm>
  );
}
