"use client";

import { useEffect, useRef } from "react";
import type { ReactNode } from "react";

/**
 * The two-step confirmation for a destructive admin action.
 *
 * FR-026 requires every dangerous command (ban a mechanic, cancel a
 * request, retry or abandon an outbox event, resolve a payment, revoke a
 * device) to be confirmed in TWO steps that state the consequence before
 * the mutation is sent.
 *
 * The modal is shared on purpose:
 *
 *  - it is NOT `window.confirm`, which cannot be styled, does not trap the
 *    focus and is blocked outright on some mobile browsers;
 *  - it reads its colours from the design tokens, so it cannot drift away
 *    from the rest of the console (FR-014).
 */
export const CONFIRM_MODAL_TITLE = "Xác nhận hành động";

/** The content of the confirmation, derived from the form's own copy. */
export type ConfirmModalContent = {
  /** The text of the confirm button — the action itself. */
  confirmText: string;
  /** The text of the cancel button. */
  cancelText: string;
  /** The body: what will happen. */
  body: string;
};

/**
 * Builds the modal content from the form's labels.
 *
 * The body names the ACTION and, when the form supplies one, its
 * CONSEQUENCE. A confirmation an admin cannot evaluate is a rubber stamp, so
 * the description is preferred over the bare label.
 *
 * Both the label and the confirm text are used when they differ: the label
 * says WHAT the command is ("Cấm kỹ thuật viên"), the confirm text says
 * WHICH button was pressed ("Cấm"). Naming only the button would leave the
 * admin guessing which record is about to be affected.
 */
export function buildConfirmModalContent({
  label,
  confirmText,
  description
}: {
  label?: string;
  confirmText?: string;
  description?: string;
}): ConfirmModalContent {
  const action = confirmText?.trim() || label?.trim() || "hành động này";
  const subject = label?.trim();

  const subjectClause =
    subject && subject !== action ? ` (${subject})` : "";

  const body = description?.trim()
    ? `${action}${subjectClause}. ${description.trim()}`
    : `Bạn sắp thực hiện: ${action}${subjectClause}. Hành động này được ghi vào nhật ký kiểm toán và không thể hoàn tác tự động.`;

  return {
    confirmText: action,
    cancelText: "Huỷ",
    body
  };
}

/**
 * A focus-trapping confirmation dialog.
 *
 * Keyboard behaviour (FR-026):
 *  - `Esc` closes the dialog;
 *  - the focus moves INTO the dialog when it opens and is trapped there
 *    while it is open, so a keyboard user cannot tab into the page behind
 *    the scrim;
 *  - the CANCEL button takes the initial focus, because "cancel" is the
 *    safe default for a destructive action.
 */
export function ConfirmModal({
  open,
  title = CONFIRM_MODAL_TITLE,
  body,
  confirmText,
  cancelText = "Huỷ",
  onConfirm,
  onCancel,
  pending = false,
  children
}: {
  open: boolean;
  title?: string;
  /** What will happen if the action is confirmed. */
  body: string;
  /** The label of the confirm button. */
  confirmText: string;
  /** The label of the cancel button. */
  cancelText?: string;
  onConfirm: () => void;
  onCancel: () => void;
  /** Disables the buttons while the mutation is in flight. */
  pending?: boolean;
  /** Extra content rendered under the body. */
  children?: ReactNode;
}) {
  const cancelRef = useRef<HTMLButtonElement>(null);
  const dialogRef = useRef<HTMLDivElement>(null);

  // Move the focus into the dialog when it opens.
  useEffect(() => {
    if (!open) return;

    cancelRef.current?.focus();
  }, [open]);

  // Close on `Esc` and trap the focus inside the dialog.
  useEffect(() => {
    if (!open) return;

    function onKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") {
        event.preventDefault();
        onCancel();
        return;
      }

      if (event.key !== "Tab") return;

      const focusable = dialogRef.current?.querySelectorAll<HTMLElement>(
        'button:not([disabled]), [href], input:not([disabled]), textarea:not([disabled]), select:not([disabled]), [tabindex]:not([tabindex="-1"])'
      );

      if (!focusable || focusable.length === 0) return;

      const first = focusable[0];
      const last = focusable[focusable.length - 1];

      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first.focus();
      }
    }

    document.addEventListener("keydown", onKeyDown);

    return () => document.removeEventListener("keydown", onKeyDown);
  }, [open, onCancel]);

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4"
      style={{ backgroundColor: "var(--color-admin-overlay)" }}
      role="presentation"
      onMouseDown={(event) => {
        // A click on the scrim dismisses the dialog; a click inside does not.
        if (event.target === event.currentTarget) onCancel();
      }}
    >
      <div
        ref={dialogRef}
        role="alertdialog"
        aria-modal="true"
        aria-labelledby="admin-confirm-modal-title"
        aria-describedby="admin-confirm-modal-body"
        className="flex w-full max-w-md flex-col gap-4 rounded-2xl p-5 shadow-lg"
        style={{
          backgroundColor: "var(--color-admin-surface-card)",
          border: "1px solid var(--color-admin-border)"
        }}
      >
        <h2
          id="admin-confirm-modal-title"
          className="text-base font-bold"
          style={{ color: "var(--color-admin-ink)" }}
        >
          {title}
        </h2>

        <p
          id="admin-confirm-modal-body"
          className="text-sm"
          style={{ color: "var(--color-admin-ink-muted)" }}
        >
          {body}
        </p>

        {children}

        <div className="flex flex-wrap justify-end gap-3">
          <button
            ref={cancelRef}
            type="button"
            onClick={onCancel}
            disabled={pending}
            className="min-h-11 rounded-lg px-4 py-2 text-sm font-semibold disabled:cursor-not-allowed disabled:opacity-50"
            style={{
              border: "1px solid var(--color-admin-border)",
              color: "var(--color-admin-ink)"
            }}
          >
            {cancelText}
          </button>
          <button
            type="button"
            onClick={onConfirm}
            disabled={pending}
            className="min-h-11 rounded-lg px-4 py-2 text-sm font-semibold text-on-ink disabled:cursor-not-allowed disabled:opacity-50"
            style={{
              backgroundColor: "var(--color-danger-strong)"
            }}
          >
            {pending ? "Đang xử lý…" : confirmText}
          </button>
        </div>
      </div>
    </div>
  );
}
