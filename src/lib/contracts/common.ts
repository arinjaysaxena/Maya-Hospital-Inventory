import { z } from "zod";

/** Device-generated UUID for every record. */
export const Id = z.uuid();

/** Money in integer paise (₹33.60 → 3360). */
export const Paise = z.number().int().nonnegative();
/** Signed paise, e.g. round-off. */
export const SignedPaise = z.number().int();

/** GST rate in basis points: 500 = 5%, 1200 = 12%, 1800 = 18%. */
export const GstRateBp = z.number().int().min(0).max(2800);

/** Quantity in smallest units (tablets, ml, pieces). */
export const Units = z.number().int().positive();

/** Expiry month, e.g. "2027-08". */
export const ExpiryMonth = z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/);

export const IsoTime = z.iso.datetime({ offset: true });

export const Role = z.enum(["pharmacist", "storekeeper", "admin", "accountant"]);
export type Role = z.infer<typeof Role>;

export const Schedule = z.enum(["none", "H", "H1", "X", "NDPS"]);
export type Schedule = z.infer<typeof Schedule>;

export const PaymentMode = z.enum(["cash", "upi", "card"]);

export const ErrorCode = z.enum([
  "invalid_request",
  "unauthenticated",
  "forbidden_role",
  "device_revoked",
  "device_pending_approval",
  "discount_above_limit",
  "not_found",
  "conflict",
  "invoice_already_cancelled",
  "mrp_exceeded",
  "batch_expired",
  "batch_quarantined",
  "prescriber_required",
  "return_window_passed",
  "awaiting_configuration",
  "internal",
]);
export type ErrorCode = z.infer<typeof ErrorCode>;

export const ApiError = z.object({
  error: z.object({
    code: ErrorCode,
    message: z.string(),
    details: z.unknown().optional(),
  }),
});
export type ApiError = z.infer<typeof ApiError>;

export const ERROR_STATUS: Record<ErrorCode, number> = {
  invalid_request: 400,
  unauthenticated: 401,
  forbidden_role: 403,
  device_revoked: 403,
  device_pending_approval: 403,
  discount_above_limit: 403,
  not_found: 404,
  conflict: 409,
  invoice_already_cancelled: 409,
  mrp_exceeded: 422,
  batch_expired: 422,
  batch_quarantined: 422,
  prescriber_required: 422,
  return_window_passed: 422,
  awaiting_configuration: 503,
  internal: 500,
};
