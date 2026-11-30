# Android device smoke test

The JavaScript/Metro bundle is verified in CI, but this checklist must run on
an Android emulator or USB-debugged device before a release.

## Prerequisites

- Install Android Studio with Android SDK Platform-Tools and one Android Virtual
  Device, or connect a physical Android device with USB debugging enabled.
  - Confirm the device is visible with `adb devices`.
- Run commands from the repository root after both root and mobile dependencies
  have been installed.

## Build and launch

```powershell
pnpm.cmd --dir apps/mobile android
```

Keep Metro running, then inspect its terminal and `adb logcat` for runtime
errors. Do not continue if an Invalid Hook Call, Metro SHA-1, or module
resolution error appears.

## Required smoke checklist

- App launches without a red error screen.
- Role selection opens both rider and mechanic flows.
- Rider and mechanic tab navigation works.
- NativeWind colors, spacing, and typography render rather than unstyled
  fallback views.
- Gesture/navigation interactions work.
- Change a visible text value and confirm Fast Refresh updates the running app.

Record the emulator/device model, Android version, Expo/React Native versions,
date, and any console/logcat error in the pull request before release approval.

## Push notification checklist (Expo Push)

Expo Push **không hoạt động trên Expo Go** — cần dev client / build thật
(`expo run:android` hoặc EAS build). Token Expo chỉ được cấp trên thiết bị
thật, không có trên emulator.

- Device thật + app build: đăng nhập → backend phải có device với
  `push_provider = "expo"` và `push_token` bắt đầu bằng `ExponentPushToken[`.
  Kiểm tra nhanh: `adb logcat -s ReactNativeJS | Select-String push`.
- Admin web → tab "Thông báo" → gửi 1 thông báo thử → rider nhận trên thanh
  trạng thái.
- Tap vào thông báo: app mở đúng màn theo loại (`/rider/(tabs)/reminders`,
  `/rider/review`, `/mechanic/(tabs)/offers`, `/mechanic/jobs/detail`).
- Cold start: kill app (`adb shell am force-stop <package>`) rồi bấm thông báo
  → app phải mở đúng màn (đọc `getLastNotificationResponseAsync`).
- Thông báo không thuộc nhóm được phép (vd. `quote.*` cho rider) → không hiện
  trong hộp thư rider, và tap không điều hướng.

## Voice chat checklist (ASR)

- Bấm nút micro trong tab "Chat AI" → hệ thống hỏi quyền micro (chỉ hỏi 1
  lần; nếu từ chối thì lần sau không hỏi lại).
- Nói "xe của tôi không khởi động được" → dừng ghi → app gửi WAV lên
  `POST /api/chatbot/sessions/{id}/transcriptions` → trả về văn bản và hiện
  thẻ chẩn đoán (rủi ro, nguyên nhân, giá ước tính).
- Backend phải có model ASR (`models/` + `SHERPA_ONNX_*`). Nếu thiếu model,
  backend trả 503 → app hiện banner lỗi, KHÔNG crash.
- `adb logcat -s ReactNativeJS | Select-String asr` để xem mã lỗi nếu có.

## Chatbot text checklist

- Gõ câu hỏi ở tab "Chat AI" → nhận card chẩn đoán có cấu trúc.
- Backend không truy cập được (tắt API) → app phải dùng engine dự phòng cục
  bộ và ghi rõ "chế độ offline".
- Hết hạn mức (429) → app KHÔNG fallback, phải báo rõ người dùng đã hết lượt.

## Map tab checklist (tiệm sửa xe gần nhất)

Cần **dev client / build thật** (`expo run:android`), không dùng Expo Go.
Backend cần `GOOGLE_PLACES_API_KEY`; native cần
`EXPO_PUBLIC_GOOGLE_MAPS_API_KEY` (Maps SDK for Android).

- Mở tab "Bản đồ" (giữa tab bar) → app KHÔNG tự hỏi quyền vị trí; hiện màn
  giải thích + nút "Cho phép vị trí".
- Bấm "Cho phép vị trí" → hệ thống hỏi quyền → cấp → bản đồ hiện marker vị trí
  rider (icon mũi tên) + marker tiệm sửa xe (icon cờ vặt) + marker thợ
  CareOnRoad (icon khiên). Ba loại marker phải phân biệt được bằng ICON, không
  chỉ bằng màu.
- Từ chối quyền → hiện hướng dẫn + nút "Mở cài đặt hệ thống"; bật lại quyền
  trong Settings rồi bấm "Thử lại" → bản đồ hiện.
- Tắt GPS → hiện "Không lấy được vị trí hiện tại" + nút "Thử lại"; không crash.
- Bottom sheet: kéo lên/xuống đổi giữa 2 trạng thái; danh sách dùng
  `FlatList` (không lag khi vuốt bản đồ).
- Mỗi card tiệm hiện tên, khoảng cách ("245 m" hoặc "1,2 km" — dấu phẩy),
  địa chỉ, trạng thái mở/đóng, sao + số đánh giá. Tiệm chưa có đánh giá phải hiện
  "Chưa có đánh giá" (KHÔNG phải `0`); trạng thái mở/đóng không rõ phải hiện
  "—" (KHÔNG đoán).
- Bấm "Gọi" (chỉ hiện khi có số điện thoại) → mở trình quay số.
- Bấm "Chỉ đường" → mở app bản đồ; nếu thiết bị không có app bản đồ thì mở
  web map.
- Chạm marker → camera focus vào tiệm, sheet mở rộng.
- Nút "Tìm lại khu vực này" sau khi kéo bản đồ → danh sách cập nhật theo tâm
  mới.
- Chuyển dark mode (tab Hồ sơ → Giao diện → Tối) → bản đồ, sheet, card đổi màu
  đúng theo token, KHÔNG còn màu sáng hardcode.
- Kiểm tra cache: gọi lại endpoint trong 10 phút → response có `cached: true`.
- Xác nhận read-only: sau khi tìm kiếm, không có service request / assignment /
  quote / payment nào được tạo; toạ độ rider không bị lưu xuống database.
