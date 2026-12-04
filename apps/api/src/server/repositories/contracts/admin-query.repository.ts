import type { AdminInternalNote } from "./admin-internal-note.repository";
import type { ListFilter } from "@/lib/list-pagination";
import type { StuckCategory } from "@/features/admin/admin-operational-policy";
export type OperationalWindow = { from: Date; to: Date; now: Date };
export type OperationalSummary = Record<string, Record<string, number>>;
export type StuckFinding = { id: string; targetId: string; requestId?: string; assignmentId?: string; category: StuckCategory; createdAt: Date; activeLease: boolean; failureCount?: number };
import type { AssignmentStatus } from "./assignment.repository";
import type {
  DispatchRoundStatus
} from "./dispatch.repository";
import type { ServiceType } from "@/features/motorcycles/motorcycle.schemas";
import type { QuoteStatus } from "./quote.repository";
import type {
  FulfillmentMode,
  RequestPriority,
  RequestStatus
} from "./service-request.repository";

export type AdminInternalNoteCursor = {
  createdAt: Date;
  id: string;
};

export type AdminInternalNoteQuery =
  | {
      serviceRequestId: string;
      assignmentId?: never;
      cursor?: AdminInternalNoteCursor;
      limit: number;
    }
  | {
      serviceRequestId?: never;
      assignmentId: string;
      cursor?: AdminInternalNoteCursor;
      limit: number;
    };

export type AdminRequestCursor = {
  timestamp: Date;
  id: string;
};

export type AdminServiceRequestQuery = {
  cursor?: AdminRequestCursor;
  limit: number;
  status?: RequestStatus;
  serviceType?: ServiceType;
  priority?: RequestPriority;
  riderId?: string;
  mechanicId?: string;
  requestCode?: string;
  from?: Date;
  to?: Date;
};

export type AdminServiceRequestSummary = {
  id: string;
  requestCode: string;
  riderId: string;
  motorcycleId: string;
  serviceType: ServiceType;
  fulfillmentMode?: FulfillmentMode;
  status: RequestStatus;
  priority: RequestPriority;
  mechanicId?: string;
  scheduledStartAt?: Date;
  createdAt: Date;
  updatedAt: Date;
};

export type AdminRequestDispatchSummary = {
  roundId: string;
  roundNumber: number;
  status: DispatchRoundStatus;
  startedAt: Date;
  expiresAt: Date;
  completedAt?: Date;
  openCandidateCount: number;
};

export type AdminRequestAssignmentSummary = {
  id: string;
  requestId: string;
  mechanicId: string;
  status: AssignmentStatus;
  acceptedAt: Date;
  startedAt?: Date;
  completedAt?: Date;
  canceledAt?: Date;
  createdAt: Date;
  updatedAt: Date;
};

export type AdminRequestQuoteSummary = {
  id: string;
  requestId: string;
  assignmentId: string;
  version: number;
  status: QuoteStatus;
  currency: "VND";
  subtotalAmount: number;
  discountAmount: number;
  totalAmount: number;
  expiresAt?: Date;
  createdAt: Date;
  respondedAt?: Date;
};

export type AdminServiceRequestDetail = AdminServiceRequestSummary & {
  dispatch?: AdminRequestDispatchSummary;
  assignment?: AdminRequestAssignmentSummary;
  latestQuote?: AdminRequestQuoteSummary;
  reminder?: {
    reminderId: string;
    occurrenceId?: string;
  };
};

export type AdminRequestTimelineCursor = {
  createdAt: Date;
  id: string;
};

export type AdminRequestTimelineItem =
  | {
      id: string;
      kind: "status";
      fromStatus?: RequestStatus;
      toStatus: RequestStatus;
      actorId?: string;
      reason?: string;
      createdAt: Date;
    }
  | {
      id: string;
      kind: "internal_note";
      adminId: string;
      noteText: string;
      createdAt: Date;
    };

export type AdminRequestMediaSummary = {
  id: string;
  requestId: string;
  mediaType: string;
  contentType: string;
  sizeBytes?: number;
  createdBy: string;
  createdAt: Date;
};

/**
 * Loại giao dịch trong danh sách hợp nhất của Admin.
 *
 * `repair_payment` = `payment_orders`, `plan_subscription` =
 * `plan_subscriptions`. Hai bảng dùng chung sequence order code nên admin
 * cần xem tiền vào từ cả hai nguồn trong một bảng (Q-07).
 */
export type AdminPaymentTransactionKind = "repair_payment" | "plan_subscription";

export type AdminPaymentTransactionCursor = {
  timestamp: Date;
  id: string;
};

export type AdminPaymentTransactionQuery = {
  cursor?: AdminPaymentTransactionCursor;
  limit: number;
  status?: string;
  kind?: AdminPaymentTransactionKind;
  planCode?: string;
  from?: Date;
  to?: Date;
  orderCode?: number;
  search?: string;
};

/**
 * Một dòng giao dịch đã chuẩn hoá từ cả hai bảng.
 *
 * `rawWebhookPayload` chỉ được đọc ở endpoint chi tiết — cấp danh sách
 * phải redact nó (FR-045).
 */
export type AdminPaymentTransactionRow = {
  id: string;
  kind: AdminPaymentTransactionKind;
  status: string;
  providerOrderCode?: number;
  providerReference?: string;
  amount: number;
  currency: "VND";
  transferDescription?: string;
  counterAccountName?: string;
  counterAccountNumber?: string;
  counterAccountBankId?: string;
  counterAccountBankName?: string;
  receiverAccountNumber?: string;
  /** Tên chủ tài khoản NHẬN — nguồn chuẩn là env `PAYOS_RECEIVER_ACCOUNT_NAME`. */
  receiverAccountName?: string;
  /** Tên ngân hàng NHẬN — nguồn chuẩn là env `PAYOS_RECEIVER_BANK_NAME`. */
  receiverBankName?: string;
  paidAt?: Date;
  transactionDatetime?: Date;
  rawWebhookPayload?: unknown;
  /**
   * Tên tài khoản CareOnRoad của người mua.
   *
   * Đơn cũ tạo trước khi có cột `payer_display_name` có giá trị NULL; khi đó
   * repository JOIN `app_users` và dùng `display_name` hiện tại làm fallback.
   */
  payerDisplayName?: string;
  payerEmail?: string;
  /**
   * SĐT đã mask của người mua.
   *
   * Đơn cũ: fallback từ `app_users.phone_masked`.
   */
  payerPhoneMasked?: string;
  requestCode?: string;
  requestId?: string;
  assignmentId?: string;
  quoteId?: string;
  riderId?: string;
  userId?: string;
  planCode?: string;
  subscriptionSource?: string;
  checkoutUrl?: string;
  qrCode?: string;
  failureCode?: string;
  reviewReason?: string;
  succeededAt?: Date;
  canceledAt?: Date;
  expiresAt?: Date;
  createdAt: Date;
};

/**
 * Một đơn cần backfill metadata từ payOS.
 *
 * Chỉ những đơn ĐÃ có `provider_order_code` và THIẾU thông tin người
 * chuyển mới được quét (FR-040, FR-042).
 */
export type AdminPaymentSyncCandidate = {
  id: string;
  kind: AdminPaymentTransactionKind;
  providerOrderCode: number;
  hasSenderMetadata: boolean;
};

export type AdminQueryPage<T, C> = {
  items: T[];
  nextCursor?: C;
};

export interface AdminQueryRepository {
  operationalSummary(input: OperationalWindow): Promise<OperationalSummary>;
  stuckWorkflows(input: OperationalWindow & ListFilter & { category?: StuckCategory }): Promise<StuckFinding[]>;
  listInternalNotes(input: AdminInternalNoteQuery): Promise<AdminInternalNote[]>;
  listServiceRequests(
    input: AdminServiceRequestQuery
  ): Promise<AdminQueryPage<AdminServiceRequestSummary, AdminRequestCursor>>;
  getServiceRequestDetail(
    requestId: string
  ): Promise<AdminServiceRequestDetail | undefined>;
  listRequestTimeline(input: {
    requestId: string;
    cursor?: AdminRequestTimelineCursor;
    limit: number;
  }): Promise<
    AdminQueryPage<AdminRequestTimelineItem, AdminRequestTimelineCursor>
  >;
  listRequestMedia(input: {
    requestId: string;
    cursor?: AdminRequestCursor;
    limit: number;
  }): Promise<AdminQueryPage<AdminRequestMediaSummary, AdminRequestCursor>>;
  getRequestAssignment(
    requestId: string
  ): Promise<AdminRequestAssignmentSummary | undefined>;
  listRequestQuotes(input: {
    requestId: string;
    cursor?: AdminRequestCursor;
    limit: number;
  }): Promise<AdminQueryPage<AdminRequestQuoteSummary, AdminRequestCursor>>;
  /**
   * Danh sách giao dịch hợp nhất (sửa chữa + gói) cho trang Quản lý Giao dịch.
   */
  listPaymentTransactions(
    input: AdminPaymentTransactionQuery
  ): Promise<AdminQueryPage<AdminPaymentTransactionRow, AdminPaymentTransactionCursor>>;
  /**
   * Một giao dịch cụ thể, tìm trên cả hai bảng.
   */
  getPaymentTransaction(
    id: string
  ): Promise<AdminPaymentTransactionRow | undefined>;
  /**
   * Các đơn có `provider_order_code` nhưng còn thiếu thông tin người chuyển —
   * ứng viên cho `sync-payos` (FR-040, FR-042).
   */
  listPaymentSyncCandidates(input: {
    limit: number;
  }): Promise<AdminPaymentSyncCandidate[]>;
}
