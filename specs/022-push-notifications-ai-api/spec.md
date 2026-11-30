# Feature Specification: Push Notifications & AI API Integration

**Feature Branch**: `feature/push-notifications-ai-api`
**Feature Directory**: `specs/022-push-notifications-ai-api`
**Created**: 2026-11-27
**Status**: Draft

**Input**: Audit của hệ thống Push Notification và các AI API trong CareOnRoad. Backend đã có schema credential, FCM adapter, delivery service và chatbot API hoàn chỉnh; mobile chưa cài `expo-notifications`, chưa lấy push token, chưa xử lý hiển thị noti trên thanh trạng thái, và màn Chat AI vẫn dùng mock data. Feature này đấu nối hai phần còn lại: Expo Push provider ở backend + cấu hình/đăng ký token/hiển thị noti ở mobile, và nối màn Chat AI của rider vào `/api/chatbot/**` thật (kèm voice ASR).

## Context from Audit

| Hạng mục | Trạng thái hiện tại |
|---|---|
| Schema `device_delivery_credentials` (AES-GCM + fingerprint, unique partial index) | Đã có — migration `202606250022` |
| Schema `notification_delivery_receipts` | Đã có — migration `202606250023` |
| `POST /api/v1/auth/devices`, `PUT/DELETE .../push-token` | Đã có |
| FCM HTTP v1 provider + `NotificationDeliveryService` + outbox consumer `notification.created` | Đã có |
| `GET /api/v1/notifications` inbox + admin retry/cancel/dead-letter | Đã có |
| Chatbot API (`sessions`, `messages`, `transcriptions`, `diagnosis`, `claim`) | Đã có, 30 test file |
| ASR model ONNX + `asr:smoke` | Đã có, PASS |
| **Provider `expo` trong schema** | **Chưa có** — CHECK chỉ cho `fcm|apns|webpush` |
| **Expo Push adapter ở backend** | **Chưa có** |
| **`expo-notifications` / `expo-device` ở mobile** | **Chưa cài** |
| **Xin quyền hệ thống + lấy push token** | **Chưa có** — `maybeGetExpoPushToken()` luôn trả `null` |
| **Handler foreground/background noti** | **Chưa có** |
| **Mobile gọi `/api/chatbot/**`** | **Chưa có** — `chat.tsx` dùng `src/lib/mock-ai.ts` |
| **`RECORD_AUDIO` cho voice chat** | **Bị chặn** trong `blockedPermissions` |

## User Scenarios & Testing *(mandatory)*

### User Story 1 - Rider nhận thông báo đẩy trên máy (Priority: P1)

Là một rider đã đăng nhập và đã cấp quyền thông báo, tôi muốn nhận thông báo đẩy trên thanh trạng thái điện thoại khi có việc liên quan tới tôi (nhắc bảo dưỡng đến hạn, yêu cầu đã hoàn tất, gói dịch vụ vừa kích hoạt), và bấm vào thông báo thì mở đúng màn hình tương ứng trong app.

**Why this priority**: Đây là giá trị chính của toàn bộ feature. Backend đã sẵn sàng gửi; chỉ thiếu phía máy. Nếu chỉ làm US1 thì đã có một MVP dùng được (push đến đúng thiết bị, bấm ra đúng màn).

**Independent Test**: Cài app, đăng nhập, cấp quyền thông báo, đăng ký một thiết bị có token hợp lệ với backend, sinh một notification thuộc nhóm rider nhìn thấy, chạy outbox worker, và xác nhận thiết bị nhận được thông báo trên thanh trạng thái; bấm thông báo thì app mở đúng màn đích.

**Acceptance Scenarios**:

1. **Given** rider đã đăng nhập và cấp quyền thông báo trên một thiết bị thật, **When** backend gửi một notification thuộc nhóm rider nhìn thấy, **Then** thiết bị nhận được thông báo trên thanh trạng thái với tiêu đề và nội dung đúng như backend đã lưu.
2. **Given** app đang mở (foreground) và một thông báo tới, **When** thông báo được nhận, **Then** app không hiển thị thông báo hệ thống chồng lên UI (tránh trùng với hộp thư in-app), và badge đầu ứng dụng vẫn phản ánh số chưa đọc.
3. **Given** rider bấm vào thông báo trên thanh trạng thái, **When** app được mở, **Then** app điều hướng tới màn hình tương ứng với loại thông báo (nhắc nhở → danh sách nhắc nhở, yêu cầu hoàn tất → màn đánh giá, gói dịch vụ → thông tin gói) và thông báo đó được đánh dấu đã đọc.
4. **Given** rider đã từ chối quyền thông báo, **When** rider vẫn dùng app, **Then** app hoạt động bình thường, không hiện lỗi, và không có đăng ký token nào được gửi lên backend.
5. **Given** app đã cài và không có mạng, **When** app khởi động lại, **Then** token đã đăng ký trước đó vẫn được dùng lại, không tạo bản ghi device trùng.

---

### User Story 2 - Backend gửi push qua Expo Push Service (Priority: P1)

Là hệ thống backend, tôi muốn gửi thông báo đẩy tới các thiết bị đã đăng ký token Expo thông qua Expo Push Service, với cơ chế thử lại, hạn mức và vô hiệu hoá token hỏng tương tự adapter FCM đã có.

**Why this priority**: US1 không thể hoạt động nếu backend không có provider Expo. Đây là nền tảng của cả nhóm push.

**Independent Test**: Với một provider Expo giả lập (fake), chạy delivery service cho một notification có credential provider `expo` và xác nhận đúng một lần gọi gửi với đúng token, tiêu đề, nội dung và dữ liệu điều hướng; kiểm tra phân loại lỗi thiết bị hỏng, quá tải và tạm thời.

**Acceptance Scenarios**:

1. **Given** một notification có một credential `expo` đang hoạt động, **When** delivery được xử lý, **Then** provider Expo được gọi đúng một lần với token đã giải mã, tiêu đề, nội dung và dữ liệu điều hướng đã được làm sạch.
2. **Given** Expo Push Service trả về `DeviceNotRegistered` cho một token, **When** kết quả được ghi nhận, **Then** credential đó bị vô hiệu hoá và không bao giờ thử lại, trong khi các thiết bị khác vẫn nhận thông báo.
3. **Given** Expo Push Service trả về lỗi tạm thời hoặc quá tải, **When** delivery được xử lý, **Then** thông báo được đánh dấu là có thể thử lại với lịch trì hoãn theo chính sách backoff hiện có, không bị coi là đã gửi.
4. **Given** hệ thống chưa được cấu hình khóa Expo Push, **When** worker cố gửi, **Then** trả về lỗi cấu hình có kiểm soát và thông báo không bị đánh dấu là đã gửi.
5. **Given** một notification không có thiết bị đích nào, **When** delivery được xử lý, **Then** kết thúc với trạng thái "không có thiết bị nhận" mà không gọi provider.

---

### User Story 3 - Rider hỏi AI và nhận chẩn đoán thật (Priority: P2)

Là một rider, tôi muốn hỏi chatbot về sự cố xe máy và nhận về một chẩn đoán có cấu trúc: nguyên nhân nghi ngờ, mức độ rủi ro, ước tính chi phí và hành động đề xuất — thay vì câu trả lời rule-based cố định hiện tại.

**Why this priority**: Đây là phần "AI API" của feature. Nó nâng chất lượng sản phẩm rõ rệt nhưng không chặn US1/US2 (push), nên đứng sau.

**Independent Test**: Gửi một câu hỏi về sự cố xe từ màn Chat AI và xác nhận app gọi endpoint chatbot của backend, hiển thị chẩn đoán có cấu trúc (nguyên nhân, rủi ro, giá, hành động), và lịch sử trò chuyện được giữ lại sau khi đóng và mở lại app.

**Acceptance Scenarios**:

1. **Given** rider đã đăng nhập và backend chatbot đã sẵn sàng, **When** rider gửi một câu hỏi về sự cố xe, **Then** app gọi endpoint chatbot của backend và hiển thị chẩn đoán có cấu trúc thay vì câu trả lời rule-based cố định.
2. **Given** backend trả về chẩn đoán có nguyên nhân nghi ngờ, **When** kết quả được hiển thị, **Then** người dùng thấy nguyên nhân, mức độ rủi ro, ước tính chi phí và hành động đề xuất, kèm thông báo rằng kết quả chỉ mang tính tham khảo.
3. **Given** backend không phản hồi, hết thời gian chờ, hoặc trả lỗi, **When** người dùng gửi câu hỏi, **Then** app hiển thị thông báo lỗi tiếng Việt và người dùng vẫn có thể gửi câu hỏi tiếp theo; app không bị treo.
4. **Given** người dùng đã hỏi AI, **When** người dùng đóng và mở lại app, **Then** lịch sử trò chuyện trước đó vẫn còn và có thể tiếp tục hội thoại.
5. **Given** người dùng bấm nút xoá lịch sử, **When** thao tác hoàn tất, **Then** lịch sử trò chuyện được xoá khỏi màn hình và khỏi lưu trữ cục bộ.
6. **Given** người dùng chưa đăng nhập, **When** người dùng mở màn Chat AI, **Then** app vẫn dùng được chatbot ẩn danh theo cơ chế session của backend, không bị chặn.

---

### User Story 4 - Rider nói giọng và nhận chẩn đoán (Priority: P3)

Là một rider đang cầm xe trên đường, tôi muốn nói mô tả sự cố bằng giọng nói thay vì gõ, để không phải dừng xe không an toàn.

**Why this priority**: Giá trị rõ cho người dùng đang di chuyển, nhưng cần thu âm WAV + backend ASR đã có. Đứng sau các story khác.

**Independent Test**: Nhấn nút mic, nói một câu, và xác nhận app thu được âm thanh, gửi lên backend, nhận về văn bản được chuyển giọng nói kèm chẩn đoán, và hiển thị văn bản đó trong bong bóng chat.

**Acceptance Scenarios**:

1. **Given** rider đã cấp quyền ghi âm, **When** rider nhấn nút mic và nói mô tả sự cố, **Then** app gửi âm thanh lên backend và hiển thị chẩn đoán kèm văn bản được chuyển giọng nói.
2. **Given** rider đã từ chối quyền ghi âm, **When** rider mở màn Chat AI, **Then** nút mic hiển thị trạng thái không khả dụng kèm hướng dẫn, không ghi âm ngầm.
3. **Given** backend không nhận ra được âm thanh, **When** quá trình chuyển giọng nói hoàn tất, **Then** app báo lỗi tiếng Việt rõ ràng và gợi ý nhập bằng bàn phím.
4. **Given** rider đang ghi âm, **When** rider dừng ghi, **Then** app gửi đúng một yêu cầu chuyển giọng nói, không gửi trùng.

---

### Edge Cases

- **Push token Expo hết hạn**: Expo trả `DeviceNotRegistered` → credential bị vô hiệu hoá; token cũ không được thử lại; token mới từ cùng thiết bị sẽ thay thế.
- **Rider đăng xuất rồi đăng nhập lại**: token Expo có thể đổi → backend phải vô hiệu hoá credential cũ và giữ credential mới, không tạo hai bản ghi hoạt động cho cùng thiết bị.
- **Thông báo tới rider khi họ đang mở app**: tránh hiển thị trùng thông báo hệ thống; badge và hộp thư in-app vẫn là nguồn sự thật về trạng thái đã đọc.
- **Nhóm thông báo bị ẩn**: rider không được nhận push thuộc nhóm đang bị ẩn khỏi hộp thư (yêu cầu cứu hộ / báo giá / thanh toán / phân công) vì màn đích không tồn tại trong điều hướng.
- **Quota Gemini hết**: backend trả chẩn đoán dựa trên quy tắc cục bộ; mobile vẫn hiển thị bình thường, chỉ ghi nhận là kết quả dựa trên quy tắc.
- **Giới hạn tần suất chatbot**: backend trả lỗi hết hạn mức → mobile hiển thị thông báo tiếng Việt và cho phép thử lại sau, không tự gửi lặp.
- **Backend chat không khả dụng khi demo**: app phải vẫn dùng được qua cơ chế dự phòng cục bộ, không để màn trắng.
- **Thiết bị không có push token** (chưa cấp quyền, hoặc thiết bị không hỗ trợ): backend phải kết thúc delivery mà không coi là thành công, và không ghi nhận sai trạng thái.
- **Cùng một thông báo được xử lý lại (retry)**: không được gửi trùng tới thiết bị đã nhận thành công.
- **Phiên chat bị mất quyền sở hữu**: không đọc được lịch sử của phiên người khác; backend trả lỗi không tìm thấy thay vì lộ dữ liệu.
- **Thu âm bị gián đoạn**: file âm thanh không hợp lệ → backend từ chối với mã lỗi kiểm soát, mobile không crash.

## Requirements *(mandatory)*

### Functional Requirements — Push Notification

- **FR-001**: Hệ thống backend MUST hỗ trợ thêm nhà cung cấp push `expo` bên cạnh `fcm`, `apns`, `webpush`, thông qua một migration có phiên bản mới, không sửa đè các migration đã áp dụng.
- **FR-002**: Backend MUST có một adapter Expo Push Service gọi HTTP tới API công khai của Expo, xác thực bằng khóa truy cập do triển khai quản lý, với thời gian chờ có giới hạn.
- **FR-003**: Adapter Expo MUST phân loại kết quả thành các nhóm đã dùng chung với provider hiện có: thành công, credential không hợp lệ, thất bại vĩnh viễn, bị giới hạn tần suất, hết thời gian chờ, và thất bại tạm thời.
- **FR-004**: Kết quả "credential không hợp lệ" từ Expo MUST vô hiệu hoá đúng credential bị từ chối và chỉ khi phiên bản credential đó vẫn là hiện hành; các credential khác MUST không bị ảnh hưởng.
- **FR-005**: Backend MUST phân loại token Expo không hợp lệ thành trạng thái vô hiệu hoá có lý do riêng, tách biệt với việc người dùng chủ động thu hồi.
- **FR-006**: Backend MUST giữ nguyên cơ chế thử lại, backoff và dead-letter hiện có cho mọi kết quả tạm thời hoặc bị giới hạn tần suất.
- **FR-007**: Backend MUST không gọi nhà cung cấp khi notification không có thiết bị đích hoạt động, và MUST kết thúc delivery với mã lỗi riêng thay vì trạng thái thành công.
- **FR-008**: Khi chưa cấu hình khóa Expo Push, adapter MUST trả về lỗi cấu hình có kiểm soát và tuyệt đối không được báo đã gửi.
- **FR-009**: Mọi log, audit, outbox, phản hồi lỗi và biên bản kiểm toán MUST không chứa token push thô, vật liệu mã hóa, khóa hay toàn bộ dấu vân tay.
- **FR-010**: Backend MUST cho phép tạo một notification thử nghiệm tới một người dùng cụ thể thông qua một endpoint quản trị có kiểm soát, để có thể chứng minh đường gửi thật mà không cần sinh sự kiện nghiệp vụ thật.
- **FR-011**: Endpoint thử nghiệm MUST yêu cầu quyền quản trị, khóa idempotency và lý do; MUST chỉ gửi tới người dùng đang hoạt động và MUST không vượt giới hạn số lượng gửi cho mỗi lần gọi.
- **FR-012**: Ứng dụng di động MUST cài đặt thư viện thông báo của Expo và thư viện nhận diện thiết bị, đúng phiên bản tương thích với bộ Expo hiện tại.
- **FR-013**: Ứng dụng di động MUST xin quyền thông báo hệ thống đúng một lần sau khi đăng nhập thành công, và MUST không hỏi lại người dùng đã từ chối.
- **FR-014**: Ứng dụng di động MUST đăng ký token push với backend bằng cách cập nhật credential của thiết bị đã đăng ký, dùng nhãn nhà cung cấp `expo`.
- **FR-015**: Ứng dụng di động MUST tái sử dụng token đã lưu khi khởi động lại, và MUST không tạo bản ghi thiết bị trùng lặp.
- **FR-016**: Ứng dụng di động MUST cấu hình một trình xử lý thông báo để khi app đang mở thì không hiển thị thông báo hệ thống chồng lên giao diện.
- **FR-017**: Ứng dụng di động MUST hiển thị thông báo trên thanh trạng thái khi app đang nền hoặc đã đóng, thông qua cấu hình kênh mặc định và biểu tượng mặc định hợp lệ.
- **FR-018**: Ứng dụng di động MUST xử lý thao tác bấm thông báo: điều hướng tới màn hình đích theo loại thông báo, và đánh dấu thông báo đó là đã đọc.
- **FR-019**: Ứng dụng di động MUST bảo toàn hành vi hiện tại khi người dùng từ chối quyền thông báo: không lỗi, không chặn luồng nào, không đăng ký token.
- **FR-020**: Hệ thống backend MUST có một bộ quy tắc cho biết loại thông báo nào được phép gửi tới người dùng, và loại thông báo bị ẩn khỏi hộp thư MUST NOT được gửi.
- **FR-020a**: Quy tắc eligibility MUST phân biệt theo vai trò người nhận (rider / mechanic / admin): rider chỉ nhận `reminder`, `review`, `system`; mechanic nhận các nhóm nghiệp vụ nhưng không nhận `review`; admin nhận tất cả.
- **FR-020b**: Quy tắc eligibility phải khớp chính xác với danh sách category ẩn của hộp thư trong ứng dụng di động (`HIDDEN_RIDER_CATEGORIES`), để hộp thư và thanh trạng thái luôn nhất quán.
- **FR-020c**: Thông báo "yêu cầu đã hoàn tất" (mang type `assignment.completed` / `rescue.completed` / `maintenance.completed`) vẫn thuộc nhóm nghiệp vụ ẩn, nên **không** được gửi push tới rider. Việc nhắc đánh giá thợ vẫn được giao qua hộp thư và các luồng hiện có, không qua push.
- **FR-021**: Việc gửi thông báo tới thiết bị thật MUST được kiểm chứng bằng kiểm thử thủ công trên thiết bị thật, bổ sung bên cạnh kiểm thử tự động với nhà cung cấp giả lập.

### Functional Requirements — AI API

- **FR-022**: Ứng dụng di động MUST gọi endpoint chatbot của backend cho mọi câu hỏi của người dùng, thay vì sinh câu trả lời bằng quy tắc cục bộ.
- **FR-023**: Ứng dụng di động MUST hiển thị chẩn đoán có cấu trúc từ backend: tóm tắt, mức độ rủi ro, các nguyên nhân nghi ngờ kèm khoảng giá, tổng ước tính chi phí, và hành động đề xuất.
- **FR-024**: Ứng dụng di động MUST hiển thị kèm chú thích rằng kết quả chỉ mang tính tham khảo và không phải báo giá cuối cùng.
- **FR-025**: Khi backend không khả dụng, hết thời gian chờ, hoặc trả lỗi, ứng dụng di động MUST hiển thị thông báo lỗi tiếng Việt và MUST cho phép gửi câu hỏi tiếp theo.
- **FR-026**: Ứng dụng di động MUST duy trì một phiên trò chuyện bền vững giữa các lần mở app, tái sử dụng cùng một phiên và lưu mã phiên cùng mã sở hữu trong bộ nhớ cục bộ.
- **FR-027**: Khi người dùng đăng nhập, ứng dụng di động MUST yêu cầu backend gắn phiên chat ẩn danh vào tài khoản, để lịch sử trò chuyện theo tài khoản và không bị mất khi đổi thiết bị.
- **FR-028**: Ứng dụng di động MUST lưu lịch sử trò chuyện cục bộ như một bản sao, và MUST xoá được lịch sử cục bộ khi người dùng yêu cầu; hành động xoá MUST bắt đầu một phiên trò chuyện mới.
- **FR-029**: Ứng dụng di động MUST gửi mã sở hữu phiên theo mỗi yêu cầu chatbot, vì backend từ chối phiên không có bằng chứng sở hữu.
- **FR-030**: Mô tả sự cố của người dùng MUST được giới hạn ở 500 ký tự, khớp với giới hạn backend.
- **FR-031**: Ứng dụng di động MUST cho phép trò chuyện ẩn danh khi chưa đăng nhập, mà không cần tài khoản.
- **FR-032**: Ứng dụng di động MUST thu âm và gửi âm thanh lên endpoint chuyển giọng nói của backend, và MUST hiển thị văn bản được chuyển giọng nói cùng chẩn đoán.
- **FR-033**: Âm thanh thu được MUST ở định dạng mà backend chấp nhận, và MUST không được gửi tới bất kỳ nhà cung cấp AI từ xa nào.
- **FR-034**: Ứng dụng di động MUST xử lý việc người dùng từ chối quyền ghi âm bằng cách vô hiệu hoá chức năng ghi âm kèm hướng dẫn rõ ràng.
- **FR-035**: Ứng dụng di động MUST gửi đúng một yêu cầu chuyển giọng nói cho mỗi lần dừng ghi âm.
- **FR-036**: Ứng dụng di động MUST cấu hình quyền ghi âm ở cấp ứng dụng sao cho có thể thu âm, và phải đồng bộ lại cấu hình native sau khi thay đổi.
- **FR-037**: Việc kiểm thử tự động MUST không bao giờ gọi dịch vụ push thật hay nhà cung cấp AI thật.

### CareOnRoad AI Chatbot Requirements *(mandatory for chatbot MVP)*

- **AI-001**: AI output MUST be advisory only and MUST NOT be presented as a final mechanic quote, booking, payment, mechanic assignment, or final repair diagnosis.
- **AI-002**: Backend MUST own dangerous-symptom detection, retrieval, configured provider-chain calls, JSON Schema validation, post-validation, fallback, rate limiting, local ASR boundaries, and privacy-safe logging.
- **AI-003**: AI provider keys, Supabase service-role keys, database credentials, payment credentials, and worker secrets MUST remain backend-only and MUST NOT appear in frontend code, browser/mobile requests, client config, fixtures, or logs.
- **AI-004**: Chatbot input and rider-facing output MUST work in Vietnamese, including rule-based fallback responses.
- **AI-005**: Dangerous symptoms MUST override model output for brake failure, fuel leak, smoke, burning smell, unstable steering, and engine shutdown while riding.
- **AI-006**: Every remote diagnosis-provider response MUST be parsed and validated against JSON Schema before display or persistence.
- **AI-007**: System MUST continue through the configured provider chain and use local rule-based fallback when providers fail, time out, exceed quota, or return invalid JSON.
- **AI-008**: AI output MUST NOT confirm bookings, assign mechanics, approve quotes, initiate payment, or represent a final diagnosis or final price.
- **AI-009**: Raw audio MUST remain local to ASR and MUST NOT be sent to remote AI providers.

### CareOnRoad Backend Workflow Requirements *(mandatory when backend service workflows are in scope)*

- **BE-001**: Backend workflows MUST enforce authenticated actor identity, RBAC, ownership, and object-level authorization.
- **BE-002**: Contested workflow invariants MUST be enforced with database transactions and constraints.
- **BE-003**: Payment scope MUST be limited to provider adapters, payment orders, signed webhook handling, idempotency, and audit unless a later constitution amendment authorizes production checkout, settlement, or refunds.
- **BE-004**: Dispatch and mechanic assignment MAY be implemented as backend workflows, but live dispatch and mechanic tracking UI remain out of scope.
- **BE-005**: Reminder scope MUST remain time-based; odometer/km logic remains out of scope.
- **BE-006**: Persistence MUST use versioned migrations and repository boundaries, with outbox and sanitized audit behavior where applicable.
- **BE-007**: Existing chatbot and voice behavior MUST NOT be rewritten. Persistence adapters MAY be added for chatbot sessions, messages, and diagnosis results without weakening safety or fallback behavior.
- **BE-008**: Frontend UI work, rider/mechanic/admin frontend workflows, inventory commerce, production payment UI/settlement/refunds, and AI-only automatic booking, assignment, quote approval, or payment MUST remain out of scope.

### Key Entities *(include if feature involves data)*

- **Push Delivery Credential**: Một credential của nhà cung cấp push thuộc về một thiết bị và một người dùng; lưu mật mã đã mã hoá cùng dấu vân tay một chiều; có thể bị vô hiệu hoá với lý do ghi lại.
- **Expo Push Message**: Một yêu cầu gửi tới Expo Push Service gồm token thiết bị, tiêu đề, nội dung và dữ liệu điều hướng đã làm sạch.
- **Push Delivery Receipt**: Kết quả gửi tới một phiên bản credential cụ thể của một thông báo; trạng thái kết thúc chặn gửi lại.
- **Push Eligibility Rule**: Quy tắc quyết định loại thông báo nào được gửi tới người dùng, theo nhóm đã hiển thị trong hộp thư.
- **Chat Session**: Phiên trò chuyện với chatbot, có mã phiên và bằng chứng sở hữu (băm mật), có thể gắn với một người dùng sau khi đăng nhập.
- **Diagnosis Result**: Chẩn đoán có cấu trúc gồm tóm tắt, mức rủi ro, tối đa hai nguyên nhân nghi ngờ kèm khoảng giá, tổng ước tính, hành động đề xuất và câu hỏi tiếp theo.

## Success Criteria *(mandatory)*

### Measurable Outcomes

- **SC-001**: Một thông báo nhóm người dùng nhìn thấy tới đúng một thiết bị đã đăng ký token hợp lệ, và thiết bị đó hiển thị thông báo trên thanh trạng thái với đúng tiêu đề và nội dung backend đã lưu.
- **SC-002**: Bấm vào thông báo dẫn tới đúng màn hình đích trong vòng 2 giây kể từ khi app mở, và thông báo đó hiển thị là đã đọc trong hộp thư.
- **SC-003**: Một thông báo có tối đa năm thiết bị đích không tạo ra hơn một lần gửi thành công cho mỗi thiết bị, kể cả khi worker xử lý lại.
- **SC-004**: Trong kết quả hỗn hợp ba thiết bị, các thiết bị thành công và thiết bị bị từ chối đều đạt trạng thái kết thúc, và chỉ lỗi tạm thời được thử lại.
- **SC-005**: Khi chưa cấu hình khóa nhà cung cấp push, không có thông báo nào bị đánh dấu đã gửi trong toàn bộ bộ kiểm thử.
- **SC-006**: Không một bản ghi kiểm toán, log, phản hồi lỗi hay đầu ra kiểm thử nào chứa token push thô hay vật liệu mã hoá.
- **SC-007**: Người dùng không nhận thông báo đẩy thuộc nhóm đang ẩn khỏi hộp thư của họ.
- **SC-007a**: Người dùng có vai trò mechanic vẫn nhận được thông báo đẩy của nhóm nghiệp vụ (`service_request`, `assignment`, `quote`, `payment`) — việc lọc không được làm mất chức năng của mechanic.
- **SC-008**: Một câu hỏi của người dùng trong màn Chat AI tạo ra đúng một lệnh gọi endpoint chatbot của backend và hiển thị chẩn đoán có cấu trúc với ít nhất một nguyên nhân nghi ngờ và một khoảng giá.
- **SC-009**: Lịch sử trò chuyện vẫn còn sau khi đóng và mở lại app, và việc xoá lịch sử xoá sạch cả bản sao cục bộ lẫn màn hình.
- **SC-010**: Khi backend chatbot không khả dụng, người dùng vẫn gửi được câu hỏi tiếp theo và không gặp màn trắng hay màn hình lỗi chết.
- **SC-011**: Một câu nói tiếng Việt được chuyển giọng nói thành công và hiển thị văn bản đó trong bong bóng chat kèm chẩn đoán.
- **SC-012**: Tự động kiểm thử, kiểm tra kiểu và lint của cả hai ứng dụng đều đạt, và kiểm tra đồng bộ native Android đều đạt sau khi thay đổi cấu hình native.
- **SC-013**: Không có gọi dịch vụ push thật hay nhà cung cấp AI thật nào diễn ra trong quá trình kiểm thử tự động.

## Assumptions

- Người dùng mục tiêu là rider và mechanic đã đăng nhập trên ứng dụng di động Expo; mechanic dùng cùng luồng đăng ký thiết bị.
- Expo Push Service được coi là nhà cung cấp push chính cho nền tảng Expo; adapter FCM hiện có được giữ nguyên cho các bản dựng native trong tương lai.
- Backend đang chạy trên hạ tầng tự quản lý; không có bộ lập lịch tự động, nên worker outbox phải được gọi định kỳ bằng quy trình thủ công đã có sẵn (`pnpm.cmd run workers:payments`).
- Backend chatbot đang dùng khoá Gemini có thể trống, nên chẩn đoán dựa trên quy tắc cục bộ là kết quả hợp lệ và được chấp nhận; việc cấu hình khoá là thao tác vận hành, không phụ thuộc phần mềm.
- Hộp thư trong ứng dụng đã có sẵn bộ phân loại và ánh xạ điều hướng cho thông báo; tính năng này chỉ tái sử dụng chúng, không thiết kế lại.
- Ứng dụng dùng cấu hình Expo động (`app.config.ts`), không có tệp `app.json`; mọi thay đổi cấu hình native phải đi qua bước đồng bộ prebuild Android bắt buộc.
- Quyền ghi âm được cấp ở cấp ứng dụng; người dùng vẫn phải xác nhận ở hệ điều hành.
- Phí dịch vụ Expo Push không nằm trong phạm vi; giới hạn tần suất của nhà cung cấp được xử lý bằng cơ chế phân loại sẵn có.

## Out of Scope

- Cài đặt Firebase Cloud Messaging native, tệp cấu hình `google-services.json`, và khung React Native Firebase.
- Bản ghiều âm, xử lý hậu kỳ, cơ chế nhắc nhở dựa trên odometer, và logic bảo dưỡng theo số km.
- Bộ lập lịch tự động (cron) cho worker outbox; đưa hạ tầng triển khai tự động vào phạm vi.
- Ứng dụng web và bảng điều khiển quản trị: nối chatbot web, hoặc thay đổi bảng điều khiển quản trị.
- Tính năng chat trong luồng cứu hộ đã ẩn; tính năng này chỉ nối màn Chat AI chính của rider.
- Gửi thông báo qua SMS, email, hoặc bất kỳ kênh nào ngoài push.
- Bất kỳ thay đổi nào tới quy trình thanh toán, hoàn tiền, quyết toán, giải ngân hoặc hóa đơn.
