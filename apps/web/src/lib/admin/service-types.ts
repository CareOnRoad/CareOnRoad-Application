import { serviceTypes, type ServiceType } from "@careonroad/api-contract/enums";

/**
 * The Vietnamese labels for the `service_type` enum.
 *
 * `serviceTypes` from the shared contract is the SOURCE OF TRUTH for the
 * values: the backend validates the admin filter with
 * `z.enum(serviceTypes)`, so any value outside that set is rejected with
 * **HTTP 400**.
 *
 * The console used to hardcode its own list, and it carried `standard` — a
 * value that is NOT in the enum. An admin who selected it got a rejected
 * request and an empty screen, with no hint of what went wrong.
 *
 * Deriving the options from the enum makes that class of bug impossible: a
 * new enum value shows up in the console automatically, and an invalid value
 * cannot be offered at all. `SERVICE_TYPE_OPTIONS` is asserted against
 * `serviceTypes` in `__tests__/service-types.test.ts`.
 */
const SERVICE_TYPE_LABELS: Record<ServiceType, string> = {
  emergency_rescue: "Cứu hộ khẩn cấp",
  mobile_repair: "Sửa chữa lưu động",
  at_home_service: "Tận nơi",
  periodic_maintenance: "Bảo dưỡng định kỳ",
  other: "Khác"
};

/** One `<option>` of a `service_type` select. */
export type ServiceTypeOption = {
  /** The value sent to the backend. */
  value: ServiceType;
  /** The label shown to the admin. */
  label: string;
};

/**
 * The `service_type` options, in the order of the shared enum.
 *
 * The order is taken from `serviceTypes` rather than hardcoded, so the select
 * always lists exactly the backend's values, in the backend's order.
 */
export const SERVICE_TYPE_OPTIONS: readonly ServiceTypeOption[] = serviceTypes.map(
  (value) => ({
    value,
    label: SERVICE_TYPE_LABELS[value]
  })
);

/**
 * The label of a `service_type` value, or the value itself when unknown.
 *
 * Used for badges and table cells, where a raw enum value is still better
 * than an empty cell.
 */
export function serviceTypeLabel(value: string): string {
  return (
    SERVICE_TYPE_OPTIONS.find((option) => option.value === value)?.label ??
    value
  );
}
