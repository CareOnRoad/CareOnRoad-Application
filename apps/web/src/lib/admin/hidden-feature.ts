/**
 * The notice shown on a tab that was hidden from the sidebar.
 *
 * The mobile app dropped the rider's rescue entry points, so the console hid
 * the "Yêu cầu cứu hộ" tab from the sidebar (Q-01). The ROUTE was kept,
 * because the backend still serves the request supervision API that mechanics
 * and admins use — so an admin who follows an old bookmark must get an
 * explanation, not a 404.
 *
 * The copy states the two facts an admin needs: the flow no longer starts
 * from the mobile app, and where to go instead.
 */
export const HIDDEN_FEATURE_NOTICE_TITLE = "Tính năng này đã ẩn trên ứng dụng di động";

/** The body of the notice. */
export const HIDDEN_FEATURE_NOTICE_BODY =
  "Ứng dụng di động đã bỏ các điểm vào tạo yêu cầu cứu hộ, nên tab này không còn xuất hiện trong thanh điều hành. " +
  "Mã yêu cầu (COR-…) vẫn tra cứu được tại Báo giá và Điều phối.";
