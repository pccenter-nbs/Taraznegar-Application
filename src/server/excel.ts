import ExcelJS from 'exceljs';
import type { DatabaseSync } from 'node:sqlite';

function styleHeaderRow(row: ExcelJS.Row): void {
  row.height = 28;
  row.eachCell((cell) => {
    cell.font = { name: 'Vazirmatn', size: 11, bold: true, color: { argb: 'FFFFFFFF' } };
    cell.fill = {
      type: 'pattern',
      pattern: 'solid',
      fgColor: { argb: 'FF0F766E' },
    };
    cell.alignment = { vertical: 'middle', horizontal: 'center' };
    cell.border = {
      top: { style: 'thin', color: { argb: 'FFCBD5E1' } },
      bottom: { style: 'thin', color: { argb: 'FFCBD5E1' } },
      left: { style: 'thin', color: { argb: 'FFCBD5E1' } },
      right: { style: 'thin', color: { argb: 'FFCBD5E1' } },
    };
  });
}

function addRtlSheet(wb: ExcelJS.Workbook, name: string): ExcelJS.Worksheet {
  const ws = wb.addWorksheet(name, {
    views: [{ rightToLeft: true, state: 'frozen', ySplit: 1 }],
  });
  return ws;
}

const DOC_TYPE_FA: Record<string, string> = {
  manual: 'سند دستی',
  sales_invoice: 'فاکتور فروش',
  purchase_invoice: 'فاکتور خرید',
  receipt: 'دریافت وجه',
  payment: 'پرداخت وجه',
  opening: 'سند افتتاحیه',
};

const ACCOUNT_TYPE_FA: Record<string, string> = {
  asset: 'دارایی',
  liability: 'بدهی',
  equity: 'سرمایه',
  revenue: 'درآمد',
  expense: 'هزینه',
};

const INVOICE_STATUS_FA: Record<string, string> = {
  unpaid: 'پرداخت‌نشده',
  partial: 'پرداخت جزئی',
  paid: 'تسویه‌شده',
};

export async function generateFullExcelBuffer(db: DatabaseSync): Promise<Buffer> {
  const wb = new ExcelJS.Workbook();
  wb.creator = 'ترازنگار';
  wb.created = new Date();

  // Sheet 1: Trial Balance (تراز آزمایشی)
  const wsTrial = addRtlSheet(wb, 'تراز آزمایشی');
  wsTrial.columns = [
    { header: 'کد حساب', key: 'code', width: 14 },
    { header: 'عنوان حساب', key: 'name', width: 32 },
    { header: 'گروه', key: 'type', width: 14 },
    { header: 'گردش بدهکار', key: 'total_debit', width: 20 },
    { header: 'گردش بستانکار', key: 'total_credit', width: 20 },
    { header: 'مانده بدهکار', key: 'rem_debit', width: 20 },
    { header: 'مانده بستانکار', key: 'rem_credit', width: 20 },
  ];
  styleHeaderRow(wsTrial.getRow(1));

  const trialRows = db
    .prepare(
      `SELECT a.code, a.name, a.type,
              COALESCE(SUM(CASE WHEN v.status = 'posted' THEN vl.debit ELSE 0 END), 0) AS total_debit,
              COALESCE(SUM(CASE WHEN v.status = 'posted' THEN vl.credit ELSE 0 END), 0) AS total_credit
       FROM accounts a
       LEFT JOIN voucher_lines vl ON vl.account_id = a.id
       LEFT JOIN vouchers v ON v.id = vl.voucher_id
       GROUP BY a.id
       ORDER BY a.code ASC`
    )
    .all() as Array<{
    code: string;
    name: string;
    type: string;
    total_debit: number;
    total_credit: number;
  }>;

  for (const r of trialRows) {
    const diff = r.total_debit - r.total_credit;
    const row = wsTrial.addRow({
      code: r.code,
      name: r.name,
      type: ACCOUNT_TYPE_FA[r.type] || r.type,
      total_debit: r.total_debit,
      total_credit: r.total_credit,
      rem_debit: diff > 0 ? diff : 0,
      rem_credit: diff < 0 ? Math.abs(diff) : 0,
    });
    ['total_debit', 'total_credit', 'rem_debit', 'rem_credit'].forEach((k) => {
      row.getCell(k).numFmt = '#,##0';
    });
  }

  // Sheet 2: Journal Lines (دفتر روزنامه)
  const wsJournal = addRtlSheet(wb, 'دفتر روزنامه');
  wsJournal.columns = [
    { header: 'شماره سند', key: 'voucher_no', width: 12 },
    { header: 'تاریخ', key: 'jalali_date', width: 14 },
    { header: 'نوع', key: 'doc_type', width: 16 },
    { header: 'کد حساب', key: 'account_code', width: 12 },
    { header: 'عنوان حساب', key: 'account_name', width: 28 },
    { header: 'طرف حساب', key: 'party_name', width: 24 },
    { header: 'بدهکار', key: 'debit', width: 18 },
    { header: 'بستانکار', key: 'credit', width: 18 },
    { header: 'شرح آرتیکل', key: 'line_desc', width: 36 },
    { header: 'شرح سند', key: 'voucher_desc', width: 36 },
  ];
  styleHeaderRow(wsJournal.getRow(1));

  const journalRows = db
    .prepare(
      `SELECT v.voucher_no, v.jalali_date, v.doc_type, v.description AS voucher_desc,
              a.code AS account_code, a.name AS account_name,
              COALESCE(p.name, '-') AS party_name,
              vl.debit, vl.credit, vl.line_desc
       FROM voucher_lines vl
       JOIN vouchers v ON v.id = vl.voucher_id
       JOIN accounts a ON a.id = vl.account_id
       LEFT JOIN parties p ON p.id = vl.party_id
       ORDER BY v.jalali_date DESC, v.voucher_no DESC, vl.id ASC`
    )
    .all() as Array<Record<string, string | number>>;

  for (const r of journalRows) {
    const row = wsJournal.addRow({
      ...r,
      doc_type: DOC_TYPE_FA[String(r.doc_type)] || r.doc_type,
    });
    row.getCell('debit').numFmt = '#,##0';
    row.getCell('credit').numFmt = '#,##0';
  }

  // Sheet 3: Invoices (فاکتورها)
  const wsInv = addRtlSheet(wb, 'فاکتورها');
  wsInv.columns = [
    { header: 'شماره فاکتور', key: 'invoice_no', width: 16 },
    { header: 'نوع', key: 'kind', width: 12 },
    { header: 'تاریخ', key: 'jalali_date', width: 14 },
    { header: 'طرف حساب', key: 'party_name', width: 28 },
    { header: 'جمع کل', key: 'subtotal', width: 18 },
    { header: 'تخفیف', key: 'discount', width: 14 },
    { header: 'مالیات', key: 'tax_amount', width: 16 },
    { header: 'مبلغ نهایی', key: 'total', width: 18 },
    { header: 'پرداخت‌شده', key: 'paid_amount', width: 18 },
    { header: 'وضعیت', key: 'status', width: 16 },
  ];
  styleHeaderRow(wsInv.getRow(1));

  const invRows = db
    .prepare(
      `SELECT i.invoice_no, i.kind, i.jalali_date, p.name AS party_name,
              i.subtotal, i.discount, i.tax_amount, i.total, i.paid_amount, i.status
       FROM invoices i
       JOIN parties p ON p.id = i.party_id
       ORDER BY i.jalali_date DESC, i.id DESC`
    )
    .all() as Array<Record<string, string | number>>;

  for (const r of invRows) {
    const row = wsInv.addRow({
      ...r,
      kind: r.kind === 'sale' ? 'فروش' : 'خرید',
      status: INVOICE_STATUS_FA[String(r.status)] || r.status,
    });
    ['subtotal', 'discount', 'tax_amount', 'total', 'paid_amount'].forEach((k) => {
      row.getCell(k).numFmt = '#,##0';
    });
  }

  // Sheet 4: Parties (طرف حساب‌ها)
  const wsParties = addRtlSheet(wb, 'طرف حساب‌ها');
  wsParties.columns = [
    { header: 'کد', key: 'code', width: 12 },
    { header: 'نام طرف حساب', key: 'name', width: 28 },
    { header: 'نوع', key: 'kind', width: 14 },
    { header: 'تلفن', key: 'phone', width: 18 },
    { header: 'شناسه/کد ملی', key: 'national_id', width: 18 },
    { header: 'بدهکار', key: 'total_debit', width: 18 },
    { header: 'بستانکار', key: 'total_credit', width: 18 },
    { header: 'مانده خالص', key: 'balance', width: 18 },
  ];
  styleHeaderRow(wsParties.getRow(1));

  const partyRows = db
    .prepare(
      `SELECT p.code, p.name, p.kind, p.phone, p.national_id,
              COALESCE(SUM(CASE WHEN v.status = 'posted' THEN vl.debit ELSE 0 END), 0) AS total_debit,
              COALESCE(SUM(CASE WHEN v.status = 'posted' THEN vl.credit ELSE 0 END), 0) AS total_credit
       FROM parties p
       LEFT JOIN voucher_lines vl ON vl.party_id = p.id
       LEFT JOIN vouchers v ON v.id = vl.voucher_id
       GROUP BY p.id
       ORDER BY p.code ASC`
    )
    .all() as Array<{
    code: string;
    name: string;
    kind: string;
    phone: string;
    national_id: string;
    total_debit: number;
    total_credit: number;
  }>;

  for (const r of partyRows) {
    const kindFa = r.kind === 'customer' ? 'مشتری' : r.kind === 'vendor' ? 'تامین‌کننده' : 'مشتری و تامین‌کننده';
    const row = wsParties.addRow({
      ...r,
      kind: kindFa,
      balance: r.total_debit - r.total_credit,
    });
    ['total_debit', 'total_credit', 'balance'].forEach((k) => {
      row.getCell(k).numFmt = '#,##0';
    });
  }

  const out = await wb.xlsx.writeBuffer();
  return Buffer.from(out);
}

export async function generateSearchExcelBuffer(
  rows: Array<{
    voucher_no: number;
    jalali_date: string;
    doc_type: string;
    account_code: string;
    account_name: string;
    party_name: string | null;
    debit: number;
    credit: number;
    line_desc: string;
    voucher_desc: string;
  }>
): Promise<Buffer> {
  const wb = new ExcelJS.Workbook();
  wb.creator = 'ترازنگار';
  const ws = addRtlSheet(wb, 'نتایج جستجو');
  ws.columns = [
    { header: 'شماره سند', key: 'voucher_no', width: 12 },
    { header: 'تاریخ', key: 'jalali_date', width: 14 },
    { header: 'نوع', key: 'doc_type', width: 16 },
    { header: 'کد حساب', key: 'account_code', width: 12 },
    { header: 'عنوان حساب', key: 'account_name', width: 26 },
    { header: 'طرف حساب', key: 'party_name', width: 24 },
    { header: 'بدهکار', key: 'debit', width: 18 },
    { header: 'بستانکار', key: 'credit', width: 18 },
    { header: 'شرح آرتیکل', key: 'line_desc', width: 32 },
    { header: 'شرح سند', key: 'voucher_desc', width: 32 },
  ];
  styleHeaderRow(ws.getRow(1));

  for (const r of rows) {
    const row = ws.addRow({
      ...r,
      doc_type: DOC_TYPE_FA[r.doc_type] || r.doc_type,
      party_name: r.party_name || '-',
    });
    row.getCell('debit').numFmt = '#,##0';
    row.getCell('credit').numFmt = '#,##0';
  }

  const out = await wb.xlsx.writeBuffer();
  return Buffer.from(out);
}
