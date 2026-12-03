# Requirements Checklist: Web Admin Alignment & UI/UX Overhaul

**Feature**: `specs/025-web-admin-alignment-and-ux`
**Created**: 2026-12-04

## 1. Nguồn sự thật mobile

- [x] **SPEC-01** Đã đọc `apps/mobile/app/rider/(tabs)/_layout.tsx` — xác nhận 6 tab active, 3 tab `href: null`
- [x] **SPEC-02** Đã đọc `apps/mobile/app/mechanic/(tabs)/_layout.tsx` — xác nhận mechanic app **đầy đủ 6 tab**
- [x] **SPEC-03** Đã xác nhận tab Nhắc nhở **hoạt động** (preset + snooze + đánh dấu "Đã làm")
- [x] **SPEC-04** Đã xác nhận Chat AI + Bản đồ Goong **hoạt động**
- [x] **SPEC-05** Đã xác nhận rider **không tạo được** yêu cầu cứu hộ (tab ẩn) nhưng rescue screen vẫn có nút "Yêu cầu hỗ trợ" chạy thật
- [x] **SPEC-06** Đã xác nhận notification rider ẩn 4 category (`service_request`, `assignment`, `quote`, `payment`)

## 2. Kiểm chứng API

- [x] **API-01** HTTP probe `GET /api/v1/admin/traffic/app-store` → **405** (BUG-1)
- [x] **API-02** HTTP probe `GET /api/v1/admin/dashboard/service-requests` → **404** (BUG-2)
- [x] **API-03** HTTP probe `GET /api/v1/admin/dashboard/requests` → **401** (tồn tại, cần auth)
- [x] **API-04** Đã xác nhận `GET /api/v1/admin/traffic` **đã trả** `rating: { value, rating_count, installs_band, has_rating }` → có workaround không cần sửa `apps/api`
- [x] **API-05** Đã xác nhận handler `readAppStoreStats` tồn tại trong backend nhưng **không** được nối vào `GET`
- [x] **API-06** Đã quét **88** cặp (method, path) của web API layer → chỉ 1 sai lệch method (BUG-1); BUG-2 phát hiện qua segment-value check
  - ✅ **Đợt 1**: script `audit-admin-web-paths.cjs` nở union type nên kiểm tra được **91** cặp (nhiều hơn 3 vì resolve được segment động). Bắt đúng cả 2 bug. Sau khi sửa: **0 problem**.
- [x] **API-07** Đã xác nhận enum `service_type` hợp lệ gồm 5 giá trị, **không** có `standard`

## 3. Đo lường UI/UX

- [x] **UX-01** Đếm hex literal: **541** trong **53** file `apps/web/src`
- [x] **UX-02** Xác định sidebar `w-[256px] shrink-0` không breakpoint
- [x] **UX-03** Xác định `main` padding `px-8` không responsive
- [x] **UX-04** Xác định `audit-admin-web-coverage.cjs` **không** kiểm tra path/method
- [x] **UX-05** Xác định 2 màn (`/admin/quotes`, `/admin/assignments`) bắt nhập UUID thủ công

## 4. Ràng buộc phạm vi

- [x] **SCOPE-01** Không sửa `apps/mobile/**`
- [x] **SCOPE-02** Không sửa `apps/api/**` (kể cả 2 bug đã xác minh)
- [x] **SCOPE-03** Không thêm dependency mới
- [x] **SCOPE-04** Không triển khai dark mode
- [x] **SCOPE-05** Dùng 100% design token hiện có trong `globals.css`
- [x] **SCOPE-06** Không đổi `packages/api-contract` nếu không bắt buộc

## 5. Câu hỏi — ĐÃ CHỐT 2026-12-04

- [x] **Q-01** Menu "Yêu cầu cứu hộ": **Ẩn hẳn** khỏi sidebar; route giữ nguyên, render trạng thái "tính năng đã ẩn trên mobile" + link quay lại
- [x] **Q-02** Panel "Yêu cầu cứu hộ" trên Tổng quan: **ẨN**
- [x] **Q-03** Tab "Nhắc hẹn": **GIỮ** (mobile vẫn dùng nhắc bảo dưỡng)
- [x] **Q-04** Nhãn chứa chữ "cứu hộ": **ĐỔI** thành "Yêu cầu dịch vụ", giữ `href`
- [x] **Q-05** Xác nhận hành động nguy hiểm: **CÓ** — 2 bước, triển khai tập trung trong `CommandForm`

## 6. Definition of Done

### Đợt 1 (T1–T4) — hoàn tất 2026-12-04

- [x] `node scripts/audit-admin-web-coverage.cjs` → 0 problem
- [x] `node scripts/audit-admin-web-paths.cjs` (mới) → 0 problem (91 cặp đã kiểm tra, 176 route backend)
- [x] `node scripts/audit-admin-tokens.cjs` (mới) → 0 hex cứng trong admin — **đã đạt ở Đợt 3 (T7)**
- [x] `pnpm.cmd --filter @careonroad/web run typecheck` → pass
- [x] `pnpm.cmd run lint:web` → pass
- [x] `pnpm.cmd run build:web` → pass
- [x] BUG-2 đã sửa (`dashboard/service-requests` → `dashboard/requests`)
- [x] BUG-1 đã sửa (đọc rating từ `GET /api/v1/admin/traffic`)
- [x] Không sửa `apps/mobile/**`, không sửa `apps/api/**`

### Đợt 2 (T5–T6) — hoàn tất 2026-12-04

- [x] T5 — ẩn menu rescue (cờ `hidden` + `ADMIN_VISIBLE_NAV_ITEMS`), route vẫn render notice không 404
- [x] T5 — nhãn "Yêu cầu cứu hộ" → "Yêu cầu dịch vụ" (giữ nguyên `href`); giữ nguyên "Điều phối" / "Báo giá"
- [x] T5 — BUG-3: bỏ `standard` ở **cả 3** vị trí, lấy danh sách từ `@careonroad/api-contract/enums`
- [x] T6 — ô tìm `COR-…` hoạt động trên `/admin/quotes` và `/admin/assignments`
- [x] Unit test: `apps/web` có vitest — **20 test pass** (4 file)
- [x] `pnpm.cmd --filter @careonroad/web run typecheck` → pass
- [x] `pnpm.cmd run lint:web` → pass
- [x] `pnpm.cmd run audit:admin-web-paths` → 0 problem
- [x] `pnpm.cmd run build:web` → pass
- [x] Không sửa `apps/mobile/**`, không sửa `apps/api/**`, không sửa `packages/api-contract/**`

### Đợt 3 (T7) — hoàn tất 2026-12-04

- [x] T7 — thay **464** hex cứng bằng design token (17 màu riêng / 75 file) → **0**
- [x] T7 — responsive: sidebar → drawer `< 1024px` (`AdminDrawer`), cố định `≥ 1024px` (`AdminNav`)
- [x] T7 — `main` padding `px-4 sm:px-6 lg:px-8`; grid `grid-cols-1` ở mobile; filter form xếp dọc
- [x] T7 — mục tiêu chạm ≥ 44px (`min-h-11`) trên nút nav / nút hành động / phân trang
- [x] T7 — modal 2 bước cho **15** form `variant="danger"` (ban/đình chỉ thợ, huỷ yêu cầu, retry/abandon outbox, resolve payment, thu hồi thiết bị)
- [x] T7 — modal dùng chung `components/admin/confirm-modal.tsx`, không `window.confirm`; `Esc` đóng; focus mặc định nút "Huỷ"
- [x] T7 — idempotency key **không** đổi qua bước xác nhận (submit lại qua cùng `formAction`)
- [x] `node scripts/audit-admin-tokens.cjs` → **0 problem**
- [x] `node scripts/audit-admin-web-paths.cjs` → 0 problem
- [x] `node scripts/audit-admin-web-coverage.cjs` → 0 problem
- [x] `pnpm.cmd --filter @careonroad/web run typecheck` → pass
- [x] `pnpm.cmd run lint:web` → pass
- [x] `pnpm.cmd run build:web` → pass
- [x] Unit test: `apps/web` **38/38 pass** (7 file) — thêm `tokens`, `token-values`, `confirm-modal`
- [x] Kiểm tra tay 375 / 1280: không tràn ngang (`scrollWidth === 375`), drawer trượt `x=-256 → 0`, 30 token resolve đúng hex cũ
- [x] Không sửa `apps/mobile/**`, không sửa `apps/api/**`, không thêm dependency mới

> **Lưu ý kỹ thuật (T7).** Palette console khác palette public ở vài đơn vị
> (`#3d4d63` vs `#4b5563`, `#e5e9ef` vs `#e5e7eb`, `#b3131d` vs `#b62034`), nên
> console có bộ `--color-admin-*` ri + `--color-danger-text` ri. Token nền mờ
> dùng hậu tố `-tint` để không ghi đè token public. `token-values.test.ts` chốt
> bằng test rằng **mỗi** token resolve đúng hex cũ — test này đã bắt được
> 2 lỗi thật trong lúc làm (token trùng tên với palette public; `--color-danger`
> trỏ nhầm giá trị).
