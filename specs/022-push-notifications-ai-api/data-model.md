# Data Model: Push Notifications & AI API Integration

**Feature Directory**: `specs/022-push-notifications-ai-api`
**Created**: 2026-11-27

## Existing entities (không đổi cấu trúc)

### Push Delivery Credential — `device_delivery_credentials`

| Cột | Kiểu | Ghi chú |
|---|---|---|
| `id` | uuid PK | |
| `device_id` / `user_id` | uuid | FK `(device_id, user_id)` → `user_devices(id, user_id)` |
| `provider` | text | **CHECK đổi thành** `('fcm','apns','webpush','expo')` |
| `credential_fingerprint` | text(64) | SHA-256, unique partial index khi `enabled = true` |
| `credential_ciphertext` / `_iv` / `_tag` | text | AES-256-GCM, chỉ có khi `enabled = true` |
| `encryption_key_version` | int | |
| `credential_version` | int | Tăng khi rotate — dùng để fence receipt cũ |
| `enabled` | boolean | |
| `disabled_at` | timestamptz | |
| `disabled_reason` | text | **CHECK mở rộng** thêm `provider_invalid_expo` |
| `last_registered_at` | timestamptz | |

**Bất biến**: một fingerprint chỉ có tối đa 1 credential active (unique partial index). Một device chỉ có tối đa 1 credential active (`device_delivery_credentials_one_active_device_idx`).

### Notification — `notifications`

| Cột | Kiểu | Ghi chú |
|---|---|---|
| `id` | uuid PK | |
| `user_id` | uuid | Chủ nhận |
| `type` | text | Dot-separated, ví dụ `maintenance.reminder` |
| `title` / `body` | text | |
| `data` | jsonb | Đã sanitize qua `sanitizeNotificationData` (chỉ UUID hợp lệ) |
| `dedupe_key` | text | Unique → chống tạo trùng |
| `status` | text | `pending` \| `sent` \| `failed` \| `canceled` |
| `read_at` / `sent_at` | timestamptz | |

### Push Delivery Receipt — `notification_delivery_receipts`

| Cột | Kiểu | Ghi chú |
|---|---|---|
| `id` | uuid PK | |
| `notification_id` | uuid | FK → `notifications` cascade |
| `credential_id` | uuid | FK → `device_delivery_credentials` cascade |
| `credential_version` | int | **Bền vững** — receipt không đổi khi credential rotate |
| `provider` | text | CHECK `('fcm','apns','webpush','expo')` — cần mở rộng |
| `status` | enum `notification_delivery_status` | `pending`\|`sent`\|`invalid`\|`permanent_failed`\|`retryable_failed` |
| `attempt_count` | int | |
| `provider_message_id` | text(300) | |
| `last_error_code` | text(100) | |
| `next_attempt_at` / `lease_expires_at` | timestamptz | Lease chống gửi trùng song song |
| `completed_at` | timestamptz | |

**Bất biến**: `unique (notification_id, credential_id, credential_version)`.

### Chat Session — `chatbot_sessions`

| Cột | Kiểu | Ghi chú |
|---|---|---|
| `id` | uuid PK | |
| `owner_user_id` | uuid | NULL khi ẩn danh |
| `owner_credential_hash` | text(64) | SHA-256 của token ẩn danh |
| `owner_claimed_at` | timestamptz | Claim là **1 chiều** |

### Chat Message — `chatbot_messages`

| Cột | Kiểu | Ghi chú |
|---|---|---|
| `id` | uuid PK | |
| `session_id` | uuid | FK → `chatbot_sessions` cascade |
| `input_mode` | text | `text` \| `voice` |
| `content_text` | text | NULL nếu `input_mode = 'voice'` |
| `transcribed_text` | text | |
| `normalized_text` | text | Không dấu, dùng cho retrieval |
| `safety_answers` | jsonb | |

## New entity

### Expo Push Message (không lưu — chỉ là payload tạm)

Không tạo bảng. Adapter Expo dựng payload từ `notification` + `credential` đã giải mã:

```json
{
  "to": "ExponentPushToken[xxxxxxxxxxxxxxxxxxxxxx]",
  "title": "Đến lịch bảo dưỡng xe",
  "body": "Đến lúc bảo dưỡng xe Honda Wave",
  "data": {
    "notification_id": "…uuid",
    "reminder_id": "…uuid",
    "reminder_context_id": "…uuid",
    "motorcycle_id": "…uuid",
    "due_at": "2026-12-01T02:00:00.000Z",
    "request_id": "…uuid"
  },
  "priority": "default",
  "sound": "default",
  "channelId": "careonroad-default"
}
```

`data` chỉ chứa field đã qua `sanitizeNotificationData` → không rò rỉ PII. `notification_id` do BE thêm trong `NotificationDeliveryService`.

### Rider Push Eligibility (không lưu — quy tắc hằng)

```
HIDDEN_RIDER_CATEGORIES = ["service_request", "assignment", "quote", "payment"]

type → category (mirror normalizeNotificationType của mobile):
  rescue.*, maintenance.booking*      → service_request
  assignment.*                        → assignment
  quote.*                             → quote
  payment.*                           → payment
  maintenance.reminder, reminder.*    → reminder
  review.*                            → review
  khác                                → system

isPushEligible(type) = !HIDDEN_RIDER_CATEGORIES.includes(category(type))
```

Notification thuộc nhóm ẩn → không gọi provider, kết thúc với `PUSH_NOT_ELIGIBLE`.

## Luồng dữ liệu

### Đăng ký token (lần đầu)

```
Mobile                          Backend                        PostgreSQL
──────                          ───────                        ──────────
getExpoPushTokenAsync()
  → "ExponentPushToken[abc]"
PUT /api/v1/auth/devices/{id}/push-token
  { push_provider: "expo",
    push_token: "ExponentPushToken[abc]" }
                              → AuthService.rotatePushToken
                              → encrypt AES-GCM
                              → fingerprint = SHA256(token)
                              → disable credential cũ (reason "rotated")
                              → INSERT/UPDATE credential
                                (provider='expo', version+1)
                              → audit + outbox (sanitized)
```

### Gửi push

```
BE sinh sự kiện
  → persistNotification()
      INSERT notifications (status='pending')
      INSERT outbox_events (topic='notification.created')
      INSERT audit_logs

Worker: POST /api/v1/internal/workers/outbox/run
  → OutboxWorker claim event (lease)
  → handler "notification.created"
      → load notification
      → isPushEligible(notification.type)?  ── no → return { notificationStatus: "failed", errorCode: "PUSH_NOT_ELIGIBLE" }
      → NotificationDeliveryService.deliver(notificationId)
          → load active credentials của user
          → cho mỗi credential: create receipt (credential_version cố định)
          → claim receipt (lease 90s)
          → decrypt token
          → provider.send()
              Expo: POST exp.host/--/api/v2/push/send
          → persistOutcome(receipt)
              success → status='sent', completed_at=now
              invalid → status='invalid' + disableIfCurrent(credential, version)
              throttled/temporary → status='retryable_failed', next_attempt_at
              permanent → status='permanent_failed'
      → nếu còn receipt chưa terminal → throw NotificationDeliveryError
        → outbox retry (backoff) → cuối cùng dead-letter
      → mark notification sent/failed
```

### Chat AI

```
Mobile                          Backend                        PostgreSQL
──────                          ───────                        ──────────
POST /api/chatbot/sessions
                              → createSession()
                              → token = randomBytes(32)
                              → INSERT chatbot_sessions
                                (owner_credential_hash=SHA256(token))
                              → Set-Cookie + trả { session_id }
  ← lưu { sessionId, ownerToken } vào AsyncStorage

POST /api/chatbot/sessions/{id}/messages
  headers: X-Chatbot-Session-Token, Authorization: Bearer
                              → authorize(sessionId) — so SHA256(token)
                              → rate limit (10/giờ IP, 10/ngày IP)
                              → INSERT chatbot_messages
                              → Gemini (nếu có key) hoặc fallback rule-based
                              → INSERT diagnosis_results
                              → trả DiagnosisResult

POST /api/chatbot/sessions/{id}/claim
  (khi user đăng nhập)
                              → UPDATE chatbot_sessions
                                SET owner_user_id = ?, owner_claimed_at = now()
                                WHERE id = ? AND owner_user_id IS NULL
                                AND owner_credential_hash = SHA256(token)
```

## Bảo mật dữ liệu

- Token push **chỉ** tồn tại dạng mã hóa + fingerprint. Không có plaintext trong DB, log, audit, outbox.
- `owner_credential_hash` là SHA-256 một chiều, có `check (length = 64)`.
- `data` của notification chỉ chứa UUID + enum + datetime đã validate.
- Raw audio đi thẳng tới ASR nội bộ, không qua provider AI từ xa.
- RLS: `device_delivery_credentials`, `notification_delivery_receipts` — RLS bật, revoke `anon`/`authenticated`. BE truy cập bằng connection có service role.
