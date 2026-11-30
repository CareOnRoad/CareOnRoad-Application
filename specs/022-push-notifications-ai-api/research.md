# Research: Push Notifications & AI API Integration

**Feature Directory**: `specs/022-push-notifications-ai-api`
**Created**: 2026-11-27

## R1 — Vì sao chọn Expo Push thay vì FCM native

**Quyết định**: Expo Push (`exp.host`) là provider chính; FCM native được giữ nguyên trong code.

**Bằng chứng từ audit**:
- Backend `fcm-notification-provider.ts` gọi `https://fcm.googleapis.com/v1/projects/{projectId}/messages:send` — đây là **FCM HTTP v1 API**, chỉ nhận **registration token** do Firebase SDK sinh ra.
- `getExpoPushTokenAsync()` của Expo trả token dạng `ExponentPushToken[xxxxxxxx]` — **không** dùng được với FCM HTTP v1.
- `apps/mobile/android/app/google-services.json`: **không tồn tại**. `app.config.ts` không có plugin firebase. `package.json` không có `@react-native-firebase/messaging`.

**Hệ quả nếu chọn FCM native**:
1. Phải tạo Firebase project, tải `google-services.json`, commit vào repo (vi phạm nguyên tắc "không commit secret" — dù `google-services.json` không phải secret, nó là config nhưng vẫn cần quản lý).
2. Phải thêm `expo-notifications` **và** `@react-native-firebase/messaging` → build native bắt buộc, **không test được trên Expo Go**.
3. Phải sửa `apps/mobile/android/app/build.gradle` (thêm plugin google-services) → `check:mobile-native-sync` phải được mở rộng.

**Lợi ích Expo Push**:
1. `expo-notifications` là module chính thức của Expo, đã có trong `bundledNativeModules.json` → version khớp tự động.
2. Test được trên **Expo Go** (chỉ cần dev build nếu cần native module — `expo-notifications` có Expo Go support).
3. Không cần Firebase project, không cần `google-services.json`.
4. Backend adapter chỉ cần `fetch` — không thêm dependency nào vào `apps/api`.

**Trạng thái FCM hiện tại**: `FCM_PROJECT_ID`, `FCM_CLIENT_EMAIL`, `FCM_PRIVATE_KEY` đều **rỗng** trong `apps/api/.env.local` → `createFcmNotificationProvider()` trả provider no-op với `PUSH_PROVIDER_NOT_CONFIGURED`. Nghĩa là **FCM adapter hiện không gửi được gì cả**. Expo Push không cần key → chạy được ngay.

## R2 — Provider label `expo` cần migration

**Vấn đề**: `device_delivery_credentials.provider` có `check (provider in ('fcm','apns','webpush'))` (migration `202606250022`). `notification_delivery_receipts.provider` có `check (provider in ('fcm','apns','webpush'))` (migration `202606250023`).

**Lựa chọn**:
| Phương án | Ưu | Nhược |
|---|---|---|
| A. Thêm label `expo` (migration mới) | Rõ ràng, đúng ngữ nghĩa, cho phép dùng song song Expo + FCM native | Cần 1 migration |
| B. Dùng luôn label `fcm` cho token Expo | Không cần migration | Sai ngữ nghĩa — adapter FCM sẽ cố gửi `ExponentPushToken[...]` tới FCM → fail; vận hành khó chẩn đoán |
| C. Tái dùng label `webpush` | Không cần migration | Sai hoàn toàn |

**Quyết định**: **A**. Migration `202606250052` drop + add lại 2 CHECK constraint.

**Bẫy Postgres**: inline `check` trên cột được auto-name `<table>_<column>_check`. Phải `DROP CONSTRAINT` với đúng tên, rồi `ADD CONSTRAINT` với tên mới — **không** được thêm tên constraint đã tồn tại.

**Kiểm tra tên constraint thực tế**: xem `supabase/migrations/202606250022_push_device_tokens.sql`:
```sql
provider text not null check (provider in ('fcm', 'apns', 'webpush')),
...
disabled_reason text check (
  disabled_reason is null
  or disabled_reason in ('rotated','user_revoked','provider_invalid','device_limit','admin_revoked')
),
```
→ Tên: `device_delivery_credentials_provider_check`, `device_delivery_credentials_disabled_reason_check`.

## R3 — Expo Push API shape

**Endpoint**: `POST https://exp.host/--/api/v2/push/send`

**Body** (một notification cho một token):
```json
{
  "to": "ExponentPushToken[xxx]",
  "title": "Tiêu đề",
  "body": "Nội dung",
  "data": { "notification_id": "..." },
  "priority": "default",
  "sound": "default",
  "channelId": "careonroad-default"
}
```

**Response** (HTTP 200, mảng):
```json
[{ "status": "ok", "id": "XXXX-XXXX-XXXX-XXXX", "message": {} }]
```
hoặc
```json
[{ "status": "error", "id": "XXXX", "message": "ExpoPushReceiptNotAvailable",
   "details": { "error": "DeviceNotRegistered" } }]
```

**Lỗi HTTP chuẩn**:
| Status | Ý nghĩa |
|---|---|
| 400 | Malformed request — permanent failure |
| 401 | Token không hợp lệ (khi bật access token) — permanent failure |
| 429 | Rate limit — throttled |
| 500/503 | Lỗi server — temporary failure |

**Các `details.error` thường gặp**:
- `DeviceNotRegistered` → token không còn tồn tại → **invalid_credential**
- `MessageTooBig` → payload > 4096 bytes → permanent failure
- `MessageRateExceeded` → vượt rate của token → throttled
- `InvalidCredentials` → token Expo sai định dạng → permanent failure

**Quyết định**: map theo bảng trong `plan.md`.

**Xác thực**: header `Authorization: Bearer <EXPO_ACCESS_TOKEN>` — **optional**. Không có token vẫn gửi được nhưng rate limit thấp hơn nhiều (Expo khuyến nghị nên có).

**Định dạng token hợp lệ**: `ExponentPushToken[` + 20 ký tự alphanum + `]`. Ta validate trước khi gửi để tránh gọi provider với token rác → `permanent_failure` với `EXPO_INVALID_TOKEN_FORMAT`.

## R4 — Ranh giới eligibility: đặt ở đâu?

**Vấn đề**: BE sinh notification cho ~15 loại sự kiện. Rider inbox ẩn 4 nhóm. Nếu push tất cả → rider bấm vào push "Cần duyệt báo giá" → deep-link tới `/rider/rescue/{id}` — màn này vẫn tồn tại (route không bị xoá, chỉ ẩn khỏi tab bar) → **thực tế vẫn dùng được**.

**Kiểm tra lại**: `notification-routing.ts` có target `rider-rescue` cho category `quote`/`payment`/`service_request`. Và `apps/mobile/app/rider/rescue/[requestId].tsx` **tồn tại** (chỉ ẩn khỏi nav, deep-link vẫn được). `apps/mobile/app/rider/review.tsx` tồn tại. `apps/mobile/app/rider/payments/[quoteId].tsx` tồn tại.

→ Về mặt kỹ thuật, deep-link tới màn ẩn **vẫn hoạt động**.

**Quyết định nghiệp vụ (đã chốt với người dùng)**: chỉ gửi push cho nhóm **rider nhìn thấy trong hộp thư** = `reminder` + `review` + `system`.

**Lý do**: tính nhất quán giữa "hộp thư" và "thanh thông báo". Rider mở hộp thư không thấy "Cần duyệt báo giá" nhưng lại nhận push về nó → gây nhầm lẫn và phá niềm tin vào thông báo.

**Đặt ở đâu**: tầng **outbox consumer** (`outbox.route-handlers.ts`), không phải trong `NotificationDeliveryService`.
- `NotificationDeliveryService` là generic, không biết rider vs mechanic → giữ nguyên tính module thuần, không nối thêm khái niệm "rider".
- Consumer đã có sẵn pattern: load notification → check → trả `notificationStatus`.
- Test dễ: unit test cho hàm `isPushEligible`, integration test cho consumer.

**Vấn đề còn lại**: mechanic cũng dùng chung notification. Nếu ta lọc ở consumer theo loại (không theo vai trò) thì mechanic **cũng** mất push `quote.*`/`assignment.*` → **phá chức năng cho mechanic**.

→ **Sửa**: lọc theo **vai trò người nhận**. Notification có `user_id`; ta cần biết user đó là rider hay mechanic. BE có `app_users.roles`.

Thiết kế cuối cùng:
```
NotificationDeliveryService.deliver()
  → load notification (có user_id)
  → load active credentials
  → cho mỗi credential:
      → resolve recipient role (rider | mechanic | admin)
      → isPushEligible(notification.type, recipientRole)
          rider   → chỉ reminder | review | system
          mechanic→ tất cả (trừ category không liên quan tới mechanic)
          admin   → tất cả
      → nếu không eligible → bỏ qua credential này (không tạo receipt)
```

Cần thêm repository đọc role. Kiểm tra: `apps/api/src/server/repositories/contracts/` có `user.repository.ts` với `findById`? Cần verify khi implement.

**Phương án đơn giản hơn nhiều**: vì ứng dụng mobile **tự quyết định** có hiển thị hay không — ví dụ filter ở tầng notification list. Nhưng khi app **đã đóng**, không có tầng app nào để lọc → BE buộc phải lọc.

→ Vậy **phải** lọc ở BE. Chốt thiết kế theo vai trò.

## R5 — Ràng buộc version Expo SDK 57

`apps/mobile/node_modules/expo/bundledNativeModules.json`:
```json
{ "expo-notifications": "~57.0.22", "expo-device": "~57.0.2", "expo-audio": "~57.0.5" }
```

`check-android-prebuild.cjs` kiểm tra version của `react`, `react-native`, `react-native-reanimated`, `react-native-worklets` khớp `bundledNativeModules.json` — **không** kiểm tra `expo-notifications`. Nhưng để an toàn, ta dùng đúng version trong file này.

**Cài đặt**: `pnpm.cmd --dir apps/mobile add expo-notifications@~57.0.22 expo-device@~57.0.2 expo-audio@~57.0.5`

> ⚠️ KHÔNG chạy `pnpm add` ở root — sẽ thêm vào workspace root và phá lockfile của mobile.

## R6 — `RECORD_AUDIO` đang bị block

`apps/mobile/app.config.ts`:
```ts
blockedPermissions: [
  'android.permission.READ_MEDIA_IMAGES',
  'android.permission.READ_MEDIA_VIDEO',
  'android.permission.READ_EXTERNAL_STORAGE',
  'android.permission.WRITE_EXTERNAL_STORAGE',
  'android.permission.RECORD_AUDIO',   // ← chặn
],
```

`AndroidManifest.xml` đã commit có `tools:node="remove"` cho `RECORD_AUDIO` → **không thể thu âm**.

**Quyết định (đã chốt)**: bật voice chat → gỡ `RECORD_AUDIO` khỏi `blockedPermissions`.

**Hệ quả bắt buộc**:
1. `prebuild:android` → `AndroidManifest.xml` đổi (thêm `RECORD_AUDIO` không còn `tools:node="remove"`).
2. `check:mobile-native-sync` phải pass.
3. iOS: `NSMicrophoneUsageDescription` phải thêm vào `app.config.ts` `ios.infoPlist` (hiện chỉ có Camera/Location/PhotoLibrary).

**Định dạng âm thanh**: BE `AsrService.isWavLike()` chấp nhận `audio/wav` | `audio/wave` | `audio/x-wav` | `audio/vnd.wave`, hoặc tên file kết thúc `.wav`. `sherpa-onnx.client.ts` đọc WAV 16kHz.

→ `expo-audio` với `RecordingPresets.WAV_16KHZ` (hoặc `WAV_16KHZ` không có sẵn → dùng `HIGH_QUALITY` rồi resample? Không — kiểm tra preset có sẵn). Nếu không có preset 16kHz, ta dùng `RecordingPresets.WAV` / `LOW_QUALITY` và để ASR xử lý. Cần verify tại implement.

## R7 — Quyền thông báo: hỏi khi nào

**Quyết định (đã chốt)**: hỏi **sau khi đăng nhập thành công**, 1 lần, không hỏi lại nếu user từ chối.

**Cơ chế**: `Notifications.getPermissionsAsync()` → nếu `granted` → thẳng lấy token. Nếu `canAskAgain === false` → user đã từ chối → **không hỏi lại**. Nếu chưa quyết định → `requestPermissionsAsync()`.

**Lưu token "đã từ chối"**: lưu AsyncStorage key `careonroad.push.permission.denied` để không hỏi lại ở các lần mở app sau (đồng thời `canAskAgain` cũng đủ, nhưng AsyncStorage rõ ràng hơn và test được).

## R8 — Lịch chạy outbox worker

**Hiện trạng**:
- `apps/api/scripts/run-payment-workers.mjs` gọi song song: `reminders/run`, `outbox/run`, `dispatch/run`, `payments/reconcile`.
- **Không có cron**: không có `vercel.json` ở root, không có `.github/workflows/`.
- `apps/web/vercel.json` có tồn tại nhưng `apps/api` không có `vercel.json`.

**Quyết định (đã chốt)**: **không** thêm cron trong scope này. Ghi rõ trong quickstart + tài liệu rằng cần chạy `pnpm.cmd run workers:payments` (hoặc bất kỳ cron nào do hạ tầng deploy cung cấp).

**Lý do**: repo không có CI/CD config → không biết backend deploy ở đâu → thêm `vercel.json` có thể sai hạ tầng và gây ảnh hưởng deploy web.

## R9 — Fallback AI khi BE lỗi

**Quyết định (đã chốt)**: giữ `mock-ai.ts` làm dự phòng cục bộ.

**Khi nào fallback**:
- `ApiError.code === 'NETWORK_ERROR'`
- `ApiError.status === 429` → **không** fallback (báo hết quota, chờ)
- `ApiError.status >= 500` → fallback
- `ApiError.code === 'AI_SESSION_LIMIT_EXCEEDED'` / `AI_DAILY_LIMIT_EXCEEDED` → không fallback, báo rõ

**Vì sao không fallback khi 429**: fallback che mất việc user đã vượt quota → user nghĩ app hỏng. Báo rõ "Bạn đã dùng hết lượt hỏi hôm nay".

**UX**: tin nhắn AI từ fallback phải được đánh dấu (ví dụ tiền tố "⚡ Tạm thời dùng chế độ offline:"), để user biết đây không phải kết quả AI thật.

## R10 — Phiên chat bền vững

**Quyết định (đã chốt)**: 1 session bền vững / lần cài app, lưu AsyncStorage.

**Vấn đề**: BE `ownerCookie()` đặt cookie `Path=/api/chatbot/sessions/{sessionId}` → cookie **không** được gửi tới `POST /api/chatbot/sessions` (tạo session) và không tới route claim. React Native `fetch` **có** hỗ trợ cookie jar? RN fetch không tự lưu cookie → **phải tự quản lý token**.

→ Ta lưu `ownerToken` (giá trị raw của cookie) vào AsyncStorage và gửi qua header `X-Chatbot-Session-Token` (BE đã hỗ trợ: `readCredential()` đọc header trước cookie).

**Nút "Xoá lịch sử"**: tạo session mới + xoá AsyncStorage cache. Session cũ vẫn tồn tại ở BE (đã claim nếu user đăng nhập) → không xoá được khỏi DB. Điều này chấp nhận được (không có API xoá session trong scope). Nếu session chưa claim → orphan row. Acceptable.

## R11 — Deep-link khi bấm push

**Quyết định (đã chốt)**: dùng `data` payload có sẵn để map trực tiếp, không cần API handoff mới.

**Cơ chế**:
1. `NotificationDeliveryService` gửi `data: { ...notification.data, notification_id }`.
2. `notification.data` đã qua `sanitizeNotificationData` → chỉ UUID/enum/datetime hợp lệ.
3. Mobile nhận `notification.request.content.data` → dựng `NotificationItem` giả → gọi `hrefForNotification()` (đã có sẵn trong `src/lib/notification-routing.ts`).

**Cần thêm**: BE chưa có `GET /api/v1/notifications/{id}` → mobile không thể "đánh dấu đã đọc" theo id mà không fetch. Nhưng `POST /api/v1/notifications/{id}/read` **có** → chỉ cần id là đủ. `notification_id` có trong `data` → OK.

**Các category được deep-link** (theo Q2 đã chốt):
| Category | Href |
|---|---|
| `reminder` | `/rider/(tabs)/reminders?reminderId=...` |
| `review` | `/rider/review?requestId=...` |
| `system` | `/rider/notifications` (hộp thư) |
| `payment`/`quote`/`assignment`/`service_request` | **không gửi push** → không xảy ra |

**Với mechanic**: notification `dispatch.offer` → `service_request` → `/mechanic/(tabs)/offers`; `assignment.*` → `/mechanic/jobs/detail?id=...`.

## R12 — Backend không có `GET /api/v1/notifications/{id}`

Xác nhận từ audit: route list chỉ có `/api/v1/notifications`, `/unread-count`, `/[notificationId]/read`, `/read-all`. Không có `GET /[notificationId]`.

→ Không cần thêm route này (đủ id để mark read). Nhưng nếu muốn hiển thị nội dung đầy đủ khi app bị kill và deep-link → app có thể gọi `GET /api/v1/notifications?limit=20` rồi tìm theo id. Tạm đủ.

**Quyết định**: không thêm route mới (giữ scope nhỏ).

## R13 — Test seam

| Seam | Loại test | Vị trí |
|---|---|---|
| `isPushEligible(type, role)` | unit | `apps/api/src/features/notifications/__tests__/notification-eligibility.test.ts` |
| `ExpoNotificationProvider.send()` với fake fetch | unit | `apps/api/src/features/notifications/__tests__/expo-notification-provider.test.ts` |
| `NotificationDeliveryService.deliver()` với provider giả | unit (đã có sẵn pattern) | `apps/api/src/features/notifications/__tests__/notification-delivery.service.test.ts` |
| Outbox consumer với notification không eligible | integration | `apps/api/src/features/outbox/__tests__/` |
| Migration 052 có đúng constraint | static | `apps/api/src/server/db/__tests__/expo-push-provider-migration.test.ts` |
| `push-service.ts` (mobile) | unit | `apps/mobile/src/lib/__tests__/push-service.test.mts` |
| `chatbot-service.ts` (mobile) | unit | `apps/mobile/src/lib/__tests__/chatbot-service.test.mts` |
| `chat-session.ts` (mobile) | unit | `apps/mobile/src/lib/__tests__/chat-session.test.mts` |

**Ràng buộc**: không test nào được gọi `exp.host` hay Gemini thật.

## R14 — Expo push token trên Expo Go

`expo-notifications` **có** hỗ trợ Expo Go cho push token (SDK 52+). Nhưng:
- Android Expo Go: token hoạt động.
- iOS Expo Go: push chỉ hoạt động từ SDK 53 với projectId đúng.
- Tuy nhiên, `expo-notifications` yêu cầu `app.config.ts` khai báo `android.googleServicesFile` chỉ khi dùng FCM.

**Quyết định**: smoke test push bằng **dev build** (`expo run:android`) để chắc chắn — đã có sẵn quy trình trong `apps/mobile/DEVICE-SMOKE-TEST.md`.

## R15 — Rủi ro: `expo-notifications` yêu cầu Android icon

Không bắt buộc — expo-notifications dùng icon mặc định của app nếu không cấu hình `icon` trong plugin. Với Expo SDK 53+, nên dùng **monochrome/white** icon. Nếu không có asset, bỏ qua tham số `icon` → dùng mặc định.

**Quyết định**: không thêm asset mới; chỉ khai báo plugin không có options trừ `color`.

## Tổng hợp quyết định

| # | Quyết định | Lý do |
|---|---|---|
| R1 | Expo Push là provider chính | FCM credential rỗng; Expo không cần Firebase project; test được |
| R2 | Migration 052 thêm label `expo` | Rõ ngữ nghĩa, cho phép song song |
| R3 | Map 7 nhóm kết quả Expo → `NotificationProviderOutcome` | Khớp contract chung |
| R4 | Lọc eligibility **theo vai trò** ở tầng delivery | Mechanic không bị mất push |
| R4b | Notification "hoàn tất" (`*.completed`) **không** gửi push cho rider | Đã chốt với người dùng: giữ nguyên nhóm ẩn, việc nhắc đánh giá vẫn qua hộp thư |
| R4c | Admin nhận tất cả | Admin cần giám sát đầy đủ |
| R5 | Version từ `bundledNativeModules.json` | `check:mobile-native-sync` không fail |
| R6 | Gỡ `RECORD_AUDIO` khỏi `blockedPermissions` | Đã chốt bật voice chat |
| R7 | Hỏi quyền sau login, 1 lần | Đã chốt |
| R8 | Không thêm cron | Repo không có CI/CD config |
| R9 | Fallback AI chỉ khi network/5xx | 429/ quota phải báo rõ |
| R10 | 1 session bền vững, token qua header | RN fetch không lưu cookie |
| R11 | Deep-link qua `data` payload | Không cần API mới |
| R12 | Không thêm `GET /notifications/{id}` | Đủ id để mark read |
| R13 | 8 seam test | Bắt đúng lỗi, không gọi dịch vụ thật |
| R14 | Smoke test bằng dev build | Chắc chắn hơn Expo Go |
| R15 | Không thêm notification icon asset | Icon mặc định đủ dùng |
