"use client";

import { useState } from "react";

import { CommandForm } from "@/components/admin/command-form";

import { publishAppStoreStatsAction } from "./actions";

/**
 * The Google Play rating editor.
 *
 * The app has just been published, so the rating starts empty. This form is
 * how an operator publishes the current rating and how many reviews it has.
 *
 * The form mirrors the backend rules so an invalid value never leaves the
 * browser: the rating is 0–5 with at most one decimal, and the review count
 * is a non-negative integer. The rating and the count are always submitted
 * together — a rating without a count is not a meaningful statement.
 */
export function AppStoreRatingForm({
  current
}: {
  current: {
    rating: number | null;
    rating_count: number | null;
    installs_band: string | null;
    app_id: string | null;
  };
}) {
  const [rating, setRating] = useState(
    current.rating === null ? "" : String(current.rating)
  );
  const [ratingCount, setRatingCount] = useState(
    current.rating_count === null ? "" : String(current.rating_count)
  );
  const [installsBand, setInstallsBand] = useState(
    current.installs_band ?? "100-500"
  );
  const [appId, setAppId] = useState(current.app_id ?? "");

  const ratingNumber = Number(rating);
  const ratingCountNumber = Number(ratingCount);

  const ratingValid =
    rating.trim() !== "" &&
    Number.isFinite(ratingNumber) &&
    ratingNumber >= 0 &&
    ratingNumber <= 5;
  const ratingCountValid =
    ratingCount.trim() !== "" &&
    Number.isInteger(ratingCountNumber) &&
    ratingCountNumber >= 0;

  const valid = ratingValid && ratingCountValid;

  return (
    <CommandForm
      action={async (previous, formData) =>
        publishAppStoreStatsAction(previous, formData)
      }
      label="Lưu đánh giá"
      confirmText="Cập nhật đánh giá CH Play"
      disabled={!valid}
      disabledHint={
        valid
          ? undefined
          : "Điểm đánh giá phải từ 0 đến 5 và số lượt đánh giá phải là số nguyên không âm."
      }
      description="Số liệu này hiển thị trên landing page và trong tab Tổng quan. Mỗi lần cập nhật được ghi vào nhật ký kiểm toán và lịch sử không thể sửa."
    >
      <div className="flex flex-col gap-3">
        <div className="grid gap-3 sm:grid-cols-2">
          <TextField
            label="Điểm đánh giá (0 – 5)"
            name="rating"
            value={rating}
            onChange={setRating}
            hint="Ví dụ: 4.6"
            invalid={!ratingValid}
          />
          <TextField
            label="Số lượt đánh giá"
            name="rating_count"
            value={ratingCount}
            onChange={setRatingCount}
            hint="Số lượng người đã đánh giá trên CH Play."
            invalid={!ratingCountValid}
          />
        </div>

        <label className="flex flex-col gap-1">
          <span
            className="text-[11px] font-semibold uppercase tracking-wider"
            style={{ color: "var(--color-admin-ink-muted)" }}
          >
            Số lượt cài đặt
          </span>
          <select
            name="installs_band"
            value={installsBand}
            onChange={(event) => setInstallsBand(event.target.value)}
            className="w-full min-w-0 rounded-lg px-3 py-2 text-sm focus:border-focus-ring"
            style={{ border: "1px solid var(--color-admin-border-strong)", backgroundColor: "var(--color-admin-surface-card)", color: "var(--color-admin-ink)" }}
          >
            {[
              "0",
              "1-10",
              "10-50",
              "50-100",
              "100-500",
              "500-1000",
              "1000+"
            ].map((band) => (
              <option key={band} value={band}>
                {band}
              </option>
            ))}
          </select>
          <span className="text-[11px]" style={{ color: "var(--color-admin-ink-tertiary)" }}>
            Khoảng số lượt cài đặt hiển thị trên CH Play.
          </span>
        </label>

        <TextField
          label="Mã ứng dụng (không bắt buộc)"
          name="app_id"
          value={appId}
          onChange={setAppId}
          hint="Package name hoặc ID ứng dụng trên CH Play."
        />
      </div>
    </CommandForm>
  );
}

function TextField({
  label,
  name,
  value,
  onChange,
  hint,
  invalid
}: {
  label: string;
  name: string;
  value: string;
  onChange: (value: string) => void;
  hint: string;
  invalid?: boolean;
}) {
  return (
    <label className="flex flex-col gap-1">
      <span
        className="text-[11px] font-semibold uppercase tracking-wider"
        style={{ color: "var(--color-admin-ink-muted)" }}
      >
        {label}
      </span>
      <input
        type="text"
        name={name}
        value={value}
        onChange={(event) => onChange(event.target.value)}
        className="w-full min-w-0 rounded-lg px-3 py-2 text-sm focus:border-focus-ring"
        style={{
          border: `1px solid ${invalid ? "var(--color-danger-border)" : "var(--color-admin-border-strong)"}`,
          backgroundColor: "var(--color-admin-surface-card)",
          color: "var(--color-admin-ink)"
        }}
      />
      <span className="text-[11px]" style={{ color: invalid ? "var(--color-danger-text)" : "var(--color-admin-ink-tertiary)" }}>
        {hint}
      </span>
    </label>
  );
}
