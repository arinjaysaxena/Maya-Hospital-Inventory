import type { Role, Schedule } from "../contracts/common";

export type PayMode = "cash" | "upi" | "card";

export type Staff = {
  id: string;
  name: string;
  role: Role;
  discountLimitBp: number;
  active: boolean;
};

export type Product = {
  id: string;
  name: string;
  salt: string;
  strength: string;
  manufacturer: string;
  form: string;
  packSize: number;
  unit: string;
  hsn: string;
  gstRateBp: number;
  schedule: Schedule;
  minUnits: number;
  rack: string;
};

export type Batch = {
  id: string;
  productId: string;
  batchNo: string;
  expiry: string;
  mrpPaise: number;
  purchaseRatePaise: number;
  quarantined: boolean;
};

export type MovementType =
  | "opening"
  | "purchase"
  | "sale"
  | "sale_return"
  | "sale_cancel"
  | "tab_issue"
  | "tab_return"
  | "transfer_out"
  | "transfer_in"
  | "adjustment";

export type Movement = {
  id: string;
  batchId: string;
  storeId: string;
  qty: number;
  type: MovementType;
  ref: string;
  at: string;
  by: string;
};

export type Patient = { name: string; phone?: string; uhid?: string; address?: string };
export type Prescriber = { name: string; regNo?: string };

export type InvoiceLine = {
  id: string;
  productId: string;
  batchId: string;
  qty: number;
  packSize: number;
  mrpPaise: number;
  gstRateBp: number;
  grossPaise: number;
  discountPaise: number;
  taxablePaise: number;
  cgstPaise: number;
  sgstPaise: number;
  lineTotalPaise: number;
};

export type Invoice = {
  id: string;
  no: string;
  at: string;
  by: string;
  patient: Patient;
  doctor?: Prescriber;
  lines: InvoiceLine[];
  totals: {
    grossPaise: number;
    discountPaise: number;
    taxablePaise: number;
    cgstPaise: number;
    sgstPaise: number;
    roundOffPaise: number;
    payablePaise: number;
  };
  payments: { mode: PayMode; amountPaise: number }[];
  cancelled?: { reason: string; at: string; by: string };
};

export type CreditNote = {
  id: string;
  no: string;
  invoiceId: string;
  at: string;
  by: string;
  reason: string;
  mode: PayMode;
  refundPaise: number;
  lines: {
    invoiceLineId: string;
    qty: number;
    refundPaise: number;
    taxablePaise: number;
    cgstPaise: number;
    sgstPaise: number;
  }[];
};

export type Supplier = { id: string; name: string; gstin: string; licence: string; phone: string; termsDays: number };

export type Grn = {
  id: string;
  supplierId: string;
  invoiceNo: string;
  invoiceDate: string;
  at: string;
  by: string;
  lines: {
    productId: string;
    batchId: string;
    packs: number;
    freePacks: number;
    ratePaise: number;
    taxablePaise: number;
    gstPaise: number;
  }[];
  taxablePaise: number;
  gstPaise: number;
  totalPaise: number;
};

export type Adjustment = {
  id: string;
  batchId: string;
  storeId: string;
  qty: number;
  reason: string;
  note: string;
  valuePaise: number;
  status: "pending" | "posted" | "rejected";
  at: string;
  by: string;
  decidedBy?: string;
};

export type Package = {
  id: string;
  name: string;
  pricePaise: number;
  alertPct: number;
  kit: { productId: string; qty: number }[];
};

export type Tab = {
  id: string;
  no: string;
  patient: Patient;
  packageId: string;
  doctor: string;
  ward: string;
  openedAt: string;
  closedAt?: string;
  /** Negative quantity = returned. */
  lines: { id: string; productId: string; batchId: string; qty: number; valuePaise: number; at: string; by: string }[];
};

export type Shift = {
  id: string;
  openedAt: string;
  by: string;
  openingPaise: number;
  closed?: { at: string; counted: Record<PayMode, number>; expected: Record<PayMode, number>; note: string };
};

export type HeldBill = { id: string; at: string; label: string; draft: BillDraft };

export type DraftLine = { key: string; productId: string; batchId: string; qty: string; by: "pack" | "unit"; discount: string };
export type BillDraft = {
  patient: { name: string; phone: string; uhid: string; address: string };
  doctor: { name: string; regNo: string };
  lines: DraftLine[];
};

export type AuditEntry = { id: string; at: string; by: string; action: string; detail: string };

export type DemoState = {
  version: number;
  seededAt: string;
  currentStaffId: string;
  staff: Staff[];
  stores: { id: string; name: string }[];
  settings: {
    gstin: string;
    licence: string;
    footer: string;
    returnWindowDays: number;
    approvalAbovePaise: number;
  };
  series: Record<string, number>;
  products: Product[];
  batches: Batch[];
  movements: Movement[];
  invoices: Invoice[];
  creditNotes: CreditNote[];
  suppliers: Supplier[];
  grns: Grn[];
  adjustments: Adjustment[];
  packages: Package[];
  tabs: Tab[];
  shifts: Shift[];
  held: HeldBill[];
  audit: AuditEntry[];
};
