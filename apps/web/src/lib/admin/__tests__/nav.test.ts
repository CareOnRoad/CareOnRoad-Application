import { describe, expect, it } from "vitest";

import {
  ADMIN_NAV_ITEMS,
  ADMIN_NAV_SECTIONS,
  ADMIN_VISIBLE_NAV_ITEMS,
  findAdminNavItem
} from "@/lib/admin/nav";

/**
 * Guards the admin sidebar.
 *
 * The mobile app dropped the rider's rescue entry points, so the console must
 * not offer an operator a "Yêu cầu cứu hộ" menu (Q-01). The ROUTE stays
 * reachable, because the backend still serves the request supervision API
 * that mechanics and admins use — so hiding must not orphan the page.
 */
describe("admin navigation", () => {
  it("hides the rescue request tab from the sidebar", () => {
    const visibleHrefs = ADMIN_VISIBLE_NAV_ITEMS.map((item) => item.href);

    expect(visibleHrefs).not.toContain("/admin/service-requests");
  });

  it("keeps the route reachable for a hidden tab", () => {
    // The page must still resolve its nav item, so the breadcrumb and the
    // page header stay correct.
    expect(findAdminNavItem("/admin/service-requests")).toBeDefined();
    expect(findAdminNavItem("/admin/service-requests/abc-123")).toBeDefined();
  });

  it("keeps the mechanic workflows in the sidebar", () => {
    const visibleHrefs = ADMIN_VISIBLE_NAV_ITEMS.map((item) => item.href);

    expect(visibleHrefs).toContain("/admin/assignments");
    expect(visibleHrefs).toContain("/admin/quotes");
    expect(visibleHrefs).toContain("/admin/mechanics");
    expect(visibleHrefs).toContain("/admin/users");
  });

  it("keeps the reminders tab (mobile still uses it)", () => {
    expect(ADMIN_VISIBLE_NAV_ITEMS.map((item) => item.href)).toContain(
      "/admin/reminders"
    );
  });

  it("does not remove the hidden item from the nav sections", () => {
    const allHrefs = ADMIN_NAV_SECTIONS.flatMap((section) =>
      section.items.map((item) => item.href)
    );

    expect(allHrefs).toContain("/admin/service-requests");
    expect(ADMIN_NAV_ITEMS.length).toBe(allHrefs.length);
  });

  it("uses no label containing the word 'cứu hộ'", () => {
    // FR-025: every visible label must be renamed to "Yêu cầu dịch vụ".
    const offending = ADMIN_VISIBLE_NAV_ITEMS.filter((item) =>
      item.label.toLowerCase().includes("cứu hộ")
    );

    expect(offending.map((item) => item.label)).toEqual([]);
  });

  it("keeps the 'Điều phối' and 'Báo giá' labels unchanged", () => {
    const labelFor = (href: string) =>
      ADMIN_VISIBLE_NAV_ITEMS.find((item) => item.href === href)?.label;

    expect(labelFor("/admin/assignments")).toBe("Điều phối");
    expect(labelFor("/admin/quotes")).toBe("Báo giá");
  });
});
