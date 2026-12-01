import assert from 'node:assert/strict';
import { test } from 'node:test';

/**
 * Logic GarageCard — capability-based affordances.
 *
 * Goong Place Detail v2 không trả `phone` / `rating` / `opening_hours`, nên
 * backend vắng field thay vì trả `null`/`0`. UI phải quyết định render dựa
 * trên sự hiện diện thực sự của field.
 */

const { hasCallAction, ratingLabelFor, openLabelFor, hasAddress, hasOpenBadge } =
  await import('@/components/map/garage-card.logic');

test('có số điện thoại thì hiện nút gọi', () => {
  assert.equal(hasCallAction({ phone_number: '0901234567' }), true);
  assert.equal(hasCallAction({ phone_number: '  0901234567  ' }), true);
});

test('không có số điện thoại thì không hiện nút gọi', () => {
  assert.equal(hasCallAction({}), false);
  assert.equal(hasCallAction({ phone_number: undefined }), false);
  assert.equal(hasCallAction({ phone_number: '' }), false);
  assert.equal(hasCallAction({ phone_number: '   ' }), false);
});

test('có địa chỉ thì hiện dòng địa chỉ', () => {
  assert.equal(hasAddress({ address: '12 Lê Lợi, Q1' }), true);
  assert.equal(hasAddress({}), false);
  assert.equal(hasAddress({ address: '  ' }), false);
});

test('chưa có đánh giá thì ghi rõ chưa có, không hiện 0 sao', () => {
  assert.equal(ratingLabelFor({}), 'Chưa có đánh giá');
  assert.equal(ratingLabelFor({ rating: undefined }), 'Chưa có đánh giá');
});

test('có đánh giá thì format dấu phẩy thập phân kiểu Việt Nam', () => {
  assert.equal(ratingLabelFor({ rating: 4.5 }), '4,5 ★');
  assert.equal(ratingLabelFor({ rating: 4.5, rating_count: 120 }), '4,5 ★ (120)');
  assert.equal(ratingLabelFor({ rating: 4, rating_count: 7 }), '4,0 ★ (7)');
});

test('badge giờ mở cửa chỉ hiện khi provider có dữ liệu', () => {
  assert.equal(hasOpenBadge({ is_open: true }), true);
  assert.equal(hasOpenBadge({ is_open: false }), true);
  assert.equal(hasOpenBadge({}), false);
});

test('nhãn trạng thái mở cửa phân biệt ba trạng thái', () => {
  assert.equal(openLabelFor({ is_open: true }), 'Đang mở cửa');
  assert.equal(openLabelFor({ is_open: false }), 'Đã đóng cửa');
  assert.equal(openLabelFor({}), '—');
});
