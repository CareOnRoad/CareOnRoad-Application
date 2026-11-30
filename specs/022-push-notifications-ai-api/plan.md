# Implementation Plan: Push Notifications & AI API Integration

**Feature Directory**: `specs/022-push-notifications-ai-api`
**Created**: 2026-11-27
**Status**: Draft

## Summary

Feature này đóng hai khoảng trống còn lại của hệ thống push/AI:

1. **Push**: Backend đã có schema credential + FCM adapter + delivery service + outbox consumer. Mobile chưa cài `expo-notifications`, chưa lấy token, chưa có handler foreground/background. Ta thêm provider `expo` ở backend (migration mới) + adapter Expo Push Service, rồi nối mobile: xin quyền → lấy token → đăng ký → hiển thị trên thanh trạng thái → deep-link.
2. **AI**: Backend chatbot API hoàn chỉnh (30 test file, ASR ONNX PASS). Mobile `chat.tsx` vẫn dùng `mock-ai.ts`. Ta nối mobile vào `/api/chatbot/**` thật, thêm voice chat (gỡ `RECORD_AUDIO` khỏi `blockedPermissions`, thêm `expo-audio`).

**Nguyên tắc**: không phá vỡ code đang chạy. Mọi thay đổi BE là **bổ sung** (thêm provider mới, thêm route test mới). Mọi thay đổi mobile là **thêm** mới, `mock-ai` giữ lại làm dự phòng cục bộ.

## Technical Stack

| Phần | Công nghệ | Ghi chú |
|---|---|---|
| Backend runtime | Next.js 15 App Router (route handlers), Node 22 | `apps/api` |
| Backend DB | Supabase PostgreSQL + `postgres` driver | migration versioned, file `supabase/migrations/` |
| Backend test | Vitest | `pnpm.cmd run test:unit` / `test:db` |
| Backend crypto | `node:crypto` AES-256-GCM | `push-token.crypto.ts` đã có |
| Mobile runtime | Expo SDK 57, React Native 0.86.3, Expo Router v4, NativeWind v4 | `apps/mobile` |
| Mobile config | `app.config.ts` (dynamic) — **không có `app.json`** | mọi thay đổi native → prebuild |
| Mobile test | `node --test` + `scripts/__tests__/setup.mjs` | file `*.test.mts` trong `src/**/__tests__/` |

## Dependency Boundary (ràng buộc bắt buộc)

- `apps/api` **không** import từ `apps/mobile` và ngược lại.
- Dependency mới của mobile cài **chỉ trong `apps/mobile/package.json`** → `pnpm.cmd --dir apps/mobile install`. **Tuyệt đối không** chạy `pnpm add` ở root (sẽ phá lockfile mobile).
- Không thêm dependency mới cho `apps/api` (Expo Push dùng `fetch` native — không cần SDK).

## New Dependencies (mobile)

| Package | Version | Bắt buộc | Lý do |
|---|---|---|---|
| `expo-notifications` | `~57.0.22` | ✅ | Nhận push, hiển thị thanh trạng thái, handler foreground/background |
| `expo-device` | `~57.0.2` | ✅ | Kiểm tra thiết bị thật (push token chỉ có trên thiết bị vật lý) |
| `expo-audio` | `~57.0.5` | ✅ (US4) | Thu âm WAV cho ONNX ASR |

Version lấy từ `apps/mobile/node_modules/expo/bundledNativeModules.json` — **phải khớp** để `check:mobile-native-sync` không fail.

## Project Structure

### Backend — files mới

```
apps/api/src/features/notifications/
  expo-notification-provider.ts          # MỚI — adapter Expo Push Service
  expo-notification-provider.test.ts     # MỚI — trong __tests__/
  notification-eligibility.ts            # MỚI — luật loại thông báo được gửi
  notification-eligibility.test.ts       # MỚI
  notification-provider.factory.ts       # SỬA — thêm nhánh expo
  notification-provider.ts               # SỬA — thêm provider "expo" vào type

apps/api/src/features/admin/
  admin-test-notification.service.ts     # MỚI — gửi noti thử nghiệm
  admin-test-notification.route-handlers.ts # MỚI
  admin-test-notification.routes.test.ts  # MỚI

apps/api/app/api/v1/admin/test-notifications/route.ts   # MỚI — POST
supabase/migrations/202606250052_expo_push_provider.sql # MỚI
apps/api/src/server/db/__tests__/expo-push-provider-migration.test.ts # MỚI
```

### Backend — files sửa

```
apps/api/src/server/repositories/contracts/device-delivery-credential.repository.ts
  → pushProviders thêm "expo"; pushCredentialDisabledReasons thêm "provider_invalid_expo"
apps/api/src/features/auth/auth.schemas.ts  → rotatePushTokenSchema tự động nhận "expo" qua pushProviders
apps/api/src/features/notifications/fcm-notification-provider.ts → giữ nguyên, thêm guard provider
```

### Mobile — files mới

```
apps/mobile/src/lib/push-service.ts             # MỚI — quyền, token, đăng ký, handler
apps/mobile/src/lib/chatbot-service.ts          # MỚI — wrapper /api/chatbot/**
apps/mobile/src/lib/chat-session.ts             # MỚI — quản lý sessionId + token (AsyncStorage)
apps/mobile/src/lib/voice-recorder.ts           # MỚI — thu âm WAV (US4)
apps/mobile/src/lib/__tests__/push-service.test.mts      # MỚI
apps/mobile/src/lib/__tests__/chatbot-service.test.mts   # MỚI
apps/mobile/src/lib/__tests__/chat-session.test.mts      # MỚI
```

### Mobile — files sửa

```
apps/mobile/app.config.ts       # thêm plugin expo-notifications, gỡ RECORD_AUDIO khỏi blockedPermissions
apps/mobile/src/lib/devices-service.ts  # maybeGetExpoPushToken() dùng thật
apps/mobile/src/contexts/auth-context.tsx # hook đăng ký token sau login
apps/mobile/app/_layout.tsx     # handler notification + tap routing
apps/mobile/app/rider/(tabs)/chat.tsx    # nối API thật
apps/mobile/src/components/ai-chatbox.tsx # (giữ mock làm dự phòng)
apps/mobile/src/lib/chat-history.ts      # giữ, dùng cho cache
```

## Migration 052 — Expo Push Provider

```sql
-- 1. Cho phép provider "expo"
alter table device_delivery_credentials
  drop constraint device_delivery_credentials_provider_check;
alter table device_delivery_credentials
  add constraint device_delivery_credentials_provider_check
  check (provider in ('fcm', 'apns', 'webpush', 'expo'));

-- 2. Cho phép lý do vô hiệu hoá "provider_invalid_expo"
alter table device_delivery_credentials
  drop constraint device_delivery_credentials_disabled_reason_check;
alter table device_delivery_credentials
  add constraint device_delivery_credentials_disabled_reason_check
  check (disabled_reason is null or disabled_reason in (
    'rotated','user_revoked','provider_invalid','provider_invalid_expo',
    'device_limit','admin_revoked'
  ));
```

**Lưu ý Postgres**: tên constraint auto-generated cho inline `check` là `<table>_<column>_check`. Phải `DROP CONSTRAINT` đúng tên trước khi thêm lại — không được lặp lại tên cũ.

## Expo Push Adapter Design

### Endpoint

```
POST https://exp.host/--/api/v2/push/send
Header: Accept: application/json, Content-Type: application/json
Body: { "to": "<ExponentPushToken[...]>", "title": "...", "body": "...", "data": {...}, "priority": "default" }
```

Auth: header `Authorization: Bearer <EXPO_ACCESS_TOKEN>` (optional — bỏ trống vẫn gửi được rate-limit thấp hơn).

### Phân loại kết quả (khớp `NotificationProviderOutcome`)

| Expo response | `kind` | `errorCode` |
|---|---|---|
| HTTP 200, body[0].status = `"ok"` | `success` | — (`providerMessageId` = body[0].id) |
| `status = "error"`, `details.error === "DeviceNotRegistered"` | `invalid_credential` | `EXPO_DEVICE_NOT_REGISTERED` |
| `status = "error"`, `details.error === "MessageTooBig"` | `permanent_failure` | `EXPO_MESSAGE_TOO_BIG` |
| `status = "error"`, `details.error === "MessageRateExceeded"` | `throttled` | `EXPO_RATE_EXCEEDED` |
| `status = "error"`, `details.error === "DeviceNotRegistered"`/khác | `permanent_failure` | `EXPO_REJECTED` |
| HTTP 429 | `throttled` | `EXPO_THROTTLED` |
| HTTP 408 | `timeout` | `EXPO_TIMEOUT` |
| HTTP ≥ 500 | `temporary_failure` | `EXPO_UNAVAILABLE` |
| timeout (AbortController) | `timeout` | `EXPO_TIMEOUT` |
| lỗi mạng khác | `temporary_failure` | `EXPO_UNAVAILABLE` |
| Chưa cấu hình | `temporary_failure` | `EXPO_PROVIDER_NOT_CONFIGURED` |

### Env vars mới (backend)

- `EXPO_PUSH_ACCESS_TOKEN` — optional. Không có → vẫn gửi được (giới hạn rate thấp hơn).
- `EXPO_PUSH_BASE_URL` — optional, mặc định `https://exp.host`.
- `EXPO_PUSH_TIMEOUT_MS` — optional, mặc định 8000.

### Vì sao `invalid_credential` → `disableIfCurrent(reason: "provider_invalid")` vẫn đúng

BE đã có `disableIfCurrent({ id, expectedVersion, reason: "provider_invalid" })` với type cứng. Ta mở rộng union type `PushCredentialDisabledReason` để gồm `provider_invalid_expo` — repository Postgres đã lưu `disabled_reason` dạng text nên không cần migration logic khác ngoài CHECK constraint.

## Luật Eligibility (FR-020)

BE hiện sinh notification cho rất nhiều loại. Rider inbox **cố ý ẩn** `service_request | assignment | quote | payment`.

**Quyết định**: đặt danh sách *ẩn* ở BE, đảm bảo đúng 1 nguồn sự thật:

```
apps/api/src/features/notifications/notification-eligibility.ts
  export const HIDDEN_RIDER_CATEGORIES = ["service_request","assignment","quote","payment"];
  export function isPushEligible(type: string): boolean
```

`isPushEligible` map `type` → category (giống `normalizeNotificationType` ở mobile), trả `false` nếu thuộc nhóm ẩn. `NotificationDeliveryService.deliver()` **kiểm tra trước khi gọi provider** → nếu không đủ điều kiện thì kết thúc với `errorCode: "PUSH_NOT_ELIGIBLE"`, **không** gọi provider, **không** tạo receipt.

> **Lưu ý kiến trúc**: `NotificationDeliveryService` là generic, không biết "rider vs mechanic". Để giữ đúng ranh giới, ta thêm bước lọc ở tầng **outbox consumer** (`outbox.route-handlers.ts`), nơi đã có sẵn `event.aggregateId` → load notification → kiểm tra `type`. Điều này giữ service thuần và dễ test hơn.

## Mobile — Push Flow

```
Đăng nhập thành công
  → pushService.requestPermissionOnce()      // Expo Notifications.getPermissionsAsync + requestPermissionsAsync
      → denied → return { granted: false }     // không gửi token, không lỗi
  → pushService.getExpoPushToken()            // Notifications.getExpoPushTokenAsync({ projectId })
      → expoDevice.isDevice === false → return null (emulator không có token)
  → ensureDeviceRegistered(token)             // PUT /api/v1/auth/devices/{id}/push-token { push_provider: 'expo', push_token }
```

**Handler foreground** (trong `app/_layout.tsx`):
```ts
Notifications.setNotificationHandler({
  shouldShowBanner: true,
  shouldShowList: true,
  shouldPlaySound: false,
  shouldSetBadge: false,
});
```
> Thoạt ý "foreground không hiện thông báo hệ thống" (FR-016) — nhưng acceptance scenario US1.2 nói "app không hiển thị thông báo hệ thống chồng lên UI". Với Expo SDK 53+, `shouldShowBanner: false` khi foreground là hành vi mặc định của hệ thống Android khi app đã foreground. Ta đặt `shouldShowBanner: false, shouldShowList: false` để **không** chồng UI, và badge vẫn phản ánh unread (đếm từ BE qua `useNotifications`). Hộp thư in-app là nguồn sự thật.

**Tap routing**: `Notifications.addNotificationResponseReceivedListener` → đọc `response.notification.request.content.data` → dùng lại `hrefForNotification` logic hiện có trong `src/lib/notification-routing.ts` → `router.push(href)`.

**Background**: `expo-notifications` tự hiển thị khi app background/killed (Expo SDK 52+ không cần `BackgroundFetch`). Cần config plugin trong `app.config.ts`:
```ts
['expo-notifications', { icon: './assets/notification-icon.png', color: '#1974f7' }]
```
> Icon mặc định của Expo là icon app — chấp nhận được, không cần tạo asset mới nếu thiếu.

## Mobile — Chat AI Flow

```
Mở tab Chat
  → chatSession.load()           // AsyncStorage: { sessionId, ownerToken }
      → không có → POST /api/chatbot/sessions → lưu { sessionId, ownerToken }
  → hiển thị lịch sử cục bộ (AsyncStorage cache) + gọi GET /diagnosis nếu có

Gửi tin
  → POST /api/chatbot/sessions/{id}/messages
      headers: { 'X-Chatbot-Session-Token': ownerToken, Authorization: Bearer <supabase> }
      body: { input_mode: 'text', content_text: text.slice(0,500) }
  → nhận DiagnosisResult
  → render: summary / risk / hypotheses / estimated_total / recommended_next_actions
  → lưu vào AsyncStorage cache

Đăng nhập (nếu trước đó dùng ẩn danh)
  → POST /api/chatbot/sessions/{id}/claim
      headers: { 'X-Chatbot-Session-Token': ownerToken, Authorization: Bearer <supabase> }
  → session được gắn vào app_users

Ghi âm (US4)
  → expo-audio: RecordingPresets.WAV_16KHZ (BE chỉ nhận WAV)
  → POST /api/chatbot/sessions/{id}/transcriptions  (multipart, field 'audio_file')
  → nhận { transcribed_text }
  → gửi text qua messages endpoint (hoặc dùng input_mode 'voice' — BE hỗ trợ cả hai)
```

**BE `input_mode: 'voice'`**: `voiceMessageRequestSchema` yêu cầu `safety_answers` optional, nhưng **không** có `content_text` → audio phải gửi qua `transcriptions` route trước rồi gửi text. Ta dùng 2 bước cho chắc chắn.

**Dự phòng**: nếu `apiPost` ném `ApiError` với code `NETWORK_ERROR`/`TIMEOUT`/5xx → fallback sang `diagnose()` từ `mock-ai.ts` và gắn nhãn "kết quả dự phòng cục bộ" (FR-025).

## Dữ liệu & RLS

- Migration 052 chỉ đổi CHECK constraint → không có bảng mới → không cần RLS mới.
- `device_delivery_credentials` đã có RLS bật + revoke anon/authenticated → BE dùng service role / connection riêng → an toàn.
- `notification_delivery_receipts` tương tự.

## Rủi ro & Giảm thiểu

| Rủi ro | Mức | Giảm thiểu |
|---|---|---|
| `check:mobile-native-sync` fail vì version lệch `bundledNativeModules.json` | Cao | Lấy version **từ** `bundledNativeModules.json`, không đoán. Chạy `check:native-sync` ngay sau khi cài dep. |
| `prebuild:android` sinh diff lớn trong `android/` | Trung bình | Chạy prebuild 1 lần, review `git diff apps/mobile/android`, commit kèm `app.config.ts`. |
| `expo-notifications` cần `google-services.json` trên Android | Trung bình | **Không** — Expo Push qua `exp.host` không cần Firebase. Chỉ FCM native mới cần. |
| Push token chỉ có trên thiết bị thật, Expo Go có hạn chế | Cao | `expoDevice.isDevice` guard + hướng dẫn smoke test bằng dev build (`expo run:android`), không dùng Expo Go. |
| Gemini key trống → chẩn đoán kém | Cao (không phải lỗi code) | BE đã có fallback rule-based. Ghi rõ trong quickstart. |
| Worker outbox không chạy định kỳ → không có push | Cao | Ghi rõ trong quickstart + tài liệu: phải chạy `pnpm.cmd run workers:payments` (đã bao gồm `outbox/run`). |
| Rate limit chatbot 10 lần/giờ/IP | Trung bình | Hiển thị lỗi tiếng Việt rõ ràng khi bị 429. |
| Migration 052 chưa apply trên hosted | Cao | `pnpm.cmd run preflight:schema` + `pnpm.cmd run seed:mock:verify` sau khi apply. |

## Cấu trúc thư mục & convention

- BE: route file mỏng → `src/features/*` → repository/UnitOfWork → PostgreSQL.
- BE: test đặt cạnh code trong `__tests__/`, tên `*.test.ts`, dùng `InMemoryUnitOfWork` cho unit test.
- BE: **không** gọi dịch vụ thật trong test (fake provider).
- Mobile: test đặt `src/**/__tests__/*.test.mts`, chạy bằng `node --test` với `scripts/__tests__/setup.mjs`.
- Mobile: service wrapper trong `src/lib/*-service.ts`, không gọi `fetch` trực tiếp từ component.
- Mobile: tiếng Việt cho mọi message người dùng thấy.

## Kiểm chứng

### Backend

```powershell
pnpm.cmd run typecheck
pnpm.cmd run lint
pnpm.cmd run test:unit
pnpm.cmd run asr:smoke
pnpm.cmd run build
```

### Mobile

```powershell
pnpm.cmd run typecheck:mobile
pnpm.cmd --dir apps/mobile run lint
pnpm.cmd --dir apps/mobile run test
pnpm.cmd --dir apps/mobile run prebuild:android
pnpm.cmd run check:mobile-native-sync
```

### Smoke test thật (bắt buộc — FR-021)

Xem `quickstart.md`.

## Definition of Done

1. Migration 052 apply + verify trên hosted/dev; `preflight:schema` pass.
2. Tất cả test BE mới **fail trước** khi implement, **pass sau**.
3. `pnpm.cmd run test:unit` ≥ 936 test pass (không giảm).
4. Mobile `typecheck` + `lint` + `test` pass.
5. `prebuild:android` chạy xong, `git diff apps/mobile/android` đã review + commit.
6. `pnpm.cmd run check:mobile-native-sync` pass.
7. Push thật đã được chứng minh trên thiết bị thật (có ảnh chụp/log).
8. Chat AI đã gọi BE thật (log request ra `https://<api>/api/chatbot/sessions/.../messages`).
9. Không secret nào xuất hiện trong code mobile, log, hay test output.
