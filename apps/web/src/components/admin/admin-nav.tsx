"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useState } from "react";

import {
  ADMIN_NAV_SECTIONS,
  type AdminNavBadge,
  type AdminNavItem
} from "@/lib/admin/nav";

/**
 * The admin sidebar navigation.
 *
 * A Client Component because the active tab must follow the current URL: a
 * detail page such as `/admin/users/<id>` still has to highlight the
 * "Người dùng" tab. The server layout stays free of client-side URL state.
 *
 * The tab list itself comes from `@/lib/admin/nav`, the single source of
 * truth for all 13 admin tabs.
 *
 * A tab marked `hidden` is NOT rendered here (Q-01: the rescue request tab).
 * Its route still works — the page renders an explicit notice — so hiding a
 * tab never produces a 404.
 *
 * FR-016 makes the sidebar responsive:
 *  - `AdminNav` is the tab list that lives INSIDE the fixed sidebar column.
 *    It is only visible on a wide screen, because the sidebar column itself
 *    is hidden below 1024px.
 *  - `AdminDrawer` is the same list as a drawer behind a menu button on a
 *    narrow screen, so the content keeps the full width.
 *
 * The two are mutually exclusive through the breakpoint, so only one is ever
 * visible at a time.
 */

/**
 * Resolves the active tab href.
 *
 * The longest matching href wins, so a nested detail page highlights its
 * parent tab rather than a shorter prefix.
 */
function useActiveHref(): string | undefined {
  const pathname = usePathname();

  return ADMIN_NAV_SECTIONS.flatMap((section) => section.items)
    .filter(
      (item) => pathname === item.href || pathname.startsWith(`${item.href}/`)
    )
    .sort((a, b) => b.href.length - a.href.length)[0]?.href;
}

/**
 * The tab list, rendered inside the fixed sidebar column.
 *
 * It is a separate component from the drawer because the drawer must be a
 * `fixed` overlay OUTSIDE the sidebar column — a `fixed` element cannot
 * escape a `hidden` parent, and the column is hidden on a narrow screen.
 */
export function AdminNav({
  badges
}: {
  /** Optional badge overrides, keyed by nav href. */
  badges?: Record<string, AdminNavBadge>;
}) {
  const activeHref = useActiveHref();

  return <NavList badges={badges} activeHref={activeHref} />;
}

/**
 * The narrow-screen drawer: a menu button, a scrim and the tab list.
 *
 * Navigating closes the drawer, but doing that with `setState` inside an
 * effect triggers a cascading render (and the lint rule rejects it). The
 * drawer is therefore DERIVED: it is open only while the pathname is still
 * the one it was opened at.
 */
export function AdminDrawer({
  badges
}: {
  /** Optional badge overrides, keyed by nav href. */
  badges?: Record<string, AdminNavBadge>;
}) {
  const pathname = usePathname();
  const activeHref = useActiveHref();
  const [drawerOpen, setDrawerOpen] = useState(false);
  // The pathname the drawer was opened at.
  const [openedAt, setOpenedAt] = useState<string | null>(null);

  const drawerVisible = drawerOpen && openedAt === pathname;

  // The drawer is a modal surface: `Esc` closes it.
  useEffect(() => {
    if (!drawerVisible) return;

    function onKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") {
        setDrawerOpen(false);
        setOpenedAt(null);
      }
    }

    document.addEventListener("keydown", onKeyDown);

    return () => document.removeEventListener("keydown", onKeyDown);
  }, [drawerVisible]);

  return (
    <>
      {/* The menu button only exists on a narrow viewport. */}
      <button
        type="button"
        onClick={() => {
          setDrawerOpen(true);
          setOpenedAt(pathname);
        }}
        aria-label="Mở menu điều hành"
        aria-expanded={drawerVisible}
        className="fixed left-3 top-3 z-40 grid h-11 w-11 place-items-center rounded-lg lg:hidden"
        style={{
          backgroundColor: "var(--color-admin-ink)",
          border: "1px solid var(--color-admin-border)"
        }}
      >
        <span className="sr-only">Mở menu điều hành</span>
        <MenuIcon />
      </button>

      {/* The scrim behind the drawer. */}
      {drawerVisible ? (
        <button
          type="button"
          aria-label="Đóng menu điều hành"
          onClick={() => {
            setDrawerOpen(false);
            setOpenedAt(null);
          }}
          className="fixed inset-0 z-40 lg:hidden"
          style={{ backgroundColor: "var(--color-admin-overlay)" }}
        />
      ) : null}

      <div
        className={[
          "fixed inset-y-0 left-0 z-50 w-[256px] overflow-y-auto lg:hidden",
          "transition-transform",
          drawerVisible ? "translate-x-0" : "-translate-x-full"
        ].join(" ")}
        style={{
          backgroundColor: "var(--color-admin-surface)",
          borderRight: "1px solid var(--color-admin-border)"
        }}
        aria-hidden={!drawerVisible}
      >
        <DrawerBrand />
        <NavList badges={badges} activeHref={activeHref} />
      </div>
    </>
  );
}

/** The logo block at the top of the drawer. */
function DrawerBrand() {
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
          <span
            className="text-base font-bold"
            style={{ color: "var(--color-admin-ink)" }}
          >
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

/** The tab list, shared by the sidebar column and the drawer. */
function NavList({
  badges,
  activeHref
}: {
  badges?: Record<string, AdminNavBadge>;
  activeHref?: string;
}) {
  return (
    <nav className="flex flex-col gap-4 px-3 pb-6" aria-label="Điều hành">
      {ADMIN_NAV_SECTIONS.map((section) => {
        const visibleItems = section.items.filter((item) => !item.hidden);

        // A section whose items are all hidden must not leave an empty
        // heading behind.
        if (visibleItems.length === 0) {
          return null;
        }

        return (
          <div key={section.id} className="flex flex-col gap-1">
            <span
              className="px-3 pb-1 text-[11px] font-semibold uppercase tracking-wider"
              style={{ color: "var(--color-admin-ink-muted)" }}
            >
              {section.label}
            </span>
            {visibleItems.map((item) => (
              <NavLink
                key={item.href}
                item={item}
                isActive={activeHref === item.href}
                badge={badges?.[item.href]}
              />
            ))}
          </div>
        );
      })}
    </nav>
  );
}

/** The three-bar menu glyph. */
function MenuIcon() {
  return (
    <svg
      width="20"
      height="20"
      viewBox="0 0 20 20"
      fill="none"
      aria-hidden="true"
      style={{ color: "var(--color-on-ink)" }}
    >
      <path
        d="M3 5h14M3 10h14M3 15h14"
        stroke="currentColor"
        strokeWidth="1.8"
        strokeLinecap="round"
      />
    </svg>
  );
}

function NavLink({
  item,
  isActive,
  badge
}: {
  item: AdminNavItem;
  isActive: boolean;
  badge?: AdminNavBadge;
}) {
  return (
    <Link
      href={item.href}
      aria-current={isActive ? "page" : undefined}
      className="flex min-h-11 items-center justify-between rounded-lg px-3 py-2.5 text-sm transition-colors"
      style={isActive ? { backgroundColor: "var(--color-admin-ink)", color: "var(--color-on-ink)" } : { color: "var(--color-admin-ink-muted)" }}
    >
      <span
        className="font-medium"
        style={isActive ? { color: "var(--color-on-ink)" } : { color: "var(--color-admin-ink-muted)" }}
      >
        {item.label}
      </span>
      {badge ? (
        <span
          className="rounded-md px-2 py-0.5 text-[11px] font-semibold"
          style={
            badge.tone === "danger"
              ? { backgroundColor: "var(--color-danger-strong)", color: "var(--color-on-ink)" }
              : isActive
                ? { backgroundColor: "var(--color-on-ink-tint)", color: "var(--color-on-ink)" }
                : { backgroundColor: "var(--color-admin-border)", color: "var(--color-admin-ink)" }
          }
        >
          {badge.text}
        </span>
      ) : null}
    </Link>
  );
}
