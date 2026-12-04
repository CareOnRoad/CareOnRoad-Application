import type { TransactionSql } from "postgres";
import type { OperationalSummary, OperationalWindow, StuckFinding } from "../contracts/admin-query.repository";
import { ASSIGNMENT_STALE_MINUTES, APPOINTMENT_GRACE_MINUTES, REMINDER_FAILURE_THRESHOLD, WORKER_STALE_MINUTES, COMMITMENT_STALE_MINUTES } from "@/features/admin/admin-operational-policy";

import type { AdminInternalNote } from "../contracts/admin-internal-note.repository";
import type {
  AdminQueryPage,
  AdminInternalNoteQuery,
  AdminPaymentSyncCandidate,
  AdminPaymentTransactionCursor,
  AdminPaymentTransactionKind,
  AdminPaymentTransactionQuery,
  AdminPaymentTransactionRow,
  AdminQueryRepository,
  AdminRequestAssignmentSummary,
  AdminRequestCursor,
  AdminRequestDispatchSummary,
  AdminRequestMediaSummary,
  AdminRequestQuoteSummary,
  AdminRequestTimelineCursor,
  AdminRequestTimelineItem,
  AdminServiceRequestDetail,
  AdminServiceRequestQuery,
  AdminServiceRequestSummary
} from "../contracts/admin-query.repository";
import type { AssignmentStatus } from "../contracts/assignment.repository";
import type { DispatchRoundStatus } from "../contracts/dispatch.repository";
import type { QuoteStatus } from "../contracts/quote.repository";
import type {
  FulfillmentMode,
  RequestPriority,
  RequestStatus
} from "../contracts/service-request.repository";
import { mapAdminInternalNote } from "./admin-internal-note.repository";
import type { ServiceType } from "@/features/motorcycles/motorcycle.schemas";

type AdminInternalNoteRow = {
  id: string;
  admin_id: string;
  service_request_id: string | null;
  assignment_id: string | null;
  note_text: string;
  created_at: Date;
};

type AdminServiceRequestRow = {
  id: string;
  request_code: string;
  rider_id: string;
  motorcycle_id: string;
  service_type: ServiceType;
  fulfillment_mode: FulfillmentMode | null;
  status: RequestStatus;
  priority: RequestPriority;
  mechanic_id: string | null;
  reminder_id: string | null;
  reminder_context_id: string | null;
  scheduled_start_at: Date | null;
  created_at: Date;
  updated_at: Date;
};

type AdminDispatchSummaryRow = {
  round_id: string;
  round_number: number;
  status: DispatchRoundStatus;
  started_at: Date;
  expires_at: Date;
  completed_at: Date | null;
  open_candidate_count: number;
};

type AdminAssignmentSummaryRow = {
  id: string;
  request_id: string;
  mechanic_id: string;
  status: AssignmentStatus;
  accepted_at: Date;
  started_at: Date | null;
  completed_at: Date | null;
  canceled_at: Date | null;
  created_at: Date;
  updated_at: Date;
};

type AdminQuoteSummaryRow = {
  id: string;
  request_id: string;
  assignment_id: string;
  version: number;
  status: QuoteStatus;
  currency: "VND";
  subtotal_amount: string;
  discount_amount: string;
  total_amount: string;
  expires_at: Date | null;
  created_at: Date;
  responded_at: Date | null;
};

type AdminTimelineRow = {
  id: string;
  kind: "status" | "internal_note";
  from_status: RequestStatus | null;
  to_status: RequestStatus | null;
  actor_id: string | null;
  reason: string | null;
  admin_id: string | null;
  note_text: string | null;
  created_at: Date;
};

type AdminMediaSummaryRow = {
  id: string;
  request_id: string;
  media_type: string;
  content_type: string;
  size_bytes: string | null;
  created_by: string;
  created_at: Date;
};

/**
 * Dòng giao dịch đã hợp nhất từ `payment_orders` + `plan_subscriptions`.
 *
 * Cột `status`/`currency` được ép về `text` ở tầng SQL vì hai bảng dùng
 * hai enum PostgreSQL khác nhau.
 */
type AdminPaymentTransactionSqlRow = {
  id: string;
  kind: AdminPaymentTransactionKind;
  status: string;
  provider_order_code: string | null;
  provider_reference: string | null;
  amount: string;
  currency: string;
  transfer_description: string | null;
  counter_account_name: string | null;
  counter_account_number: string | null;
  counter_account_bank_id: string | null;
  counter_account_bank_name: string | null;
  receiver_account_number: string | null;
  receiver_account_name: string | null;
  receiver_bank_name: string | null;
  paid_at: Date | null;
  transaction_datetime: Date | null;
  raw_webhook_payload: unknown;
  payer_display_name: string | null;
  payer_email: string | null;
  payer_phone_masked: string | null;
  request_code: string | null;
  request_id: string | null;
  assignment_id: string | null;
  quote_id: string | null;
  rider_id: string | null;
  user_id: string | null;
  plan_code: string | null;
  subscription_source: string | null;
  checkout_url: string | null;
  qr_code: string | null;
  failure_code: string | null;
  review_reason: string | null;
  succeeded_at: Date | null;
  canceled_at: Date | null;
  expires_at: Date | null;
  created_at: Date;
};

export class PostgresAdminQueryRepository implements AdminQueryRepository {
  constructor(private readonly sql: TransactionSql) {}

  async operationalSummary(input: OperationalWindow): Promise<OperationalSummary> {
    const sources = [
      ["users", "app_users", "status::text"], ["mechanics", "mechanic_profiles", "profile_status::text"], ["availability", "mechanic_profiles", "is_available::text"],
      ["requests", "service_requests", "status::text"], ["assignments", "assignments", "status::text"],
      ["assignment_slots", "assignments", "case when status::text in ('completed','canceled','recovery_canceled') then 'closed' when scheduled_start_at is not null and activated_at is null then 'future_reservation' else 'current' end"],
      ["dispatch_rounds", "dispatch_rounds", "status::text", "started_at"], ["dispatch_candidates", "dispatch_candidates", "status::text"],
      ["quotes", "quotes", "status::text"], ["payments", "payment_orders", "status::text"], ["notifications", "notifications", "status::text"],
      ["outbox", "outbox_events", "status::text"], ["reminders", "reminder_rules", "enabled::text"], ["occurrences", "reminder_occurrences", "status::text"],
      ["workers", "worker_run_records", "worker_name || ':' || status::text"]
    ];
    // Table/column expressions are a fixed server allowlist; filters are parameters.
    const groups = sources.map(([name, table, bucket, time]) => `'${name}', (select coalesce(jsonb_object_agg(bucket, amount), '{}'::jsonb) from (select ${bucket} as bucket, count(*)::int as amount from ${table} where ${time ?? "created_at"} between $1 and $2 group by 1) counts)`).join(",");
    await this.sql`set local statement_timeout = '5s'`;
    const [row] = await this.sql.unsafe<{ groups: OperationalSummary }[]>(`select jsonb_build_object(${groups}) as groups`, [input.from, input.to]);
    return row!.groups;
  }

  async stuckWorkflows(input: Parameters<AdminQueryRepository["stuckWorkflows"]>[0]): Promise<StuckFinding[]> {
    const stale = Object.entries(ASSIGNMENT_STALE_MINUTES).map(([status, minutes]) => `when '${status}' then ${minutes}`).join(" ");
    const query = `with raw as (
      select 'dispatch_overdue'::text category, r.id target_id, r.request_id, null::uuid assignment_id, r.expires_at basis_at, coalesce(r.lease_expires_at > $3,false) active_lease, null::int failure_count from dispatch_rounds r where r.status='active' and r.expires_at <= $3
      union all select 'dispatch_attention', r.id,r.id,null,r.updated_at,false,null from service_requests r where r.status='manual_escalation' or (r.status='offered' and not exists(select 1 from dispatch_candidates c join dispatch_rounds d on d.id=c.round_id where c.request_id=r.id and c.status='offered' and c.expires_at>$3 and d.status='active'))
      union all select 'assignment_stalled', a.id,a.request_id,a.id,case when a.scheduled_start_at is not null and a.activated_at is null then a.scheduled_start_at else a.updated_at end,false,null from assignments a where a.status::text not in ('completed','canceled','recovery_canceled') and ((a.scheduled_start_at is not null and a.activated_at is null and a.scheduled_start_at <= $3::timestamptz - interval '${APPOINTMENT_GRACE_MINUTES} minutes') or ((a.scheduled_start_at is null or a.activated_at is not null) and a.updated_at <= $3::timestamptz - (case a.status::text ${stale} else 180 end) * interval '1 minute'))
      union all select 'state_divergence',a.id,a.request_id,a.id,a.updated_at,false,null from assignments a join service_requests r on r.id=a.request_id where a.status::text not in ('completed','canceled','recovery_canceled') and r.status::text <> case a.status::text when 'accepted' then 'assigned' when 'en_route' then 'mechanic_en_route' when 'quoted' then 'awaiting_quote_approval' when 'awaiting_payment' then 'awaiting_payment' else 'in_service' end
      union all select 'outbox_dead_letter',e.id,null,null,e.created_at,coalesce(e.lease_expires_at>$3,false),null from outbox_events e where e.status='dead_letter'
      union all select 'reminder_failures',r.id,null,null,r.updated_at,coalesce(r.lease_expires_at>$3,false),r.failure_count from reminder_rules r where r.enabled and r.failure_count>=${REMINDER_FAILURE_THRESHOLD} and coalesce(r.snoozed_until,r.next_due_at)<=$3 and (r.last_completed_at is null or r.last_completed_at<r.updated_at)
      union all select 'quote_pending',q.id,q.request_id,q.assignment_id,q.created_at,false,null from quotes q where q.status='pending' and (q.expires_at<=$3 or q.created_at<=$3::timestamptz-interval '${COMMITMENT_STALE_MINUTES} minutes') and not exists(select 1 from quotes latest where latest.request_id=q.request_id and latest.version>q.version)
      union all select 'payment_pending',p.id,p.request_id,p.assignment_id,p.updated_at,false,null from payment_orders p where p.status::text in ('pending','created','needs_review') and p.updated_at <= $3::timestamptz-interval '${COMMITMENT_STALE_MINUTES} minutes'
      union all select 'worker_missing_progress',e.id,null,null,e.created_at,coalesce(e.lease_expires_at>$3,false),null from outbox_events e where e.status='pending' and e.next_attempt_at<=$3 and e.created_at <= $3::timestamptz-interval '${WORKER_STALE_MINUTES} minutes' and not exists(select 1 from worker_run_records w where w.worker_name='outbox' and w.status='succeeded' and w.completed_at > $3::timestamptz-interval '${WORKER_STALE_MINUTES} minutes')
    ), hashed as (select *,md5(category || ':' || target_id::text) hash from raw), findings as (
      select (substr(hash,1,12)||'3'||substr(hash,14,3)||'8'||substr(hash,18,15))::uuid id,* from hashed)
    select id,target_id,request_id,assignment_id,category,basis_at,active_lease,failure_count from findings
      where basis_at between $1 and $2 and ($4::text is null or category=$4)
        and ($5::timestamptz is null or (date_trunc('milliseconds',basis_at),id)<($5::timestamptz,$6::uuid))
      order by date_trunc('milliseconds',basis_at) desc,id desc limit $7`;
    await this.sql`set local statement_timeout = '5s'`;
    type Row = { id: string; target_id: string; request_id: string | null; assignment_id: string | null; category: StuckFinding["category"]; basis_at: Date; active_lease: boolean; failure_count: number | null };
    const rows = await this.sql.unsafe<Row[]>(query, [input.from, input.to, input.now, input.category ?? null, input.cursor?.timestamp ?? null, input.cursor?.id ?? null, input.limit + 1]);
    return rows.map(row => ({ id: row.id, targetId: row.target_id, requestId: row.request_id ?? undefined, assignmentId: row.assignment_id ?? undefined, category: row.category, createdAt: row.basis_at, activeLease: row.active_lease, failureCount: row.failure_count ?? undefined }));
  }

  async listInternalNotes(input: AdminInternalNoteQuery): Promise<AdminInternalNote[]> {
    let rows: AdminInternalNoteRow[];

    if (input.serviceRequestId !== undefined) {
      rows = input.cursor
        ? await this.sql<AdminInternalNoteRow[]>`
            select *
            from admin_internal_notes
            where service_request_id = ${input.serviceRequestId}
              and (created_at, id) < (${input.cursor.createdAt}, ${input.cursor.id})
            order by created_at desc, id desc
            limit ${input.limit}
          `
        : await this.sql<AdminInternalNoteRow[]>`
            select *
            from admin_internal_notes
            where service_request_id = ${input.serviceRequestId}
            order by created_at desc, id desc
            limit ${input.limit}
          `;
    } else {
      rows = input.cursor
        ? await this.sql<AdminInternalNoteRow[]>`
            select *
            from admin_internal_notes
            where assignment_id = ${input.assignmentId}
              and (created_at, id) < (${input.cursor.createdAt}, ${input.cursor.id})
            order by created_at desc, id desc
            limit ${input.limit}
          `
        : await this.sql<AdminInternalNoteRow[]>`
            select *
            from admin_internal_notes
            where assignment_id = ${input.assignmentId}
            order by created_at desc, id desc
            limit ${input.limit}
          `;
    }

    return rows.map(mapAdminInternalNote);
  }

  async listServiceRequests(
    input: AdminServiceRequestQuery
  ): Promise<
    AdminQueryPage<AdminServiceRequestSummary, AdminRequestCursor>
  > {
    const rows = await this.sql<AdminServiceRequestRow[]>`
      select
        request.id,
        request.request_code,
        request.rider_id,
        request.motorcycle_id,
        request.service_type,
        request.fulfillment_mode,
        request.status,
        request.priority,
        relationship.mechanic_id,
        request.reminder_id,
        request.reminder_context_id,
        request.scheduled_start_at,
        request.created_at,
        request.updated_at
      from service_requests request
      left join lateral (
        select assignment.mechanic_id
        from assignments assignment
        where assignment.request_id = request.id
        order by assignment.created_at desc, assignment.id desc
        limit 1
      ) relationship on true
      where (
          ${input.status ?? null}::request_status is null
          or request.status = ${input.status ?? null}
        )
        and (
          ${input.serviceType ?? null}::service_type is null
          or request.service_type = ${input.serviceType ?? null}
        )
        and (
          ${input.priority ?? null}::request_priority is null
          or request.priority = ${input.priority ?? null}
        )
        and (
          ${input.riderId ?? null}::uuid is null
          or request.rider_id = ${input.riderId ?? null}
        )
        and (
          ${input.mechanicId ?? null}::uuid is null
          or exists (
            select 1
            from assignments filtered_assignment
            where filtered_assignment.request_id = request.id
              and filtered_assignment.mechanic_id = ${input.mechanicId ?? null}
          )
        )
        and (
          ${input.requestCode ?? null}::text is null
          or request.request_code = ${input.requestCode ?? null}
        )
        and (
          ${input.from ?? null}::timestamptz is null
          or request.created_at >= ${input.from ?? null}
        )
        and (
          ${input.to ?? null}::timestamptz is null
          or request.created_at <= ${input.to ?? null}
        )
        and (
          ${input.cursor?.timestamp ?? null}::timestamptz is null
          or (request.updated_at, request.id) <
            (${input.cursor?.timestamp ?? null}, ${input.cursor?.id ?? null}::uuid)
        )
      order by request.updated_at desc, request.id desc
      limit ${input.limit + 1}
    `;
    return requestPage(rows, input.limit);
  }

  async getServiceRequestDetail(
    requestId: string
  ): Promise<AdminServiceRequestDetail | undefined> {
    const rows = await this.sql<AdminServiceRequestRow[]>`
      select
        request.id,
        request.request_code,
        request.rider_id,
        request.motorcycle_id,
        request.service_type,
        request.fulfillment_mode,
        request.status,
        request.priority,
        relationship.mechanic_id,
        request.reminder_id,
        request.reminder_context_id,
        request.scheduled_start_at,
        request.created_at,
        request.updated_at
      from service_requests request
      left join lateral (
        select assignment.mechanic_id
        from assignments assignment
        where assignment.request_id = request.id
        order by assignment.created_at desc, assignment.id desc
        limit 1
      ) relationship on true
      where request.id = ${requestId}
      limit 1
    `;
    if (!rows[0]) {
      return undefined;
    }

    const [dispatch, assignment, quote] = await Promise.all([
      this.getDispatchSummary(requestId),
      this.getRequestAssignment(requestId),
      this.getLatestQuote(requestId)
    ]);
    const request = mapRequestSummary(rows[0]);
    return {
      ...request,
      ...(dispatch ? { dispatch } : {}),
      ...(assignment ? { assignment } : {}),
      ...(quote ? { latestQuote: quote } : {}),
      ...(rows[0].reminder_id
        ? {
            reminder: {
              reminderId: rows[0].reminder_id,
              ...(rows[0].reminder_context_id
                ? { occurrenceId: rows[0].reminder_context_id }
                : {})
            }
          }
        : {})
    };
  }

  async listRequestTimeline(input: {
    requestId: string;
    cursor?: AdminRequestTimelineCursor;
    limit: number;
  }): Promise<
    AdminQueryPage<AdminRequestTimelineItem, AdminRequestTimelineCursor>
  > {
    const rows = await this.sql<AdminTimelineRow[]>`
      select *
      from (
        select
          history.id,
          'status'::text as kind,
          history.from_status,
          history.to_status,
          history.actor_id,
          history.reason,
          null::uuid as admin_id,
          null::text as note_text,
          history.created_at
        from request_status_history history
        where history.request_id = ${input.requestId}
        union all
        select
          note.id,
          'internal_note'::text as kind,
          null::request_status as from_status,
          null::request_status as to_status,
          null::uuid as actor_id,
          null::text as reason,
          note.admin_id,
          note.note_text,
          note.created_at
        from admin_internal_notes note
        where note.service_request_id = ${input.requestId}
      ) timeline
      where (
        ${input.cursor?.createdAt ?? null}::timestamptz is null
        or (timeline.created_at, timeline.id) <
          (${input.cursor?.createdAt ?? null}, ${input.cursor?.id ?? null}::uuid)
      )
      order by timeline.created_at desc, timeline.id desc
      limit ${input.limit + 1}
    `;
    const hasMore = rows.length > input.limit;
    const selected = rows.slice(0, input.limit);
    const last = selected.at(-1);
    return {
      items: selected.map(mapTimelineItem),
      ...(hasMore && last
        ? { nextCursor: { createdAt: last.created_at, id: last.id } }
        : {})
    };
  }

  async listRequestMedia(input: {
    requestId: string;
    cursor?: AdminRequestCursor;
    limit: number;
  }): Promise<
    AdminQueryPage<AdminRequestMediaSummary, AdminRequestCursor>
  > {
    const rows = await this.sql<AdminMediaSummaryRow[]>`
      select
        id, request_id, media_type, content_type, size_bytes, created_by, created_at
      from request_media_metadata
      where request_id = ${input.requestId}
        and (
          ${input.cursor?.timestamp ?? null}::timestamptz is null
          or (created_at, id) <
            (${input.cursor?.timestamp ?? null}, ${input.cursor?.id ?? null}::uuid)
        )
      order by created_at desc, id desc
      limit ${input.limit + 1}
    `;
    const hasMore = rows.length > input.limit;
    const selected = rows.slice(0, input.limit);
    const last = selected.at(-1);
    return {
      items: selected.map(mapMediaSummary),
      ...(hasMore && last
        ? { nextCursor: { timestamp: last.created_at, id: last.id } }
        : {})
    };
  }

  async getRequestAssignment(
    requestId: string
  ): Promise<AdminRequestAssignmentSummary | undefined> {
    const rows = await this.sql<AdminAssignmentSummaryRow[]>`
      select *
      from assignments
      where request_id = ${requestId}
      order by created_at desc, id desc
      limit 1
    `;
    return rows[0] ? mapAssignmentSummary(rows[0]) : undefined;
  }

  async listRequestQuotes(input: {
    requestId: string;
    cursor?: AdminRequestCursor;
    limit: number;
  }): Promise<AdminQueryPage<AdminRequestQuoteSummary, AdminRequestCursor>> {
    const rows = await this.sql<AdminQuoteSummaryRow[]>`
      select
        id, request_id, assignment_id, version, status, currency,
        subtotal_amount, discount_amount, total_amount, expires_at,
        created_at, responded_at
      from quotes
      where request_id = ${input.requestId}
        and (
          ${input.cursor?.timestamp ?? null}::timestamptz is null
          or (created_at, id) <
            (${input.cursor?.timestamp ?? null}, ${input.cursor?.id ?? null}::uuid)
        )
      order by created_at desc, id desc
      limit ${input.limit + 1}
    `;
    const hasMore = rows.length > input.limit;
    const selected = rows.slice(0, input.limit);
    const last = selected.at(-1);
    return {
      items: selected.map(mapQuoteSummary),
      ...(hasMore && last
        ? { nextCursor: { timestamp: last.created_at, id: last.id } }
        : {})
    };
  }

  async listPaymentTransactions(
    input: AdminPaymentTransactionQuery
  ): Promise<
    AdminQueryPage<AdminPaymentTransactionRow, AdminPaymentTransactionCursor>
  > {
    const rows = await this.sql<AdminPaymentTransactionSqlRow[]>`
      select
        unified.id,
        unified.kind,
        unified.status,
        unified.provider_order_code,
        unified.provider_reference,
        unified.amount,
        unified.currency,
        unified.transfer_description,
        unified.counter_account_name,
        unified.counter_account_number,
        unified.counter_account_bank_id,
        unified.counter_account_bank_name,
        unified.receiver_account_number,
        unified.receiver_account_name,
        unified.receiver_bank_name,
        unified.paid_at,
        unified.transaction_datetime,
        unified.raw_webhook_payload,
        unified.payer_display_name,
        unified.payer_email,
        unified.payer_phone_masked,
        unified.request_code,
        unified.request_id,
        unified.assignment_id,
        unified.quote_id,
        unified.rider_id,
        unified.user_id,
        unified.plan_code,
        unified.subscription_source,
        unified.checkout_url,
        unified.qr_code,
        unified.failure_code,
        unified.review_reason,
        unified.succeeded_at,
        unified.canceled_at,
        unified.expires_at,
        unified.created_at
      from (
        select
          order_row.id,
          'repair_payment'::text as kind,
          order_row.status::text as status,
          order_row.provider_order_code,
          order_row.provider_reference,
          order_row.amount,
          order_row.currency::text as currency,
          order_row.transfer_description,
          order_row.counter_account_name,
          order_row.counter_account_number,
          order_row.counter_account_bank_id,
          order_row.counter_account_bank_name,
          order_row.receiver_account_number,
          order_row.receiver_account_name,
          order_row.receiver_bank_name,
          order_row.paid_at,
          order_row.transaction_datetime,
          order_row.raw_webhook_payload,
          coalesce(order_row.payer_display_name, buyer_user.display_name) as payer_display_name,
          order_row.payer_email,
          coalesce(order_row.payer_phone_masked, buyer_user.phone_masked) as payer_phone_masked,
          request_row.request_code,
          order_row.request_id,
          order_row.assignment_id,
          order_row.quote_id,
          order_row.rider_id,
          null::uuid as user_id,
          null::text as plan_code,
          null::text as subscription_source,
          order_row.checkout_url,
          order_row.qr_code,
          order_row.failure_code,
          order_row.review_reason,
          order_row.succeeded_at,
          order_row.canceled_at,
          order_row.expires_at,
          order_row.created_at
        from payment_orders order_row
        left join service_requests request_row on request_row.id = order_row.request_id
        left join app_users buyer_user on buyer_user.id = order_row.rider_id
        where (
          ${input.kind ?? null}::text is null
          or 'repair_payment' = ${input.kind ?? null}::text
        )
        union all
        select
          subscription.id,
          'plan_subscription'::text as kind,
          subscription.status::text as status,
          subscription.provider_order_code,
          subscription.provider_reference,
          subscription.amount,
          subscription.currency::text as currency,
          subscription.transfer_description,
          subscription.counter_account_name,
          subscription.counter_account_number,
          subscription.counter_account_bank_id,
          subscription.counter_account_bank_name,
          subscription.receiver_account_number,
          subscription.receiver_account_name,
          subscription.receiver_bank_name,
          subscription.paid_at,
          subscription.transaction_datetime,
          subscription.raw_webhook_payload,
          coalesce(subscription.payer_display_name, buyer_user.display_name) as payer_display_name,
          subscription.payer_email,
          coalesce(subscription.payer_phone_masked, buyer_user.phone_masked) as payer_phone_masked,
          null::text as request_code,
          null::uuid as request_id,
          null::uuid as assignment_id,
          null::uuid as quote_id,
          null::uuid as rider_id,
          subscription.user_id,
          subscription.plan_code::text as plan_code,
          subscription.source::text as subscription_source,
          subscription.checkout_url,
          subscription.qr_code,
          subscription.failure_code,
          null::text as review_reason,
          subscription.succeeded_at,
          subscription.canceled_at,
          subscription.expires_at,
          subscription.created_at
        from plan_subscriptions subscription
        left join app_users buyer_user on buyer_user.id = subscription.user_id
        where (
          ${input.kind ?? null}::text is null
          or 'plan_subscription' = ${input.kind ?? null}::text
        )
      ) unified
      where (
        ${input.status ?? null}::text is null
        or unified.status = ${input.status ?? null}::text
      )
      and (
        ${input.planCode ?? null}::text is null
        or unified.plan_code = ${input.planCode ?? null}::text
      )
      and (
        ${input.orderCode ?? null}::bigint is null
        or unified.provider_order_code = ${input.orderCode ?? null}::bigint
      )
      and (
        ${input.from ?? null}::timestamptz is null
        or unified.created_at >= ${input.from ?? null}
      )
      and (
        ${input.to ?? null}::timestamptz is null
        or unified.created_at <= ${input.to ?? null}
      )
      and (
        ${input.search ?? null}::text is null
        or unified.provider_order_code::text like '%' || ${input.search ?? null} || '%'
        or coalesce(unified.payer_email, '') ilike '%' || ${input.search ?? null} || '%'
        or coalesce(unified.payer_display_name, '') ilike '%' || ${input.search ?? null} || '%'
        or coalesce(unified.payer_phone_masked, '') ilike '%' || ${input.search ?? null} || '%'
        or coalesce(unified.counter_account_name, '') ilike '%' || ${input.search ?? null} || '%'
        or coalesce(unified.counter_account_number, '') ilike '%' || ${input.search ?? null} || '%'
        or coalesce(unified.request_code, '') ilike '%' || ${input.search ?? null} || '%'
        or coalesce(unified.transfer_description, '') ilike '%' || ${input.search ?? null} || '%'
      )
      and (
        ${input.cursor?.timestamp ?? null}::timestamptz is null
        or (unified.created_at, unified.id) <
          (${input.cursor?.timestamp ?? null}, ${input.cursor?.id ?? null}::uuid)
      )
      order by unified.created_at desc, unified.id desc
      limit ${input.limit + 1}
    `;
    const hasMore = rows.length > input.limit;
    const selected = rows.slice(0, input.limit);
    const last = selected.at(-1);
    return {
      items: selected.map(mapPaymentTransactionRow),
      ...(hasMore && last
        ? { nextCursor: { timestamp: last.created_at, id: last.id } }
        : {})
    };
  }

  async getPaymentTransaction(
    id: string
  ): Promise<AdminPaymentTransactionRow | undefined> {
    const rows = await this.sql<AdminPaymentTransactionSqlRow[]>`
      select
        unified.id,
        unified.kind,
        unified.status,
        unified.provider_order_code,
        unified.provider_reference,
        unified.amount,
        unified.currency,
        unified.transfer_description,
        unified.counter_account_name,
        unified.counter_account_number,
        unified.counter_account_bank_id,
        unified.counter_account_bank_name,
        unified.receiver_account_number,
        unified.receiver_account_name,
        unified.receiver_bank_name,
        unified.paid_at,
        unified.transaction_datetime,
        unified.raw_webhook_payload,
        unified.payer_display_name,
        unified.payer_email,
        unified.payer_phone_masked,
        unified.request_code,
        unified.request_id,
        unified.assignment_id,
        unified.quote_id,
        unified.rider_id,
        unified.user_id,
        unified.plan_code,
        unified.subscription_source,
        unified.checkout_url,
        unified.qr_code,
        unified.failure_code,
        unified.review_reason,
        unified.succeeded_at,
        unified.canceled_at,
        unified.expires_at,
        unified.created_at
      from (
        select
          order_row.id,
          'repair_payment'::text as kind,
          order_row.status::text as status,
          order_row.provider_order_code,
          order_row.provider_reference,
          order_row.amount,
          order_row.currency::text as currency,
          order_row.transfer_description,
          order_row.counter_account_name,
          order_row.counter_account_number,
          order_row.counter_account_bank_id,
          order_row.counter_account_bank_name,
          order_row.receiver_account_number,
          order_row.receiver_account_name,
          order_row.receiver_bank_name,
          order_row.paid_at,
          order_row.transaction_datetime,
          order_row.raw_webhook_payload,
          coalesce(order_row.payer_display_name, buyer_user.display_name) as payer_display_name,
          order_row.payer_email,
          coalesce(order_row.payer_phone_masked, buyer_user.phone_masked) as payer_phone_masked,
          request_row.request_code,
          order_row.request_id,
          order_row.assignment_id,
          order_row.quote_id,
          order_row.rider_id,
          null::uuid as user_id,
          null::text as plan_code,
          null::text as subscription_source,
          order_row.checkout_url,
          order_row.qr_code,
          order_row.failure_code,
          order_row.review_reason,
          order_row.succeeded_at,
          order_row.canceled_at,
          order_row.expires_at,
          order_row.created_at
        from payment_orders order_row
        left join service_requests request_row on request_row.id = order_row.request_id
        left join app_users buyer_user on buyer_user.id = order_row.rider_id
        where order_row.id = ${id}
        union all
        select
          subscription.id,
          'plan_subscription'::text as kind,
          subscription.status::text as status,
          subscription.provider_order_code,
          subscription.provider_reference,
          subscription.amount,
          subscription.currency::text as currency,
          subscription.transfer_description,
          subscription.counter_account_name,
          subscription.counter_account_number,
          subscription.counter_account_bank_id,
          subscription.counter_account_bank_name,
          subscription.receiver_account_number,
          subscription.receiver_account_name,
          subscription.receiver_bank_name,
          subscription.paid_at,
          subscription.transaction_datetime,
          subscription.raw_webhook_payload,
          coalesce(subscription.payer_display_name, buyer_user.display_name) as payer_display_name,
          subscription.payer_email,
          coalesce(subscription.payer_phone_masked, buyer_user.phone_masked) as payer_phone_masked,
          null::text as request_code,
          null::uuid as request_id,
          null::uuid as assignment_id,
          null::uuid as quote_id,
          null::uuid as rider_id,
          subscription.user_id,
          subscription.plan_code::text as plan_code,
          subscription.source::text as subscription_source,
          subscription.checkout_url,
          subscription.qr_code,
          subscription.failure_code,
          null::text as review_reason,
          subscription.succeeded_at,
          subscription.canceled_at,
          subscription.expires_at,
          subscription.created_at
        from plan_subscriptions subscription
        left join app_users buyer_user on buyer_user.id = subscription.user_id
        where subscription.id = ${id}
      ) unified
      limit 1
    `;
    return rows[0] ? mapPaymentTransactionRow(rows[0]) : undefined;
  }

  async listPaymentSyncCandidates(input: {
    limit: number;
  }): Promise<AdminPaymentSyncCandidate[]> {
    type SyncCandidateRow = {
      id: string;
      kind: string;
      provider_order_code: string;
      has_sender_metadata: boolean;
    };
    const rows = await this.sql<SyncCandidateRow[]>`
      select
        candidate.id,
        candidate.kind,
        candidate.provider_order_code,
        candidate.has_sender_metadata
      from (
        select
          order_row.id,
          'repair_payment'::text as kind,
          order_row.provider_order_code,
          (
            order_row.counter_account_number is not null
            or order_row.provider_reference is not null
            or order_row.transaction_datetime is not null
          ) as has_sender_metadata
        from payment_orders order_row
        where order_row.provider_order_code is not null
        union all
        select
          subscription.id,
          'plan_subscription'::text as kind,
          subscription.provider_order_code,
          (
            subscription.counter_account_number is not null
            or subscription.provider_reference is not null
            or subscription.transaction_datetime is not null
          ) as has_sender_metadata
        from plan_subscriptions subscription
        where subscription.provider_order_code is not null
      ) candidate
      where not candidate.has_sender_metadata
      order by candidate.provider_order_code desc
      limit ${input.limit}
    `;
    return rows.map((row) => ({
      id: row.id,
      kind: row.kind as AdminPaymentTransactionKind,
      providerOrderCode: Number(row.provider_order_code),
      hasSenderMetadata: row.has_sender_metadata
    }));
  }

  private async getDispatchSummary(
    requestId: string
  ): Promise<AdminRequestDispatchSummary | undefined> {
    const rows = await this.sql<AdminDispatchSummaryRow[]>`
      select
        round.id as round_id,
        round.round_number,
        round.status,
        round.started_at,
        round.expires_at,
        round.completed_at,
        count(candidate.id) filter (
          where candidate.status in ('pending', 'offered')
        )::int as open_candidate_count
      from dispatch_rounds round
      left join dispatch_candidates candidate on candidate.round_id = round.id
      where round.request_id = ${requestId}
      group by round.id
      order by round.round_number desc, round.id desc
      limit 1
    `;
    return rows[0] ? mapDispatchSummary(rows[0]) : undefined;
  }

  private async getLatestQuote(
    requestId: string
  ): Promise<AdminRequestQuoteSummary | undefined> {
    const rows = await this.sql<AdminQuoteSummaryRow[]>`
      select
        id, request_id, assignment_id, version, status, currency,
        subtotal_amount, discount_amount, total_amount, expires_at,
        created_at, responded_at
      from quotes
      where request_id = ${requestId}
      order by version desc, id desc
      limit 1
    `;
    return rows[0] ? mapQuoteSummary(rows[0]) : undefined;
  }
}

function requestPage(
  rows: AdminServiceRequestRow[],
  limit: number
): AdminQueryPage<AdminServiceRequestSummary, AdminRequestCursor> {
  const hasMore = rows.length > limit;
  const selected = rows.slice(0, limit);
  const last = selected.at(-1);
  return {
    items: selected.map(mapRequestSummary),
    ...(hasMore && last
      ? { nextCursor: { timestamp: last.updated_at, id: last.id } }
      : {})
  };
}

function mapRequestSummary(row: AdminServiceRequestRow): AdminServiceRequestSummary {
  return {
    id: row.id,
    requestCode: row.request_code,
    riderId: row.rider_id,
    motorcycleId: row.motorcycle_id,
    serviceType: row.service_type,
    fulfillmentMode: row.fulfillment_mode ?? undefined,
    status: row.status,
    priority: row.priority,
    mechanicId: row.mechanic_id ?? undefined,
    scheduledStartAt: row.scheduled_start_at ?? undefined,
    createdAt: row.created_at,
    updatedAt: row.updated_at
  };
}

function mapDispatchSummary(
  row: AdminDispatchSummaryRow
): AdminRequestDispatchSummary {
  return {
    roundId: row.round_id,
    roundNumber: row.round_number,
    status: row.status,
    startedAt: row.started_at,
    expiresAt: row.expires_at,
    completedAt: row.completed_at ?? undefined,
    openCandidateCount: row.open_candidate_count
  };
}

function mapAssignmentSummary(
  row: AdminAssignmentSummaryRow
): AdminRequestAssignmentSummary {
  return {
    id: row.id,
    requestId: row.request_id,
    mechanicId: row.mechanic_id,
    status: row.status,
    acceptedAt: row.accepted_at,
    startedAt: row.started_at ?? undefined,
    completedAt: row.completed_at ?? undefined,
    canceledAt: row.canceled_at ?? undefined,
    createdAt: row.created_at,
    updatedAt: row.updated_at
  };
}

function mapQuoteSummary(row: AdminQuoteSummaryRow): AdminRequestQuoteSummary {
  return {
    id: row.id,
    requestId: row.request_id,
    assignmentId: row.assignment_id,
    version: row.version,
    status: row.status,
    currency: row.currency,
    subtotalAmount: Number(row.subtotal_amount),
    discountAmount: Number(row.discount_amount),
    totalAmount: Number(row.total_amount),
    expiresAt: row.expires_at ?? undefined,
    createdAt: row.created_at,
    respondedAt: row.responded_at ?? undefined
  };
}

function mapTimelineItem(row: AdminTimelineRow): AdminRequestTimelineItem {
  if (row.kind === "internal_note") {
    return {
      id: row.id,
      kind: "internal_note",
      adminId: row.admin_id!,
      noteText: row.note_text!,
      createdAt: row.created_at
    };
  }
  return {
    id: row.id,
    kind: "status",
    fromStatus: row.from_status ?? undefined,
    toStatus: row.to_status!,
    actorId: row.actor_id ?? undefined,
    reason: row.reason ?? undefined,
    createdAt: row.created_at
  };
}

function mapMediaSummary(row: AdminMediaSummaryRow): AdminRequestMediaSummary {
  return {
    id: row.id,
    requestId: row.request_id,
    mediaType: row.media_type,
    contentType: row.content_type,
    sizeBytes: row.size_bytes === null ? undefined : Number(row.size_bytes),
    createdBy: row.created_by,
    createdAt: row.created_at
  };
}

function mapPaymentTransactionRow(
  row: AdminPaymentTransactionSqlRow
): AdminPaymentTransactionRow {
  return {
    id: row.id,
    kind: row.kind as AdminPaymentTransactionKind,
    status: row.status,
    providerOrderCode: row.provider_order_code
      ? Number(row.provider_order_code)
      : undefined,
    providerReference: row.provider_reference ?? undefined,
    amount: Number(row.amount),
    currency: "VND",
    transferDescription: row.transfer_description ?? undefined,
    counterAccountName: row.counter_account_name ?? undefined,
    counterAccountNumber: row.counter_account_number ?? undefined,
    counterAccountBankId: row.counter_account_bank_id ?? undefined,
    counterAccountBankName: row.counter_account_bank_name ?? undefined,
    receiverAccountNumber: row.receiver_account_number ?? undefined,
    receiverAccountName: row.receiver_account_name ?? undefined,
    receiverBankName: row.receiver_bank_name ?? undefined,
    paidAt: row.paid_at ?? undefined,
    transactionDatetime: row.transaction_datetime ?? undefined,
    rawWebhookPayload: row.raw_webhook_payload ?? undefined,
    payerDisplayName: row.payer_display_name ?? undefined,
    payerEmail: row.payer_email ?? undefined,
    payerPhoneMasked: row.payer_phone_masked ?? undefined,
    requestCode: row.request_code ?? undefined,
    requestId: row.request_id ?? undefined,
    assignmentId: row.assignment_id ?? undefined,
    quoteId: row.quote_id ?? undefined,
    riderId: row.rider_id ?? undefined,
    userId: row.user_id ?? undefined,
    planCode: row.plan_code ?? undefined,
    subscriptionSource: row.subscription_source ?? undefined,
    checkoutUrl: row.checkout_url ?? undefined,
    qrCode: row.qr_code ?? undefined,
    failureCode: row.failure_code ?? undefined,
    reviewReason: row.review_reason ?? undefined,
    succeededAt: row.succeeded_at ?? undefined,
    canceledAt: row.canceled_at ?? undefined,
    expiresAt: row.expires_at ?? undefined,
    createdAt: row.created_at
  };
}
