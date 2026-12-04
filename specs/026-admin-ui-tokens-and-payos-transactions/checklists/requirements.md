# Specification Quality Checklist: Admin UI Token Recovery & PayOS Transaction Management

**Feature**: `specs/026-admin-ui-tokens-and-payos-transactions`
**Created**: 2026-12-04
**Status**: Ready for review

## 1. Nội dung & mức độ chi tiết

- [x] **X1.1** Mô tả feature nêu rõ 2 nhóm công việc (UI token + PayOS transactions) và mục tiêu tổng thể
- [x] **X1.2** Có sơ đồ ba nhóm: A (UI & tokens), B (DB & webhook), C (sync & UI giao dịch)
- [x] **X1.3** Có ràng buộc phạm vi bất biến (không đụng `apps/mobile`, không thêm dependency, không dark mode)
- [x] **X1.4** Mọi khái niệm kỹ thuật đều có giải thích đủ để người khác đọc và triển khai
- [x] **X1.5** Tài liệu tự đứng độc lập — không cần đọc tài liệu khác để hiểu
- [x] **X1.6** Không còn `[NEEDS CLARIFICATION]` hay placeholder nào

## 2. Yêu cầu chức năng (FR)

- [x] **X2.1** FR nhóm A đủ phủ: token mới, bridge, audit script, contrast, drift, focus, focus ring
- [x] **X2.2** FR nhóm B đủ phủ: migration 12 cột × 2 bảng + 2 bảng event, webhook extraction, chuẩn hoá, timezone, mask, sanitize
- [x] **X2.3** FR nhóm C đủ phủ: `sync-payos`, `GET /admin/payments`, `GET /admin/payments/{id}`, redaction, idempotency
- [x] **X2.4** FR nhóm D đủ phủ: bảng, thứ tự cột, drawer, filter trên URL, nút đồng bộ, giới hạn backfill
- [x] **X2.5** FR nhóm E đủ phủ: các gate (test/typecheck/lint/build/audit) và ràng buộc bảo mật
- [x] **X2.6** FR có thể kiểm chứng được — mỗi FR gắn với một kiểm tra cụ thể (script, test, hoặc kiểm thử tay)
- [x] **X2.7** FR không mâu thuẫn với nhau và không mâu thuẫn với ràng buộc phạm vi
- [x] **X2.8** FR không chỉ nói "làm UI đẹp" — có tiêu chí đo được

## 3. Cấu trúc đặc tả

- [x] **X3.1** Có User Scenarios với Priority, lý do, và Independent Test cho từng story
- [x] **X3.2** Có Edge Cases bao phủ: payOS trả rỗng, webhook trùng, đơn hủy, `admin_grant`, timezone, `transactions` dạng object map, payload nhạy cảm
- [x] **X3.3** Có ràng buộc rõ ràng (bất biến) kèm lý do
- [x] **X3.4** FR nhóm D có đủ cột dữ liệu theo yêu cầu người dùng (thời gian sao kê, orderCode, người chuyển, người nhận, gói + tiền, nội dung CK, trạng thái)
- [x] **X3.5** Có nêu rõ nhãn "Ngân hàng ẩn số TK" và "Chờ thanh toán" đúng như yêu cầu
- [x] **X3.6** Có nêu rõ dòng phụ "Tên + Email/SĐT tài khoản CareOnRoad" trong bảng
- [x] **X3.7** Có nêu rõ nút "Đồng bộ dữ liệu từ PayOS" và Modal/Drawer chi tiết
- [x] **X3.8** Key Entities mô tả đúng quan hệ và khóa
- [x] **X3.9** Success Criteria đo được bằng số (SC-001…SC-010)

## 4. Tính khả thi & rủi ro

- [x] **X4.1** Mọi phần đều dựa trên **bằng chứng hiện trạng** đã kiểm chứng (đọc file, chạy script), không phải giả định
- [x] **X4.2** Đã ghi nhận giới hạn thật của provider (payOS không trả `counterAccount*` ở endpoint đọc đơn → backfill không thể khôi phục dữ liệu người chuyển cho giao dịch cũ)
- [x] **X4.3** Đã ghi nhận giới hạn ngân hàng (chỉ MB/ACB/KiênlongBank trả `counterAccount*`)
- [x] **X4.4** Đã xử lý rủi ro PII (mask email/SĐT, không ghi số TK vào audit/outbox/log, không đọc `auth.users`)
- [x] **X4.5** Đã xử lý rủi ro tài chính (sync không đổi trạng thái, idempotency, batch limit, không ghi đè dữ liệu cũ)
- [x] **X4.6** Đã xử lý rủi ro lỗi (lỗi provider cô lập theo từng đơn, `settle()` không để lỗi giống danh sách rỗng)
- [x] **X4.7** Migration idempotent + không áp lên production
- [x] **X4.8** Đã nêu rõ phần không làm (Out of Scope)

## 5. Độ bao phủ & nhất quán

- [x] **X5.1** Traceability matrix: mỗi FR → nguồn/bằng chứng
- [x] **X5.2** Assumptions đã liệt kê (A-01…A-12) và được dùng xuyên suốt
- [x] **X5.3** Quyết định thiết kế đã chốt (Q-01…Q-12) kèm ảnh hưởng — bao gồm các điểm còn rủi ro (Q-06, Q-12)
- [x] **X5.4** Tasks tách đúng 3 ticket độc lập theo yêu cầu; Ticket 2 chặn Ticket 3
- [x] **X5.5** Mỗi task đều có điều kiện hoàn thành kiểm chứng được (lệnh gate)
- [x] **X5.6** Không có task nào yêu cầu sửa `apps/mobile/**`
- [x] **X5.7** Không có task nào yêu cầu commit/push/deploy
- [x] **X5.8** Trùng lặp giữa spec và tasks: không có yêu cầu chỉ có ở tasks mà thiếu ở spec

## 6. Đặc tả sẵn sàng cho implementation

- [x] **X6.1** Không còn placeholder / TODO chưa điền
- [x] **X6.2** Tên entity, route, cột, biến môi trường cụ thể (không mô tả chung chung)
- [x] **X6.3** Đã nêu file cụ thể cần sửa/tạo
- [x] **X6.4** Đã nêu rõ lệnh kiểm chứng cho từng nhóm task
- [x] **X6.5** Các quyết định cần user duyệt đã được nêu tường minh trong spec (Q-01…Q-12)

---

## Kết quả

| Hạng mục | Kết quả |
|---|---|
| Tổng mục | 36 |
| Đạt | 36 |
| Chưa đạt | 0 |

**Kết luận**: Đặc tả đủ điều kiện để chuyển sang triển khai sau khi người dùng duyệt 3 ticket.
