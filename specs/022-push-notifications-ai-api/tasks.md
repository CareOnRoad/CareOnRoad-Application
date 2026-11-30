# Tasks: Push Notifications & AI API Integration

**Input**: Design documents from `/specs/022-push-notifications-ai-api/`
**Feature Directory**: `specs/022-push-notifications-ai-api`
**Created**: 2026-11-27

**Prerequisites**: plan.md, spec.md, research.md, data-model.md, contracts/api-contracts.md, quickstart.md

**Tests**: REQUIRED. Theo yêu cầu người dùng — mỗi ticket phải có integration/smoke test chứng minh hoạt động đúng **trước** khi chuyển ticket kế tiếp.

**Organization**: Task chia theo **2 nhóm** theo ràng buộc dependency:

- **Nhóm 1 — Database & Backend (`apps/api`)**: US2 (Expo provider), US1-BE (eligibility + admin test endpoint).
- **Nhóm 2 — Mobile (`apps/mobile`)**: US1-FE (push client), US3 (chat AI), US4 (voice).

> Nhóm 2 **phụ thuộc** Nhóm 1 (cần provider `expo` ở BE + migration 052 đã apply).

**Quy tắc bắt buộc (nhắc lại ở từng task liên quan)**:

1. Ranh giới dependency `apps/api` ↔ `apps/mobile`: không import chéo. Dependency mới **chỉ** cài trong `apps/mobile` qua `pnpm.cmd --dir apps/mobile add ...` — **tuyệt đối không** `pnpm add` ở root (phá lockfile mobile).
2. Không test nào gọi `exp.host`, FCM, hay Gemini thật.
3. Mọi thay đổi `apps/mobile/app.config.ts` → bắt buộc chạy `pnpm.cmd --dir apps/mobile run prebuild:android` **và** `pnpm.cmd run check:mobile-native-sync` trước khi coi ticket là xong.

---

## Phase 1: Setup (Shared Infrastructure)

**Purpose**: Nền tảng dùng chung cho cả 2 nhóm

- [ ] T001 Đọc `AGENTS.md`, `CAREONROAD_CODEBASE_HANDBOOK.md`, `apps/mobile/NATIVE-CONFIG-WORKFLOW.md` và `specs/022-push-notifications-ai-api/{spec.md,plan.md,research.md,data-model.md,contracts/api-contracts.md,quickstart.md}` trước khi sửa code
- [ ] T002 Ghi lại baseline: chạy `pnpm.cmd run test:unit` (kỳ vọng 191 files / 936 tests pass) và `pnpm.cmd run asr:smoke` (kỳ vọng có `text`) — ghi kết quả vào PR description
- [ ] T003 Xác nhận version Expo SDK 57 cho dependency mới: đọc `apps/mobile/node_modules/expo/bundledNativeModules.json` và ghi lại `expo-notifications`, `expo-device`, `expo-audio` — **không đoán version**
- [ ] T004 [P] Kiểm tra `apps/api/src/server/repositories/contracts/user.repository.ts` có `findById` trả `roles` và `apps/api/src/server/repositories/contracts/unit-of-work.ts` expose `repositories.users` — xác nhận đủ để lọc eligibility theo vai trò

**Checkpoint**: Baseline xong, sẵn sàng nhóm 1.

---

# NHÓM 1 — Database & Backend (`apps/api`)

## Phase 2: Nhóm 1 — Foundational (Blocking Prerequisites)

**Purpose**: Schema + contract provider mới. **BLOCCS** toàn bộ Nhóm 1 và Nhóm 2.

- [ ] T005 [P] [N1] Viết migration `supabase/migrations/202606250052_expo_push_provider.sql`: `DROP CONSTRAINT device_delivery_credentials_provider_check` rồi `ADD CONSTRAINT ... check (provider in ('fcm','apns','webpush','expo'))`; tương tự cho `device_delivery_credentials_disabled_reason_check` thêm `'provider_invalid_expo'`; và `notification_delivery_receipts_provider_check` thêm `'expo'`
- [ ] T006 [P] [N1] Viết test `apps/api/src/server/db/__tests__/expo-push-provider-migration.test.ts` (static, đọc file SQL như `chatbot-session-ownership-migration.test.ts`) — assert có đủ 4 provider, có `provider_invalid_expo`, và **không** chứa `credential_ciphertext` plaintext
- [ ] T007 [N1] Cập nhật `apps/api/src/server/db/__tests__/all-migrations.static.test.ts`: thêm `"202606250052_expo_push_provider.sql"` vào mảng `expectedMigrations` (đây là danh sách authoritative — test sẽ **fail** nếu quên)
- [ ] T008 [N1] Mở rộng `apps/api/src/server/repositories/contracts/device-delivery-credential.repository.ts`: `pushProviders` thêm `"expo"`; `pushCredentialDisabledReasons` thêm `"provider_invalid_expo"`; `disableIfCurrent` nhận `reason: PushCredentialDisabledReason` thay vì literal `"provider_invalid"`
- [ ] T009 [N1] Mở rộng `apps/api/src/features/auth/auth.schemas.ts`: `rotatePushTokenSchema` tự động nhận `"expo"` (đã dùng `pushProviders`) — verify bằng test
- [ ] T010 [N1] Mở rộng `apps/api/src/features/auth/auth.types.ts` và `apps/api/src/features/auth/auth.route-handlers.ts`: type `push_provider` thêm `"expo"`
- [ ] T011 [N1] Cập nhật `apps/api/src/server/repositories/postgres/device-delivery-credential.repository.ts` và `apps/api/src/server/repositories/testing/in-memory-device-delivery-credential.repository.ts` nếu có type literal cứng — đảm bảo persist được `provider = 'expo'`
- [ ] T012 [N1] Chạy `pnpm.cmd run test:unit` — **toàn bộ pass**, không giảm so với 936 test

**Checkpoint**: Schema + contract sẵn sàng. Migration 052 **chưa** apply (apply ở Phase 8 verification).

---

## Phase 3: Nhóm 1 — User Story 2: Backend gửi push qua Expo Push Service (Priority: P1)

**Goal**: Backend có adapter Expo Push Service, phân loại lỗi đúng, tích hợp vào factory + delivery service.

**Independent Test**: Delivery service với provider giả trả `success` → receipt `sent`; provider trả `DeviceNotRegistered` → credential bị vô hiệu hoá; provider trả lỗi tạm thời → receipt `retryable_failed`.

### Tests for User Story 2 (viết TRƯỚC, phải FAIL)

- [ ] T013 [P] [US2] Viết test `apps/api/src/features/notifications/__tests__/expo-notification-provider.test.ts` với fake `fetch`:
  - HTTP 200 + `[{status:"ok",id:"X"}]` → `{ kind: "success", providerMessageId: "X" }`
  - HTTP 200 + `details.error === "DeviceNotRegistered"` → `{ kind: "invalid_credential", errorCode: "EXPO_DEVICE_NOT_REGISTERED" }`
  - HTTP 200 + `details.error === "MessageRateExceeded"` → `{ kind: "throttled", errorCode: "EXPO_RATE_EXCEEDED" }`
  - HTTP 200 + `details.error === "MessageTooBig"` → `{ kind: "permanent_failure", errorCode: "EXPO_MESSAGE_TOO_BIG" }`
  - HTTP 429 → `{ kind: "throttled", errorCode: "EXPO_THROTTLED" }`
  - HTTP 500 → `{ kind: "temporary_failure", errorCode: "EXPO_UNAVAILABLE" }`
  - HTTP 408 → `{ kind: "timeout", errorCode: "EXPO_TIMEOUT" }`
  - `fetch` reject (network) → `{ kind: "temporary_failure", errorCode: "EXPO_UNAVAILABLE" }`
  - Abort do timeout → `{ kind: "timeout", errorCode: "EXPO_TIMEOUT" }`
  - `provider !== "expo"` → `{ kind: "permanent_failure", errorCode: "PUSH_PROVIDER_UNSUPPORTED" }`
  - token sai định dạng → `{ kind: "permanent_failure", errorCode: "EXPO_INVALID_TOKEN_FORMAT" }`
  - assert **request body** có `to`, `title`, `body`, `data`
  - assert **không** token thô trong bất kỳ log nào (spy `console`/`serverLogger`)
- [ ] T014 [P] [US2] Viết test `apps/api/src/features/notifications/__tests__/notification-provider.test.ts` (bổ sung): assert `createNotificationProvider()` với env `FCM_PROJECT_ID` rỗng **và** không có `EXPO_PUSH_*` → provider trả `temporary_failure` với `EXPO_PROVIDER_NOT_CONFIGURED` (không phải `success`)
- [ ] T015 [P] [US2] Viết test `apps/api/src/features/notifications/__tests__/notification-delivery.service.test.ts` (bổ sung): delivery với provider trả `invalid_credential` → `device_delivery_credentials` bị disable với `reason = "provider_invalid_expo"`; delivery với provider trả `temporary_failure` → receipt `retryable_failed` + `next_attempt_at` được set; delivery replay sau `sent` → **không** gọi provider lần 2

### Implementation for User Story 2

- [ ] T016 [P] [US2] Tạo `apps/api/src/features/notifications/expo-notification-provider.ts`: `createExpoNotificationProvider(environment)` + `ExpoNotificationProvider` class; dùng `fetch` native, `AbortController` timeout, `Authorization: Bearer <EXPO_PUSH_ACCESS_TOKEN>` optional, base URL mặc định `https://exp.host`; **không** log token thô
- [ ] T017 [US2] Cập nhật `apps/api/src/features/notifications/notification-provider.factory.ts`: chọn adapter theo credential provider — `expo` → Expo adapter, `fcm` → FCM adapter, `apns`/`webpush` → `permanent_failure` với `PUSH_PROVIDER_UNSUPPORTED`
- [ ] T018 [US2] Cập nhật `apps/api/src/features/notifications/notification-delivery.service.ts`: dùng `provider.send()` với `provider: credential.provider` (đã có) — bảo đảm `disableIfCurrent` dùng `reason` đúng nhánh `provider_invalid_expo`
- [ ] T019 [US2] Cập nhật `apps/api/src/features/notifications/fcm-notification-provider.ts` nếu cần: giữ nguyên hành vi, chỉ đảm bảo `provider !== "fcm"` → `PUSH_PROVIDER_UNSUPPORTED` (đã có)
- [ ] T020 [US2] Chạy `pnpm.cmd run test:unit` — T013–T015 **chuyển từ đỏ sang xanh**

**Checkpoint**: US2 xong — backend có thể gửi push qua Expo.

---

## Phase 4: Nhóm 1 — User Story 1 (BE phần): Eligibility + Admin test endpoint (Priority: P1)

**Goal**: Chỉ gửi push cho nhóm rider nhìn thấy, và có endpoint chứng minh đường gửi thật.

**Independent Test**: `isPushEligible("quote.created", "rider") === false`; `isPushEligible("maintenance.reminder", "rider") === true`; admin POST `/api/v1/admin/test-notifications` → tạo notification + outbox event.

### Tests for User Story 1 BE (viết TRƯỚC, phải FAIL)

- [ ] T021 [P] [US1] Viết test `apps/api/src/features/notifications/__tests__/notification-eligibility.test.ts`: assert map category đúng cho từng prefix (`rescue.*`→service_request, `assignment.*`→assignment, `quote.*`→quote, `payment.*`→payment, `maintenance.reminder`/`reminder.*`→reminder, `review.*`→review, khác→system); assert rider **chỉ** nhận `reminder|review|system`; assert mechanic nhận `service_request|assignment|quote|payment|system`; assert admin nhận tất cả
- [ ] T022 [P] [US1] Viết test `apps/api/src/features/admin/__tests__/admin-test-notification.test.ts`:
  - admin tạo notification thành công → có `notifications` row + `outbox_events` topic `notification.created` + `audit_logs` action chứa `reason`
  - audit **không** chứa plaintext `title`/`body`
  - user không tồn tại / không active → `404`
  - user không phải admin → `403`
  - thiếu `X-Idempotency-Key` → `400`
  - thiếu `reason` → `400`
  - gọi lại cùng idempotency key → replay, không tạo row thứ 2
  - gọi lại với user khác trong 60s → `429` với `details.reason = "test_notification_throttled"`
- [ ] T023 [P] [US1] Viết test `apps/api/src/features/outbox/__tests__/outbox.routes.test.ts` (bổ sung): notification `type = "quote.created"` của rider → worker **không** gọi provider; notification `type = "maintenance.reminder"` của rider → worker **có** gọi provider

### Implementation for User Story 1 BE

- [ ] T024 [P] [US1] Tạo `apps/api/src/features/notifications/notification-eligibility.ts`: `pushCategoryFor(type)`, `isPushEligible(type, audience)`, type `PushAudience = "rider" | "mechanic" | "admin"`
- [ ] T025 [US1] Cập nhật `apps/api/src/features/notifications/notification-delivery.service.ts`: resolve vai trò người nhận qua `repositories.users.findById(notification.userId)` → `roles`; bỏ qua credential mà `isPushEligible(notification.type, audience)` = false (không tạo receipt); nếu **mọi** credential bị bỏ qua → kết thúc `{ status: "failed", errorCode: "PUSH_NOT_ELIGIBLE" }` mà **không** gọi provider
- [ ] T026 [US1] Tạo `apps/api/src/features/admin/admin-test-notification.service.ts`: validate input, throttle 60s/user, tạo notification + outbox event `notification.created` + audit (chỉ `notification_id`/`user_id`/`reason`)
- [ ] T027 [US1] Tạo `apps/api/src/features/admin/admin-test-notification.route-handlers.ts`: `createDefaultAdminTestNotificationRouteHandlers()` theo pattern `admin-delivery.route-handlers.ts`; yêu cầu admin role + `X-Idempotency-Key` + `reason`
- [ ] T028 [US1] Tạo `apps/api/app/api/v1/admin/test-notifications/route.ts`: `export async function POST(request: Request)` → `createDefaultAdminTestNotificationRouteHandlers().create(request)`
- [ ] T029 [US1] Chạy `pnpm.cmd run test:unit` — T021–T023 **chuyển từ đỏ sang xanh**

**Checkpoint**: US1 phần BE xong.

---

## Phase 5: Nhóm 1 — Polish & Verification

- [ ] T030 [P] [N1] Cập nhật `apps/api/README.md` và `AGENTS.md`: thêm route `POST /api/v1/admin/test-notifications`, provider `expo`, env `EXPO_PUSH_ACCESS_TOKEN`/`EXPO_PUSH_BASE_URL`/`EXPO_PUSH_TIMEOUT_MS`, và ghi rõ migration `202606250052` phải apply + verify trước khi enable
- [ ] T031 [P] [N1] Thêm `EXPO_PUSH_ACCESS_TOKEN`, `EXPO_PUSH_BASE_URL`, `EXPO_PUSH_TIMEOUT_MS` vào `apps/api/.env.local` (giá trị rỗng — KHÔNG commit giá trị thật) và `.env.example` nếu có
- [ ] T032 [N1] Chạy đầy đủ: `pnpm.cmd run typecheck`, `pnpm.cmd run lint`, `pnpm.cmd run test:unit` (≥ 936 test), `pnpm.cmd run asr:smoke`, `pnpm.cmd run build`
- [ ] T033 [N1] Apply migration 052 trên hosted/dev: `npx.cmd supabase migration list` → `npx.cmd supabase db push --dry-run` → `npx.cmd supabase db push`, rồi `pnpm.cmd run preflight:schema` và `pnpm.cmd run seed:mock:verify`
- [ ] T034 [N1] Chạy `node scripts/audit-admin-web-coverage.cjs` — route admin mới phải reachable từ web API layer, **nếu** script báo thiếu thì bổ sung wrapper trong `apps/web/src/lib/api/admin-commands.ts` + `actions.ts` theo pattern hiện có (hoặc ghi rõ lý do out-of-scope trong PR)

**Checkpoint**: Nhóm 1 hoàn tất, sẵn sàng cho Nhóm 2.

---

# NHÓM 2 — Mobile (`apps/mobile`)

## Phase 6: Nhóm 2 — Foundational (Blocking Prerequisites)

**Purpose**: Dependency + cấu hình native. **BLOCCS** toàn bộ Nhóm 2.

- [ ] T035 [N2] Cài dependency **chỉ trong mobile**: `pnpm.cmd --dir apps/mobile add expo-notifications@~57.0.22 expo-device@~57.0.2 expo-audio@~57.0.5` — verify `apps/mobile/package.json` có 3 package mới và `pnpm-lock.yaml` **chỉ** đổi trong scope mobile; **KHÔNG** chạy `pnpm add` ở root
- [ ] T036 [N2] Cập nhật `apps/mobile/app.config.ts`: thêm plugin `'expo-notifications'` vào `plugins`; **gỡ** `'android.permission.RECORD_AUDIO'` khỏi `blockedPermissions`; thêm `NSMicrophoneUsageDescription` vào `ios.infoPlist`
- [ ] T037 [N2] Chạy `pnpm.cmd --dir apps/mobile run prebuild:android` — **bắt buộc**
- [ ] T038 [N2] Chạy `pnpm.cmd run check:mobile-native-sync` — **bắt buộc**, phải pass
- [ ] T039 [N2] Review `git diff apps/mobile/android` — xác nhận `RECORD_AUDIO` không còn `tools:node="remove"`, `POST_NOTIFICATIONS` vẫn còn, không có thay đổi ngoài ý muốn
- [ ] T040 [N2] Chạy `pnpm.cmd run typecheck:mobile`, `pnpm.cmd --dir apps/mobile run lint`, `pnpm.cmd --dir apps/mobile run test` — baseline pass

**Checkpoint**: Dependency + native config sẵn sàng.

---

## Phase 7: Nhóm 2 — User Story 1: Rider nhận thông báo đẩy (Priority: P1)

**Goal**: Xin quyền → lấy token → đăng ký lên BE → hiển thị trên thanh trạng thái → deep-link khi bấm.

**Independent Test**: Đăng nhập → cấp quyền → token đăng ký ở BE (`provider='expo'`, `enabled=true`) → admin gửi test notification → chạy outbox worker → thông báo hiện trên thanh trạng thái → bấm → mở đúng màn.

### Tests for User Story 1 mobile (viết TRƯỚC, phải FAIL)

- [ ] T041 [P] [US1] Viết test `apps/mobile/src/lib/__tests__/push-service.test.mts`: mock `expo-notifications` + `expo-device` (dùng `mock.module`); assert:
  - `getPushPermissionState()` trả `undetermined` khi chưa quyết định
  - `requestPushPermissionOnce()` hỏi **đúng 1 lần**; gọi lần 2 khi đã `denied` → **không** hỏi lại
  - `getExpoPushToken()` trả `null` khi `Device.isDevice === false`
  - `registerPushToken()` gọi `updatePushToken` với `push_provider: "expo"` và token đúng
  - `registerPushToken()` **không throw** khi API lỗi → `{ registered: false, error: "<msg tiếng Việt>" }`
  - `configureNotificationHandler()` đặt `shouldShowBanner: false`
- [ ] T042 [P] [US1] Viết test `apps/mobile/src/lib/__tests__/notification-tap-routing.test.mts`: assert hàm mapping `data` → href cho `reminder` (`/rider/(tabs)/reminders?reminderId=...`), `review` (`/rider/review?requestId=...`), `system` (`/rider/notifications`), `dispatch.offer` mechanic (`/mechanic/(tabs)/offers`), `assignment.*` mechanic (`/mechanic/jobs/detail?id=...`), và `none` khi không khớp

### Implementation for User Story 1 mobile

- [ ] T043 [P] [US1] Tạo `apps/mobile/src/lib/push-service.ts`: `getPushPermissionState`, `requestPushPermissionOnce` (lưu AsyncStorage key `careonroad.push.permission.denied`), `getExpoPushToken` (dùng `Constants.expoConfig.extra.eas.projectId`), `registerPushToken`, `configureNotificationHandler`, `subscribeToNotificationTap`
- [ ] T044 [US1] Sửa `apps/mobile/src/lib/devices-service.ts`: `maybeGetExpoPushToken()` dùng `@/lib/push-service` thật thay vì stub `return null`; giữ `updatePushToken` với provider `'expo'`
- [ ] T045 [US1] Sửa `apps/mobile/src/contexts/auth-context.tsx`: sau khi `INITIAL_SESSION`/`SIGNED_IN` thành công → gọi `registerPushToken()` (silent fail, không chặn luồng login); giữ `ensureDeviceRegistered` cho device registration
- [ ] T046 [US1] Sửa `apps/mobile/app/_layout.tsx`: gọi `configureNotificationHandler()` 1 lần; `subscribeToNotificationTap` → dùng `hrefForNotification`-style mapping → `router.push(href)`; gọi `POST /api/v1/notifications/{id}/read` khi tap
- [ ] T047 [P] [US1] Tạo `apps/mobile/src/lib/notification-tap-routing.ts`: map `data` payload → href, tái sử dụng logic trong `src/lib/notification-routing.ts` (không lặp lại bảng map)
- [ ] T048 [US1] Chạy `pnpm.cmd --dir apps/mobile run test` — T041/T042 **chuyển từ đỏ sang xanh**

**Checkpoint**: US1-FE xong.

---

## Phase 8: Nhóm 2 — User Story 3: Rider hỏi AI và nhận chẩn đoán thật (Priority: P2)

**Goal**: Màn Chat AI gọi `/api/chatbot/**` thật, hiển thị chẩn đoán có cấu trúc, giữ phiên bền vững.

**Independent Test**: Gửi câu hỏi → app gọi endpoint chatbot → hiển thị chẩn đoán có cấu trúc → đóng/mở app vẫn còn lịch sử.

### Tests for User Story 3 mobile (viết TRƯỚC, phải FAIL)

- [ ] T049 [P] [US3] Viết test `apps/mobile/src/lib/__tests__/chatbot-service.test.mts`: mock `fetch`; assert:
  - `createChatSession()` → `POST /api/chatbot/sessions` → trả `{ sessionId, ownerToken }`
  - `sendChatMessage()` → `POST /api/chatbot/sessions/{id}/messages` với header `X-Chatbot-Session-Token` và body `{ input_mode: "text", content_text }`
  - text > 500 ký tự → **bị cắt còn 500** trước khi gửi
  - `claimChatSession()` → `POST /api/chatbot/sessions/{id}/claim`
  - lỗi 429 → ném `ApiError` với `code` đúng
- [ ] T050 [P] [US3] Viết test `apps/mobile/src/lib/__tests__/chat-session.test.mts`: assert load/save/clear session qua AsyncStorage; assert `loadChatSession()` trả `null` khi dữ liệu hỏng
- [ ] T051 [P] [US3] Viết test `apps/mobile/src/lib/__tests__/chat-fallback.test.mts`: assert hàm quyết định fallback — `NETWORK_ERROR`/timeout/5xx → dùng `mock-ai`; 429/`AI_SESSION_LIMIT_EXCEEDED`/`AI_DAILY_LIMIT_EXCEEDED` → **không** fallback

### Implementation for User Story 3 mobile

- [ ] T052 [P] [US3] Tạo `apps/mobile/src/lib/chat-session.ts`: `CHAT_SESSION_STORAGE_KEY`, `loadChatSession`, `saveChatSession`, `clearChatSession`
- [ ] T053 [P] [US3] Tạo `apps/mobile/src/lib/chatbot-service.ts`: `createChatSession`, `sendChatMessage`, `transcribeVoice`, `claimChatSession`, `fetchLatestDiagnosis`; dùng `apiRequest`/`apiPost` từ `@/lib/api` để tự gắn `Authorization`
- [ ] T054 [US3] Tạo `apps/mobile/src/lib/chat-fallback.ts`: `shouldUseLocalFallback(error)` + `localFallbackAnswer(text)`
- [ ] T055 [US3] Sửa `apps/mobile/app/rider/(tabs)/chat.tsx`: hydrate session + lịch sử cục bộ; gửi qua `sendChatMessage`; render chẩn đoán có cấu trúc (tóm tắt, rủi ro, nguyên nhân + khoảng giá, tổng ước tính, hành động đề xuất) + chú thích "chỉ mang tính tham khảo"; xử lý lỗi tiếng Việt; fallback khi phù hợp; nút xoá → `clearChatSession()` + `clearChatHistory()` + tạo session mới
- [ ] T056 [US3] Sửa `apps/mobile/src/contexts/auth-context.tsx`: sau khi đăng nhập, nếu có session ẩn danh trong AsyncStorage → gọi `claimChatSession()` (silent fail)
- [ ] T057 [US3] Chạy `pnpm.cmd --dir apps/mobile run test` — T049–T051 **chuyển từ đỏ sang xanh**

**Checkpoint**: US3 xong.

---

## Phase 9: Nhóm 2 — User Story 4: Voice chat (Priority: P3)

**Goal**: Gỡ chặn mic, thu âm WAV, gửi lên endpoint transcription, hiển thị văn bản + chẩn đoán.

**Independent Test**: Nhấn mic → nói → thấy văn bản được chuyển giọng nói + chẩn đoán.

### Tests for User Story 4 mobile (viết TRƯỚC, phải FAIL)

- [ ] T058 [P] [US4] Viết test `apps/mobile/src/lib/__tests__/voice-recorder.test.mts`: mock `expo-audio`; assert bắt đầu/dừng ghi, trả `null` khi chưa cấp quyền, và **chỉ gửi 1 request** khi dừng ghi (idempotent)

### Implementation for User Story 4 mobile

- [ ] T059 [P] [US4] Tạo `apps/mobile/src/lib/voice-recorder.ts`: dùng `expo-audio` `useAudioRecorder`/`RecordingPresets`; verify preset WAV 16kHz khả dụng, nếu không có → dùng preset WAV mặc định và ghi chú; `requestRecordingPermissionsAsync()`; `stop()` trả `uri`
- [ ] T060 [US4] Sửa `apps/mobile/app/rider/(tabs)/chat.tsx`: thêm nút mic; khi bấm → xin quyền (nếu chưa) → ghi; khi dừng → `transcribeVoice(session, uri)` → hiển thị `transcribed_text` trong bong bóng → gửi text qua `sendChatMessage`; khi quyền bị từ chối → vô hiệu hoá nút + nhãn hướng dẫn
- [ ] T061 [US4] Chạy `pnpm.cmd --dir apps/mobile run test` — T058 **chuyển từ đỏ sang xanh**

**Checkpoint**: US4 xong.

---

## Phase 10: Polish & Cross-Cutting Concerns

- [ ] T062 [P] [N2] Cập nhật `apps/mobile/AGENTS.md`: mục 4.6 (notification type → category + deep-link) bổ sung nhánh push; mục §7/§8 (roadmap) bỏ dòng "Push notifications (FCM) backend → mobile binding" và "ASR voice chatbot"; thêm mô tả `src/lib/push-service.ts`, `src/lib/chatbot-service.ts`, `src/lib/chat-session.ts`
- [ ] T063 [P] [N2] Cập nhật `apps/mobile/DEVICE-SMOKE-TEST.md`: thêm checklist push (cấp quyền, token đăng ký ở BE, thông báo hiện trên thanh trạng thái, tap → deep-link) và voice chat
- [ ] T064 [P] [N2] Cập nhật `specs/022-push-notifications-ai-api/quickstart.md` nếu phát hiện sai khác so với thực tế (ví dụ preset WAV của `expo-audio`)
- [ ] T065 [N2] Chạy **toàn bộ** lệnh kiểm tra:
  - `pnpm.cmd run typecheck`
  - `pnpm.cmd run lint`
  - `pnpm.cmd run test:unit`
  - `pnpm.cmd run asr:smoke`
  - `pnpm.cmd run build`
  - `pnpm.cmd run typecheck:mobile`
  - `pnpm.cmd --dir apps/mobile run lint`
  - `pnpm.cmd --dir apps/mobile run test`
  - `pnpm.cmd --dir apps/mobile run prebuild:android`
  - `pnpm.cmd run check:mobile-native-sync`
- [ ] T066 [N2] Smoke test thật trên thiết bị (bắt buộc, theo `quickstart.md` Section C + D): push hiện trên thanh trạng thái + tap deep-link + chat AI trả chẩn đoán có cấu trúc. Ghi model thiết bị, Android version, Expo SDK, thời điểm, ảnh chụp, log worker vào PR
- [ ] T067 [N2] Xác nhận **không secret nào** lọt vào mobile: `grep` không tìm thấy `SUPABASE_SERVICE_ROLE_KEY`, `GEMINI_API_KEY`, `EXPO_PUSH_ACCESS_TOKEN`, `INTERNAL_WORKER_SECRET`, `DATABASE_URL` trong `apps/mobile/**` (trừ `.env` local không commit)

---

## Dependencies & Execution Order

### Phase Dependencies

- **Phase 1 (Setup)**: không dependency → làm trước.
- **Phase 2 (N1 Foundational)**: phụ thuộc Phase 1 → **BLOCCS** Phase 3, 4, 5, 6.
- **Phase 3 (US2 - Expo provider)**: phụ thuộc Phase 2.
- **Phase 4 (US1 BE - eligibility + admin test)**: phụ thuộc Phase 2, có thể chạy song song với Phase 3 (file khác nhau).
- **Phase 5 (N1 Polish + apply migration)**: phụ thuộc Phase 3 + 4.
- **Phase 6 (N2 Foundational)**: phụ thuộc Phase 2 (cần provider `expo` trong contract). **Có thể bắt đầu sớm** vì chỉ đụng `apps/mobile` — nhưng phải sau Phase 2 để tránh lãng phí nếu phải đổi schema.
- **Phase 7 (US1 mobile)**: phụ thuộc Phase 6 + Phase 5 (cần endpoint admin test + provider expo).
- **Phase 8 (US3 chat AI)**: phụ thuộc Phase 6. **Độc lập với Phase 7** → có thể chạy song song.
- **Phase 9 (US4 voice)**: phụ thuộc Phase 8 (dùng `chatbot-service.transcribeVoice`).
- **Phase 10 (Polish)**: phụ thuộc tất cả.

### User Story Dependencies

- **US2 (N1, P1)**: chỉ cần Phase 2. Độc lập hoàn toàn.
- **US1 (P1)**: phần BE cần Phase 2+3+4; phần FE cần Phase 6 + 5. **Có thể chia MVP**: US2 + US1-BE + US1-FE là MVP hoàn chỉnh.
- **US3 (P2)**: chỉ cần Phase 6. Độc lập với US1.
- **US4 (P3)**: cần US3.

### Within Each User Story

- Test **phải FAIL** trước khi implement (đã ghi rõ trong từng task).
- Contract/schema → service → route → integration.
- Task cùng file phải tuần tự.

### Parallel Opportunities

- Phase 3 (T013–T020) và Phase 4 (T021–T029) → chạy song song.
- Phase 7 (push mobile) và Phase 8 (chat mobile) → chạy song song.
- T006/T008–T011 → chạy song song trong Phase 2.
- T041/T042, T049–T051, T058 → test files khác nhau, chạy song song.

---

## Parallel Example: Nhóm 1 — US2 + US1-BE

```bash
# Phase 3 — Expo provider
Task: "Write test apps/api/src/features/notifications/__tests__/expo-notification-provider.test.ts"
Task: "Write test apps/api/src/features/notifications/__tests__/notification-provider.test.ts"

# Phase 4 — Eligibility + admin test endpoint
Task: "Write test apps/api/src/features/notifications/__tests__/notification-eligibility.test.ts"
Task: "Write test apps/api/src/features/admin/__tests__/admin-test-notification.test.ts"
```

## Parallel Example: Nhóm 2 — US1 + US3

```bash
# US1 — push
Task: "Write test apps/mobile/src/lib/__tests__/push-service.test.mts"
Task: "Write test apps/mobile/src/lib/__tests__/notification-tap-routing.test.mts"

# US3 — chat AI
Task: "Write test apps/mobile/src/lib/__tests__/chatbot-service.test.mts"
Task: "Write test apps/mobile/src/lib/__tests__/chat-session.test.mts"
Task: "Write test apps/mobile/src/lib/__tests__/chat-fallback.test.mts"
```

---

## Implementation Strategy

### MVP First (US2 + US1)

1. Phase 1 Setup
2. Phase 2 N1 Foundational (migration 052 + contract)
3. Phase 3 US2 (Expo provider) + Phase 4 US1-BE (eligibility + admin test endpoint)
4. Phase 6 N2 Foundational (dependency + native config)
5. Phase 7 US1-FE (push mobile)
6. **STOP & VALIDATE**: smoke test push thật trên thiết bị → **đây là MVP**

### Incremental Delivery

1. Phase 1 + 2 → nền tảng
2. Phase 3 → US2: BE có thể gửi Expo push
3. Phase 4 + 5 → US1-BE: BE chỉ gửi đúng nhóm + có endpoint test
4. Phase 6 + 7 → US1-FE: rider nhận push thật (MVP)
5. Phase 8 → US3: chat AI thật
6. Phase 9 → US4: voice chat
7. Phase 10 → Polish + verify toàn bộ

---

## Notes

- [P] = chạy song song được (file khác nhau, không phụ thuộc).
- Mọi task test phải **fail trước**, **pass sau** — nếu test pass ngay từ đầu thì test không bảo vệ được hành vi.
- **Không** thêm dependency ở root workspace.
- **Không** commit `apps/mobile/.env`, `apps/api/.env.local`, hay bất kỳ secret nào.
- **Không** gọi `exp.host` / FCM / Gemini thật trong test.
- Mọi thay đổi `apps/mobile/app.config.ts` → bắt buộc `prebuild:android` + `check:mobile-native-sync`.
- `apps/api/src/server/db/__tests__/all-migrations.static.test.ts` có danh sách migration authoritative → **phải** thêm 052 vào đó, nếu không test sẽ fail.
- Đánh dấu task `[X]` trong file này khi hoàn thành.
- **Không** push, commit hay deploy nếu chưa được phép.
