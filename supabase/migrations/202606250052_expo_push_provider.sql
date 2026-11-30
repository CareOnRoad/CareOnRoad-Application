-- Feature: Push Notifications & AI API Integration (specs/022-push-notifications-ai-api)
--
-- Mở rộng schema push delivery để hỗ trợ Expo Push Service.
--
-- 1. Cho phép provider "expo" (token dạng expo push của ứng dụng Expo).
-- 2. Cho phép lý do vô hiệu hoá "provider_invalid_expo" (tách biệt với
--    provider_invalid của FCM, để vận hành phân biệt được nguồn từ chối).
-- 3. Cho phép receipt ghi nhận provider "expo".
--
-- Migration này idempotent: chỉ DROP/ADD CHECK constraint, không tạo bảng mới,
-- không đụng dữ liệu. Có thể replay an toàn trên hosted/dev.
--
-- Bẫy Postgres: inline `check (...)` trên cột được auto-name `<table>_<column>_check`.
-- Phải DROP CONSTRAINT đúng tên rồi ADD lại — KHÔNG được lặp lại tên cũ.

alter table device_delivery_credentials
  drop constraint device_delivery_credentials_provider_check;

alter table device_delivery_credentials
  add constraint device_delivery_credentials_provider_check
  check (provider in ('fcm', 'apns', 'webpush', 'expo'));

alter table device_delivery_credentials
  drop constraint device_delivery_credentials_disabled_reason_check;

alter table device_delivery_credentials
  add constraint device_delivery_credentials_disabled_reason_check
  check (
    disabled_reason is null
    or disabled_reason in (
      'rotated',
      'user_revoked',
      'provider_invalid',
      'provider_invalid_expo',
      'device_limit',
      'admin_revoked'
    )
  );

alter table notification_delivery_receipts
  drop constraint notification_delivery_receipts_provider_check;

alter table notification_delivery_receipts
  add constraint notification_delivery_receipts_provider_check
  check (provider in ('fcm', 'apns', 'webpush', 'expo'));
