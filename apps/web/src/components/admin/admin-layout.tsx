import type { CSSProperties, ReactNode } from "react";

import { AdminSignOutButton } from "@/app/admin/forbidden/sign-out-button";
import { AdminNav, AdminDrawer } from "@/components/admin/admin-nav";
import type { AdminNavBadge } from "@/lib/admin/nav";

/**
 * Admin dashboard layout chrome — theo figma Section `256:15205`.
 *
 * Mỗi frame dashboard có 3 khối:
 *  - Aside (256×...): sidebar logo + nav với badges
 *  - Header (1184×64): topbar breadcrumb + user chip + zone selector
 *  - Main (1136-1184): nội dung riêng từng trang
 *
 * Component này render aside + header và slot nội dung vào Main.
 *
 * The navigation itself lives in `@/lib/admin/nav` — a single source of
 * truth for the 13 tabs. A page never defines its own menu, so a tab cannot
 * disappear from the sidebar just because someone forgot to update a list.
 */

interface AdminLayoutProps {
  children: ReactNode;
  /** Optional badge overrides, keyed by nav href. */
  badges?: Record<string, AdminNavBadge>;
  crumb?: string[];
  userName?: string;
}

const ink: CSSProperties = { color: "var(--color-admin-ink)" };
const inkSubtle: CSSProperties = { color: "var(--color-admin-ink-muted)" };
const accentGreen: CSSProperties = { color: "var(--color-success-fg)" };

/** Up to two initials from the signed-in display name, e.g. "Nguyễn Minh An" → "NA". */
function initialsOf(userName: string) {
  const words = userName.trim().split(/\s+/).filter(Boolean);
  if (words.length === 0) {
    return "?";
  }
  const first = words[0].charAt(0);
  const last = words.length > 1 ? words[words.length - 1].charAt(0) : "";
  return `${first}${last}`.toUpperCase();
}

/**
 * The logo block at the top of the sidebar.
 *
 * It is rendered in the fixed sidebar on a wide screen and again at the top
 * of the drawer on a narrow one, so it lives in its own component.
 */
function SidebarBrand() {
  return (
    <div className="flex flex-col gap-1 px-5 pb-6 pt-7">
      <div className="flex items-center gap-2">
        <span
          className="grid h-9 w-9 place-items-center rounded-lg text-base font-bold"
          style={{ backgroundColor: "var(--color-admin-ink)", color: "var(--color-on-ink)" }}
        >
          CR
        </span>
        <div className="flex flex-col leading-tight">
          <span className="text-base font-bold" style={ink}>
            CareOnRoad
          </span>
          <span
            className="text-[11px] font-semibold uppercase tracking-wider"
            style={{ color: "var(--color-danger-fg)" }}
          >
            Trung tâm Điều hành
          </span>
        </div>
      </div>
    </div>
  );
}

export function AdminLayout({
  children,
  badges,
  crumb = [],
  userName = "Quản trị viên"
}: AdminLayoutProps) {
  return (
    <div
      className="flex min-h-screen w-full"
      style={{ backgroundColor: "var(--color-admin-surface)", fontFamily: "'Work Sans', sans-serif" }}
    >
      {/* ===== Aside (Sidebar) =====
          The column itself is hidden below 1024px: below that breakpoint the
          navigation becomes a drawer (see `AdminNav`), so the content keeps
          the full width instead of being squeezed next to a fixed column. */}
      <aside
        className="hidden w-[256px] shrink-0 flex-col overflow-y-auto lg:flex"
        style={{
          backgroundColor: "var(--color-admin-surface)",
          borderRight: "1px solid var(--color-admin-border)",
        }}
      >
        <SidebarBrand />

        <AdminNav badges={badges} />

        {/* No network-capacity card: `/api/v1` exposes no online-mechanic
            aggregate, so any "42/50 on duty" figure here would be invented. */}
      </aside>

      {/* The narrow-screen drawer. It sits OUTSIDE the aside — a `fixed`
          overlay cannot escape the `hidden` sidebar column — and it is the
          only navigation below 1024px (FR-016). */}
      <AdminDrawer badges={badges} />

      {/* ===== Header + Main ===== */}
      <div className="flex min-h-screen min-w-0 flex-1 flex-col">
        {/* Topbar. On a narrow viewport the floating menu button sits over
            its left edge, so the breadcrumb gets extra left padding. */}
        <header
          className="flex h-16 items-center justify-between gap-4 px-4 pl-16 sm:px-6 sm:pl-16 lg:px-8 lg:pl-8"
          style={{
            backgroundColor: "var(--color-admin-surface-card)",
            borderBottom: "1px solid var(--color-admin-border)"
          }}
        >
          <div className="flex min-w-0 flex-col leading-tight">
            <span className="truncate text-base font-semibold" style={ink}>
              {crumb[crumb.length - 1] ?? "Tổng quan Điều hành"}
            </span>
            <span className="truncate text-xs" style={accentGreen}>
              {crumb.length > 1
                ? crumb.join(" / ")
                : "Trực tiếp — Dữ liệu từ API vận hành"}
            </span>
          </div>

          <div className="flex shrink-0 items-center gap-4">
            <div className="hidden flex-col text-right leading-tight sm:flex">
              <span className="text-sm font-semibold" style={ink}>
                {userName}
              </span>
              <span className="text-[11px]" style={inkSubtle}>
                Quản trị viên
              </span>
            </div>
            <span
              className="grid h-9 w-9 place-items-center rounded-full text-sm font-semibold"
              style={{ backgroundColor: "var(--color-success-strong)", color: "var(--color-on-ink)" }}
              aria-hidden
            >
              {initialsOf(userName)}
            </span>
            <AdminSignOutButton />
          </div>
        </header>

        {/* Main content slot. The padding tightens on a narrow viewport so
            a table still has room to breathe (FR-017). */}
        <main className="flex-1 px-4 py-6 sm:px-6 lg:px-8">{children}</main>
      </div>
    </div>
  );
}
