import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';

const DEFAULT_DATA_DIR = path.resolve(
  process.env.TARAZNEGAR_DATA_DIR || path.join(process.cwd(), 'data')
);

export function getDataDir(): string {
  if (!fs.existsSync(DEFAULT_DATA_DIR)) {
    fs.mkdirSync(DEFAULT_DATA_DIR, { recursive: true });
  }
  return DEFAULT_DATA_DIR;
}

export function getDbPath(): string {
  return path.resolve(getDataDir(), 'taraznegar.db');
}

let dbInstance: DatabaseSync | null = null;

export function getDb(): DatabaseSync {
  if (!dbInstance) {
    const dbPath = getDbPath();
    dbInstance = new DatabaseSync(dbPath);
    initSchemaAndSeed(dbInstance);
  }
  return dbInstance;
}

export function closeDb(): void {
  if (dbInstance) {
    dbInstance.close();
    dbInstance = null;
  }
}

export async function createConsistentSnapshot(destPath: string): Promise<void> {
  const db = getDb();
  const resolvedDest = path.resolve(destPath);
  const baseDir = getDataDir();
  if (!resolvedDest.startsWith(baseDir + path.sep)) {
    throw new Error('مسیر فایل پشتیبان نامعتبر است');
  }
  if (fs.existsSync(resolvedDest)) {
    fs.unlinkSync(resolvedDest);
  }
  db.prepare('VACUUM INTO ?').run(resolvedDest);
}

export function hashPassword(password: string, existingSalt?: string): { hash: string; salt: string } {
  const salt = existingSalt || crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, salt, 64).toString('hex');
  return { hash: derived, salt };
}

export function verifyPassword(password: string, storedHash: string, salt: string): boolean {
  const derived = crypto.scryptSync(password, salt, 64);
  const storedBuf = Buffer.from(storedHash, 'hex');
  if (derived.length !== storedBuf.length) return false;
  return crypto.timingSafeEqual(derived, storedBuf);
}

function initSchemaAndSeed(db: DatabaseSync): void {
  db.exec(`
    PRAGMA foreign_keys = ON;
    PRAGMA journal_mode = WAL;

    CREATE TABLE IF NOT EXISTS app_settings (
      key TEXT PRIMARY KEY,
      value TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS accounts (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      code TEXT NOT NULL UNIQUE,
      name TEXT NOT NULL,
      type TEXT NOT NULL CHECK(type IN ('asset','liability','equity','revenue','expense')),
      parent_code TEXT DEFAULT '',
      normal_balance TEXT NOT NULL CHECK(normal_balance IN ('debit','credit')),
      is_system INTEGER NOT NULL DEFAULT 0,
      description TEXT DEFAULT ''
    );

    CREATE TABLE IF NOT EXISTS parties (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      code TEXT NOT NULL UNIQUE,
      name TEXT NOT NULL,
      kind TEXT NOT NULL CHECK(kind IN ('customer','vendor','both')),
      phone TEXT DEFAULT '',
      national_id TEXT DEFAULT '',
      address TEXT DEFAULT '',
      credit_limit INTEGER NOT NULL DEFAULT 0,
      notes TEXT DEFAULT '',
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS products (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      sku TEXT NOT NULL UNIQUE,
      name TEXT NOT NULL,
      category TEXT DEFAULT 'عمومی',
      unit TEXT NOT NULL DEFAULT 'عدد',
      buy_price INTEGER NOT NULL DEFAULT 0,
      sell_price INTEGER NOT NULL DEFAULT 0,
      stock INTEGER NOT NULL DEFAULT 0,
      is_service INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS vouchers (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      voucher_no INTEGER NOT NULL UNIQUE,
      jalali_date TEXT NOT NULL,
      description TEXT NOT NULL,
      doc_type TEXT NOT NULL DEFAULT 'manual' CHECK(doc_type IN ('manual','sales_invoice','purchase_invoice','receipt','payment','opening')),
      status TEXT NOT NULL DEFAULT 'posted' CHECK(status IN ('draft','posted')),
      ref_id INTEGER,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS voucher_lines (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      voucher_id INTEGER NOT NULL REFERENCES vouchers(id) ON DELETE CASCADE,
      account_id INTEGER NOT NULL REFERENCES accounts(id),
      party_id INTEGER REFERENCES parties(id) ON DELETE SET NULL,
      debit INTEGER NOT NULL DEFAULT 0,
      credit INTEGER NOT NULL DEFAULT 0,
      line_desc TEXT DEFAULT ''
    );

    CREATE TABLE IF NOT EXISTS invoices (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      invoice_no TEXT NOT NULL UNIQUE,
      kind TEXT NOT NULL CHECK(kind IN ('sale','purchase')),
      jalali_date TEXT NOT NULL,
      due_date TEXT DEFAULT '',
      party_id INTEGER NOT NULL REFERENCES parties(id),
      subtotal INTEGER NOT NULL DEFAULT 0,
      discount INTEGER NOT NULL DEFAULT 0,
      tax_amount INTEGER NOT NULL DEFAULT 0,
      total INTEGER NOT NULL DEFAULT 0,
      paid_amount INTEGER NOT NULL DEFAULT 0,
      status TEXT NOT NULL DEFAULT 'unpaid' CHECK(status IN ('unpaid','partial','paid')),
      notes TEXT DEFAULT '',
      voucher_id INTEGER REFERENCES vouchers(id) ON DELETE SET NULL,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS invoice_items (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      invoice_id INTEGER NOT NULL REFERENCES invoices(id) ON DELETE CASCADE,
      product_id INTEGER REFERENCES products(id) ON DELETE SET NULL,
      item_name TEXT NOT NULL,
      qty REAL NOT NULL,
      unit_price INTEGER NOT NULL,
      discount INTEGER NOT NULL DEFAULT 0,
      line_total INTEGER NOT NULL
    );

    CREATE TABLE IF NOT EXISTS payments (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      payment_no TEXT NOT NULL UNIQUE,
      kind TEXT NOT NULL CHECK(kind IN ('receipt','payment')),
      jalali_date TEXT NOT NULL,
      party_id INTEGER NOT NULL REFERENCES parties(id),
      account_id INTEGER NOT NULL REFERENCES accounts(id),
      invoice_id INTEGER REFERENCES invoices(id) ON DELETE SET NULL,
      amount INTEGER NOT NULL,
      method TEXT NOT NULL CHECK(method IN ('cash','bank','pos','check')),
      reference_no TEXT DEFAULT '',
      notes TEXT DEFAULT '',
      voucher_id INTEGER REFERENCES vouchers(id) ON DELETE SET NULL,
      created_at TEXT NOT NULL
    );

    CREATE INDEX IF NOT EXISTS idx_vouchers_date ON vouchers(jalali_date);
    CREATE INDEX IF NOT EXISTS idx_voucher_lines_voucher ON voucher_lines(voucher_id);
    CREATE INDEX IF NOT EXISTS idx_voucher_lines_account ON voucher_lines(account_id);
    CREATE INDEX IF NOT EXISTS idx_voucher_lines_party ON voucher_lines(party_id);
    CREATE INDEX IF NOT EXISTS idx_invoices_date ON invoices(jalali_date);
    CREATE INDEX IF NOT EXISTS idx_invoices_party ON invoices(party_id);
    CREATE INDEX IF NOT EXISTS idx_payments_date ON payments(jalali_date);
  `);

  const settingsCount = db.prepare('SELECT COUNT(*) AS cnt FROM app_settings').get() as { cnt: number };
  if (settingsCount.cnt === 0) {
    const insertSetting = db.prepare('INSERT INTO app_settings (key, value) VALUES (?, ?)');
    insertSetting.run('company_name', 'شرکت بازرگانی و فناوری ترازنگار');
    insertSetting.run('fiscal_year', '1404');
    insertSetting.run('currency_unit', 'تومان');
    insertSetting.run('tax_rate', '10');
  }

  const accCount = db.prepare('SELECT COUNT(*) AS cnt FROM accounts').get() as { cnt: number };
  if (accCount.cnt === 0) {
    seedInitialData(db);
  }
}

function seedInitialData(db: DatabaseSync): void {
  const nowIso = new Date().toISOString();

  db.exec('BEGIN IMMEDIATE');
  try {
    const insertAccount = db.prepare(
      'INSERT INTO accounts (code, name, type, parent_code, normal_balance, is_system, description) VALUES (?, ?, ?, ?, ?, ?, ?)'
    );

    const accounts: Array<[string, string, string, string, string, number, string]> = [
      ['1101', 'صندوق ریالی مرکزی', 'asset', '11', 'debit', 1, 'وجه نقد موجود در صندوق شرکت'],
      ['1102', 'بانک ملت - حساب جاری', 'asset', '11', 'debit', 1, 'حساب جاری عملیاتی شماره ۴۹۲۰۱۸'],
      ['1103', 'بانک ملی - حساب پشتیبان', 'asset', '11', 'debit', 0, 'حساب سپرده و پرداخت چک‌ها'],
      ['1201', 'حساب‌های دریافتنی تجاری', 'asset', '12', 'debit', 1, 'مطالبات از مشتریان بابت فروش نسیه'],
      ['1301', 'موجودی کالای انبار', 'asset', '13', 'debit', 1, 'ارزش ریالی موجودی کالاهای آماده فروش'],
      ['1401', 'اثاثیه و تجهیزات اداری', 'asset', '14', 'debit', 0, 'سیستم‌های رایانه‌ای و تجهیزات دفتر'],
      ['2101', 'حساب‌های پرداختنی تجاری', 'liability', '21', 'credit', 1, 'بدهی به تامین‌کنندگان و فروشندگان'],
      ['2201', 'مالیات بر ارزش افزوده پرداختنی', 'liability', '22', 'credit', 1, 'خالص مالیات بر ارزش افزوده مودی'],
      ['3101', 'سرمایه اولیه شرکت', 'equity', '31', 'credit', 1, 'سرمایه ثبت‌شده سهامداران'],
      ['4101', 'درآمد فروش کالا', 'revenue', '41', 'credit', 1, 'درآمد حاصل از فروش محصولات'],
      ['4102', 'درآمد ارائه خدمات و پشتیبانی', 'revenue', '41', 'credit', 1, 'درآمد قراردادهای فنی و مشاوره'],
      ['5101', 'بهای تمام‌شده کالای فروش‌رفته', 'expense', '51', 'debit', 1, 'هزینه خرید کالاهای فروش‌رفته'],
      ['5201', 'هزینه اجاره و تاسیسات دفتر', 'expense', '52', 'debit', 0, 'اجاره ماهانه، برق، اینترنت و تلفن'],
      ['5202', 'هزینه حقوق و دستمزد پرسنل', 'expense', '52', 'debit', 0, 'حقوق ماهانه، بیمه و مزایا'],
      ['5203', 'هزینه بازاریابی و حمل‌ونقل', 'expense', '52', 'debit', 0, 'تبلیغات، ارسال مرسولات و ایاب‌وذهاب'],
    ];

    const accountIdByCode = new Map<string, number>();
    for (const acc of accounts) {
      const res = insertAccount.run(...acc);
      accountIdByCode.set(acc[0], Number(res.lastInsertRowid));
    }

    const insertParty = db.prepare(
      'INSERT INTO parties (code, name, kind, phone, national_id, address, credit_limit, notes, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)'
    );
    const partySeeds: Array<[string, string, string, string, string, string, number, string]> = [
      ['P-101', 'فروشگاه تجهیزات افق نوین', 'customer', '021-88451290', '14008912345', 'تهران، خیابان ولیعصر، پلاک ۴۲', 500000000, 'مشتری وفادار بخش سازمانی'],
      ['P-102', 'شرکت فناوری پیشرو پارس', 'customer', '021-44219087', '10103456789', 'تهران، شهرک غرب، بلوار دادمان', 800000000, 'قرارداد پشتیبانی سالانه'],
      ['P-103', 'بازرگانی قطعات سپهر آریا', 'vendor', '021-66703312', '10320451290', 'تهران، خیابان جمهوری، مجتمع تجاری پلاسکو', 400000000, 'تامین‌کننده اصلی سخت‌افزار'],
      ['P-104', 'صنایع دیجیتال البرز', 'both', '026-32501140', '14005567812', 'کرج، منطقه ویژه اقتصادی پیام', 350000000, 'خرید و فروش تجهیزات شبکه'],
    ];
    const partyIds: number[] = [];
    for (const p of partySeeds) {
      const res = insertParty.run(...p, nowIso);
      partyIds.push(Number(res.lastInsertRowid));
    }

    const insertProduct = db.prepare(
      'INSERT INTO products (sku, name, category, unit, buy_price, sell_price, stock, is_service, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)'
    );
    const productSeeds: Array<[string, string, string, string, number, number, number, number]> = [
      ['PRD-1001', 'لپ‌تاپ مهندسی ProBook 16', 'سخت‌افزار', 'دستگاه', 42000000, 51500000, 14, 0],
      ['PRD-1002', 'سرور رک‌مونت PowerEdge', 'تجهیزات شبکه', 'دستگاه', 118000000, 142000000, 5, 0],
      ['PRD-1003', 'پرینتر لیزری شبکه M404', 'ماشین‌های اداری', 'دستگاه', 16500000, 21000000, 18, 0],
      ['PRD-1004', 'مودم روتر فیبر نوری AX3000', 'تجهیزات شبکه', 'عدد', 4200000, 5800000, 32, 0],
      ['SRV-2001', 'خدمات نصب، راه‌اندازی و پشتیبانی سالانه', 'خدمات فنی', 'قرارداد', 0, 18500000, 0, 1],
    ];
    const productIds: number[] = [];
    for (const pr of productSeeds) {
      const res = insertProduct.run(...pr, nowIso);
      productIds.push(Number(res.lastInsertRowid));
    }

    const insertVoucher = db.prepare(
      'INSERT INTO vouchers (voucher_no, jalali_date, description, doc_type, status, ref_id, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)'
    );
    const insertLine = db.prepare(
      'INSERT INTO voucher_lines (voucher_id, account_id, party_id, debit, credit, line_desc) VALUES (?, ?, ?, ?, ?, ?)'
    );

    const acc = (code: string) => accountIdByCode.get(code)!;

    // Voucher 1: Opening Balance (1404/01/05)
    const v1 = Number(
      insertVoucher.run(1, '1404/01/05', 'سند افتتاحیه دوره مالی ۱۴۰۴ — سرمایه و دارایی‌های اولیه', 'opening', 'posted', null, nowIso).lastInsertRowid
    );
    insertLine.run(v1, acc('1101'), null, 85000000, 0, 'موجودی نقد صندوق در ابتدای دوره');
    insertLine.run(v1, acc('1102'), null, 640000000, 0, 'موجودی بانک ملت در ابتدای دوره');
    insertLine.run(v1, acc('1301'), null, 420000000, 0, 'ارزش موجودی کالای اول دوره');
    insertLine.run(v1, acc('1401'), null, 155000000, 0, 'تجهیزات و اثاثیه دفتر');
    insertLine.run(v1, acc('3101'), null, 0, 1300000000, 'ثبت سرمایه اولیه سهامداران');

    // Voucher 2: Purchase Invoice (1404/04/18)
    const v2 = Number(
      insertVoucher.run(2, '1404/04/18', 'فاکتور خرید شماره F-1404-001 از بازرگانی سپهر آریا', 'purchase_invoice', 'posted', 1, nowIso).lastInsertRowid
    );
    insertLine.run(v2, acc('1301'), null, 202000000, 0, 'ورود کالا به انبار طبق فاکتور خرید');
    insertLine.run(v2, acc('2201'), null, 20200000, 0, 'مالیات ارزش افزوده خرید');
    insertLine.run(v2, acc('2101'), partyIds[2], 0, 222200000, 'بستانکار شدن بازرگانی قطعات سپهر آریا');

    const inv1 = Number(
      db.prepare(
        'INSERT INTO invoices (invoice_no, kind, jalali_date, due_date, party_id, subtotal, discount, tax_amount, total, paid_amount, status, notes, voucher_id, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)'
      ).run('PUR-1404-001', 'purchase', '1404/04/18', '1404/05/18', partyIds[2], 202000000, 0, 20200000, 222200000, 222200000, 'paid', 'تامین تجهیزات سرور و لپ‌تاپ', v2, nowIso).lastInsertRowid
    );
    db.prepare('INSERT INTO invoice_items (invoice_id, product_id, item_name, qty, unit_price, discount, line_total) VALUES (?, ?, ?, ?, ?, ?, ?)').run(inv1, productIds[0], 'لپ‌تاپ مهندسی ProBook 16', 2, 42000000, 0, 84000000);
    db.prepare('INSERT INTO invoice_items (invoice_id, product_id, item_name, qty, unit_price, discount, line_total) VALUES (?, ?, ?, ?, ?, ?, ?)').run(inv1, productIds[1], 'سرور رک‌مونت PowerEdge', 1, 118000000, 0, 118000000);

    // Voucher 3: Payment to vendor (1404/04/22)
    const v3 = Number(
      insertVoucher.run(3, '1404/04/22', 'پرداخت وجه فاکتور خرید PUR-1404-001 از بانک ملت', 'payment', 'posted', 1, nowIso).lastInsertRowid
    );
    insertLine.run(v3, acc('2101'), partyIds[2], 222200000, 0, 'تسویه بدهی بازرگانی سپهر آریا');
    insertLine.run(v3, acc('1102'), null, 0, 222200000, 'برداشت از حساب جاری بانک ملت');
    db.prepare(
      'INSERT INTO payments (payment_no, kind, jalali_date, party_id, account_id, invoice_id, amount, method, reference_no, notes, voucher_id, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)'
    ).run('PAY-1404-001', 'payment', '1404/04/22', partyIds[2], acc('1102'), inv1, 222200000, 'bank', 'SHB-884120', 'حواله پایا بابت تسویه کامل فاکتور', v3, nowIso);

    // Voucher 4: Sales Invoice 1 (1404/06/12)
    const v4 = Number(
      insertVoucher.run(4, '1404/06/12', 'فاکتور فروش شماره SAL-1404-001 به فروشگاه افق نوین', 'sales_invoice', 'posted', 2, nowIso).lastInsertRowid
    );
    insertLine.run(v4, acc('1201'), partyIds[0], 269500000, 0, 'بدهکار شدن فروشگاه افق نوین');
    insertLine.run(v4, acc('4101'), null, 0, 245000000, 'فروش لپ‌تاپ و سرور');
    insertLine.run(v4, acc('2201'), null, 0, 24500000, 'مالیات بر ارزش افزوده فروش');

    const inv2 = Number(
      db.prepare(
        'INSERT INTO invoices (invoice_no, kind, jalali_date, due_date, party_id, subtotal, discount, tax_amount, total, paid_amount, status, notes, voucher_id, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)'
      ).run('SAL-1404-001', 'sale', '1404/06/12', '1404/07/12', partyIds[0], 245000000, 0, 24500000, 269500000, 180000000, 'partial', 'تحویل حضوری در محل مشتری', v4, nowIso).lastInsertRowid
    );
    db.prepare('INSERT INTO invoice_items (invoice_id, product_id, item_name, qty, unit_price, discount, line_total) VALUES (?, ?, ?, ?, ?, ?, ?)').run(inv2, productIds[0], 'لپ‌تاپ مهندسی ProBook 16', 2, 51500000, 0, 103000000);
    db.prepare('INSERT INTO invoice_items (invoice_id, product_id, item_name, qty, unit_price, discount, line_total) VALUES (?, ?, ?, ?, ?, ?, ?)').run(inv2, productIds[1], 'سرور رک‌مونت PowerEdge', 1, 142000000, 0, 142000000);

    // Voucher 5: Receipt from customer (1404/06/25)
    const v5 = Number(
      insertVoucher.run(5, '1404/06/25', 'دریافت علی‌الحساب فاکتور SAL-1404-001 از فروشگاه افق نوین', 'receipt', 'posted', 2, nowIso).lastInsertRowid
    );
    insertLine.run(v5, acc('1102'), null, 180000000, 0, 'واریز به بانک ملت بابت فاکتور');
    insertLine.run(v5, acc('1201'), partyIds[0], 0, 180000000, 'کاهش مانده بدهی افق نوین');
    db.prepare(
      'INSERT INTO payments (payment_no, kind, jalali_date, party_id, account_id, invoice_id, amount, method, reference_no, notes, voucher_id, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)'
    ).run('REC-1404-001', 'receipt', '1404/06/25', partyIds[0], acc('1102'), inv2, 180000000, 'bank', 'TRX-550921', 'واریز قسط اول فاکتور', v5, nowIso);

    // Voucher 6: Operational Expenses (1404/07/28)
    const v6 = Number(
      insertVoucher.run(6, '1404/07/28', 'ثبت هزینه‌های حقوق، اجاره دفتر و حمل‌ونقل مهرماه', 'manual', 'posted', null, nowIso).lastInsertRowid
    );
    insertLine.run(v6, acc('5202'), null, 72000000, 0, 'حقوق و دستمزد تیم فنی و اداری');
    insertLine.run(v6, acc('5201'), null, 28000000, 0, 'اجاره و هزینه‌های جاری دفتر');
    insertLine.run(v6, acc('5203'), null, 6500000, 0, 'هزینه ارسال تجهیزات و بازاریابی');
    insertLine.run(v6, acc('1102'), null, 0, 106500000, 'پرداخت از حساب جاری بانک ملت');

    // Voucher 7: Sales Invoice 2 (1404/08/19)
    const v7 = Number(
      insertVoucher.run(7, '1404/08/19', 'فاکتور فروش و خدمات پشتیبانی به شرکت فناوری پیشرو پارس', 'sales_invoice', 'posted', 3, nowIso).lastInsertRowid
    );
    insertLine.run(v7, acc('1201'), partyIds[1], 143550000, 0, 'بدهکار شدن شرکت فناوری پیشرو پارس');
    insertLine.run(v7, acc('4101'), null, 0, 112000000, 'فروش پرینتر و مودم فیبر نوری');
    insertLine.run(v7, acc('4102'), null, 0, 18500000, 'درآمد خدمات نصب و پشتیبانی سالانه');
    insertLine.run(v7, acc('2201'), null, 0, 13050000, 'مالیات ارزش افزوده');

    const inv3 = Number(
      db.prepare(
        'INSERT INTO invoices (invoice_no, kind, jalali_date, due_date, party_id, subtotal, discount, tax_amount, total, paid_amount, status, notes, voucher_id, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)'
      ).run('SAL-1404-002', 'sale', '1404/08/19', '1404/09/19', partyIds[1], 130500000, 0, 13050000, 143550000, 0, 'unpaid', 'سررسید یک‌ماهه طبق قرارداد', v7, nowIso).lastInsertRowid
    );
    db.prepare('INSERT INTO invoice_items (invoice_id, product_id, item_name, qty, unit_price, discount, line_total) VALUES (?, ?, ?, ?, ?, ?, ?)').run(inv3, productIds[2], 'پرینتر لیزری شبکه M404', 4, 21000000, 0, 84000000);
    db.prepare('INSERT INTO invoice_items (invoice_id, product_id, item_name, qty, unit_price, discount, line_total) VALUES (?, ?, ?, ?, ?, ?, ?)').run(inv3, productIds[3], 'مودم روتر فیبر نوری AX3000', 5, 5800000, 200000, 28000000);
    db.prepare('INSERT INTO invoice_items (invoice_id, product_id, item_name, qty, unit_price, discount, line_total) VALUES (?, ?, ?, ?, ?, ?, ?)').run(inv3, productIds[4], 'خدمات نصب، راه‌اندازی و پشتیبانی سالانه', 1, 18500000, 0, 18500000);

    // Voucher 8: November / Azar expenses & cash sale (1404/09/10)
    const v8 = Number(
      insertVoucher.run(8, '1404/09/10', 'فروش نقدی تجهیزات به صنایع دیجیتال البرز و تسویه نقدی', 'sales_invoice', 'posted', 4, nowIso).lastInsertRowid
    );
    insertLine.run(v8, acc('1201'), partyIds[3], 69520000, 0, 'بدهکار شدن صنایع دیجیتال البرز');
    insertLine.run(v8, acc('4101'), null, 0, 63200000, 'فروش لپ‌تاپ و مودم');
    insertLine.run(v8, acc('2201'), null, 0, 6320000, 'مالیات ارزش افزوده');

    const inv4 = Number(
      db.prepare(
        'INSERT INTO invoices (invoice_no, kind, jalali_date, due_date, party_id, subtotal, discount, tax_amount, total, paid_amount, status, notes, voucher_id, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)'
      ).run('SAL-1404-003', 'sale', '1404/09/10', '1404/09/10', partyIds[3], 63200000, 0, 6320000, 69520000, 69520000, 'paid', 'تسویه کامل در محل', v8, nowIso).lastInsertRowid
    );
    db.prepare('INSERT INTO invoice_items (invoice_id, product_id, item_name, qty, unit_price, discount, line_total) VALUES (?, ?, ?, ?, ?, ?, ?)').run(inv4, productIds[0], 'لپ‌تاپ مهندسی ProBook 16', 1, 51500000, 0, 51500000);
    db.prepare('INSERT INTO invoice_items (invoice_id, product_id, item_name, qty, unit_price, discount, line_total) VALUES (?, ?, ?, ?, ?, ?, ?)').run(inv4, productIds[3], 'مودم روتر فیبر نوری AX3000', 2, 5850000, 0, 11700000);

    const v9 = Number(
      insertVoucher.run(9, '1404/09/10', 'دریافت وجه نقدی فاکتور SAL-1404-003 به صندوق', 'receipt', 'posted', 4, nowIso).lastInsertRowid
    );
    insertLine.run(v9, acc('1101'), null, 69520000, 0, 'واریز به صندوق ریالی');
    insertLine.run(v9, acc('1201'), partyIds[3], 0, 69520000, 'تسویه فاکتور صنایع دیجیتال البرز');
    db.prepare(
      'INSERT INTO payments (payment_no, kind, jalali_date, party_id, account_id, invoice_id, amount, method, reference_no, notes, voucher_id, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)'
    ).run('REC-1404-002', 'receipt', '1404/09/10', partyIds[3], acc('1101'), inv4, 69520000, 'pos', 'POS-99104', 'پرداخت کارتخوان', v9, nowIso);

    // Voucher 10: Azar Salaries & Rent (1404/09/14)
    const v10 = Number(
      insertVoucher.run(10, '1404/09/14', 'پرداخت حقوق آذرماه و اجاره دفتر مرکزی', 'manual', 'posted', null, nowIso).lastInsertRowid
    );
    insertLine.run(v10, acc('5202'), null, 75000000, 0, 'حقوق آذرماه پرسنل');
    insertLine.run(v10, acc('5201'), null, 28000000, 0, 'اجاره آذرماه دفتر مرکزی');
    insertLine.run(v10, acc('1102'), null, 0, 103000000, 'پرداخت از بانک ملت');

    db.exec('COMMIT');
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }
}
