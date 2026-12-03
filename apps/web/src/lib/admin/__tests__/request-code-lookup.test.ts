import { describe, expect, it } from "vitest";

import {
  buildRequestCodeLookupQuery,
  REQUEST_CODE_MAX_LENGTH
} from "@/lib/admin/request-code-lookup";

/**
 * Guards the COR- lookup that is now the ONLY entry into `/admin/quotes` and
 * `/admin/assignments` (FR-027).
 *
 * The backend serves quotes and assignments PER REQUEST. The only
 * admin-facing read that accepts a human-readable code is
 * `GET /api/v1/admin/service-requests?request_code=COR-…`, so the console
 * must:
 *
 *  1. send the code under the EXACT parameter name the backend parses
 *     (`request_code`, not `query` and not `code`);
 *  2. never send an empty code (`min(1)` → HTTP 400);
 *  3. never send a code longer than 40 characters (`max(40)` → HTTP 400);
 *  4. keep the other filters, because the filters live in the URL and the URL
 *     must stay shareable and paginatable.
 */
describe("COR- request code lookup", () => {
  it("uses the backend's parameter name", () => {
    const query = buildRequestCodeLookupQuery("COR-MOB-20260706-1");

    expect(query).toHaveProperty("request_code", "COR-MOB-20260706-1");
    expect(query).not.toHaveProperty("code");
    expect(query).not.toHaveProperty("query");
  });

  it("sends nothing for a blank code", () => {
    expect(Object.keys(buildRequestCodeLookupQuery(""))).toHaveLength(0);
    expect(Object.keys(buildRequestCodeLookupQuery("  "))).toHaveLength(0);
    expect(Object.keys(buildRequestCodeLookupQuery(undefined))).toHaveLength(0);
  });

  it("trims the code before sending it", () => {
    expect(
      buildRequestCodeLookupQuery("  COR-MOB-20260706-1  ")
    ).toHaveProperty("request_code", "COR-MOB-20260706-1");
  });

  it("guards the backend's maximum length", () => {
    expect(REQUEST_CODE_MAX_LENGTH).toBe(40);
    expect(() => buildRequestCodeLookupQuery("C".repeat(41))).toThrow(/40/);
  });

  it("keeps the other page filters", () => {
    const query = buildRequestCodeLookupQuery("COR-MOB-20260706-1", {
      cursor: "abc",
      request_id: "0d6b1f0e-0000-4000-8000-000000000001"
    });

    expect(query).toMatchObject({
      request_code: "COR-MOB-20260706-1",
      cursor: "abc",
      request_id: "0d6b1f0e-0000-4000-8000-000000000001"
    });
  });

  it("does not mutate the filters it was given", () => {
    const extra = { cursor: "abc" };

    buildRequestCodeLookupQuery("COR-MOB-20260706-1", extra);

    expect(extra).toEqual({ cursor: "abc" });
  });
});
