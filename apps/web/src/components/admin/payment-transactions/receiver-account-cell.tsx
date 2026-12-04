"use client";

import { useState } from "react";

import { maskAccountNumber } from "@/lib/admin/payment-transactions";

/**
 * Số tài khoản NGƯỜI NHẬN, mặc định bị che.
 *
 * Số tài khoản nhận tiền của CareOnRoad là dữ liệu nhạy cảm: nó cho biết
 * tài khoản nào đang thu tiền. Nó vẫn phải hiển thị (admin cần đối chiếu
 * chuyển khoản), nhưng KHÔNG được phơi ra mặc định trong một bảng chạy
 * liên tục.
 *
 * Vì vậy số đầy đủ chỉ xuất hiện sau khi admin bấm nút con mắt, và trạng
 * thái này chỉ sống trong chính dòng đó — không phải trạng thái chung của
 * trang, để việc mở một dòng không mở tất cả.
 *
 * Tên chủ tài khoản và tên ngân hàng KHÔNG bị che: chúng không đủ để rút
 * tiền, và admin cần chúng để biết tiền vào đúng tài khoản nào.
 */
export function ReceiverAccountCell({
  accountNumber,
  accountName,
  bankName
}: {
  accountNumber?: string | undefined;
  /** Tên chủ tài khoản nhận tiền (từ env hoặc bản chụp trong DB). */
  accountName?: string | undefined;
  /** Tên ngân hàng nhận tiền (từ env hoặc bản chụp trong DB). */
  bankName?: string | undefined;
}) {
  const [revealed, setRevealed] = useState(false);

  const identity = [accountName, bankName].filter(
    (part): part is string => Boolean(part?.trim())
  );

  if (!accountNumber && identity.length === 0) {
    return (
      <span className="text-xs" style={{ color: "var(--color-admin-ink-tertiary)" }}>
        —
      </span>
    );
  }

  const label = revealed
    ? "Ẩn số tài khoản người nhận"
    : "Hiện số tài khoản người nhận";

  return (
    <span className="flex flex-col gap-0.5">
      {identity.length > 0 ? (
        <span
          className="text-xs font-semibold"
          style={{ color: "var(--color-admin-ink)" }}
        >
          {identity.join(" • ")}
        </span>
      ) : null}
      {accountNumber ? (
        <span className="flex items-center gap-2">
          <ReceiverAccountText
            accountNumber={accountNumber}
            revealed={revealed}
          />
          <button
            type="button"
            onClick={() => setRevealed((value) => !value)}
            aria-pressed={revealed}
            aria-label={label}
            title={label}
            className="inline-flex min-h-11 min-w-11 items-center justify-center rounded-lg"
            style={{
              border: "1px solid var(--color-admin-border)",
              color: "var(--color-admin-ink-muted)"
            }}
          >
            <EyeIcon revealed={revealed} />
          </button>
        </span>
      ) : null}
    </span>
  );
}

/**
 * Phần hiển thị của số tài khoản, tách khỏi phần state.
 *
 * Tách ra để "che" và "hiện" là hai kết quả quan sát được: một component
 * có state không thể kiểm chứng bằng render tĩnh, còn phần text thì có.
 */
export function ReceiverAccountText({
  accountNumber,
  revealed
}: {
  accountNumber: string;
  revealed: boolean;
}) {
  return (
    <span className="font-mono text-xs" style={{ color: "var(--color-admin-ink)" }}>
      {revealed ? accountNumber : maskAccountNumber(accountNumber)}
    </span>
  );
}

/**
 * Nút con mắt.
 *
 * Icon được vẽ bằng SVG với `stroke="currentColor"` nên nó kế thừa màu của
 * token (chứ không hardcode một mã hex).
 */
function EyeIcon({ revealed }: { revealed: boolean }) {
  return (
    <svg
      width="16"
      height="16"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      focusable="false"
    >
      {revealed ? (
        <>
          <path d="M17.94 17.94A10.07 10.07 0 0 1 12 20c-7 0-11-8-11-8a18.45 18.45 0 0 1 5.06-5.94" />
          <path d="M9.9 4.24A9.12 9.12 0 0 1 12 4c7 0 11 8 11 8a18.5 18.5 0 0 1-2.16 3.19" />
          <path d="M14.12 14.12a3 3 0 1 1-4.24-4.24" />
          <line x1="1" y1="1" x2="23" y2="23" />
        </>
      ) : (
        <>
          <path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z" />
          <circle cx="12" cy="12" r="3" />
        </>
      )}
    </svg>
  );
}
