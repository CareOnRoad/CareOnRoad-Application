"use client";

import { useTransition } from "react";

import { adminSignOutAction } from "@/app/admin/sign-out-action";

export function AdminSignOutButton() {
  const [pending, startTransition] = useTransition();

  return (
    <button
      type="button"
      disabled={pending}
      onClick={() => startTransition(async () => {
        await adminSignOutAction();
      })}
      className="rounded-lg border border-admin-border bg-admin-surface-card px-4 py-2 text-sm font-semibold text-admin-ink transition hover:border-admin-ink disabled:cursor-not-allowed disabled:opacity-60"
    >
      {pending ? "Đang đăng xuất…" : "Đăng xuất"}
    </button>
  );
}
