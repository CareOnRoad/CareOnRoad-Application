# Contracts: Push Notifications & AI API Integration

**Feature Directory**: `specs/022-push-notifications-ai-api`
**Created**: 2026-11-27

## 1. Backend — Provider contract (mở rộng)

`apps/api/src/features/notifications/notification-provider.ts`

```ts
export type PushProvider = "fcm" | "apns" | "webpush" | "expo";  // mở rộng
```

`NotificationProviderOutcome` **giữ nguyên** (đã đủ 6 nhóm):

```ts
type NotificationProviderOutcome =
  | { kind: "success"; providerMessageId?: string }
  | { kind: "invalid_credential"; errorCode: string }
  | { kind: "permanent_failure"; errorCode: string }
  | { kind: "throttled"; errorCode: string; retryAfter?: Date }
  | { kind: "timeout"; errorCode: string }
  | { kind: "temporary_failure"; errorCode: string; retryAfter?: Date };
```

### Interface mới: `ExpoNotificationProvider`

```ts
export type ExpoConfiguration = {
  accessToken?: string;
  baseUrl?: string;
  timeoutMs?: number;
};

export interface ExpoNotificationProvider extends NotificationProvider {
  send(input: NotificationProviderInput): Promise<NotificationProviderOutcome>;
}
```

**Yêu cầu**:
- `input.provider !== "expo"` → `{ kind: "permanent_failure", errorCode: "PUSH_PROVIDER_UNSUPPORTED" }`
- Token không khớp `/^ExponentPushToken\[[A-Za-z0-9_-]{20,}\]$/` → `{ kind: "permanent_failure", errorCode: "EXPO_INVALID_TOKEN_FORMAT" }`
- Không cấu hình `accessToken` → vẫn gửi được (Expo cho phép), nhưng log cảnh báo 1 lần.
- Timeout qua `AbortController` → `{ kind: "timeout", errorCode: "EXPO_TIMEOUT" }`
- **Không** bao giờ log token thô.

### Bảng phân loại

| Điều kiện | `kind` | `errorCode` |
|---|---|---|
| HTTP 200 + `status === "ok"` | `success` | — (`providerMessageId` = `body[0].id`) |
| HTTP 200 + `details.error === "DeviceNotRegistered"` | `invalid_credential` | `EXPO_DEVICE_NOT_REGISTERED` |
| HTTP 200 + `details.error === "MessageRateExceeded"` | `throttled` | `EXPO_RATE_EXCEEDED` |
| HTTP 200 + `details.error === "MessageTooBig"` | `permanent_failure` | `EXPO_MESSAGE_TOO_BIG` |
| HTTP 200 + `details.error === "InvalidCredentials"` | `permanent_failure` | `EXPO_INVALID_CREDENTIALS` |
| HTTP 200 + `status === "error"` (khác) | `permanent_failure` | `EXPO_REJECTED` |
| HTTP 429 | `throttled` | `EXPO_THROTTLED` |
| HTTP 408 | `timeout` | `EXPO_TIMEOUT` |
| HTTP ≥ 500 | `temporary_failure` | `EXPO_UNAVAILABLE` |
| HTTP 401 / 400 | `permanent_failure` | `EXPO_REJECTED` |
| Abort (timeout) | `timeout` | `EXPO_TIMEOUT` |
| Lỗi mạng | `temporary_failure` | `EXPO_UNAVAILABLE` |
| Không cấu hình baseUrl | `temporary_failure` | `EXPO_PROVIDER_NOT_CONFIGURED` |

---

## 2. Backend — Eligibility contract

`apps/api/src/features/notifications/notification-eligibility.ts`

```ts
export type PushAudience = "rider" | "mechanic" | "admin";

export function pushCategoryFor(type: string): NotificationCategory;

export function isPushEligible(
  type: string,
  audience: PushAudience
): boolean;
```

**Quy tắc** (mirror `normalizeNotificationType` ở mobile):

| type prefix | category | rider | mechanic | admin |
|---|---|---|---|---|
| `rescue.*`, `maintenance.booking*` | `service_request` | ❌ | ✅ | ✅ |
| `assignment.*` | `assignment` | ❌ | ✅ | ✅ |
| `quote.*` | `quote` | ❌ | ✅ | ✅ |
| `payment.*` | `payment` | ❌ | ✅ | ✅ |
| `maintenance.reminder`, `reminder.*` | `reminder` | ✅ | ✅ | ✅ |
| `review.*` | `review` | ✅ | ❌ | ✅ |
| khác | `system` | ✅ | ✅ | ✅ |

**Rider** chỉ nhận `reminder | review | system` — khớp đúng nhóm hiển thị trong hộp thư rider.

---

## 3. Backend — Push token rotation contract (mở rộng)

### `PUT /api/v1/auth/devices/{deviceId}/push-token`

Request:
```json
{
  "push_provider": "expo",
  "push_token": "ExponentPushToken[abcdefghij0123456789]"
}
```

Validation (`rotatePushTokenSchema` — đã có, tự động nhận `expo` sau khi `pushProviders` mở rộng):
- `push_provider`: enum `fcm | apns | webpush | expo`
- `push_token`: string, trim, 8–4096 ký tự

Response `200`:
```json
{
  "id": "uuid",
  "device_id": "uuid",
  "provider": "expo",
  "credential_version": 2,
  "registered": true,
  "push_token_registered": true
}
```

> Response **không** chứa token thô, ciphertext, iv, tag, key material, hay fingerprint đầy đủ.

**Hành vi rotate**:
1. Tính `fingerprint = SHA256(push_token)`.
2. Nếu device đã có credential active với **cùng** fingerprint → trả `200`, `credential_version` không đổi (idempotent).
3. Nếu credential active của device có fingerprint **khác** → disable credential cũ với `disabled_reason = 'rotated'`, tạo credential mới `credential_version + 1`.
4. Nếu fingerprint đang active ở **thiết bị khác** → `409 CONFLICT` (`details.reason = "push_token_active_elsewhere"`).
5. Nếu user đã có 5 device active → disable device cũ nhất (`disabled_reason = 'device_limit'`), device mới được enable.

### `DELETE /api/v1/auth/devices/{deviceId}/push-token`

Disable credential của device với `disabled_reason = 'user_revoked'`. Response `200` với `push_token_registered: false`.

---

## 4. Backend — Admin test notification contract

### `POST /api/v1/admin/test-notifications`

**Auth**: admin role (Bearer JWT).
**Headers**: `X-Idempotency-Key` (bắt buộc).

Request:
```json
{
  "user_id": "uuid",
  "title": "Kiểm tra thông báo",
  "body": "Đây là thông báo thử nghiệm.",
  "reason": "smoke-test push on device",
  "data": { "reminder_id": "uuid" }
}
```

Validation:
- `user_id`: uuid, phải là user **đang hoạt động** → nếu không `404 NOT_FOUND`
- `title`: 1–200 ký tự
- `body`: 1–1000 ký tự
- `reason`: 1–200 ký tự (bắt buộc — theo quy ước admin mutation)
- `data`: object tuỳ chọn → đi qua `sanitizeNotificationData`

Response `202`:
```json
{
  "notification_id": "uuid",
  "status": "pending",
  "dedupe_key": "admin.test-notification:<idempotency-key>",
  "eligible": true
}
```

**Ràng buộc**:
- Tối đa **1** notification test cho mỗi `user_id` mỗi 60 giây → `429` với `details.reason = "test_notification_throttled"`.
- `title`/`body` do admin cung cấp **không** được ghi vào audit/outbox dạng plaintext? → **Có**, audit chỉ ghi `notification_id` + `reason` + `user_id`. `title`/`body` nằm trong bảng `notifications` (đã có sẵn, không phải audit/outbox) → tuân thủ `notification-data.ts` pattern hiện tại (notification cũng lưu title/body plaintext trong bảng riêng).
- Notification test **không** đi qua `persistNotification` chuẩn (để không dedupe theo business key), nhưng **phải** tạo outbox event `notification.created` để worker xử lý.

**Vì sao cần endpoint này** (FR-010/FR-011): chứng minh đường gửi thật mà không cần sinh sự kiện nghiệp vụ thật (nhắc nhở, hoàn tất yêu cầu...). Nhờ vậy smoke test trên thiết bị thật xác định được lỗi nằm ở BE hay ở mobile.

---

## 5. Mobile — Push service contract

`apps/mobile/src/lib/push-service.ts`

```ts
export type PushPermissionState = "granted" | "denied" | "undetermined";

export interface PushRegistrationResult {
  state: PushPermissionState;
  token: string | null;
  deviceId: string | null;
  registered: boolean;
  error?: string;
}

export async function getPushPermissionState(): Promise<PushPermissionState>;
export async function requestPushPermissionOnce(): Promise<PushPermissionState>;
export async function getExpoPushToken(): Promise<string | null>;
export async function registerPushToken(): Promise<PushRegistrationResult>;
export function configureNotificationHandler(): void;
export function subscribeToNotificationTap(
  onTap: (data: Record<string, unknown>) => void
): () => void;
```

**Hợp đồng**:
- `requestPushPermissionOnce()` — idempotent. Nếu đã lưu `denied` → trả `denied` mà không hỏi lại.
- `getExpoPushToken()` — trả `null` nếu `expoDevice.isDevice === false` (emulator) hoặc thiếu `projectId`.
- `registerPushToken()` — luôn trả object (không throw). Lỗi → `registered: false, error: "<message tiếng Việt>"`.
- `configureNotificationHandler()` — đặt `shouldShowBanner: false`, `shouldShowList: false`, `shouldPlaySound: false`, `shouldSetBadge: false` (foreground không chồng UI; badge do BE đếm).
- `subscribeToNotificationTap()` — trả hàm cleanup.

**Lưu ý `projectId`**: `Notifications.getExpoPushTokenAsync()` cần `projectId` khi build không dùng EAS. Lấy từ `Constants.expoConfig.extra.eas.projectId` (đã có trong `app.config.ts`): `a7a3588d-8b5d-4e94-a8d5-f366695fdfd9`.

---

## 6. Mobile — Chatbot service contract

`apps/mobile/src/lib/chatbot-service.ts`

```ts
export interface ChatDiagnosis {
  short_answer: string;
  overall_confidence: number;
  risk_level: "low" | "medium" | "high" | "critical";
  can_continue_riding: boolean;
  top_hypotheses: Array<{
    rank: 1 | 2;
    component_code: string;
    cause: string;
    symptoms: string;
    consequences: string;
    confidence: number;
    estimated_cost_min: number;
    estimated_cost_max: number;
  }>;
  estimated_total: { currency: "VND"; min: number; max: number };
  recommended_next_actions: Array<{ type: string; label: string }>;
  followup_questions: string[];
  fallback_used: boolean;
  transcribed_text?: string;
}

export interface ChatSession {
  sessionId: string;
  ownerToken: string;
}

export async function createChatSession(): Promise<ChatSession>;
export async function sendChatMessage(
  session: ChatSession,
  text: string
): Promise<ChatDiagnosis>;
export async function transcribeVoice(
  session: ChatSession,
  wavUri: string
): Promise<{ transcribed_text: string }>;
export async function claimChatSession(session: ChatSession): Promise<boolean>;
export async function fetchLatestDiagnosis(
  session: ChatSession
): Promise<ChatDiagnosis | null>;
```

**Hợp đồng**:
- Mọi request gửi header `X-Chatbot-Session-Token: <ownerToken>`.
- Nếu đã đăng nhập → gửi thêm `Authorization: Bearer <supabase access token>` (qua `apiRequest` mặc định đã gắn).
- `sendChatMessage` cắt `text` còn **500** ký tự trước khi gửi.
- Body: `{ input_mode: "text", content_text: "<text>" }`.
- Lỗi → ném `ApiError` (từ `src/lib/api.ts`). Không fallback ở tầng service — fallback quyết định ở tầng UI.

`apps/mobile/src/lib/chat-session.ts`

```ts
export const CHAT_SESSION_STORAGE_KEY = "@careonroad/rider/chat_session";
export interface StoredChatSession { sessionId: string; ownerToken: string; }
export async function loadChatSession(): Promise<StoredChatSession | null>;
export async function saveChatSession(session: StoredChatSession): Promise<void>;
export async function clearChatSession(): Promise<void>;
```

---

## 7. Mobile — Error message catalogue (tiếng Việt)

| Mã | Thông điệp |
|---|---|
| `NETWORK_ERROR` | "Không thể kết nối tới máy chủ. Kiểm tra kết nối mạng và thử lại." |
| timeout | "Yêu cầu bị huỷ do hết thời gian chờ." |
| `AI_SESSION_LIMIT_EXCEEDED` | "Bạn đã hỏi AI khá nhiều trong giờ. Vui lòng thử lại sau." |
| `AI_DAILY_LIMIT_EXCEEDED` | "Bạn đã dùng hết lượt hỏi AI hôm nay. Vui lòng thử lại vào ngày mai." |
| `RATE_LIMITED` | "Bạn đang gửi hơi nhanh. Vui lòng chờ một chút." |
| `OFF_TOPIC` | "Câu hỏi chưa liên quan đến sự cố xe máy. Hãy mô tả sự cố cụ thể hơn." |
| `INVALID_INPUT` | "Nội dung câu hỏi không hợp lệ." |
| 5xx | "Máy chủ đang bận. Vui lòng thử lại sau." |
| ASR lỗi | "Không nhận rõ giọng nói. Vui lòng thử lại hoặc nhập bằng bàn phím." |
