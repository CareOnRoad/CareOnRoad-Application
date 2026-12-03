/**
 * The `COR-…` request-code lookup.
 *
 * After the rescue menu was hidden from the sidebar (Q-01), the request code
 * became the ONLY remaining way into `/admin/quotes` and `/admin/assignments`
 * (FR-027). Both tabs need a request id, and the only admin-facing read that
 * accepts a human-readable code is
 * `GET /api/v1/admin/service-requests?request_code=COR-…`.
 *
 * The backend validates the filter as
 * `z.string().trim().min(1).max(40).optional()`, so:
 *
 *  - an EMPTY code must not be sent at all (`min(1)` → HTTP 400);
 *  - a code longer than 40 characters is rejected (`max(40)` → HTTP 400).
 *
 * Both rules are enforced here, before the request is made, so the console
 * can show a precise message instead of a backend error.
 */

/** The maximum length the backend accepts for `request_code`. */
export const REQUEST_CODE_MAX_LENGTH = 40;

/** The filters a lookup request carries. */
export type RequestCodeLookupQuery = {
  request_code?: string;
  [key: string]: string | undefined;
};

/**
 * Builds the query for a request-code lookup.
 *
 * The extra filters are kept so a lookup does not drop the surrounding page
 * state — the filters live in the URL, and the URL must stay shareable.
 *
 * @throws when the code is longer than the backend's limit.
 */
export function buildRequestCodeLookupQuery(
  requestCode: string | undefined,
  extra: RequestCodeLookupQuery = {}
): RequestCodeLookupQuery {
  const query: RequestCodeLookupQuery = { ...extra };

  const trimmed = requestCode?.trim() ?? "";

  if (!trimmed) {
    return query;
  }

  if (trimmed.length > REQUEST_CODE_MAX_LENGTH) {
    throw new Error(
      `Mã yêu cầu quá dài: tối đa ${REQUEST_CODE_MAX_LENGTH} ký tự.`
    );
  }

  query.request_code = trimmed;

  return query;
}
