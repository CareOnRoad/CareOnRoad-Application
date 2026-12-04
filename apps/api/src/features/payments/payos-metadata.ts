/**
 * Helpers that turn a raw payOS webhook / payment-request response into the
 * durable transaction metadata the admin console reads.
 *
 * Two rules drive everything here:
 *
 * 1. An EMPTY string is not data. payOS returns `""` for `counterAccount*`
 *    when the sender's bank is not MB / ACB / KienlongBank. Storing `""`
 *    would be indistinguishable from "we have this field", so every empty
 *    value is normalised to `undefined` (FR-034).
 *
 * 2. `transactionDateTime` has NO timezone. payOS reports it in the
 *    merchant's local time (Asia/Ho_Chi_Minh), so it must be converted with
 *    that offset before being stored as `timestamptz` (FR-035).
 */

/** The merchant timezone every payOS timestamp is reported in. */
export const PAYOS_TIMEZONE = "Asia/Ho_Chi_Minh";

/** Offset of Asia/Ho_Chi_Minh from UTC, in minutes (UTC+7, no DST). */
const VIETNAM_UTC_OFFSET_MINUTES = 7 * 60;

/**
 * The bank / payer / reconciliation metadata a verified payOS event carries.
 *
 * Every field is optional: a provider that omits a field must not fail the
 * whole webhook.
 */
export type PayosTransactionMetadata = {
  counterAccountName?: string;
  counterAccountNumber?: string;
  counterAccountBankId?: string;
  counterAccountBankName?: string;
  receiverAccountNumber?: string;
  receiverAccountName?: string;
  receiverBankName?: string;
  transferDescription?: string;
  providerReference?: string;
  paidAt?: Date;
  transactionDatetime?: Date;
};

/**
 * Normalises a provider string: trims it and maps an empty string to
 * `undefined`.
 */
export function normalizePayosText(value: unknown): string | undefined {
  if (typeof value !== "string") return undefined;
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : undefined;
}

/**
 * Parses a payOS `transactionDateTime` (`"YYYY-MM-DD HH:mm:ss"`) into a
 * `Date`, interpreting it as Asia/Ho_Chi_Minh local time.
 *
 * The provider sends NO timezone designator, so the string is read as local
 * Vietnam time and shifted by the fixed UTC+7 offset. A value that does not
 * match the expected shape (or is not a real date) yields `undefined` rather
 * than an `Invalid Date`, so a malformed timestamp can never poison the
 * stored row.
 */
export function parsePayosTransactionDateTime(
  value: unknown
): Date | undefined {
  const text = normalizePayosText(value);
  if (!text) return undefined;
  const match = /^(\d{4})-(\d{2})-(\d{2})[ T](\d{2}):(\d{2})(?::(\d{2}))?$/.exec(
    text
  );
  if (!match) return undefined;
  const [, year, month, day, hour, minute, second] = match;
  const monthNumber = Number(month);
  const dayNumber = Number(day);
  const hourNumber = Number(hour);
  const minuteNumber = Number(minute);
  const secondNumber = Number(second ?? "0");
  // `Date.UTC` silently rolls over out-of-range values (month 13 -> next
  // year), so the components are range-checked BEFORE the conversion.
  if (
    monthNumber < 1 ||
    monthNumber > 12 ||
    dayNumber < 1 ||
    dayNumber > 31 ||
    hourNumber > 23 ||
    minuteNumber > 59 ||
    secondNumber > 59
  ) {
    return undefined;
  }
  const utcMillis =
    Date.UTC(
      Number(year),
      monthNumber - 1,
      dayNumber,
      hourNumber,
      minuteNumber,
      secondNumber
    ) -
    VIETNAM_UTC_OFFSET_MINUTES * 60_000;
  const parsed = new Date(utcMillis);
  if (Number.isNaN(parsed.getTime())) return undefined;
  return parsed;
}

/**
 * Extracts the transaction metadata from a verified payOS webhook `data`
 * object.
 *
 * `receiverAccountNumber` is NOT read from the provider — payOS never sends
 * it. It comes from the backend environment (FR-025) and is passed in.
 */
export function readPayosTransactionMetadata(
  data: Record<string, unknown>,
  options: {
    receiverAccountNumber?: string;
    receiverAccountName?: string;
    receiverBankName?: string;
    receivedAt?: Date;
  } = {}
): PayosTransactionMetadata {
  const metadata: PayosTransactionMetadata = {};

  const counterAccountName = normalizePayosText(data.counterAccountName);
  if (counterAccountName) metadata.counterAccountName = counterAccountName;

  const counterAccountNumber = normalizePayosText(data.counterAccountNumber);
  if (counterAccountNumber) metadata.counterAccountNumber = counterAccountNumber;

  const counterAccountBankId = normalizePayosText(data.counterAccountBankId);
  if (counterAccountBankId) metadata.counterAccountBankId = counterAccountBankId;

  const counterAccountBankName = normalizePayosText(data.counterAccountBankName);
  if (counterAccountBankName) {
    metadata.counterAccountBankName = counterAccountBankName;
  }

  const transferDescription = normalizePayosText(data.description);
  if (transferDescription) metadata.transferDescription = transferDescription;

  const providerReference = normalizePayosText(data.reference);
  if (providerReference) metadata.providerReference = providerReference;

  const receiverAccountNumber = normalizePayosText(
    options.receiverAccountNumber
  );
  if (receiverAccountNumber) {
    metadata.receiverAccountNumber = receiverAccountNumber;
  }

  // Tên chủ TK và ngân hàng nhận cũng đến từ env, không phải từ payOS.
  const receiverAccountName = normalizePayosText(options.receiverAccountName);
  if (receiverAccountName) {
    metadata.receiverAccountName = receiverAccountName;
  }

  const receiverBankName = normalizePayosText(options.receiverBankName);
  if (receiverBankName) {
    metadata.receiverBankName = receiverBankName;
  }

  const transactionDatetime = parsePayosTransactionDateTime(
    data.transactionDateTime
  );
  if (transactionDatetime) metadata.transactionDatetime = transactionDatetime;

  const paidAt = options.receivedAt ?? new Date();
  metadata.paidAt = paidAt;

  return metadata;
}

/**
 * A single payOS transaction row, normalised from the provider payload.
 *
 * `GET /v2/payment-requests/{id}` returns `data.transactions` as an OBJECT
 * MAP (`{"0": {...}}`), not an array — reading it with `.map()` would throw.
 */
export type PayosProviderTransaction = {
  reference?: string;
  accountNumber?: string;
  counterAccountName?: string;
  counterAccountNumber?: string;
  counterAccountBankId?: string;
  counterAccountBankName?: string;
  transactionDateTime?: string;
  amount?: number;
  description?: string;
};

/**
 * Normalises `data.transactions` into an array.
 *
 * The provider returns either an object map or an empty object for an unpaid
 * order, so the shape is probed rather than assumed.
 */
export function readPayosTransactions(value: unknown): PayosProviderTransaction[] {
  if (Array.isArray(value)) {
    return value.map(normalizePayosTransaction).filter(isPresent);
  }
  if (!value || typeof value !== "object") return [];
  return Object.values(value as Record<string, unknown>)
    .map(normalizePayosTransaction)
    .filter(isPresent);
}

function normalizePayosTransaction(value: unknown): PayosProviderTransaction | undefined {
  if (!value || typeof value !== "object" || Array.isArray(value)) return undefined;
  const record = value as Record<string, unknown>;
  const transaction: PayosProviderTransaction = {};

  const reference = normalizePayosText(record.reference);
  if (reference) transaction.reference = reference;

  const accountNumber = normalizePayosText(record.accountNumber);
  if (accountNumber) transaction.accountNumber = accountNumber;

  const counterAccountName = normalizePayosText(record.counterAccountName);
  if (counterAccountName) transaction.counterAccountName = counterAccountName;

  const counterAccountNumber = normalizePayosText(record.counterAccountNumber);
  if (counterAccountNumber) transaction.counterAccountNumber = counterAccountNumber;

  const counterAccountBankId = normalizePayosText(record.counterAccountBankId);
  if (counterAccountBankId) transaction.counterAccountBankId = counterAccountBankId;

  const counterAccountBankName = normalizePayosText(record.counterAccountBankName);
  if (counterAccountBankName) {
    transaction.counterAccountBankName = counterAccountBankName;
  }

  const transactionDateTime = normalizePayosText(record.transactionDateTime);
  if (transactionDateTime) transaction.transactionDateTime = transactionDateTime;

  const description = normalizePayosText(record.description);
  if (description) transaction.description = description;

  const amount = Number(record.amount);
  if (Number.isFinite(amount)) transaction.amount = amount;

  return transaction;
}

function isPresent(value: PayosProviderTransaction | undefined): value is PayosProviderTransaction {
  return value !== undefined;
}

/**
 * Masks an email address for storage: `rider1@gmail.com` -> `r***@gmail.com`.
 *
 * The admin console only ever needs to recognise the payer, so the local part
 * is reduced to its first character plus a fixed mask. The mask width is
 * FIXED (not proportional to the local part), so the masked value never
 * leaks the length of the original address — same convention as the existing
 * `phone_masked` (`***1234`).
 *
 * The full address stays in `auth.users`; this value is what lands in
 * `payer_email` (FR-028).
 */
export function maskEmail(email: string): string | undefined {
  const trimmed = email.trim();
  if (!trimmed) return undefined;
  const at = trimmed.lastIndexOf("@");
  if (at <= 0 || at === trimmed.length - 1) return undefined;
  const local = trimmed.slice(0, at);
  const domain = trimmed.slice(at + 1);
  return `${local.slice(0, 1)}***@${domain}`;
}
