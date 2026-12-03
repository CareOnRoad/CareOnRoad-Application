import { describe, expect, it } from "vitest";

import {
  buildConfirmModalContent,
  CONFIRM_MODAL_TITLE
} from "@/components/admin/confirm-modal";

/**
 * Guards the two-step confirmation for dangerous admin actions (FR-026).
 *
 * Every destructive mutation (ban a mechanic, cancel a request, retry or
 * abandon an outbox event, resolve a payment, revoke a device) goes through
 * `CommandForm`, so one gate there covers all of them.
 *
 * The modal must state the CONSEQUENCE, not just ask a generic "are you
 * sure?". A confirmation an admin cannot evaluate is a rubber stamp.
 */
describe("confirm modal content", () => {
  it("uses a fixed title", () => {
    expect(CONFIRM_MODAL_TITLE.trim()).not.toBe("");
  });

  it("names the action being confirmed", () => {
    const content = buildConfirmModalContent({
      confirmText: "Ban thợ",
      label: "Cấm kỹ thuật viên",
      description: "Kỹ thuật viên sẽ không nhận được việc mới."
    });

    expect(content.confirmText).toBe("Ban thợ");
    expect(content.body).toContain("Cấm kỹ thuật viên");
  });

  it("states the consequence when a description is given", () => {
    const content = buildConfirmModalContent({
      confirmText: "Cấm",
      label: "Cấm kỹ thuật viên",
      description: "Kỹ thuật viên sẽ không nhận được việc mới."
    });

    expect(content.body).toContain("Kỹ thuật viên sẽ không nhận được việc mới.");
  });

  it("falls back to the label when there is no description", () => {
    const content = buildConfirmModalContent({
      confirmText: "Xoá",
      label: "Xoá thiết bị"
    });

    expect(content.body).toContain("Xoá thiết bị");
    expect(content.body.trim()).not.toBe("");
  });

  it("falls back to the confirm text when there is no label either", () => {
    const content = buildConfirmModalContent({ confirmText: "Huỷ yêu cầu" });

    expect(content.body).toContain("Huỷ yêu cầu");
  });

  it("keeps the cancel label distinct from the confirm label", () => {
    const content = buildConfirmModalContent({
      confirmText: "Cấm",
      label: "Cấm kỹ thuật viên"
    });

    expect(content.cancelText).not.toBe(content.confirmText);
  });
});
