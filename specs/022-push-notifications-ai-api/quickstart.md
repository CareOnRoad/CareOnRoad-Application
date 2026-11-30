# Quickstart: Push Notifications & AI API Integration

**Feature Directory**: `specs/022-push-notifications-ai-api`
**Created**: 2026-11-27

## A. Backend (`apps/api`)

### A1. Áp dụng migration 052

```powershell
cd C:\Users\Admin\Desktop\Project\EXE\CareOnRoad-Application
npx.cmd supabase migration list
npx.cmd supabase db push --dry-run
npx.cmd supabase db push
```

Sau đó verify:

```powershell
pnpm.cmd run preflight:schema
pnpm.cmd run seed:mock:verify
```

> Migration 052 chỉ `DROP`/`ADD` CHECK constraint → idempotent, có thể replay an toàn.
> **Không** apply vào production như một phần của batch kiểm chứng cục bộ.

### A2. Cấu hình env (tuỳ chọn)

`apps/api/.env.local` — thêm nếu muốn dùng access token Expo (không bắt buộc):

```dotenv
EXPO_PUSH_ACCESS_TOKEN=
EXPO_PUSH_BASE_URL=https://exp.host
EXPO_PUSH_TIMEOUT_MS=8000
```

Không có `EXPO_PUSH_ACCESS_TOKEN` → Expo vẫn nhận, nhưng rate limit thấp hơn.

### A3. Chạy test

```powershell
pnpm.cmd run typecheck
pnpm.cmd run lint
pnpm.cmd run test:unit
pnpm.cmd run asr:smoke
```

### A4. Chạy backend

```powershell
pnpm.cmd run dev:api
```

---

## B. Mobile (`apps/mobile`)

### B1. Cài dependency (CHỈ trong apps/mobile)

```powershell
pnpm.cmd --dir apps/mobile add expo-notifications@~57.0.22 expo-device@~57.0.2 expo-audio@~57.0.5
```

> ⚠️ **KHÔNG** chạy `pnpm add` ở thư mục root — sẽ phá lockfile của mobile workspace.

### B2. Prebuild + kiểm tra đồng bộ native

```powershell
pnpm.cmd --dir apps/mobile run prebuild:android
git diff --stat apps/mobile/android
pnpm.cmd run check:mobile-native-sync
```

**Bắt buộc** mỗi khi `app.config.ts` đổi. Review `git diff apps/mobile/android` trước khi commit.

### B3. Test

```powershell
pnpm.cmd run typecheck:mobile
pnpm.cmd --dir apps/mobile run lint
pnpm.cmd --dir apps/mobile run test
```

### B4. Chạy app trên thiết bị thật

```powershell
cd apps/mobile
pnpm.cmd android      # dev build — BẮT BUỘC cho push thật
```

> Push token chỉ hoạt động đầy đủ trên **dev build**. Expo Go có hạn chế.

---

## C. Smoke test Push thật (bắt buộc — FR-021)

### C1. Điều kiện

- [ ] Backend đang chạy (`pnpm.cmd run dev:api`)
- [ ] Migration 052 đã apply
- [ ] Mobile chạy trên thiết bị Android thật (dev build)
- [ ] Đã đăng nhập bằng `rider1@gmail.com` (đã seed)
- [ ] Đã cấp quyền thông báo

### C2. Đăng ký token

1. Mở app → đăng nhập.
2. Chấp nhận hộp thoại "Cho phép thông báo".
3. Kiểm tra logcat:

```
adb logcat | Select-String "push"
```

4. Kiểm tra token đã lưu ở BE:

```powershell
# dùng admin API hoặc SQL trên Supabase dashboard
select id, provider, enabled, credential_version, disabled_reason
from device_delivery_credentials
order by last_registered_at desc
limit 5;
```

→ Phải thấy `provider = 'expo'`, `enabled = true`.

### C3. Gửi thông báo thử nghiệm

```powershell
$headers = @{
  "Authorization" = "Bearer <ADMIN_ACCESS_TOKEN>"
  "X-Idempotency-Key" = [guid]::NewGuid().ToString()
  "Content-Type" = "application/json"
}
$body = @{
  user_id = "<RIDER_APP_USER_ID>"
  title = "Kiểm tra thông báo"
  body = "Đây là thông báo thử nghiệm lúc $(Get-Date -Format 'HH:mm:ss')."
  reason = "manual push smoke test"
} | ConvertTo-Json

Invoke-RestMethod -Method Post `
  -Uri "http://localhost:3000/api/v1/admin/test-notifications" `
  -Headers $headers -Body $body
```

### C4. Chạy worker để gửi

```powershell
$workerHeaders = @{ "X-Worker-Secret" = "<INTERNAL_WORKER_SECRET>" }
Invoke-RestMethod -Method Post `
  -Uri "http://localhost:3000/api/v1/internal/workers/outbox/run" `
  -Headers $workerHeaders
```

### C5. Xác nhận

- [ ] Thông báo **hiện trên thanh trạng thái** của thiết bị
- [ ] Bấm thông báo → app mở đúng màn đích
- [ ] Notification trong hộp thư (`/rider/notifications`) hiện là **đã đọc**
- [ ] `notification_delivery_receipts` có 1 row `status = 'sent'`

```sql
select status, provider, attempt_count, provider_message_id, last_error_code
from notification_delivery_receipts
order by created_at desc
limit 5;
```

### C6. Nhật ký kết quả

Ghi vào PR: model thiết bị, phiên bản Android, Expo SDK, thời điểm test, ảnh chụp màn hình, log worker.

---

## D. Smoke test Chat AI

### D1. Điều kiện

- [ ] Backend đang chạy
- [ ] `GEMINI_API_KEY` **có** hoặc **trống** (cả 2 trường hợp đều phải hoạt động)

### D2. Kiểm tra

1. Mở app → tab **Chat AI**.
2. Gửi: "Xe của tôi không khởi động được".
3. Kiểm tra log:

```
adb logcat | Select-String "chatbot"
```

4. Xác nhận:
   - [ ] Hiển thị chẩn đoán có cấu trúc (nguyên nhân, rủi ro, giá, hành động)
   - [ ] Có chú thích "kết quả chỉ mang tính tham khảo"
   - [ ] Đóng app → mở lại → lịch sử vẫn còn

### D3. Kiểm tra chẩn đoán được lưu ở BE

```sql
select type, input_mode, left(content_text, 80) as content, created_at
from chatbot_messages
order by created_at desc
limit 5;
```

### D4. Voice (nếu đã bật mic)

1. Nhấn nút mic → nói "xe tôi bị xẹp lốp".
2. Xác nhận văn bản được chuyển giọng nói hiện trong bong bóng chat.

---

## E. Ma trận kiểm chứng

| Hạng mục | Lệnh | Kỳ vọng |
|---|---|---|
| BE typecheck | `pnpm.cmd run typecheck` | pass |
| BE lint | `pnpm.cmd run lint` | pass |
| BE unit test | `pnpm.cmd run test:unit` | ≥ 936 test pass |
| ASR smoke | `pnpm.cmd run asr:smoke` | có `text` |
| BE build | `pnpm.cmd run build` | pass |
| Schema gate | `pnpm.cmd run preflight:schema` | pass |
| Mobile typecheck | `pnpm.cmd run typecheck:mobile` | pass |
| Mobile lint | `pnpm.cmd --dir apps/mobile run lint` | pass |
| Mobile test | `pnpm.cmd --dir apps/mobile run test` | pass |
| Native prebuild | `pnpm.cmd --dir apps/mobile run prebuild:android` | diff đã review |
| Native sync | `pnpm.cmd run check:mobile-native-sync` | pass |
| Push thật | Section C | thông báo hiện trên thanh trạng thái |
| Chat thật | Section D | chẩn đoán có cấu trúc |

---

## F. Lưu ý vận hành

> **Push chỉ được gửi khi worker outbox chạy.** Backend **không có cron** (repo không có CI/CD config). Phải chạy định kỳ:
>
> ```powershell
> pnpm.cmd run workers:payments
> ```
>
> Lệnh này gọi song song `reminders/run`, `outbox/run`, `dispatch/run`, `payments/reconcile`.

> **Không điền `GEMINI_API_KEY`** → BE dùng fallback rule-based (`fallback-diagnosis.ts`). Chẩn đoán vẫn hợp lệ, chỉ kém sắc bén hơn. Đây là thao tác vận hành, không phải lỗi.

> **Expo Push không cần Firebase.** Không tạo `google-services.json`, không thêm plugin firebase.
