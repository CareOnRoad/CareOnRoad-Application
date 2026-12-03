import { describe, expect, it } from "vitest";

import { serviceTypes } from "@careonroad/api-contract/enums";

import { SERVICE_TYPE_OPTIONS } from "@/lib/admin/service-types";

/**
 * Guards the admin console's `service_type` value set.
 *
 * The backend validates the filter with `z.enum(serviceTypes)`, so ANY value
 * outside that set is a **HTTP 400**. The console used to ship a hardcoded
 * `standard` option, which is not a member of the enum — an admin who picked
 * it got a rejected request and an empty screen.
 *
 * These assertions use the shared contract as the independent source of
 * truth, so the option list cannot drift from the enum again.
 */
describe("SERVICE_TYPE_OPTIONS", () => {
  it("offers exactly the values of the shared serviceTypes enum", () => {
    expect(SERVICE_TYPE_OPTIONS.map((option) => option.value)).toEqual([
      ...serviceTypes
    ]);
  });

  it("never offers the invalid `standard` value", () => {
    // The comparison is made through `string` on purpose: the typed value
    // can never be `standard` (TypeScript proves it), but the ASSERTION has
    // to survive a widening of the enum type in the future.
    const values: string[] = SERVICE_TYPE_OPTIONS.map(
      (option) => option.value
    );

    expect(values).not.toContain("standard");
  });

  it("gives every option a non-empty Vietnamese label", () => {
    for (const option of SERVICE_TYPE_OPTIONS) {
      expect(option.label.trim()).not.toBe("");
    }
  });

  it("does not repeat a value", () => {
    const values = SERVICE_TYPE_OPTIONS.map((option) => option.value);
    expect(new Set(values).size).toBe(values.length);
  });
});
