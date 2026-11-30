import assert from "node:assert/strict";
import test from "node:test";

import { hrefForPushPayload } from "@/lib/notification-tap-routing";

/**
 * Deep-link của PUSH notification (khác với deep-link trong hộp thư).
 *
 * Push payload do BE sanitize (`notification-data.ts`) nên chỉ chứa các UUID
 * hợp lệ. Bảng map ở đây phải khớp với `notification-routing.ts` để tap
 * notification trên thanh trạng thái mở đúng màn.
 */

test("nhắc nhở của rider mở tab nhắc nhở kèm reminderId", () => {
  assert.equal(
    hrefForPushPayload({ type: "reminder.due", data: { reminder_id: "rem-1" } }, "rider"),
    "/rider/(tabs)/reminders?reminderId=rem-1",
  );
});

test("nhắc nhở không có reminderId vẫn mở tab nhắc nhở", () => {
  assert.equal(
    hrefForPushPayload({ type: "reminder.due", data: {} }, "rider"),
    "/rider/(tabs)/reminders",
  );
});

test("thông báo đánh giá mở màn đánh giá", () => {
  assert.equal(
    hrefForPushPayload({ type: "review.requested", data: { request_id: "req-1" } }, "rider"),
    "/rider/review?requestId=req-1",
  );
});

test("thông báo hệ thống mở hộp thư thông báo", () => {
  assert.equal(
    hrefForPushPayload({ type: "system.notice", data: {} }, "rider"),
    "/rider/notifications",
  );
});

test("offer của mechanic mở tab offer", () => {
  assert.equal(
    hrefForPushPayload({ type: "dispatch.offer", data: {} }, "mechanic"),
    "/mechanic/(tabs)/offers",
  );
});

test("assignment của mechanic mở chi tiết công việc", () => {
  assert.equal(
    hrefForPushPayload(
      { type: "assignment.en_route", data: { assignment_id: "asg-1" } },
      "mechanic",
    ),
    "/mechanic/jobs/detail?id=asg-1",
  );
});

test("payload không khớp loại nào thì không navigate", () => {
  assert.equal(hrefForPushPayload({ type: "unknown.thing", data: {} }, "rider"), null);
  assert.equal(hrefForPushPayload({ type: "reminder.due", data: {} }, "mechanic"), null);
});

test("rider không mở màn mechanic khi gặp payload của mechanic", () => {
  assert.equal(
    hrefForPushPayload({ type: "dispatch.offer", data: {} }, "rider"),
    null,
  );
});
