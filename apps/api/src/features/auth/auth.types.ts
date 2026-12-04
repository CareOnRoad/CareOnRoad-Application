import type { PlanCode } from "@/features/plans/plan";
import type { ApiErrorCode } from "@/lib/api-error";
import type { PushProvider } from "@/server/repositories/contracts/device-delivery-credential.repository";

// Enum values live in the contract package so the backend and the admin web
// frontend share a single definition. `src/__tests__/enum-parity.test.ts` in
// that package keeps them aligned with the PostgreSQL enums.
export { userRoles, userStatuses } from "@careonroad/api-contract/enums";
export type { UserRole, UserStatus } from "@careonroad/api-contract/enums";

import type { UserRole, UserStatus } from "@careonroad/api-contract/enums";

export type VerifiedSupabaseIdentity = {
  subject: string;
  issuer: string;
  audience: string[];
  displayName?: string;
  /**
   * Email từ claim `email` của JWT.
   *
   * Dùng để mask thành `payer_email` khi tạo đơn. Email đầy đủ KHÔNG được
   * ghi vào database, log, audit hay outbox (FR-028).
   */
  email?: string;
};

export type RequestActor = {
  id: string;
  display_name?: string;
  phone?: string;
  address?: string;
  avatar_url?: string;
  plan_code?: PlanCode;
  plan_expires_at?: string;
  roles: UserRole[];
  status: UserStatus;
};

export type RegisteredUserDevice = {
  id: string;
  platform: string;
  enabled: boolean;
  last_registered_at: string;
  push_token_registered: boolean;
  push_provider?: PushProvider;
  push_token_updated_at?: string;
};

export class AuthError extends Error {
  constructor(
    public readonly errorCode: Extract<
      ApiErrorCode,
      | "UNAUTHORIZED"
      | "INVALID_TOKEN"
      | "ACTOR_SUSPENDED"
      | "FORBIDDEN"
      | "NOT_FOUND"
      | "INVALID_INPUT"
      | "CONFLICT"
    >,
    message: string,
    public readonly status: number
  ) {
    super(message);
    this.name = "AuthError";
  }
}
