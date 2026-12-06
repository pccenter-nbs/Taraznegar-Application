import fs from 'node:fs';
import path from 'node:path';
import http from 'node:http';
import crypto from 'node:crypto';
import express, { type Request, type Response, type NextFunction } from 'express';
import dotenv from 'dotenv';
import { ZipArchive } from 'archiver';
import { DatabaseSync } from 'node:sqlite';
import {
  getDb,
  closeDb,
  getDataDir,
  getDbPath,
  createConsistentSnapshot,
  hashPassword,
  verifyPassword,
} from './src/server/db.ts';
import { generateFullExcelBuffer, generateSearchExcelBuffer } from './src/server/excel.ts';
import { getTodayJalali, normalizeJalaliDate, toEnglishDigits } from './src/lib/jalali.ts';

dotenv.config();

const PORT = process.env.PORT !== undefined ? Number(process.env.PORT) : 3000;
const SESSION_SECRET = process.env.SESSION_SECRET || crypto.randomBytes(32).toString('hex');
const TOKEN_TTL_MS = 24 * 60 * 60 * 1000;

interface AuthTokenPayload {
  sub: string;
  iat: number;
  exp: number;
}

function signToken(sub: string): string {
  const now = Date.now();
  const payload: AuthTokenPayload = { sub, iat: now, exp: now + TOKEN_TTL_MS };
  const encoded = Buffer.from(JSON.stringify(payload)).toString('base64url');
  const sig = crypto.createHmac('sha256', SESSION_SECRET).update(encoded).digest('base64url');
  return `${encoded}.${sig}`;
}

function verifyToken(token: string): AuthTokenPayload | null {
  const parts = token.split('.');
  if (parts.length !== 2) return null;
  const [encoded, sig] = parts;
  const expected = crypto.createHmac('sha256', SESSION_SECRET).update(encoded).digest('base64url');
  const sigBuf = Buffer.from(sig);
  const expBuf = Buffer.from(expected);
  if (sigBuf.length !== expBuf.length || !crypto.timingSafeEqual(sigBuf, expBuf)) {
    return null;
  }
  try {
    const parsed = JSON.parse(Buffer.from(encoded, 'base64url').toString('utf8')) as AuthTokenPayload;
    if (!parsed.exp || Date.now() > parsed.exp) return null;
    return parsed;
  } catch {
    return null;
  }
}

function getSetting(key: string): string | null {
  const db = getDb();
  const row = db.prepare('SELECT value FROM app_settings WHERE key = ?').get(key) as { value: string } | undefined;
  return row ? row.value : null;
}

function setSetting(key: string, value: string): void {
  const db = getDb();
  db.prepare(
    'INSERT INTO app_settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value'
  ).run(key, value);
}

function requireAuth(req: Request, res: Response, next: NextFunction): void {
  const header = req.headers.authorization;
  if (!header || !header.startsWith('Bearer ')) {
    res.status(401).json({ error: 'احراز هویت الزامی است' });
    return;
  }
  const token = header.slice(7).trim();
  const payload = verifyToken(token);
  if (!payload) {
    res.status(401).json({ error: 'نشست کاربری منقضی یا نامعتبر است' });
    return;
  }
  next();
}

function getAccountByCode(code: string): { id: number; code: string; name: string } {
  const db = getDb();
  const row = db.prepare('SELECT id, code, name FROM accounts WHERE code = ?').get(code) as
    | { id: number; code: string; name: string }
    | undefined;
  if (!row) {
    throw new Error(`حساب استاندارد با کد ${code} یافت نشد`);
  }
  return row;
}

function getNextVoucherNo(): number {
  const db = getDb();
  const row = db.prepare('SELECT COALESCE(MAX(voucher_no), 0) AS max_no FROM vouchers').get() as {
    max_no: number;
  };
  return row.max_no + 1;
}

function sanitizeSearchLike(q: string): string {
  const clean = toEnglishDigits(q.trim());
  return `%${clean.replace(/[%_\\]/g, '\\$&')}%`;
}

async function startServer() {
  // Ensure SQLite schema is initialized on boot
  getDb();

  const app = express();
  app.use(express.json({ limit: '25mb' }));

  // --- Auth Endpoints ---
  app.get('/api/auth/status', (_req, res) => {
    const envPasscode = process.env.ADMIN_PASSCODE?.trim();
    const storedHash = getSetting('admin_password_hash');
    const initialized = Boolean(envPasscode || storedHash);
    res.json({
      initialized,
      usesEnvPasscode: Boolean(envPasscode),
      companyName: getSetting('company_name') || 'شرکت ترازنگار',
      fiscalYear: getSetting('fiscal_year') || '1404',
      currencyUnit: getSetting('currency_unit') || 'تومان',
      taxRate: Number(getSetting('tax_rate') || '10'),
    });
  });

  app.post('/api/auth/setup', (req, res) => {
    const envPasscode = process.env.ADMIN_PASSCODE?.trim();
    const existingHash = getSetting('admin_password_hash');
    if (envPasscode || existingHash) {
      res.status(409).json({ error: 'سیستم قبلاً راه‌اندازی شده است. لطفاً وارد شوید.' });
      return;
    }
    const { password, companyName, fiscalYear, currencyUnit } = req.body as {
      password?: string;
      companyName?: string;
      fiscalYear?: string;
      currencyUnit?: string;
    };
    if (!password || typeof password !== 'string' || password.length < 4) {
      res.status(400).json({ error: 'رمز عبور باید حداقل ۴ کاراکتر باشد' });
      return;
    }

    const { hash, salt } = hashPassword(password);
    const db = getDb();
    db.exec('BEGIN IMMEDIATE');
    try {
      setSetting('admin_password_hash', hash);
      setSetting('admin_salt', salt);
      if (companyName && companyName.trim()) setSetting('company_name', companyName.trim());
      if (fiscalYear && fiscalYear.trim()) setSetting('fiscal_year', toEnglishDigits(fiscalYear.trim()));
      if (currencyUnit === 'ریال' || currencyUnit === 'تومان') setSetting('currency_unit', currencyUnit);
      db.exec('COMMIT');
    } catch (err) {
      db.exec('ROLLBACK');
      res.status(500).json({ error: 'خطا در ذخیره تنظیمات اولیه' });
      return;
    }

    res.json({ token: signToken('admin') });
  });

  app.post('/api/auth/login', (req, res) => {
    const { password } = req.body as { password?: string };
    if (!password || typeof password !== 'string') {
      res.status(400).json({ error: 'رمز عبور را وارد کنید' });
      return;
    }

    const envPasscode = process.env.ADMIN_PASSCODE?.trim();
    if (envPasscode) {
      const a = Buffer.from(password);
      const b = Buffer.from(envPasscode);
      if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
        res.status(401).json({ error: 'رمز عبور نادرست است' });
        return;
      }
      res.json({ token: signToken('admin') });
      return;
    }

    const storedHash = getSetting('admin_password_hash');
    const salt = getSetting('admin_salt');
    if (!storedHash || !salt) {
      res.status(400).json({ error: 'ابتدا راه‌اندازی اولیه را تکمیل کنید' });
      return;
    }
    if (!verifyPassword(password, storedHash, salt)) {
      res.status(401).json({ error: 'رمز عبور نادرست است' });
      return;
    }
    res.json({ token: signToken('admin') });
  });

  app.post('/api/auth/change-password', requireAuth, (req, res) => {
    if (process.env.ADMIN_PASSCODE?.trim()) {
      res.status(400).json({ error: 'رمز عبور از طریق متغیر محیطی مدیریت می‌شود' });
      return;
    }
    const { currentPassword, newPassword } = req.body as {
      currentPassword?: string;
      newPassword?: string;
    };
    if (!currentPassword || !newPassword || newPassword.length < 4) {
      res.status(400).json({ error: 'رمز عبور جدید باید حداقل ۴ کاراکتر باشد' });
      return;
    }
    const storedHash = getSetting('admin_password_hash');
    const salt = getSetting('admin_salt');
    if (!storedHash || !salt || !verifyPassword(currentPassword, storedHash, salt)) {
      res.status(401).json({ error: 'رمز عبور فعلی صحیح نیست' });
      return;
    }
    const updated = hashPassword(newPassword);
    setSetting('admin_password_hash', updated.hash);
    setSetting('admin_salt', updated.salt);
    res.json({ ok: true });
  });

  // --- Settings ---
  app.get('/api/settings', requireAuth, (_req, res) => {
    res.json({
      companyName: getSetting('company_name') || 'شرکت ترازنگار',
      fiscalYear: getSetting('fiscal_year') || '1404',
      currencyUnit: getSetting('currency_unit') || 'تومان',
      taxRate: Number(getSetting('tax_rate') || '10'),
      dbPath: getDbPath(),
    });
  });

  app.put('/api/settings', requireAuth, (req, res) => {
    const { companyName, fiscalYear, currencyUnit, taxRate } = req.body as {
      companyName?: string;
      fiscalYear?: string;
      currencyUnit?: string;
      taxRate?: number;
    };
    if (companyName && companyName.trim()) setSetting('company_name', companyName.trim());
    if (fiscalYear && fiscalYear.trim()) setSetting('fiscal_year', toEnglishDigits(fiscalYear.trim()));
    if (currencyUnit === 'ریال' || currencyUnit === 'تومان') setSetting('currency_unit', currencyUnit);
    if (typeof taxRate === 'number' && taxRate >= 0 && taxRate <= 50) {
      setSetting('tax_rate', String(taxRate));
    }
    res.json({ ok: true });
  });

  // --- Dashboard ---
  app.get('/api/dashboard', requireAuth, (_req, res) => {
    const db = getDb();

    const accountSums = db
      .prepare(
        `SELECT a.type,
                COALESCE(SUM(CASE WHEN v.status = 'posted' THEN vl.debit ELSE 0 END), 0) AS debit,
                COALESCE(SUM(CASE WHEN v.status = 'posted' THEN vl.credit ELSE 0 END), 0) AS credit
         FROM accounts a
         LEFT JOIN voucher_lines vl ON vl.account_id = a.id
         LEFT JOIN vouchers v ON v.id = vl.voucher_id
         GROUP BY a.type`
      )
      .all() as Array<{ type: string; debit: number; credit: number }>;

    const totals: Record<string, number> = {
      asset: 0,
      liability: 0,
      equity: 0,
      revenue: 0,
      expense: 0,
    };
    for (const row of accountSums) {
      if (row.type === 'asset' || row.type === 'expense') {
        totals[row.type] = row.debit - row.credit;
      } else {
        totals[row.type] = row.credit - row.debit;
      }
    }

    const cashBank = db
      .prepare(
        `SELECT COALESCE(SUM(vl.debit - vl.credit), 0) AS cash_total
         FROM voucher_lines vl
         JOIN vouchers v ON v.id = vl.voucher_id
         JOIN accounts a ON a.id = vl.account_id
         WHERE v.status = 'posted' AND a.code IN ('1101', '1102', '1103')`
      )
      .get() as { cash_total: number };

    const monthlyRows = db
      .prepare(
        `SELECT SUBSTR(v.jalali_date, 6, 2) AS month,
                COALESCE(SUM(CASE WHEN a.type = 'revenue' THEN vl.credit - vl.debit ELSE 0 END), 0) AS revenue,
                COALESCE(SUM(CASE WHEN a.type = 'expense' THEN vl.debit - vl.credit ELSE 0 END), 0) AS expense
         FROM voucher_lines vl
         JOIN vouchers v ON v.id = vl.voucher_id
         JOIN accounts a ON a.id = vl.account_id
         WHERE v.status = 'posted'
         GROUP BY SUBSTR(v.jalali_date, 6, 2)
         ORDER BY month ASC`
      )
      .all() as Array<{ month: string; revenue: number; expense: number }>;

    const recentVouchers = db
      .prepare(
        `SELECT v.id, v.voucher_no, v.jalali_date, v.description, v.doc_type, v.status,
                COALESCE(SUM(vl.debit), 0) AS total_amount
         FROM vouchers v
         LEFT JOIN voucher_lines vl ON vl.voucher_id = v.id
         GROUP BY v.id
         ORDER BY v.jalali_date DESC, v.voucher_no DESC
         LIMIT 6`
      )
      .all();

    const unpaidInvoices = db
      .prepare(
        `SELECT i.id, i.invoice_no, i.kind, i.jalali_date, i.due_date, i.total, i.paid_amount, i.status,
                p.name AS party_name
         FROM invoices i
         JOIN parties p ON p.id = i.party_id
         WHERE i.status != 'paid'
         ORDER BY i.jalali_date DESC
         LIMIT 6`
      )
      .all();

    const counts = db
      .prepare(
        `SELECT
          (SELECT COUNT(*) FROM vouchers) AS vouchers,
          (SELECT COUNT(*) FROM invoices) AS invoices,
          (SELECT COUNT(*) FROM parties) AS parties,
          (SELECT COUNT(*) FROM products) AS products`
      )
      .get();

    res.json({
      kpis: {
        totalAssets: totals.asset,
        cashAndBank: cashBank.cash_total,
        totalRevenue: totals.revenue,
        totalExpense: totals.expense,
        netProfit: totals.revenue - totals.expense,
        totalLiabilities: totals.liability,
      },
      monthlySeries: monthlyRows,
      recentVouchers,
      unpaidInvoices,
      counts,
    });
  });

  // --- Accounts (Chart of Accounts) ---
  app.get('/api/accounts', requireAuth, (_req, res) => {
    const db = getDb();
    const rows = db
      .prepare(
        `SELECT a.*,
                COALESCE(SUM(CASE WHEN v.status = 'posted' THEN vl.debit ELSE 0 END), 0) AS total_debit,
                COALESCE(SUM(CASE WHEN v.status = 'posted' THEN vl.credit ELSE 0 END), 0) AS total_credit
         FROM accounts a
         LEFT JOIN voucher_lines vl ON vl.account_id = a.id
         LEFT JOIN vouchers v ON v.id = vl.voucher_id
         GROUP BY a.id
         ORDER BY a.code ASC`
      )
      .all();
    res.json(rows);
  });

  app.post('/api/accounts', requireAuth, (req, res) => {
    const { code, name, type, description } = req.body as {
      code?: string;
      name?: string;
      type?: string;
      description?: string;
    };
    const cleanCode = toEnglishDigits(String(code || '').trim());
    if (!cleanCode || !name?.trim()) {
      res.status(400).json({ error: 'کد و عنوان حساب الزامی است' });
      return;
    }
    if (!type || !['asset', 'liability', 'equity', 'revenue', 'expense'].includes(type)) {
      res.status(400).json({ error: 'نوع حساب نامعتبر است' });
      return;
    }
    const normalBalance = type === 'asset' || type === 'expense' ? 'debit' : 'credit';
    const db = getDb();
    try {
      const result = db
        .prepare(
          'INSERT INTO accounts (code, name, type, parent_code, normal_balance, is_system, description) VALUES (?, ?, ?, ?, ?, 0, ?)'
        )
        .run(cleanCode, name.trim(), type, cleanCode.slice(0, 2), normalBalance, (description || '').trim());
      res.status(201).json({ id: Number(result.lastInsertRowid) });
    } catch {
      res.status(409).json({ error: 'کد حساب تکراری است' });
    }
  });

  app.delete('/api/accounts/:id', requireAuth, (req, res) => {
    const id = Number(req.params.id);
    const db = getDb();
    const acc = db.prepare('SELECT is_system FROM accounts WHERE id = ?').get(id) as
      | { is_system: number }
      | undefined;
    if (!acc) {
      res.status(404).json({ error: 'حساب یافت نشد' });
      return;
    }
    if (acc.is_system === 1) {
      res.status(400).json({ error: 'حساب‌های پایه سیستم قابل حذف نیستند' });
      return;
    }
    const used = db.prepare('SELECT COUNT(*) AS cnt FROM voucher_lines WHERE account_id = ?').get(id) as {
      cnt: number;
    };
    if (used.cnt > 0) {
      res.status(400).json({ error: 'این حساب دارای گردش مالی است و قابل حذف نیست' });
      return;
    }
    db.prepare('DELETE FROM accounts WHERE id = ?').run(id);
    res.json({ ok: true });
  });

  // --- Parties ---
  app.get('/api/parties', requireAuth, (_req, res) => {
    const db = getDb();
    const rows = db
      .prepare(
        `SELECT p.*,
                COALESCE(SUM(CASE WHEN v.status = 'posted' THEN vl.debit ELSE 0 END), 0) AS total_debit,
                COALESCE(SUM(CASE WHEN v.status = 'posted' THEN vl.credit ELSE 0 END), 0) AS total_credit
         FROM parties p
         LEFT JOIN voucher_lines vl ON vl.party_id = p.id
         LEFT JOIN vouchers v ON v.id = vl.voucher_id
         GROUP BY p.id
         ORDER BY p.id DESC`
      )
      .all();
    res.json(rows);
  });

  app.post('/api/parties', requireAuth, (req, res) => {
    const { code, name, kind, phone, nationalId, address, creditLimit, notes } = req.body as Record<
      string,
      unknown
    >;
    if (!String(name || '').trim()) {
      res.status(400).json({ error: 'نام طرف حساب الزامی است' });
      return;
    }
    const validKind = ['customer', 'vendor', 'both'].includes(String(kind)) ? String(kind) : 'customer';
    const db = getDb();
    const nextNumRow = db.prepare('SELECT COALESCE(MAX(id), 100) + 101 AS nxt FROM parties').get() as {
      nxt: number;
    };
    const finalCode = String(code || `P-${nextNumRow.nxt}`).trim();
    try {
      const result = db
        .prepare(
          'INSERT INTO parties (code, name, kind, phone, national_id, address, credit_limit, notes, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)'
        )
        .run(
          finalCode,
          String(name).trim(),
          validKind,
          toEnglishDigits(String(phone || '').trim()),
          toEnglishDigits(String(nationalId || '').trim()),
          String(address || '').trim(),
          Math.max(0, Number(creditLimit || 0)),
          String(notes || '').trim(),
          new Date().toISOString()
        );
      res.status(201).json({ id: Number(result.lastInsertRowid) });
    } catch {
      res.status(409).json({ error: 'کد طرف حساب تکراری است' });
    }
  });

  app.put('/api/parties/:id', requireAuth, (req, res) => {
    const id = Number(req.params.id);
    const { name, kind, phone, nationalId, address, creditLimit, notes } = req.body as Record<string, unknown>;
    if (!String(name || '').trim()) {
      res.status(400).json({ error: 'نام طرف حساب الزامی است' });
      return;
    }
    const validKind = ['customer', 'vendor', 'both'].includes(String(kind)) ? String(kind) : 'customer';
    const db = getDb();
    db.prepare(
      'UPDATE parties SET name = ?, kind = ?, phone = ?, national_id = ?, address = ?, credit_limit = ?, notes = ? WHERE id = ?'
    ).run(
      String(name).trim(),
      validKind,
      toEnglishDigits(String(phone || '').trim()),
      toEnglishDigits(String(nationalId || '').trim()),
      String(address || '').trim(),
      Math.max(0, Number(creditLimit || 0)),
      String(notes || '').trim(),
      id
    );
    res.json({ ok: true });
  });

  app.delete('/api/parties/:id', requireAuth, (req, res) => {
    const id = Number(req.params.id);
    const db = getDb();
    const usedInv = db.prepare('SELECT COUNT(*) AS cnt FROM invoices WHERE party_id = ?').get(id) as { cnt: number };
    const usedLines = db.prepare('SELECT COUNT(*) AS cnt FROM voucher_lines WHERE party_id = ?').get(id) as {
      cnt: number;
    };
    if (usedInv.cnt > 0 || usedLines.cnt > 0) {
      res.status(400).json({ error: 'این طرف حساب دارای فاکتور یا گردش مالی است و قابل حذف نیست' });
      return;
    }
    db.prepare('DELETE FROM parties WHERE id = ?').run(id);
    res.json({ ok: true });
  });

  // --- Products & Services ---
  app.get('/api/products', requireAuth, (_req, res) => {
    const db = getDb();
    const rows = db.prepare('SELECT * FROM products ORDER BY id DESC').all();
    res.json(rows);
  });

  app.post('/api/products', requireAuth, (req, res) => {
    const { sku, name, category, unit, buyPrice, sellPrice, stock, isService } = req.body as Record<
      string,
      unknown
    >;
    if (!String(name || '').trim()) {
      res.status(400).json({ error: 'نام کالا یا خدمت الزامی است' });
      return;
    }
    const db = getDb();
    const nxt = (db.prepare('SELECT COALESCE(MAX(id), 0) + 1001 AS n FROM products').get() as { n: number }).n;
    const finalSku = String(sku || `PRD-${nxt}`).trim();
    try {
      const result = db
        .prepare(
          'INSERT INTO products (sku, name, category, unit, buy_price, sell_price, stock, is_service, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)'
        )
        .run(
          finalSku,
          String(name).trim(),
          String(category || 'عمومی').trim(),
          String(unit || 'عدد').trim(),
          Math.max(0, Number(buyPrice || 0)),
          Math.max(0, Number(sellPrice || 0)),
          isService ? 0 : Math.max(0, Number(stock || 0)),
          isService ? 1 : 0,
          new Date().toISOString()
        );
      res.status(201).json({ id: Number(result.lastInsertRowid) });
    } catch {
      res.status(409).json({ error: 'کد کالا (SKU) تکراری است' });
    }
  });

  app.put('/api/products/:id', requireAuth, (req, res) => {
    const id = Number(req.params.id);
    const { name, category, unit, buyPrice, sellPrice, stock, isService } = req.body as Record<string, unknown>;
    if (!String(name || '').trim()) {
      res.status(400).json({ error: 'نام کالا یا خدمت الزامی است' });
      return;
    }
    const db = getDb();
    db.prepare(
      'UPDATE products SET name = ?, category = ?, unit = ?, buy_price = ?, sell_price = ?, stock = ?, is_service = ? WHERE id = ?'
    ).run(
      String(name).trim(),
      String(category || 'عمومی').trim(),
      String(unit || 'عدد').trim(),
      Math.max(0, Number(buyPrice || 0)),
      Math.max(0, Number(sellPrice || 0)),
      isService ? 0 : Math.max(0, Number(stock || 0)),
      isService ? 1 : 0,
      id
    );
    res.json({ ok: true });
  });

  app.delete('/api/products/:id', requireAuth, (req, res) => {
    const id = Number(req.params.id);
    const db = getDb();
    db.prepare('DELETE FROM products WHERE id = ?').run(id);
    res.json({ ok: true });
  });

  // --- Journal Vouchers (Double-Entry) ---
  app.get('/api/vouchers', requireAuth, (_req, res) => {
    const db = getDb();
    const rows = db
      .prepare(
        `SELECT v.*,
                COALESCE(SUM(vl.debit), 0) AS total_debit,
                COALESCE(SUM(vl.credit), 0) AS total_credit,
                COUNT(vl.id) AS line_count
         FROM vouchers v
         LEFT JOIN voucher_lines vl ON vl.voucher_id = v.id
         GROUP BY v.id
         ORDER BY v.jalali_date DESC, v.voucher_no DESC`
      )
      .all();
    res.json(rows);
  });

  app.get('/api/vouchers/:id', requireAuth, (req, res) => {
    const id = Number(req.params.id);
    const db = getDb();
    const voucher = db.prepare('SELECT * FROM vouchers WHERE id = ?').get(id);
    if (!voucher) {
      res.status(404).json({ error: 'سند یافت نشد' });
      return;
    }
    const lines = db
      .prepare(
        `SELECT vl.*, a.code AS account_code, a.name AS account_name, p.name AS party_name
         FROM voucher_lines vl
         JOIN accounts a ON a.id = vl.account_id
         LEFT JOIN parties p ON p.id = vl.party_id
         WHERE vl.voucher_id = ?
         ORDER BY vl.id ASC`
      )
      .all(id);
    res.json({ ...voucher, lines });
  });

  app.post('/api/vouchers', requireAuth, (req, res) => {
    const { jalaliDate, description, status, lines } = req.body as {
      jalaliDate?: string;
      description?: string;
      status?: string;
      lines?: Array<{
        accountId: number;
        partyId?: number | null;
        debit: number;
        credit: number;
        lineDesc?: string;
      }>;
    };

    if (!description?.trim() || !Array.isArray(lines) || lines.length < 2) {
      res.status(400).json({ error: 'شرح سند و حداقل دو آرتیکل بدهکار/بستانکار الزامی است' });
      return;
    }

    const cleanDate = normalizeJalaliDate(jalaliDate || getTodayJalali());
    const finalStatus = status === 'draft' ? 'draft' : 'posted';

    let sumDebit = 0;
    let sumCredit = 0;
    for (const l of lines) {
      const d = Math.max(0, Math.round(Number(l.debit || 0)));
      const c = Math.max(0, Math.round(Number(l.credit || 0)));
      if ((d > 0 && c > 0) || (d === 0 && c === 0)) {
        res.status(400).json({ error: 'هر ردیف سند باید دقیقاً دارای مبلغ بدهکار یا بستانکار باشد' });
        return;
      }
      sumDebit += d;
      sumCredit += c;
    }

    if (finalStatus === 'posted' && sumDebit !== sumCredit) {
      res.status(400).json({ error: 'برای قطعی کردن سند، جمع بدهکار و بستانکار باید برابر باشد' });
      return;
    }

    const db = getDb();
    db.exec('BEGIN IMMEDIATE');
    try {
      const vNo = getNextVoucherNo();
      const vRes = db
        .prepare(
          'INSERT INTO vouchers (voucher_no, jalali_date, description, doc_type, status, ref_id, created_at) VALUES (?, ?, ?, ?, ?, NULL, ?)'
        )
        .run(vNo, cleanDate, description.trim(), 'manual', finalStatus, new Date().toISOString());
      const voucherId = Number(vRes.lastInsertRowid);

      const insertLine = db.prepare(
        'INSERT INTO voucher_lines (voucher_id, account_id, party_id, debit, credit, line_desc) VALUES (?, ?, ?, ?, ?, ?)'
      );
      for (const l of lines) {
        insertLine.run(
          voucherId,
          Number(l.accountId),
          l.partyId ? Number(l.partyId) : null,
          Math.max(0, Math.round(Number(l.debit || 0))),
          Math.max(0, Math.round(Number(l.credit || 0))),
          String(l.lineDesc || '').trim()
        );
      }

      db.exec('COMMIT');
      res.status(201).json({ id: voucherId, voucherNo: vNo });
    } catch (err) {
      db.exec('ROLLBACK');
      res.status(400).json({ error: 'خطا در ثبت سند حسابداری؛ لطفاً حساب‌ها را بررسی کنید' });
    }
  });

  app.put('/api/vouchers/:id', requireAuth, (req, res) => {
    const id = Number(req.params.id);
    const { jalaliDate, description, status, lines } = req.body as {
      jalaliDate?: string;
      description?: string;
      status?: string;
      lines?: Array<{
        accountId: number;
        partyId?: number | null;
        debit: number;
        credit: number;
        lineDesc?: string;
      }>;
    };

    const db = getDb();
    const existing = db.prepare('SELECT doc_type FROM vouchers WHERE id = ?').get(id) as
      | { doc_type: string }
      | undefined;
    if (!existing) {
      res.status(404).json({ error: 'سند یافت نشد' });
      return;
    }
    if (existing.doc_type !== 'manual' && existing.doc_type !== 'opening') {
      res.status(400).json({ error: 'اسناد مکانیزه فاکتور و دریافت/پرداخت از بخش مربوطه مدیریت می‌شوند' });
      return;
    }
    if (!description?.trim() || !Array.isArray(lines) || lines.length < 2) {
      res.status(400).json({ error: 'شرح سند و حداقل دو آرتیکل الزامی است' });
      return;
    }

    const finalStatus = status === 'draft' ? 'draft' : 'posted';
    let sumDebit = 0;
    let sumCredit = 0;
    for (const l of lines) {
      const d = Math.max(0, Math.round(Number(l.debit || 0)));
      const c = Math.max(0, Math.round(Number(l.credit || 0)));
      if ((d > 0 && c > 0) || (d === 0 && c === 0)) {
        res.status(400).json({ error: 'هر ردیف باید فقط بدهکار یا بستانکار داشته باشد' });
        return;
      }
      sumDebit += d;
      sumCredit += c;
    }
    if (finalStatus === 'posted' && sumDebit !== sumCredit) {
      res.status(400).json({ error: 'جمع بدهکار و بستانکار تراز نیست' });
      return;
    }

    db.exec('BEGIN IMMEDIATE');
    try {
      db.prepare('UPDATE vouchers SET jalali_date = ?, description = ?, status = ? WHERE id = ?').run(
        normalizeJalaliDate(jalaliDate || getTodayJalali()),
        description.trim(),
        finalStatus,
        id
      );
      db.prepare('DELETE FROM voucher_lines WHERE voucher_id = ?').run(id);
      const insertLine = db.prepare(
        'INSERT INTO voucher_lines (voucher_id, account_id, party_id, debit, credit, line_desc) VALUES (?, ?, ?, ?, ?, ?)'
      );
      for (const l of lines) {
        insertLine.run(
          id,
          Number(l.accountId),
          l.partyId ? Number(l.partyId) : null,
          Math.max(0, Math.round(Number(l.debit || 0))),
          Math.max(0, Math.round(Number(l.credit || 0))),
          String(l.lineDesc || '').trim()
        );
      }
      db.exec('COMMIT');
      res.json({ ok: true });
    } catch {
      db.exec('ROLLBACK');
      res.status(400).json({ error: 'خطا در بروزرسانی سند' });
    }
  });

  app.delete('/api/vouchers/:id', requireAuth, (req, res) => {
    const id = Number(req.params.id);
    const db = getDb();
    const existing = db.prepare('SELECT doc_type FROM vouchers WHERE id = ?').get(id) as
      | { doc_type: string }
      | undefined;
    if (!existing) {
      res.status(404).json({ error: 'سند یافت نشد' });
      return;
    }
    if (existing.doc_type !== 'manual') {
      res.status(400).json({ error: 'اسناد مکانیزه را باید از طریق حذف فاکتور یا تراکنش مالی حذف کنید' });
      return;
    }
    db.prepare('DELETE FROM vouchers WHERE id = ?').run(id);
    res.json({ ok: true });
  });

  // --- Invoices (Sales & Purchase + Auto Double-Entry Voucher) ---
  app.get('/api/invoices', requireAuth, (_req, res) => {
    const db = getDb();
    const rows = db
      .prepare(
        `SELECT i.*, p.name AS party_name, p.code AS party_code, v.voucher_no
         FROM invoices i
         JOIN parties p ON p.id = i.party_id
         LEFT JOIN vouchers v ON v.id = i.voucher_id
         ORDER BY i.jalali_date DESC, i.id DESC`
      )
      .all();
    res.json(rows);
  });

  app.get('/api/invoices/:id', requireAuth, (req, res) => {
    const id = Number(req.params.id);
    const db = getDb();
    const invoice = db
      .prepare(
        `SELECT i.*, p.name AS party_name, p.code AS party_code, p.phone AS party_phone, p.address AS party_address, p.national_id AS party_national_id
         FROM invoices i
         JOIN parties p ON p.id = i.party_id
         WHERE i.id = ?`
      )
      .get(id);
    if (!invoice) {
      res.status(404).json({ error: 'فاکتور یافت نشد' });
      return;
    }
    const items = db.prepare('SELECT * FROM invoice_items WHERE invoice_id = ? ORDER BY id ASC').all(id);
    res.json({ ...invoice, items });
  });

  app.post('/api/invoices', requireAuth, (req, res) => {
    const { kind, jalaliDate, dueDate, partyId, discount, taxRate, paidNow, paymentAccountId, notes, items } =
      req.body as {
        kind: 'sale' | 'purchase';
        jalaliDate?: string;
        dueDate?: string;
        partyId: number;
        discount?: number;
        taxRate?: number;
        paidNow?: number;
        paymentAccountId?: number;
        notes?: string;
        items: Array<{
          productId?: number | null;
          itemName: string;
          qty: number;
          unitPrice: number;
          discount?: number;
        }>;
      };

    if ((kind !== 'sale' && kind !== 'purchase') || !partyId || !Array.isArray(items) || items.length === 0) {
      res.status(400).json({ error: 'اطلاعات فاکتور و حداقل یک ردیف کالا/خدمت الزامی است' });
      return;
    }

    const db = getDb();
    const party = db.prepare('SELECT id, name FROM parties WHERE id = ?').get(Number(partyId)) as
      | { id: number; name: string }
      | undefined;
    if (!party) {
      res.status(400).json({ error: 'طرف حساب انتخاب‌شده معتبر نیست' });
      return;
    }

    const cleanDate = normalizeJalaliDate(jalaliDate || getTodayJalali());
    const cleanDue = dueDate ? normalizeJalaliDate(dueDate) : cleanDate;

    let subtotal = 0;
    const preparedItems = items.map((it) => {
      const qty = Math.max(0.01, Number(it.qty || 1));
      const unitPrice = Math.max(0, Math.round(Number(it.unitPrice || 0)));
      const itemDisc = Math.max(0, Math.round(Number(it.discount || 0)));
      const lineTotal = Math.max(0, Math.round(qty * unitPrice - itemDisc));
      subtotal += lineTotal;
      return {
        productId: it.productId ? Number(it.productId) : null,
        itemName: String(it.itemName || 'کالا').trim(),
        qty,
        unitPrice,
        discount: itemDisc,
        lineTotal,
      };
    });

    const headerDiscount = Math.max(0, Math.round(Number(discount || 0)));
    const taxable = Math.max(0, subtotal - headerDiscount);
    const rate = Math.max(0, Math.min(50, Number(taxRate ?? 10)));
    const taxAmount = Math.round((taxable * rate) / 100);
    const total = taxable + taxAmount;
    const paid = Math.min(total, Math.max(0, Math.round(Number(paidNow || 0))));
    const status = paid === 0 ? 'unpaid' : paid >= total ? 'paid' : 'partial';

    db.exec('BEGIN IMMEDIATE');
    try {
      const countRow = db.prepare('SELECT COUNT(*) + 1 AS n FROM invoices WHERE kind = ?').get(kind) as { n: number };
      const prefix = kind === 'sale' ? 'SAL' : 'PUR';
      const fiscal = getSetting('fiscal_year') || '1404';
      const invoiceNo = `${prefix}-${fiscal}-${String(countRow.n + 100)}`;

      // Generate automatic double-entry voucher
      const vNo = getNextVoucherNo();
      const docType = kind === 'sale' ? 'sales_invoice' : 'purchase_invoice';
      const vDesc =
        kind === 'sale'
          ? `فاکتور فروش ${invoiceNo} به ${party.name}`
          : `فاکتور خرید ${invoiceNo} از ${party.name}`;
      const vRes = db
        .prepare(
          'INSERT INTO vouchers (voucher_no, jalali_date, description, doc_type, status, ref_id, created_at) VALUES (?, ?, ?, ?, ?, NULL, ?)'
        )
        .run(vNo, cleanDate, vDesc, docType, 'posted', new Date().toISOString());
      const voucherId = Number(vRes.lastInsertRowid);

      const insertLine = db.prepare(
        'INSERT INTO voucher_lines (voucher_id, account_id, party_id, debit, credit, line_desc) VALUES (?, ?, ?, ?, ?, ?)'
      );
      const vatAcc = getAccountByCode('2201');

      if (kind === 'sale') {
        const arAcc = getAccountByCode('1201');
        const revAcc = getAccountByCode('4101');
        insertLine.run(voucherId, arAcc.id, party.id, total, 0, `بدهکار بابت فاکتور ${invoiceNo}`);
        insertLine.run(voucherId, revAcc.id, null, 0, taxable, `فروش خالص فاکتور ${invoiceNo}`);
        if (taxAmount > 0) {
          insertLine.run(voucherId, vatAcc.id, null, 0, taxAmount, `مالیات ارزش افزوده فاکتور ${invoiceNo}`);
        }
      } else {
        const invAcc = getAccountByCode('1301');
        const apAcc = getAccountByCode('2101');
        insertLine.run(voucherId, invAcc.id, null, taxable, 0, `ورود کالا بابت فاکتور ${invoiceNo}`);
        if (taxAmount > 0) {
          insertLine.run(voucherId, vatAcc.id, null, taxAmount, 0, `مالیات ارزش افزوده خرید ${invoiceNo}`);
        }
        insertLine.run(voucherId, apAcc.id, party.id, 0, total, `بستانکار بابت فاکتور ${invoiceNo}`);
      }

      const invRes = db
        .prepare(
          `INSERT INTO invoices (invoice_no, kind, jalali_date, due_date, party_id, subtotal, discount, tax_amount, total, paid_amount, status, notes, voucher_id, created_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
        )
        .run(
          invoiceNo,
          kind,
          cleanDate,
          cleanDue,
          party.id,
          subtotal,
          headerDiscount,
          taxAmount,
          total,
          paid,
          status,
          String(notes || '').trim(),
          voucherId,
          new Date().toISOString()
        );
      const invoiceId = Number(invRes.lastInsertRowid);

      const insertItem = db.prepare(
        'INSERT INTO invoice_items (invoice_id, product_id, item_name, qty, unit_price, discount, line_total) VALUES (?, ?, ?, ?, ?, ?, ?)'
      );
      const updateStock = db.prepare('UPDATE products SET stock = MAX(0, stock + ?) WHERE id = ? AND is_service = 0');
      for (const it of preparedItems) {
        insertItem.run(invoiceId, it.productId, it.itemName, it.qty, it.unitPrice, it.discount, it.lineTotal);
        if (it.productId) {
          updateStock.run(kind === 'purchase' ? it.qty : -it.qty, it.productId);
        }
      }

      // If immediate payment was recorded
      if (paid > 0) {
        const payAccId = paymentAccountId ? Number(paymentAccountId) : getAccountByCode('1102').id;
        const payVNo = getNextVoucherNo();
        const payKind = kind === 'sale' ? 'receipt' : 'payment';
        const payNo = `${kind === 'sale' ? 'REC' : 'PAY'}-${fiscal}-${Date.now().toString().slice(-5)}`;
        const payVRes = db
          .prepare(
            'INSERT INTO vouchers (voucher_no, jalali_date, description, doc_type, status, ref_id, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)'
          )
          .run(
            payVNo,
            cleanDate,
            `${kind === 'sale' ? 'دریافت' : 'پرداخت'} وجه فاکتور ${invoiceNo}`,
            payKind,
            'posted',
            invoiceId,
            new Date().toISOString()
          );
        const payVoucherId = Number(payVRes.lastInsertRowid);

        if (kind === 'sale') {
          const arAcc = getAccountByCode('1201');
          insertLine.run(payVoucherId, payAccId, null, paid, 0, `واریز بابت فاکتور ${invoiceNo}`);
          insertLine.run(payVoucherId, arAcc.id, party.id, 0, paid, `تسویه حساب ${party.name}`);
        } else {
          const apAcc = getAccountByCode('2101');
          insertLine.run(payVoucherId, apAcc.id, party.id, paid, 0, `پرداخت بدهی به ${party.name}`);
          insertLine.run(payVoucherId, payAccId, null, 0, paid, `برداشت بابت فاکتور ${invoiceNo}`);
        }

        db.prepare(
          `INSERT INTO payments (payment_no, kind, jalali_date, party_id, account_id, invoice_id, amount, method, reference_no, notes, voucher_id, created_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
        ).run(
          payNo,
          payKind,
          cleanDate,
          party.id,
          payAccId,
          invoiceId,
          paid,
          'bank',
          '',
          `ثبت همزمان با صدور فاکتور ${invoiceNo}`,
          payVoucherId,
          new Date().toISOString()
        );
      }

      db.exec('COMMIT');
      res.status(201).json({ id: invoiceId, invoiceNo, voucherNo: vNo });
    } catch (err) {
      db.exec('ROLLBACK');
      res.status(500).json({ error: 'خطا در صدور فاکتور و ثبت سند حسابداری' });
    }
  });

  app.delete('/api/invoices/:id', requireAuth, (req, res) => {
    const id = Number(req.params.id);
    const db = getDb();
    const inv = db.prepare('SELECT id, voucher_id FROM invoices WHERE id = ?').get(id) as
      | { id: number; voucher_id: number | null }
      | undefined;
    if (!inv) {
      res.status(404).json({ error: 'فاکتور یافت نشد' });
      return;
    }

    db.exec('BEGIN IMMEDIATE');
    try {
      const linkedPayments = db.prepare('SELECT id, voucher_id FROM payments WHERE invoice_id = ?').all(id) as Array<{
        id: number;
        voucher_id: number | null;
      }>;
      for (const lp of linkedPayments) {
        db.prepare('DELETE FROM payments WHERE id = ?').run(lp.id);
        if (lp.voucher_id) db.prepare('DELETE FROM vouchers WHERE id = ?').run(lp.voucher_id);
      }
      db.prepare('DELETE FROM invoices WHERE id = ?').run(id);
      if (inv.voucher_id) {
        db.prepare('DELETE FROM vouchers WHERE id = ?').run(inv.voucher_id);
      }
      db.exec('COMMIT');
      res.json({ ok: true });
    } catch {
      db.exec('ROLLBACK');
      res.status(500).json({ error: 'خطا در حذف فاکتور' });
    }
  });

  // --- Payments & Receipts ---
  app.get('/api/payments', requireAuth, (_req, res) => {
    const db = getDb();
    const rows = db
      .prepare(
        `SELECT pay.*, p.name AS party_name, a.name AS account_name, i.invoice_no, v.voucher_no
         FROM payments pay
         JOIN parties p ON p.id = pay.party_id
         JOIN accounts a ON a.id = pay.account_id
         LEFT JOIN invoices i ON i.id = pay.invoice_id
         LEFT JOIN vouchers v ON v.id = pay.voucher_id
         ORDER BY pay.jalali_date DESC, pay.id DESC`
      )
      .all();
    res.json(rows);
  });

  app.post('/api/payments', requireAuth, (req, res) => {
    const { kind, jalaliDate, partyId, accountId, invoiceId, amount, method, referenceNo, notes } = req.body as {
      kind: 'receipt' | 'payment';
      jalaliDate?: string;
      partyId: number;
      accountId: number;
      invoiceId?: number | null;
      amount: number;
      method?: string;
      referenceNo?: string;
      notes?: string;
    };

    const cleanAmt = Math.round(Number(amount || 0));
    if ((kind !== 'receipt' && kind !== 'payment') || !partyId || !accountId || cleanAmt <= 0) {
      res.status(400).json({ error: 'اطلاعات دریافت/پرداخت ناقص یا نامعتبر است' });
      return;
    }

    const db = getDb();
    const party = db.prepare('SELECT id, name FROM parties WHERE id = ?').get(Number(partyId)) as
      | { id: number; name: string }
      | undefined;
    const cashAcc = db.prepare('SELECT id, name FROM accounts WHERE id = ?').get(Number(accountId)) as
      | { id: number; name: string }
      | undefined;
    if (!party || !cashAcc) {
      res.status(400).json({ error: 'طرف حساب یا حساب بانکی/صندوق نامعتبر است' });
      return;
    }

    const cleanDate = normalizeJalaliDate(jalaliDate || getTodayJalali());
    const validMethod = ['cash', 'bank', 'pos', 'check'].includes(method || '') ? String(method) : 'bank';
    const fiscal = getSetting('fiscal_year') || '1404';
    const payNo = `${kind === 'receipt' ? 'REC' : 'PAY'}-${fiscal}-${Date.now().toString().slice(-5)}`;

    db.exec('BEGIN IMMEDIATE');
    try {
      const vNo = getNextVoucherNo();
      const vDesc =
        kind === 'receipt'
          ? `دریافت وجه از ${party.name} به ${cashAcc.name}`
          : `پرداخت وجه به ${party.name} از ${cashAcc.name}`;
      const vRes = db
        .prepare(
          'INSERT INTO vouchers (voucher_no, jalali_date, description, doc_type, status, ref_id, created_at) VALUES (?, ?, ?, ?, ?, NULL, ?)'
        )
        .run(vNo, cleanDate, vDesc, kind, 'posted', new Date().toISOString());
      const voucherId = Number(vRes.lastInsertRowid);
      const insertLine = db.prepare(
        'INSERT INTO voucher_lines (voucher_id, account_id, party_id, debit, credit, line_desc) VALUES (?, ?, ?, ?, ?, ?)'
      );

      if (kind === 'receipt') {
        const arAcc = getAccountByCode('1201');
        insertLine.run(voucherId, cashAcc.id, null, cleanAmt, 0, `دریافت ${payNo}`);
        insertLine.run(voucherId, arAcc.id, party.id, 0, cleanAmt, `تسویه حساب ${party.name}`);
      } else {
        const apAcc = getAccountByCode('2101');
        insertLine.run(voucherId, apAcc.id, party.id, cleanAmt, 0, `پرداخت به ${party.name}`);
        insertLine.run(voucherId, cashAcc.id, null, 0, cleanAmt, `پرداخت ${payNo}`);
      }

      const payRes = db
        .prepare(
          `INSERT INTO payments (payment_no, kind, jalali_date, party_id, account_id, invoice_id, amount, method, reference_no, notes, voucher_id, created_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
        )
        .run(
          payNo,
          kind,
          cleanDate,
          party.id,
          cashAcc.id,
          invoiceId ? Number(invoiceId) : null,
          cleanAmt,
          validMethod,
          toEnglishDigits(String(referenceNo || '').trim()),
          String(notes || '').trim(),
          voucherId,
          new Date().toISOString()
        );

      if (invoiceId) {
        const inv = db.prepare('SELECT id, total, paid_amount FROM invoices WHERE id = ?').get(Number(invoiceId)) as
          | { id: number; total: number; paid_amount: number }
          | undefined;
        if (inv) {
          const newPaid = Math.min(inv.total, inv.paid_amount + cleanAmt);
          const newStatus = newPaid >= inv.total ? 'paid' : newPaid > 0 ? 'partial' : 'unpaid';
          db.prepare('UPDATE invoices SET paid_amount = ?, status = ? WHERE id = ?').run(newPaid, newStatus, inv.id);
        }
      }

      db.exec('COMMIT');
      res.status(201).json({ id: Number(payRes.lastInsertRowid), paymentNo: payNo, voucherNo: vNo });
    } catch {
      db.exec('ROLLBACK');
      res.status(500).json({ error: 'خطا در ثبت دریافت یا پرداخت' });
    }
  });

  app.delete('/api/payments/:id', requireAuth, (req, res) => {
    const id = Number(req.params.id);
    const db = getDb();
    const pay = db.prepare('SELECT id, invoice_id, amount, voucher_id FROM payments WHERE id = ?').get(id) as
      | { id: number; invoice_id: number | null; amount: number; voucher_id: number | null }
      | undefined;
    if (!pay) {
      res.status(404).json({ error: 'تراکنش یافت نشد' });
      return;
    }

    db.exec('BEGIN IMMEDIATE');
    try {
      if (pay.invoice_id) {
        const inv = db.prepare('SELECT id, total, paid_amount FROM invoices WHERE id = ?').get(pay.invoice_id) as
          | { id: number; total: number; paid_amount: number }
          | undefined;
        if (inv) {
          const newPaid = Math.max(0, inv.paid_amount - pay.amount);
          const newStatus = newPaid >= inv.total ? 'paid' : newPaid > 0 ? 'partial' : 'unpaid';
          db.prepare('UPDATE invoices SET paid_amount = ?, status = ? WHERE id = ?').run(newPaid, newStatus, inv.id);
        }
      }
      db.prepare('DELETE FROM payments WHERE id = ?').run(id);
      if (pay.voucher_id) db.prepare('DELETE FROM vouchers WHERE id = ?').run(pay.voucher_id);
      db.exec('COMMIT');
      res.json({ ok: true });
    } catch {
      db.exec('ROLLBACK');
      res.status(500).json({ error: 'خطا در حذف تراکنش' });
    }
  });

  // --- Advanced Multi-Criteria Search ---
  function runSearchQuery(query: Record<string, unknown>) {
    const db = getDb();
    const q = String(query.q || '').trim();
    const dateFrom = query.dateFrom ? normalizeJalaliDate(String(query.dateFrom)) : '';
    const dateTo = query.dateTo ? normalizeJalaliDate(String(query.dateTo)) : '';
    const minAmount = query.minAmount !== undefined && query.minAmount !== '' ? Number(toEnglishDigits(String(query.minAmount))) : null;
    const maxAmount = query.maxAmount !== undefined && query.maxAmount !== '' ? Number(toEnglishDigits(String(query.maxAmount))) : null;
    const docType = String(query.docType || 'all');
    const accountId = query.accountId ? Number(query.accountId) : null;
    const partyId = query.partyId ? Number(query.partyId) : null;
    const status = String(query.status || 'all');

    const conditions: string[] = ['1=1'];
    const params: Array<string | number> = [];

    if (q) {
      const like = sanitizeSearchLike(q);
      conditions.push(
        `(CAST(v.voucher_no AS TEXT) LIKE ? ESCAPE '\\'
          OR v.description LIKE ? ESCAPE '\\'
          OR vl.line_desc LIKE ? ESCAPE '\\'
          OR a.code LIKE ? ESCAPE '\\'
          OR a.name LIKE ? ESCAPE '\\'
          OR COALESCE(p.name, '') LIKE ? ESCAPE '\\')`
      );
      params.push(like, like, like, like, like, like);
    }
    if (dateFrom) {
      conditions.push('v.jalali_date >= ?');
      params.push(dateFrom);
    }
    if (dateTo) {
      conditions.push('v.jalali_date <= ?');
      params.push(dateTo);
    }
    if (minAmount !== null && Number.isFinite(minAmount)) {
      conditions.push('MAX(vl.debit, vl.credit) >= ?');
      params.push(minAmount);
    }
    if (maxAmount !== null && Number.isFinite(maxAmount)) {
      conditions.push('MAX(vl.debit, vl.credit) <= ?');
      params.push(maxAmount);
    }
    if (docType && docType !== 'all') {
      conditions.push('v.doc_type = ?');
      params.push(docType);
    }
    if (accountId && Number.isFinite(accountId)) {
      conditions.push('vl.account_id = ?');
      params.push(accountId);
    }
    if (partyId && Number.isFinite(partyId)) {
      conditions.push('vl.party_id = ?');
      params.push(partyId);
    }
    if (status === 'draft' || status === 'posted') {
      conditions.push('v.status = ?');
      params.push(status);
    }

    const whereClause = conditions.join(' AND ');
    const lines = db
      .prepare(
        `SELECT vl.id, vl.voucher_id, v.voucher_no, v.jalali_date, v.doc_type, v.status,
                v.description AS voucher_desc,
                a.code AS account_code, a.name AS account_name,
                p.name AS party_name,
                vl.debit, vl.credit, vl.line_desc
         FROM voucher_lines vl
         JOIN vouchers v ON v.id = vl.voucher_id
         JOIN accounts a ON a.id = vl.account_id
         LEFT JOIN parties p ON p.id = vl.party_id
         WHERE ${whereClause}
         ORDER BY v.jalali_date DESC, v.voucher_no DESC, vl.id ASC
         LIMIT 500`
      )
      .all(...params) as Array<{
      id: number;
      voucher_id: number;
      voucher_no: number;
      jalali_date: string;
      doc_type: string;
      status: string;
      voucher_desc: string;
      account_code: string;
      account_name: string;
      party_name: string | null;
      debit: number;
      credit: number;
      line_desc: string;
    }>;

    // Also match invoices & parties if keyword is provided
    let matchedInvoices: Array<Record<string, unknown>> = [];
    let matchedParties: Array<Record<string, unknown>> = [];
    if (q) {
      const like = sanitizeSearchLike(q);
      matchedInvoices = db
        .prepare(
          `SELECT i.id, i.invoice_no, i.kind, i.jalali_date, i.total, i.status, p.name AS party_name
           FROM invoices i
           JOIN parties p ON p.id = i.party_id
           WHERE i.invoice_no LIKE ? ESCAPE '\\' OR p.name LIKE ? ESCAPE '\\' OR i.notes LIKE ? ESCAPE '\\'
           ORDER BY i.jalali_date DESC LIMIT 20`
        )
        .all(like, like, like) as Array<Record<string, unknown>>;

      matchedParties = db
        .prepare(
          `SELECT id, code, name, kind, phone, national_id
           FROM parties
           WHERE name LIKE ? ESCAPE '\\' OR code LIKE ? ESCAPE '\\' OR phone LIKE ? ESCAPE '\\' OR national_id LIKE ? ESCAPE '\\'
           LIMIT 20`
        )
        .all(like, like, like, like) as Array<Record<string, unknown>>;
    }

    const totalDebit = lines.reduce((acc, r) => acc + r.debit, 0);
    const totalCredit = lines.reduce((acc, r) => acc + r.credit, 0);

    return {
      lines,
      matchedInvoices,
      matchedParties,
      summary: {
        count: lines.length,
        totalDebit,
        totalCredit,
      },
    };
  }

  app.get('/api/search', requireAuth, (req, res) => {
    res.json(runSearchQuery(req.query as Record<string, unknown>));
  });

  // --- Financial Reports ---
  app.get('/api/reports/trial-balance', requireAuth, (req, res) => {
    const db = getDb();
    const dateFrom = req.query.dateFrom ? normalizeJalaliDate(String(req.query.dateFrom)) : '';
    const dateTo = req.query.dateTo ? normalizeJalaliDate(String(req.query.dateTo)) : '';

    const joinConditions = ["v.id = vl.voucher_id", "v.status = 'posted'"];
    const params: string[] = [];
    if (dateFrom) {
      joinConditions.push('v.jalali_date >= ?');
      params.push(dateFrom);
    }
    if (dateTo) {
      joinConditions.push('v.jalali_date <= ?');
      params.push(dateTo);
    }

    const rows = db
      .prepare(
        `SELECT a.id, a.code, a.name, a.type, a.normal_balance,
                COALESCE(SUM(CASE WHEN v.id IS NOT NULL THEN vl.debit ELSE 0 END), 0) AS total_debit,
                COALESCE(SUM(CASE WHEN v.id IS NOT NULL THEN vl.credit ELSE 0 END), 0) AS total_credit
         FROM accounts a
         LEFT JOIN voucher_lines vl ON vl.account_id = a.id
         LEFT JOIN vouchers v ON ${joinConditions.join(' AND ')}
         GROUP BY a.id
         ORDER BY a.code ASC`
      )
      .all(...params);

    res.json(rows);
  });

  app.get('/api/reports/account-ledger/:accountId', requireAuth, (req, res) => {
    const accountId = Number(req.params.accountId);
    const db = getDb();
    const account = db.prepare('SELECT * FROM accounts WHERE id = ?').get(accountId);
    if (!account) {
      res.status(404).json({ error: 'حساب یافت نشد' });
      return;
    }
    const entries = db
      .prepare(
        `SELECT vl.id, vl.debit, vl.credit, vl.line_desc,
                v.id AS voucher_id, v.voucher_no, v.jalali_date, v.description AS voucher_desc,
                p.name AS party_name
         FROM voucher_lines vl
         JOIN vouchers v ON v.id = vl.voucher_id
         LEFT JOIN parties p ON p.id = vl.party_id
         WHERE vl.account_id = ? AND v.status = 'posted'
         ORDER BY v.jalali_date ASC, v.voucher_no ASC, vl.id ASC`
      )
      .all(accountId);

    res.json({ account, entries });
  });

  // --- Excel Export (.xlsx) ---
  app.get('/api/export/excel', requireAuth, async (req, res) => {
    const mode = String(req.query.mode || 'full');
    const db = getDb();
    try {
      let buffer: Buffer;
      let filename = `taraznegar-full-${getTodayJalali().replace(/\//g, '-')}.xlsx`;
      if (mode === 'search') {
        const result = runSearchQuery(req.query as Record<string, unknown>);
        buffer = await generateSearchExcelBuffer(result.lines);
        filename = `taraznegar-search-${getTodayJalali().replace(/\//g, '-')}.xlsx`;
      } else {
        buffer = await generateFullExcelBuffer(db);
      }

      res.setHeader(
        'Content-Type',
        'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
      );
      res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
      res.send(buffer);
    } catch (err) {
      res.status(500).json({ error: 'خطا در تولید فایل اکسل' });
    }
  });

  // --- SQLite Backup & Restore (Raw .db & AES-256-GCM Encrypted .tbackup) ---
  app.post('/api/backup/download', requireAuth, async (req, res) => {
    const { encryptPassword } = req.body as { encryptPassword?: string };
    const tmpName = `snapshot-${Date.now()}-${crypto.randomBytes(4).toString('hex')}.db`;
    const tmpPath = path.resolve(getDataDir(), tmpName);

    try {
      await createConsistentSnapshot(tmpPath);
      const rawBuf = fs.readFileSync(tmpPath);
      fs.unlinkSync(tmpPath);

      const dateTag = getTodayJalali().replace(/\//g, '-');
      if (encryptPassword && encryptPassword.trim().length > 0) {
        const salt = crypto.randomBytes(16);
        const key = crypto.pbkdf2Sync(encryptPassword.trim(), salt, 100000, 32, 'sha256');
        const iv = crypto.randomBytes(12);
        const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
        const encrypted = Buffer.concat([cipher.update(rawBuf), cipher.final()]);
        const tag = cipher.getAuthTag();
        const header = Buffer.from('TARAZENC1', 'ascii'); // 9 bytes
        const payload = Buffer.concat([header, salt, iv, tag, encrypted]);

        res.setHeader('Content-Type', 'application/octet-stream');
        res.setHeader('Content-Disposition', `attachment; filename="taraznegar-backup-${dateTag}.tbackup"`);
        res.send(payload);
      } else {
        res.setHeader('Content-Type', 'application/x-sqlite3');
        res.setHeader('Content-Disposition', `attachment; filename="taraznegar-backup-${dateTag}.db"`);
        res.send(rawBuf);
      }
    } catch {
      if (fs.existsSync(tmpPath)) fs.unlinkSync(tmpPath);
      res.status(500).json({ error: 'خطا در تهیه نسخه پشتیبان دیتابیس' });
    }
  });

  app.post('/api/backup/restore', requireAuth, (req, res) => {
    const { fileBase64, decryptPassword } = req.body as {
      fileBase64?: string;
      decryptPassword?: string;
    };
    if (!fileBase64 || typeof fileBase64 !== 'string') {
      res.status(400).json({ error: 'فایل پشتیبان ارسال نشده است' });
      return;
    }

    let rawBuf: Buffer;
    try {
      const uploaded = Buffer.from(fileBase64, 'base64');
      if (uploaded.subarray(0, 9).toString('ascii') === 'TARAZENC1') {
        if (!decryptPassword || !decryptPassword.trim()) {
          res.status(400).json({ error: 'این فایل پشتیبان رمزنگاری شده است؛ رمز بازیابی را وارد کنید' });
          return;
        }
        const salt = uploaded.subarray(9, 25);
        const iv = uploaded.subarray(25, 37);
        const tag = uploaded.subarray(37, 53);
        const ciphertext = uploaded.subarray(53);
        const key = crypto.pbkdf2Sync(decryptPassword.trim(), salt, 100000, 32, 'sha256');
        const decipher = crypto.createDecipheriv('aes-256-gcm', key, iv);
        decipher.setAuthTag(tag);
        rawBuf = Buffer.concat([decipher.update(ciphertext), decipher.final()]);
      } else {
        rawBuf = uploaded;
      }
    } catch {
      res.status(400).json({ error: 'رمزگشایی یا خواندن فایل پشتیبان ناموفق بود' });
      return;
    }

    // Verify SQLite magic header ("SQLite format 3\0")
    if (rawBuf.subarray(0, 16).toString('ascii') !== 'SQLite format 3\0') {
      res.status(400).json({ error: 'فایل انتخاب‌شده یک دیتابیس معتبر SQLite نیست' });
      return;
    }

    const baseDir = getDataDir();
    const verifyPath = path.resolve(baseDir, `verify-${Date.now()}.db`);
    if (!verifyPath.startsWith(baseDir + path.sep)) {
      res.status(400).json({ error: 'مسیر نامعتبر' });
      return;
    }

    try {
      fs.writeFileSync(verifyPath, rawBuf);
      const testDb = new DatabaseSync(verifyPath);
      const integrity = testDb.prepare('PRAGMA integrity_check').get() as { integrity_check: string };
      const hasTables = testDb
        .prepare("SELECT COUNT(*) AS cnt FROM sqlite_master WHERE type='table' AND name IN ('accounts','vouchers','voucher_lines')")
        .get() as { cnt: number };
      testDb.close();

      if (integrity.integrity_check !== 'ok' || hasTables.cnt < 3) {
        fs.unlinkSync(verifyPath);
        res.status(400).json({ error: 'ساختار جداول حسابداری در فایل پشتیبان معتبر نیست' });
        return;
      }

      const dbPath = getDbPath();
      closeDb();
      const walPath = `${dbPath}-wal`;
      const shmPath = `${dbPath}-shm`;
      if (fs.existsSync(walPath)) fs.unlinkSync(walPath);
      if (fs.existsSync(shmPath)) fs.unlinkSync(shmPath);
      fs.renameSync(verifyPath, dbPath);
      getDb(); // Re-open restored DB

      res.json({ ok: true });
    } catch {
      if (fs.existsSync(verifyPath)) fs.unlinkSync(verifyPath);
      getDb();
      res.status(500).json({ error: 'خطا در بازیابی دیتابیس' });
    }
  });

  // --- Windows Setup Package Download (.zip with built bundle, SQLite server, Electron & Setup-TarazNegar.bat) ---
  app.get('/api/desktop/download-setup', requireAuth, (_req, res) => {
    const rootDir = process.cwd();
    res.setHeader('Content-Type', 'application/zip');
    res.setHeader('Content-Disposition', 'attachment; filename="TarazNegar-Windows-Setup.zip"');

    const archive = new ZipArchive({ zlib: { level: 9 } });
    archive.on('error', () => {
      if (!res.headersSent) {
        res.status(500).json({ error: 'خطا در ساخت بسته نصب ویندوز' });
      }
    });
    archive.pipe(res);

    const rootFiles = [
      '.npmrc',
      'package.json',
      'tsconfig.json',
      'vite.config.ts',
      'index.html',
      'metadata.json',
      'server.ts',
      'electron-builder.yml',
      'Setup-TarazNegar.bat',
      'build-windows-exe.bat',
    ];
    for (const file of rootFiles) {
      const fullPath = path.resolve(rootDir, file);
      if (fs.existsSync(fullPath)) {
        archive.file(fullPath, { name: file });
      }
    }

    const dirs = ['src', 'electron', 'dist', 'dist-server'];
    for (const dir of dirs) {
      const fullDir = path.resolve(rootDir, dir);
      if (fs.existsSync(fullDir)) {
        archive.directory(fullDir, dir);
      }
    }

    archive.finalize();
  });

  // --- Vite / Static Frontend Serving ---
  const httpServer = http.createServer(app);
  const isProd = process.env.NODE_ENV === 'production';
  if (!isProd) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        ws: { server: httpServer },
        hmr: process.env.DISABLE_HMR === 'true' ? false : { server: httpServer },
      },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.resolve(distDir, 'index.html'));
    });
  }

  httpServer.listen(PORT, '0.0.0.0', () => {
    const addr = httpServer.address();
    const boundPort = typeof addr === 'object' && addr ? addr.port : PORT;
    console.log(`TarazNegar Accounting Server running on http://localhost:${boundPort}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start TarazNegar server:', err);
  process.exit(1);
});
