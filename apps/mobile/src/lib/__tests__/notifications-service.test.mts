import assert from "node:assert/strict";
import test from "node:test";

import {
  HIDDEN_RIDER_CATEGORIES,
  isVisibleForRider,
  normalizeNotificationType,
  type NotificationCategory,
} from "@/lib/notifications-service";

/**
 * Regression test cho hộp thư rider đã rút gọn (mục 4.19 AGENTS.md).
 *
 * Rider UI không còn entry point cứu hộ / assignment / báo giá / thanh toán
 * → các category đó bị ẩn khỏi inbox rider (và push cũng bị chặn ở
 * `notification-tap-routing.ts`).
 */

const ALL_CATEGORIES: NotificationCategory[] = [
  "service_request",
  "assignment",
  "quote",
  "payment",
  "reminder",
  "system",
  "review",
];

test("danh sách category bị ẩn đúng 4 nhóm nghiệp vụ", () => {
  assert.deepEqual([...HIDDEN_RIDER_CATEGORIES].sort(), [
    "assignment",
    "payment",
    "quote",
    "service_request",
  ]);
});

test("category bị ẩn không hiển thị cho rider", () => {
  for (const category of HIDDEN_RIDER_CATEGORIES) {
    assert.equal(isVisibleForRider(category), false, category);
  }
});

test("category nhắc nhở / đánh giá / hệ thống vẫn hiển thị", () => {
  for (const category of ["reminder", "review", "system"] as NotificationCategory[]) {
    assert.equal(isVisibleForRider(category), true, category);
  }
});

test("mọi category đều được phân loại hợp lệ", () => {
  for (const category of ALL_CATEGORIES) {
    assert.equal(typeof isVisibleForRider(category), "boolean");
  }
});

test("normalize type giữ nguyên nhóm nhắc nhở / đánh giá", () => {
  assert.equal(normalizeNotificationType("reminder.due"), "reminder");
  assert.equal(normalizeNotificationType("maintenance.reminder"), "reminder");
  assert.equal(normalizeNotificationType("review.requested"), "review");
  assert.equal(normalizeNotificationType("quote.created"), "quote");
  assert.equal(normalizeNotificationType("assignment.en_route"), "assignment");
  assert.equal(normalizeNotificationType("payment.succeeded"), "payment");
  assert.equal(normalizeNotificationType("rescue.created"), "service_request");
});
