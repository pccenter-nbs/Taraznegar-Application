export type AccountType = 'asset' | 'liability' | 'equity' | 'revenue' | 'expense';
export type PartyKind = 'customer' | 'vendor' | 'both';
export type DocType = 'manual' | 'sales_invoice' | 'purchase_invoice' | 'receipt' | 'payment' | 'opening';
export type VoucherStatus = 'draft' | 'posted';
export type InvoiceKind = 'sale' | 'purchase';
export type InvoiceStatus = 'unpaid' | 'partial' | 'paid';

export interface AuthStatus {
  initialized: boolean;
  usesEnvPasscode: boolean;
  companyName: string;
  fiscalYear: string;
  currencyUnit: string;
  taxRate: number;
}

export interface Account {
  id: number;
  code: string;
  name: string;
  type: AccountType;
  parent_code: string;
  normal_balance: 'debit' | 'credit';
  is_system: number;
  description: string;
  total_debit: number;
  total_credit: number;
}

export interface Party {
  id: number;
  code: string;
  name: string;
  kind: PartyKind;
  phone: string;
  national_id: string;
  address: string;
  credit_limit: number;
  notes: string;
  created_at: string;
  total_debit: number;
  total_credit: number;
}

export interface Product {
  id: number;
  sku: string;
  name: string;
  category: string;
  unit: string;
  buy_price: number;
  sell_price: number;
  stock: number;
  is_service: number;
  created_at: string;
}

export interface Voucher {
  id: number;
  voucher_no: number;
  jalali_date: string;
  description: string;
  doc_type: DocType;
  status: VoucherStatus;
  ref_id: number | null;
  created_at: string;
  total_debit: number;
  total_credit: number;
  line_count: number;
}

export interface VoucherLine {
  id?: number;
  voucher_id?: number;
  account_id: number;
  party_id: number | null;
  debit: number;
  credit: number;
  line_desc: string;
  account_code?: string;
  account_name?: string;
  party_name?: string | null;
}

export interface VoucherDetail extends Voucher {
  lines: VoucherLine[];
}

export interface Invoice {
  id: number;
  invoice_no: string;
  kind: InvoiceKind;
  jalali_date: string;
  due_date: string;
  party_id: number;
  party_name: string;
  party_code: string;
  subtotal: number;
  discount: number;
  tax_amount: number;
  total: number;
  paid_amount: number;
  status: InvoiceStatus;
  notes: string;
  voucher_id: number | null;
  voucher_no: number | null;
}

export interface InvoiceItem {
  id?: number;
  product_id: number | null;
  item_name: string;
  qty: number;
  unit_price: number;
  discount: number;
  line_total: number;
}

export interface InvoiceDetail extends Invoice {
  party_phone: string;
  party_address: string;
  party_national_id: string;
  items: InvoiceItem[];
}

export interface PaymentRecord {
  id: number;
  payment_no: string;
  kind: 'receipt' | 'payment';
  jalali_date: string;
  party_id: number;
  party_name: string;
  account_id: number;
  account_name: string;
  invoice_id: number | null;
  invoice_no: string | null;
  amount: number;
  method: 'cash' | 'bank' | 'pos' | 'check';
  reference_no: string;
  notes: string;
  voucher_no: number | null;
}

export interface DashboardData {
  kpis: {
    totalAssets: number;
    cashAndBank: number;
    totalRevenue: number;
    totalExpense: number;
    netProfit: number;
    totalLiabilities: number;
  };
  monthlySeries: Array<{
    month: string;
    revenue: number;
    expense: number;
  }>;
  recentVouchers: Array<{
    id: number;
    voucher_no: number;
    jalali_date: string;
    description: string;
    doc_type: DocType;
    status: VoucherStatus;
    total_amount: number;
  }>;
  unpaidInvoices: Array<{
    id: number;
    invoice_no: string;
    kind: InvoiceKind;
    jalali_date: string;
    due_date: string;
    total: number;
    paid_amount: number;
    status: InvoiceStatus;
    party_name: string;
  }>;
  counts: {
    vouchers: number;
    invoices: number;
    parties: number;
    products: number;
  };
}

export interface SearchLineResult {
  id: number;
  voucher_id: number;
  voucher_no: number;
  jalali_date: string;
  doc_type: DocType;
  status: VoucherStatus;
  voucher_desc: string;
  account_code: string;
  account_name: string;
  party_name: string | null;
  debit: number;
  credit: number;
  line_desc: string;
}

export interface SearchResponse {
  lines: SearchLineResult[];
  matchedInvoices: Array<{
    id: number;
    invoice_no: string;
    kind: InvoiceKind;
    jalali_date: string;
    total: number;
    status: InvoiceStatus;
    party_name: string;
  }>;
  matchedParties: Array<{
    id: number;
    code: string;
    name: string;
    kind: PartyKind;
    phone: string;
    national_id: string;
  }>;
  summary: {
    count: number;
    totalDebit: number;
    totalCredit: number;
  };
}
