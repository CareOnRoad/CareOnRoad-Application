"use client";

import { useActionState, useEffect, useRef, useState } from "react";
import type { ReactNode } from "react";

import {
  ConfirmModal,
  buildConfirmModalContent
} from "@/components/admin/confirm-modal";

/**
 * The shared form for every administrative mutation.
 *
 * Three safety rules are enforced here, not in each tab:
 *
 * 1. **One idempotency key per form.** The key is minted once when the form
 *    mounts (`useState(() => crypto.randomUUID())`) and sent as a hidden
 *    field. Clicking "retry" after a network failure therefore REPLAYS the
 *    same command on the backend instead of creating a duplicate. Two forms
 *    on the same page get two different keys, because the backend scopes
 *    idempotency by `(actor, scope, key)` — the same key under two scopes
 *    runs both commands.
 * 2. **A real reason.** The backend requires 10–500 characters, so the
 *    textarea counts characters and blocks the submit below the minimum.
 * 3. **No silent failures.** The action result is rendered inline, including
 *    the backend's specific conflict reason.
 *
 * A fourth rule covers the dangerous commands (FR-026): a form with
 * `variant="danger"` does NOT submit on the first click. It opens a
 * confirmation modal that states the consequence, and only the second
 * click sends the mutation.
 *
 * The confirmation does NOT mint a new idempotency key: the key is already
 * in the hidden field, and the submit goes through the same `formAction`.
 * A new key would make a retry after the confirmation create a duplicate
 * record instead of replaying the first attempt.
 */

export type CommandFormState = {
  ok: boolean;
  message?: string;
  /** The backend `details.reason` code, when there was one. */
  reason?: string;
  /** Set when the command succeeded and the page should refresh. */
  refresh?: boolean;
};

export const INITIAL_COMMAND_STATE: CommandFormState = { ok: false };

/** The minimum reason length enforced by the backend. */
const REASON_MIN_LENGTH = 10;
/** The maximum reason length enforced by the backend. */
const REASON_MAX_LENGTH = 500;

export type CommandAction = (
  previous: CommandFormState,
  formData: FormData
) => Promise<CommandFormState | void>;

export function CommandForm({
  action,
  label,
  description,
  confirmText,
  /** Extra fields rendered above the reason textarea. */
  children,
  /** Disables the submit button (e.g. the action is not in `next_action_codes`). */
  disabled,
  /** Explains WHY the button is disabled. */
  disabledHint,
  variant = "default",
  onSuccess
}: {
  action: CommandAction;
  label: string;
  description?: string;
  confirmText?: string;
  children?: ReactNode;
  disabled?: boolean;
  disabledHint?: string;
  variant?: "default" | "danger";
  onSuccess?: () => void;
}) {
  // R7: one key per form instance. `useState` with a lazy initializer runs
  // exactly once per mount, so a re-render never changes the key.
  const [idempotencyKey] = useState(() => crypto.randomUUID());
  const [reason, setReason] = useState("");
  const [confirming, setConfirming] = useState(false);
  const formRef = useRef<HTMLFormElement>(null);
  // Set while the modal's confirm button drives the submit, so the
  // `onSubmit` gate knows the command is already confirmed and lets it
  // through instead of re-opening the modal.
  const confirmedRef = useRef(false);
  const [state, formAction, pending] = useActionState(
    async (previous: CommandFormState, formData: FormData) => {
      const result = await action(previous, formData);
      return result ?? { ok: true };
    },
    INITIAL_COMMAND_STATE
  );

  // The reason is a controlled field; the hidden idempotency key rides along
  // in the same FormData.
  useEffect(() => {
    if (state.ok && onSuccess) {
      onSuccess();
    }
  }, [state.ok, onSuccess]);

  const trimmed = reason.trim();
  const reasonTooShort = trimmed.length > 0 && trimmed.length < REASON_MIN_LENGTH;
  const reasonTooLong = trimmed.length > REASON_MAX_LENGTH;
  const canSubmit =
    !pending && !disabled && trimmed.length >= REASON_MIN_LENGTH && !reasonTooLong;

  // The confirmation gate (FR-026). Only a dangerous command needs it, and
  // it never mints a new idempotency key: the submit below reuses the very
  // same `formAction`, so the hidden key is the one already in the form.
  const isDangerous = variant === "danger";
  const confirmContent = buildConfirmModalContent({
    label,
    confirmText,
    description
  });

  return (
    <form
      ref={formRef}
      action={formAction}
      className="flex flex-col gap-3"
      onSubmit={(event) => {
        // A dangerous command must be confirmed FIRST. The submit is
        // deferred, not cancelled: the form still submits, but only after
        // the admin confirms in the modal.
        if (!isDangerous || confirmedRef.current) {
          confirmedRef.current = false;
          return;
        }

        event.preventDefault();
        setConfirming(true);
      }}
    >
      <input type="hidden" name="idempotencyKey" value={idempotencyKey} />

      {children}

      {description ? (
        <p className="text-xs" style={{ color: "var(--color-admin-ink-muted)" }}>
          {description}
        </p>
      ) : null}

      <div className="flex flex-col gap-1">
        <label
          htmlFor={`reason-${idempotencyKey}`}
          className="text-[11px] font-semibold uppercase tracking-wider"
          style={{ color: "var(--color-admin-ink-muted)" }}
        >
          Lý do thao tác <span style={{ color: "var(--color-danger-fg)" }}>*</span>
        </label>
        <textarea
          id={`reason-${idempotencyKey}`}
          name="reason"
          rows={3}
          required
          minLength={REASON_MIN_LENGTH}
          maxLength={REASON_MAX_LENGTH}
          value={reason}
          onChange={(event) => setReason(event.target.value)}
          placeholder="Mô tả ngắn gọn lý do (tối thiểu 10 ký tự). Lý do được ghi vào nhật ký kiểm toán."
          className="w-full min-w-0 rounded-lg px-3 py-2 text-sm outline-none focus:border-focus-ring"
          style={{
            border: `1px solid ${reasonTooShort || reasonTooLong ? "var(--color-danger-border)" : "var(--color-admin-border-strong)"}`,
            backgroundColor: "var(--color-admin-surface-card)",
            color: "var(--color-admin-ink)",
            resize: "vertical"
          }}
        />
        <div className="flex items-center justify-between text-[11px]">
          <span style={{ color: reasonTooShort ? "var(--color-danger-text)" : "var(--color-admin-ink-tertiary)" }}>
            {reasonTooShort
              ? `Cần thêm ${REASON_MIN_LENGTH - trimmed.length} ký tự.`
              : reasonTooLong
                ? "Lý do vượt quá 500 ký tự."
                : "Lý do bắt buộc, tối thiểu 10 ký tự."}
          </span>
          <span style={{ color: "var(--color-admin-ink-tertiary)" }}>
            {trimmed.length}/{REASON_MAX_LENGTH}
          </span>
        </div>
      </div>

      {state.message ? (
        <p
          role="alert"
          className="rounded-lg px-3 py-2 text-xs font-semibold"
          style={
            state.ok
              ? { background: "var(--color-success-tint)", color: "var(--color-success-fg)" }
              : { background: "var(--color-danger-tint)", color: "var(--color-danger-fg)" }
          }
        >
          {state.message}
          {state.reason ? (
            <span className="font-mono"> ({state.reason})</span>
          ) : null}
        </p>
      ) : null}

      <div className="flex flex-wrap items-center gap-3">
        <button
          type="submit"
          disabled={!canSubmit}
          className="min-h-11 rounded-lg px-4 py-2 text-sm font-semibold text-on-ink disabled:cursor-not-allowed disabled:opacity-50"
          style={{
            backgroundColor:
              variant === "danger" ? "var(--color-danger-text)" : disabled ? "var(--color-admin-ink-disabled)" : "var(--color-admin-ink)"
          }}
        >
          {pending ? "Đang xử lý…" : (confirmText ?? label)}
        </button>
        {disabled && disabledHint ? (
          <span className="text-[11px]" style={{ color: "var(--color-admin-ink-tertiary)" }}>
            {disabledHint}
          </span>
        ) : null}
      </div>

      <ConfirmModal
        open={confirming}
        body={confirmContent.body}
        confirmText={confirmContent.confirmText}
        cancelText={confirmContent.cancelText}
        pending={pending}
        onCancel={() => setConfirming(false)}
        onConfirm={() => {
          // The modal confirms; the form submits through the SAME
          // `formAction`, so the idempotency key is unchanged and a retry
          // after a network failure still replays the same command.
          setConfirming(false);
          confirmedRef.current = true;
          formRef.current?.requestSubmit();
        }}
      />
    </form>
  );
}
