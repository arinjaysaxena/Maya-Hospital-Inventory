import { z } from "zod";
import {
  ExpiryMonth,
  GstRateBp,
  Id,
  IsoTime,
  Paise,
  PaymentMode,
  Schedule,
  SignedPaise,
  Units,
} from "./common";

/* ───────────────────────── Phase 1 payloads ───────────────────────── */

export const InvoiceLine = z.object({
  line_id: Id,
  product_id: Id,
  requested_product_id: Id.optional(),
  batch_id: Id,
  qty_units: Units,
  pack_size: z.number().int().positive(),
  mrp_paise: Paise,
  discount_paise: Paise,
  taxable_paise: Paise,
  gst_rate_bp: GstRateBp,
  cgst_paise: Paise,
  sgst_paise: Paise,
  line_total_paise: Paise,
});

export const InvoiceCreate = z.object({
  invoice_id: Id,
  invoice_no: z.string().min(1),
  series_id: Id,
  counter_id: Id,
  invoice_time: IsoTime,
  patient: z.object({
    uhid: z.string().optional(),
    walkin_id: Id.optional(),
    name: z.string().min(1),
    phone: z.string().optional(),
    address: z.string().optional(),
  }),
  doctor: z.object({ name: z.string().min(1), reg_no: z.string().optional() }).optional(),
  prescriber: z.object({ name: z.string().min(1), reg_no: z.string().min(1) }).optional(),
  lines: z.array(InvoiceLine).min(1),
  totals: z.object({
    gross_paise: Paise,
    discount_paise: Paise,
    taxable_paise: Paise,
    cgst_paise: Paise,
    sgst_paise: Paise,
    round_off_paise: SignedPaise,
    payable_paise: Paise,
  }),
  payments: z
    .array(
      z.object({
        payment_id: Id,
        mode: PaymentMode,
        amount_paise: Paise,
        reference: z.string().optional(),
      }),
    )
    .min(1),
  cash_tendered_paise: Paise.optional(),
  whatsapp_consent: z.boolean(),
});

export const CreditNoteCreate = z.object({
  credit_note_id: Id,
  credit_note_no: z.string().min(1),
  invoice_id: Id,
  reason: z.string().min(3),
  lines: z
    .array(
      z.object({
        line_id: Id,
        invoice_line_id: Id,
        qty_units: Units,
        refund_paise: Paise,
        taxable_paise: Paise,
        cgst_paise: Paise,
        sgst_paise: Paise,
      }),
    )
    .min(1),
  refund: z.object({ mode: PaymentMode, amount_paise: Paise }),
});

export const GrnCreate = z.object({
  grn_id: Id,
  supplier_id: Id,
  supplier_invoice_no: z.string().min(1),
  supplier_invoice_date: z.iso.date(),
  po_id: Id.optional(),
  store_id: Id,
  lines: z
    .array(
      z.object({
        line_id: Id,
        product_id: Id,
        batch: z.object({
          batch_id: Id,
          batch_no: z.string().min(1),
          expiry: ExpiryMonth,
          mrp_paise: Paise,
        }),
        qty_units: Units,
        free_qty_units: z.number().int().nonnegative(),
        purchase_rate_paise: Paise,
        discount_paise: Paise,
        gst_rate_bp: GstRateBp,
      }),
    )
    .min(1),
  totals: z.object({ taxable_paise: Paise, gst_paise: Paise, total_paise: Paise }),
});

export const ProductQuickAdd = z.object({
  product_id: Id,
  name: z.string().min(1),
  composition_id: Id,
  manufacturer: z.string().optional(),
  form: z.string().min(1),
  pack_size: z.number().int().positive(),
  unit: z.string().min(1),
  hsn: z.string().regex(/^\d{4,8}$/),
  gst_rate_bp: GstRateBp,
  schedule: Schedule,
  barcode: z.string().optional(),
});

export const ShiftOpen = z.object({ shift_id: Id, counter_id: Id, opening_cash_paise: Paise });
export const ShiftClose = z.object({
  shift_id: Id,
  counted: z.object({ cash_paise: Paise, upi_paise: Paise, card_paise: Paise }),
  note: z.string().optional(),
});

export const PatientWalkin = z.object({
  walkin_id: Id,
  name: z.string().min(1),
  phone: z.string().optional(),
  address: z.string().optional(),
});

/* ───────────────────────── Command envelope ───────────────────────── */

const envelope = {
  id: Id,
  v: z.literal(1),
  seq: z.number().int().nonnegative(),
  user_id: Id,
  store_id: Id,
  device_time: IsoTime,
};

export const Command = z.discriminatedUnion("type", [
  z.object({ ...envelope, type: z.literal("invoice.create"), payload: InvoiceCreate }),
  z.object({ ...envelope, type: z.literal("credit_note.create"), payload: CreditNoteCreate }),
  z.object({ ...envelope, type: z.literal("grn.create"), payload: GrnCreate }),
  z.object({ ...envelope, type: z.literal("product.quick_add"), payload: ProductQuickAdd }),
  z.object({ ...envelope, type: z.literal("shift.open"), payload: ShiftOpen }),
  z.object({ ...envelope, type: z.literal("shift.close"), payload: ShiftClose }),
  z.object({ ...envelope, type: z.literal("patient.walkin"), payload: PatientWalkin }),
  // Phase 2: tab.open, tab.issue, tab.return, tab.close, transfer.*, adjustment.create,
  // stock_count.submit, purchase_order.create, whatsapp.queue
]);
export type Command = z.infer<typeof Command>;
export type CommandType = Command["type"];
