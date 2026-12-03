import { describe, expect, it } from "vitest";

import { ADMIN_NAV_ITEMS, ADMIN_VISIBLE_NAV_ITEMS } from "@/lib/admin/nav";
import { HIDDEN_FEATURE_NOTICE_TITLE } from "@/lib/admin/hidden-feature";

/**
 * Guards the notice shown on a tab that was hidden from the sidebar.
 *
 * Hiding a menu item must NOT turn its route into a 404: the backend still
 * serves the request supervision API, and an admin who has a bookmarked link
 * (or who types the URL) must get an explanation instead of an error.
 */
describe("hidden feature notice", () => {
  it("names the feature in a title an admin can act on", () => {
    expect(HIDDEN_FEATURE_NOTICE_TITLE.trim()).not.toBe("");
  });

  it("keeps a single hidden nav item", () => {
    const hidden = ADMIN_NAV_ITEMS.filter((item) => item.hidden);

    expect(hidden.map((item) => item.href)).toEqual(["/admin/service-requests"]);
  });

  it("hides exactly one item from the sidebar", () => {
    expect(ADMIN_NAV_ITEMS.length - ADMIN_VISIBLE_NAV_ITEMS.length).toBe(1);
  });
});
