import { describe, expect, it } from "vitest";

import {
  HIDDEN_RIDER_PUSH_CATEGORIES,
  isPushEligible,
  pushCategoryFor
} from "../notification-eligibility";

describe("push notification eligibility", () => {
  it.each([
    ["rescue.requested", "service_request"],
    ["rescue.assigned", "service_request"],
    ["maintenance.booking.created", "service_request"],
    ["assignment.offered", "assignment"],
    ["assignment.assigned", "assignment"],
    ["quote.created", "quote"],
    ["quote.approved", "quote"],
    ["payment.succeeded", "payment"],
    ["payment.pending", "payment"],
    ["maintenance.reminder", "reminder"],
    ["reminder.due", "reminder"],
    ["reminder.created", "reminder"],
    ["review.created", "review"],
    ["review.requested", "review"],
    ["system.announcement", "system"],
    ["", "system"]
  ] as const)("maps %s to the %s category", (type, category) => {
    expect(pushCategoryFor(type)).toBe(category);
  });

  it("treats an unknown type as a system notification", () => {
    expect(pushCategoryFor("something.new")).toBe("system");
  });

  it("keeps the hidden rider categories aligned with the mobile inbox", () => {
    expect([...HIDDEN_RIDER_PUSH_CATEGORIES].sort()).toEqual([
      "assignment",
      "payment",
      "quote",
      "service_request"
    ]);
  });

  it.each(["reminder", "review", "system"] as const)(
    "sends %s notifications to a rider",
    (category) => {
      const type =
        category === "reminder"
          ? "maintenance.reminder"
          : category === "review"
            ? "review.created"
            : "system.announcement";
      expect(isPushEligible(type, "rider")).toBe(true);
    }
  );

  it.each([
    "rescue.requested",
    "maintenance.booking.created",
    "assignment.assigned",
    "quote.created",
    "payment.succeeded"
  ])("does not send %s to a rider", (type) => {
    expect(isPushEligible(type, "rider")).toBe(false);
  });

  it.each([
    "rescue.requested",
    "assignment.assigned",
    "quote.created",
    "payment.succeeded"
  ])("still sends %s to a mechanic", (type) => {
    expect(isPushEligible(type, "mechanic")).toBe(true);
  });

  it("does not send review notifications to a mechanic", () => {
    expect(isPushEligible("review.created", "mechanic")).toBe(false);
  });

  it.each([
    "rescue.requested",
    "assignment.assigned",
    "quote.created",
    "payment.succeeded",
    "review.created",
    "reminder.due",
    "system.announcement"
  ])("sends %s to an admin", (type) => {
    expect(isPushEligible(type, "admin")).toBe(true);
  });
});
