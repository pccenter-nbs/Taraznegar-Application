// server.ts
import fs2 from "node:fs";
import path2 from "node:path";
import http from "node:http";
import crypto2 from "node:crypto";
import express from "express";
import dotenv from "dotenv";
import { ZipArchive } from "archiver";
import { DatabaseSync as DatabaseSync2 } from "node:sqlite";

// src/server/db.ts
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { DatabaseSync } from "node:sqlite";
var DEFAULT_DATA_DIR = path.resolve(
  process.env.TARAZNEGAR_DATA_DIR || path.join(process.cwd(), "data")
);
function getDataDir() {
  if (!fs.existsSync(DEFAULT_DATA_DIR)) {
    fs.mkdirSync(DEFAULT_DATA_DIR, { recursive: true });
  }
  return DEFAULT_DATA_DIR;
}
function getDbPath() {
  return path.resolve(getDataDir(), "taraznegar.db");
}
var dbInstance = null;
function getDb() {
  if (!dbInstance) {
    const dbPath = getDbPath();
    dbInstance = new DatabaseSync(dbPath);
    initSchemaAndSeed(dbInstance);
  }
  return dbInstance;
}
function closeDb() {
  if (dbInstance) {
    dbInstance.close();
    dbInstance = null;
  }
}
async function createConsistentSnapshot(destPath) {
  const db = getDb();
  const resolvedDest = path.resolve(destPath);
  const baseDir = getDataDir();
  if (!resolvedDest.startsWith(baseDir + path.sep)) {
    throw new Error("\u0645\u0633\u06CC\u0631 \u0641\u0627\u06CC\u0644 \u067E\u0634\u062A\u06CC\u0628\u0627\u0646 \u0646\u0627\u0645\u0639\u062A\u0628\u0631 \u0627\u0633\u062A");
  }
  if (fs.existsSync(resolvedDest)) {
    fs.unlinkSync(resolvedDest);
  }
  db.prepare("VACUUM INTO ?").run(resolvedDest);
}
function hashPassword(password, existingSalt) {
  const salt = existingSalt || crypto.randomBytes(16).toString("hex");
  const derived = crypto.scryptSync(password, salt, 64).toString("hex");
  return { hash: derived, salt };
}
function verifyPassword(password, storedHash, salt) {
  const derived = crypto.scryptSync(password, salt, 64);
  const storedBuf = Buffer.from(storedHash, "hex");
  if (derived.length !== storedBuf.length) return false;
  return crypto.timingSafeEqual(derived, storedBuf);
}
function initSchemaAndSeed(db) {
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
      category TEXT DEFAULT '\u0639\u0645\u0648\u0645\u06CC',
      unit TEXT NOT NULL DEFAULT '\u0639\u062F\u062F',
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
  const settingsCount = db.prepare("SELECT COUNT(*) AS cnt FROM app_settings").get();
  if (settingsCount.cnt === 0) {
    const insertSetting = db.prepare("INSERT INTO app_settings (key, value) VALUES (?, ?)");
    insertSetting.run("company_name", "\u0634\u0631\u06A9\u062A \u0628\u0627\u0632\u0631\u06AF\u0627\u0646\u06CC \u0648 \u0641\u0646\u0627\u0648\u0631\u06CC \u062A\u0631\u0627\u0632\u0646\u06AF\u0627\u0631");
    insertSetting.run("fiscal_year", "1404");
    insertSetting.run("currency_unit", "\u062A\u0648\u0645\u0627\u0646");
    insertSetting.run("tax_rate", "10");
  }
  const accCount = db.prepare("SELECT COUNT(*) AS cnt FROM accounts").get();
  if (accCount.cnt === 0) {
    seedInitialData(db);
  }
}
function seedInitialData(db) {
  const nowIso = (/* @__PURE__ */ new Date()).toISOString();
  db.exec("BEGIN IMMEDIATE");
  try {
    const insertAccount = db.prepare(
      "INSERT INTO accounts (code, name, type, parent_code, normal_balance, is_system, description) VALUES (?, ?, ?, ?, ?, ?, ?)"
    );
    const accounts = [
      ["1101", "\u0635\u0646\u062F\u0648\u0642 \u0631\u06CC\u0627\u0644\u06CC \u0645\u0631\u06A9\u0632\u06CC", "asset", "11", "debit", 1, "\u0648\u062C\u0647 \u0646\u0642\u062F \u0645\u0648\u062C\u0648\u062F \u062F\u0631 \u0635\u0646\u062F\u0648\u0642 \u0634\u0631\u06A9\u062A"],
      ["1102", "\u0628\u0627\u0646\u06A9 \u0645\u0644\u062A - \u062D\u0633\u0627\u0628 \u062C\u0627\u0631\u06CC", "asset", "11", "debit", 1, "\u062D\u0633\u0627\u0628 \u062C\u0627\u0631\u06CC \u0639\u0645\u0644\u06CC\u0627\u062A\u06CC \u0634\u0645\u0627\u0631\u0647 \u06F4\u06F9\u06F2\u06F0\u06F1\u06F8"],
      ["1103", "\u0628\u0627\u0646\u06A9 \u0645\u0644\u06CC - \u062D\u0633\u0627\u0628 \u067E\u0634\u062A\u06CC\u0628\u0627\u0646", "asset", "11", "debit", 0, "\u062D\u0633\u0627\u0628 \u0633\u067E\u0631\u062F\u0647 \u0648 \u067E\u0631\u062F\u0627\u062E\u062A \u0686\u06A9\u200C\u0647\u0627"],
      ["1201", "\u062D\u0633\u0627\u0628\u200C\u0647\u0627\u06CC \u062F\u0631\u06CC\u0627\u0641\u062A\u0646\u06CC \u062A\u062C\u0627\u0631\u06CC", "asset", "12", "debit", 1, "\u0645\u0637\u0627\u0644\u0628\u0627\u062A \u0627\u0632 \u0645\u0634\u062A\u0631\u06CC\u0627\u0646 \u0628\u0627\u0628\u062A \u0641\u0631\u0648\u0634 \u0646\u0633\u06CC\u0647"],
      ["1301", "\u0645\u0648\u062C\u0648\u062F\u06CC \u06A9\u0627\u0644\u0627\u06CC \u0627\u0646\u0628\u0627\u0631", "asset", "13", "debit", 1, "\u0627\u0631\u0632\u0634 \u0631\u06CC\u0627\u0644\u06CC \u0645\u0648\u062C\u0648\u062F\u06CC \u06A9\u0627\u0644\u0627\u0647\u0627\u06CC \u0622\u0645\u0627\u062F\u0647 \u0641\u0631\u0648\u0634"],
      ["1401", "\u0627\u062B\u0627\u062B\u06CC\u0647 \u0648 \u062A\u062C\u0647\u06CC\u0632\u0627\u062A \u0627\u062F\u0627\u0631\u06CC", "asset", "14", "debit", 0, "\u0633\u06CC\u0633\u062A\u0645\u200C\u0647\u0627\u06CC \u0631\u0627\u06CC\u0627\u0646\u0647\u200C\u0627\u06CC \u0648 \u062A\u062C\u0647\u06CC\u0632\u0627\u062A \u062F\u0641\u062A\u0631"],
      ["2101", "\u062D\u0633\u0627\u0628\u200C\u0647\u0627\u06CC \u067E\u0631\u062F\u0627\u062E\u062A\u0646\u06CC \u062A\u062C\u0627\u0631\u06CC", "liability", "21", "credit", 1, "\u0628\u062F\u0647\u06CC \u0628\u0647 \u062A\u0627\u0645\u06CC\u0646\u200C\u06A9\u0646\u0646\u062F\u06AF\u0627\u0646 \u0648 \u0641\u0631\u0648\u0634\u0646\u062F\u06AF\u0627\u0646"],
      ["2201", "\u0645\u0627\u0644\u06CC\u0627\u062A \u0628\u0631 \u0627\u0631\u0632\u0634 \u0627\u0641\u0632\u0648\u062F\u0647 \u067E\u0631\u062F\u0627\u062E\u062A\u0646\u06CC", "liability", "22", "credit", 1, "\u062E\u0627\u0644\u0635 \u0645\u0627\u0644\u06CC\u0627\u062A \u0628\u0631 \u0627\u0631\u0632\u0634 \u0627\u0641\u0632\u0648\u062F\u0647 \u0645\u0648\u062F\u06CC"],
      ["3101", "\u0633\u0631\u0645\u0627\u06CC\u0647 \u0627\u0648\u0644\u06CC\u0647 \u0634\u0631\u06A9\u062A", "equity", "31", "credit", 1, "\u0633\u0631\u0645\u0627\u06CC\u0647 \u062B\u0628\u062A\u200C\u0634\u062F\u0647 \u0633\u0647\u0627\u0645\u062F\u0627\u0631\u0627\u0646"],
      ["4101", "\u062F\u0631\u0622\u0645\u062F \u0641\u0631\u0648\u0634 \u06A9\u0627\u0644\u0627", "revenue", "41", "credit", 1, "\u062F\u0631\u0622\u0645\u062F \u062D\u0627\u0635\u0644 \u0627\u0632 \u0641\u0631\u0648\u0634 \u0645\u062D\u0635\u0648\u0644\u0627\u062A"],
      ["4102", "\u062F\u0631\u0622\u0645\u062F \u0627\u0631\u0627\u0626\u0647 \u062E\u062F\u0645\u0627\u062A \u0648 \u067E\u0634\u062A\u06CC\u0628\u0627\u0646\u06CC", "revenue", "41", "credit", 1, "\u062F\u0631\u0622\u0645\u062F \u0642\u0631\u0627\u0631\u062F\u0627\u062F\u0647\u0627\u06CC \u0641\u0646\u06CC \u0648 \u0645\u0634\u0627\u0648\u0631\u0647"],
      ["5101", "\u0628\u0647\u0627\u06CC \u062A\u0645\u0627\u0645\u200C\u0634\u062F\u0647 \u06A9\u0627\u0644\u0627\u06CC \u0641\u0631\u0648\u0634\u200C\u0631\u0641\u062A\u0647", "expense", "51", "debit", 1, "\u0647\u0632\u06CC\u0646\u0647 \u062E\u0631\u06CC\u062F \u06A9\u0627\u0644\u0627\u0647\u0627\u06CC \u0641\u0631\u0648\u0634\u200C\u0631\u0641\u062A\u0647"],
      ["5201", "\u0647\u0632\u06CC\u0646\u0647 \u0627\u062C\u0627\u0631\u0647 \u0648 \u062A\u0627\u0633\u06CC\u0633\u0627\u062A \u062F\u0641\u062A\u0631", "expense", "52", "debit", 0, "\u0627\u062C\u0627\u0631\u0647 \u0645\u0627\u0647\u0627\u0646\u0647\u060C \u0628\u0631\u0642\u060C \u0627\u06CC\u0646\u062A\u0631\u0646\u062A \u0648 \u062A\u0644\u0641\u0646"],
      ["5202", "\u0647\u0632\u06CC\u0646\u0647 \u062D\u0642\u0648\u0642 \u0648 \u062F\u0633\u062A\u0645\u0632\u062F \u067E\u0631\u0633\u0646\u0644", "expense", "52", "debit", 0, "\u062D\u0642\u0648\u0642 \u0645\u0627\u0647\u0627\u0646\u0647\u060C \u0628\u06CC\u0645\u0647 \u0648 \u0645\u0632\u0627\u06CC\u0627"],
      ["5203", "\u0647\u0632\u06CC\u0646\u0647 \u0628\u0627\u0632\u0627\u0631\u06CC\u0627\u0628\u06CC \u0648 \u062D\u0645\u0644\u200C\u0648\u0646\u0642\u0644", "expense", "52", "debit", 0, "\u062A\u0628\u0644\u06CC\u063A\u0627\u062A\u060C \u0627\u0631\u0633\u0627\u0644 \u0645\u0631\u0633\u0648\u0644\u0627\u062A \u0648 \u0627\u06CC\u0627\u0628\u200C\u0648\u0630\u0647\u0627\u0628"]
    ];
    const accountIdByCode = /* @__PURE__ */ new Map();
    for (const acc2 of accounts) {
      const res = insertAccount.run(...acc2);
      accountIdByCode.set(acc2[0], Number(res.lastInsertRowid));
    }
    const insertParty = db.prepare(
      "INSERT INTO parties (code, name, kind, phone, national_id, address, credit_limit, notes, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)"
    );
    const partySeeds = [
      ["P-101", "\u0641\u0631\u0648\u0634\u06AF\u0627\u0647 \u062A\u062C\u0647\u06CC\u0632\u0627\u062A \u0627\u0641\u0642 \u0646\u0648\u06CC\u0646", "customer", "021-88451290", "14008912345", "\u062A\u0647\u0631\u0627\u0646\u060C \u062E\u06CC\u0627\u0628\u0627\u0646 \u0648\u0644\u06CC\u0639\u0635\u0631\u060C \u067E\u0644\u0627\u06A9 \u06F4\u06F2", 5e8, "\u0645\u0634\u062A\u0631\u06CC \u0648\u0641\u0627\u062F\u0627\u0631 \u0628\u062E\u0634 \u0633\u0627\u0632\u0645\u0627\u0646\u06CC"],
      ["P-102", "\u0634\u0631\u06A9\u062A \u0641\u0646\u0627\u0648\u0631\u06CC \u067E\u06CC\u0634\u0631\u0648 \u067E\u0627\u0631\u0633", "customer", "021-44219087", "10103456789", "\u062A\u0647\u0631\u0627\u0646\u060C \u0634\u0647\u0631\u06A9 \u063A\u0631\u0628\u060C \u0628\u0644\u0648\u0627\u0631 \u062F\u0627\u062F\u0645\u0627\u0646", 8e8, "\u0642\u0631\u0627\u0631\u062F\u0627\u062F \u067E\u0634\u062A\u06CC\u0628\u0627\u0646\u06CC \u0633\u0627\u0644\u0627\u0646\u0647"],
      ["P-103", "\u0628\u0627\u0632\u0631\u06AF\u0627\u0646\u06CC \u0642\u0637\u0639\u0627\u062A \u0633\u067E\u0647\u0631 \u0622\u0631\u06CC\u0627", "vendor", "021-66703312", "10320451290", "\u062A\u0647\u0631\u0627\u0646\u060C \u062E\u06CC\u0627\u0628\u0627\u0646 \u062C\u0645\u0647\u0648\u0631\u06CC\u060C \u0645\u062C\u062A\u0645\u0639 \u062A\u062C\u0627\u0631\u06CC \u067E\u0644\u0627\u0633\u06A9\u0648", 4e8, "\u062A\u0627\u0645\u06CC\u0646\u200C\u06A9\u0646\u0646\u062F\u0647 \u0627\u0635\u0644\u06CC \u0633\u062E\u062A\u200C\u0627\u0641\u0632\u0627\u0631"],
      ["P-104", "\u0635\u0646\u0627\u06CC\u0639 \u062F\u06CC\u062C\u06CC\u062A\u0627\u0644 \u0627\u0644\u0628\u0631\u0632", "both", "026-32501140", "14005567812", "\u06A9\u0631\u062C\u060C \u0645\u0646\u0637\u0642\u0647 \u0648\u06CC\u0698\u0647 \u0627\u0642\u062A\u0635\u0627\u062F\u06CC \u067E\u06CC\u0627\u0645", 35e7, "\u062E\u0631\u06CC\u062F \u0648 \u0641\u0631\u0648\u0634 \u062A\u062C\u0647\u06CC\u0632\u0627\u062A \u0634\u0628\u06A9\u0647"]
    ];
    const partyIds = [];
    for (const p of partySeeds) {
      const res = insertParty.run(...p, nowIso);
      partyIds.push(Number(res.lastInsertRowid));
    }
    const insertProduct = db.prepare(
      "INSERT INTO products (sku, name, category, unit, buy_price, sell_price, stock, is_service, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)"
    );
    const productSeeds = [
      ["PRD-1001", "\u0644\u067E\u200C\u062A\u0627\u067E \u0645\u0647\u0646\u062F\u0633\u06CC ProBook 16", "\u0633\u062E\u062A\u200C\u0627\u0641\u0632\u0627\u0631", "\u062F\u0633\u062A\u06AF\u0627\u0647", 42e6, 515e5, 14, 0],
      ["PRD-1002", "\u0633\u0631\u0648\u0631 \u0631\u06A9\u200C\u0645\u0648\u0646\u062A PowerEdge", "\u062A\u062C\u0647\u06CC\u0632\u0627\u062A \u0634\u0628\u06A9\u0647", "\u062F\u0633\u062A\u06AF\u0627\u0647", 118e6, 142e6, 5, 0],
      ["PRD-1003", "\u067E\u0631\u06CC\u0646\u062A\u0631 \u0644\u06CC\u0632\u0631\u06CC \u0634\u0628\u06A9\u0647 M404", "\u0645\u0627\u0634\u06CC\u0646\u200C\u0647\u0627\u06CC \u0627\u062F\u0627\u0631\u06CC", "\u062F\u0633\u062A\u06AF\u0627\u0647", 165e5, 21e6, 18, 0],
      ["PRD-1004", "\u0645\u0648\u062F\u0645 \u0631\u0648\u062A\u0631 \u0641\u06CC\u0628\u0631 \u0646\u0648\u0631\u06CC AX3000", "\u062A\u062C\u0647\u06CC\u0632\u0627\u062A \u0634\u0628\u06A9\u0647", "\u0639\u062F\u062F", 42e5, 58e5, 32, 0],
      ["SRV-2001", "\u062E\u062F\u0645\u0627\u062A \u0646\u0635\u0628\u060C \u0631\u0627\u0647\u200C\u0627\u0646\u062F\u0627\u0632\u06CC \u0648 \u067E\u0634\u062A\u06CC\u0628\u0627\u0646\u06CC \u0633\u0627\u0644\u0627\u0646\u0647", "\u062E\u062F\u0645\u0627\u062A \u0641\u0646\u06CC", "\u0642\u0631\u0627\u0631\u062F\u0627\u062F", 0, 185e5, 0, 1]
    ];
    const productIds = [];
    for (const pr of productSeeds) {
      const res = insertProduct.run(...pr, nowIso);
      productIds.push(Number(res.lastInsertRowid));
    }
    const insertVoucher = db.prepare(
      "INSERT INTO vouchers (voucher_no, jalali_date, description, doc_type, status, ref_id, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)"
    );
    const insertLine = db.prepare(
      "INSERT INTO voucher_lines (voucher_id, account_id, party_id, debit, credit, line_desc) VALUES (?, ?, ?, ?, ?, ?)"
    );
    const acc = (code) => accountIdByCode.get(code);
    const v1 = Number(
      insertVoucher.run(1, "1404/01/05", "\u0633\u0646\u062F \u0627\u0641\u062A\u062A\u0627\u062D\u06CC\u0647 \u062F\u0648\u0631\u0647 \u0645\u0627\u0644\u06CC \u06F1\u06F4\u06F0\u06F4 \u2014 \u0633\u0631\u0645\u0627\u06CC\u0647 \u0648 \u062F\u0627\u0631\u0627\u06CC\u06CC\u200C\u0647\u0627\u06CC \u0627\u0648\u0644\u06CC\u0647", "opening", "posted", null, nowIso).lastInsertRowid
    );
    insertLine.run(v1, acc("1101"), null, 85e6, 0, "\u0645\u0648\u062C\u0648\u062F\u06CC \u0646\u0642\u062F \u0635\u0646\u062F\u0648\u0642 \u062F\u0631 \u0627\u0628\u062A\u062F\u0627\u06CC \u062F\u0648\u0631\u0647");
    insertLine.run(v1, acc("1102"), null, 64e7, 0, "\u0645\u0648\u062C\u0648\u062F\u06CC \u0628\u0627\u0646\u06A9 \u0645\u0644\u062A \u062F\u0631 \u0627\u0628\u062A\u062F\u0627\u06CC \u062F\u0648\u0631\u0647");
    insertLine.run(v1, acc("1301"), null, 42e7, 0, "\u0627\u0631\u0632\u0634 \u0645\u0648\u062C\u0648\u062F\u06CC \u06A9\u0627\u0644\u0627\u06CC \u0627\u0648\u0644 \u062F\u0648\u0631\u0647");
    insertLine.run(v1, acc("1401"), null, 155e6, 0, "\u062A\u062C\u0647\u06CC\u0632\u0627\u062A \u0648 \u0627\u062B\u0627\u062B\u06CC\u0647 \u062F\u0641\u062A\u0631");
    insertLine.run(v1, acc("3101"), null, 0, 13e8, "\u062B\u0628\u062A \u0633\u0631\u0645\u0627\u06CC\u0647 \u0627\u0648\u0644\u06CC\u0647 \u0633\u0647\u0627\u0645\u062F\u0627\u0631\u0627\u0646");
    const v2 = Number(
      insertVoucher.run(2, "1404/04/18", "\u0641\u0627\u06A9\u062A\u0648\u0631 \u062E\u0631\u06CC\u062F \u0634\u0645\u0627\u0631\u0647 F-1404-001 \u0627\u0632 \u0628\u0627\u0632\u0631\u06AF\u0627\u0646\u06CC \u0633\u067E\u0647\u0631 \u0622\u0631\u06CC\u0627", "purchase_invoice", "posted", 1, nowIso).lastInsertRowid
    );
    insertLine.run(v2, acc("1301"), null, 202e6, 0, "\u0648\u0631\u0648\u062F \u06A9\u0627\u0644\u0627 \u0628\u0647 \u0627\u0646\u0628\u0627\u0631 \u0637\u0628\u0642 \u0641\u0627\u06A9\u062A\u0648\u0631 \u062E\u0631\u06CC\u062F");
    insertLine.run(v2, acc("2201"), null, 202e5, 0, "\u0645\u0627\u0644\u06CC\u0627\u062A \u0627\u0631\u0632\u0634 \u0627\u0641\u0632\u0648\u062F\u0647 \u062E\u0631\u06CC\u062F");
    insertLine.run(v2, acc("2101"), partyIds[2], 0, 2222e5, "\u0628\u0633\u062A\u0627\u0646\u06A9\u0627\u0631 \u0634\u062F\u0646 \u0628\u0627\u0632\u0631\u06AF\u0627\u0646\u06CC \u0642\u0637\u0639\u0627\u062A \u0633\u067E\u0647\u0631 \u0622\u0631\u06CC\u0627");
    const inv1 = Number(
      db.prepare(
        "INSERT INTO invoices (invoice_no, kind, jalali_date, due_date, party_id, subtotal, discount, tax_amount, total, paid_amount, status, notes, voucher_id, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)"
      ).run("PUR-1404-001", "purchase", "1404/04/18", "1404/05/18", partyIds[2], 202e6, 0, 202e5, 2222e5, 2222e5, "paid", "\u062A\u0627\u0645\u06CC\u0646 \u062A\u062C\u0647\u06CC\u0632\u0627\u062A \u0633\u0631\u0648\u0631 \u0648 \u0644\u067E\u200C\u062A\u0627\u067E", v2, nowIso).lastInsertRowid
    );
    db.prepare("INSERT INTO invoice_items (invoice_id, product_id, item_name, qty, unit_price, discount, line_total) VALUES (?, ?, ?, ?, ?, ?, ?)").run(inv1, productIds[0], "\u0644\u067E\u200C\u062A\u0627\u067E \u0645\u0647\u0646\u062F\u0633\u06CC ProBook 16", 2, 42e6, 0, 84e6);
    db.prepare("INSERT INTO invoice_items (invoice_id, product_id, item_name, qty, unit_price, discount, line_total) VALUES (?, ?, ?, ?, ?, ?, ?)").run(inv1, productIds[1], "\u0633\u0631\u0648\u0631 \u0631\u06A9\u200C\u0645\u0648\u0646\u062A PowerEdge", 1, 118e6, 0, 118e6);
    const v3 = Number(
      insertVoucher.run(3, "1404/04/22", "\u067E\u0631\u062F\u0627\u062E\u062A \u0648\u062C\u0647 \u0641\u0627\u06A9\u062A\u0648\u0631 \u062E\u0631\u06CC\u062F PUR-1404-001 \u0627\u0632 \u0628\u0627\u0646\u06A9 \u0645\u0644\u062A", "payment", "posted", 1, nowIso).lastInsertRowid
    );
    insertLine.run(v3, acc("2101"), partyIds[2], 2222e5, 0, "\u062A\u0633\u0648\u06CC\u0647 \u0628\u062F\u0647\u06CC \u0628\u0627\u0632\u0631\u06AF\u0627\u0646\u06CC \u0633\u067E\u0647\u0631 \u0622\u0631\u06CC\u0627");
    insertLine.run(v3, acc("1102"), null, 0, 2222e5, "\u0628\u0631\u062F\u0627\u0634\u062A \u0627\u0632 \u062D\u0633\u0627\u0628 \u062C\u0627\u0631\u06CC \u0628\u0627\u0646\u06A9 \u0645\u0644\u062A");
    db.prepare(
      "INSERT INTO payments (payment_no, kind, jalali_date, party_id, account_id, invoice_id, amount, method, reference_no, notes, voucher_id, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)"
    ).run("PAY-1404-001", "payment", "1404/04/22", partyIds[2], acc("1102"), inv1, 2222e5, "bank", "SHB-884120", "\u062D\u0648\u0627\u0644\u0647 \u067E\u0627\u06CC\u0627 \u0628\u0627\u0628\u062A \u062A\u0633\u0648\u06CC\u0647 \u06A9\u0627\u0645\u0644 \u0641\u0627\u06A9\u062A\u0648\u0631", v3, nowIso);
    const v4 = Number(
      insertVoucher.run(4, "1404/06/12", "\u0641\u0627\u06A9\u062A\u0648\u0631 \u0641\u0631\u0648\u0634 \u0634\u0645\u0627\u0631\u0647 SAL-1404-001 \u0628\u0647 \u0641\u0631\u0648\u0634\u06AF\u0627\u0647 \u0627\u0641\u0642 \u0646\u0648\u06CC\u0646", "sales_invoice", "posted", 2, nowIso).lastInsertRowid
    );
    insertLine.run(v4, acc("1201"), partyIds[0], 2695e5, 0, "\u0628\u062F\u0647\u06A9\u0627\u0631 \u0634\u062F\u0646 \u0641\u0631\u0648\u0634\u06AF\u0627\u0647 \u0627\u0641\u0642 \u0646\u0648\u06CC\u0646");
    insertLine.run(v4, acc("4101"), null, 0, 245e6, "\u0641\u0631\u0648\u0634 \u0644\u067E\u200C\u062A\u0627\u067E \u0648 \u0633\u0631\u0648\u0631");
    insertLine.run(v4, acc("2201"), null, 0, 245e5, "\u0645\u0627\u0644\u06CC\u0627\u062A \u0628\u0631 \u0627\u0631\u0632\u0634 \u0627\u0641\u0632\u0648\u062F\u0647 \u0641\u0631\u0648\u0634");
    const inv2 = Number(
      db.prepare(
        "INSERT INTO invoices (invoice_no, kind, jalali_date, due_date, party_id, subtotal, discount, tax_amount, total, paid_amount, status, notes, voucher_id, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)"
      ).run("SAL-1404-001", "sale", "1404/06/12", "1404/07/12", partyIds[0], 245e6, 0, 245e5, 2695e5, 18e7, "partial", "\u062A\u062D\u0648\u06CC\u0644 \u062D\u0636\u0648\u0631\u06CC \u062F\u0631 \u0645\u062D\u0644 \u0645\u0634\u062A\u0631\u06CC", v4, nowIso).lastInsertRowid
    );
    db.prepare("INSERT INTO invoice_items (invoice_id, product_id, item_name, qty, unit_price, discount, line_total) VALUES (?, ?, ?, ?, ?, ?, ?)").run(inv2, productIds[0], "\u0644\u067E\u200C\u062A\u0627\u067E \u0645\u0647\u0646\u062F\u0633\u06CC ProBook 16", 2, 515e5, 0, 103e6);
    db.prepare("INSERT INTO invoice_items (invoice_id, product_id, item_name, qty, unit_price, discount, line_total) VALUES (?, ?, ?, ?, ?, ?, ?)").run(inv2, productIds[1], "\u0633\u0631\u0648\u0631 \u0631\u06A9\u200C\u0645\u0648\u0646\u062A PowerEdge", 1, 142e6, 0, 142e6);
    const v5 = Number(
      insertVoucher.run(5, "1404/06/25", "\u062F\u0631\u06CC\u0627\u0641\u062A \u0639\u0644\u06CC\u200C\u0627\u0644\u062D\u0633\u0627\u0628 \u0641\u0627\u06A9\u062A\u0648\u0631 SAL-1404-001 \u0627\u0632 \u0641\u0631\u0648\u0634\u06AF\u0627\u0647 \u0627\u0641\u0642 \u0646\u0648\u06CC\u0646", "receipt", "posted", 2, nowIso).lastInsertRowid
    );
    insertLine.run(v5, acc("1102"), null, 18e7, 0, "\u0648\u0627\u0631\u06CC\u0632 \u0628\u0647 \u0628\u0627\u0646\u06A9 \u0645\u0644\u062A \u0628\u0627\u0628\u062A \u0641\u0627\u06A9\u062A\u0648\u0631");
    insertLine.run(v5, acc("1201"), partyIds[0], 0, 18e7, "\u06A9\u0627\u0647\u0634 \u0645\u0627\u0646\u062F\u0647 \u0628\u062F\u0647\u06CC \u0627\u0641\u0642 \u0646\u0648\u06CC\u0646");
    db.prepare(
      "INSERT INTO payments (payment_no, kind, jalali_date, party_id, account_id, invoice_id, amount, method, reference_no, notes, voucher_id, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)"
    ).run("REC-1404-001", "receipt", "1404/06/25", partyIds[0], acc("1102"), inv2, 18e7, "bank", "TRX-550921", "\u0648\u0627\u0631\u06CC\u0632 \u0642\u0633\u0637 \u0627\u0648\u0644 \u0641\u0627\u06A9\u062A\u0648\u0631", v5, nowIso);
    const v6 = Number(
      insertVoucher.run(6, "1404/07/28", "\u062B\u0628\u062A \u0647\u0632\u06CC\u0646\u0647\u200C\u0647\u0627\u06CC \u062D\u0642\u0648\u0642\u060C \u0627\u062C\u0627\u0631\u0647 \u062F\u0641\u062A\u0631 \u0648 \u062D\u0645\u0644\u200C\u0648\u0646\u0642\u0644 \u0645\u0647\u0631\u0645\u0627\u0647", "manual", "posted", null, nowIso).lastInsertRowid
    );
    insertLine.run(v6, acc("5202"), null, 72e6, 0, "\u062D\u0642\u0648\u0642 \u0648 \u062F\u0633\u062A\u0645\u0632\u062F \u062A\u06CC\u0645 \u0641\u0646\u06CC \u0648 \u0627\u062F\u0627\u0631\u06CC");
    insertLine.run(v6, acc("5201"), null, 28e6, 0, "\u0627\u062C\u0627\u0631\u0647 \u0648 \u0647\u0632\u06CC\u0646\u0647\u200C\u0647\u0627\u06CC \u062C\u0627\u0631\u06CC \u062F\u0641\u062A\u0631");
    insertLine.run(v6, acc("5203"), null, 65e5, 0, "\u0647\u0632\u06CC\u0646\u0647 \u0627\u0631\u0633\u0627\u0644 \u062A\u062C\u0647\u06CC\u0632\u0627\u062A \u0648 \u0628\u0627\u0632\u0627\u0631\u06CC\u0627\u0628\u06CC");
    insertLine.run(v6, acc("1102"), null, 0, 1065e5, "\u067E\u0631\u062F\u0627\u062E\u062A \u0627\u0632 \u062D\u0633\u0627\u0628 \u062C\u0627\u0631\u06CC \u0628\u0627\u0646\u06A9 \u0645\u0644\u062A");
    const v7 = Number(
      insertVoucher.run(7, "1404/08/19", "\u0641\u0627\u06A9\u062A\u0648\u0631 \u0641\u0631\u0648\u0634 \u0648 \u062E\u062F\u0645\u0627\u062A \u067E\u0634\u062A\u06CC\u0628\u0627\u0646\u06CC \u0628\u0647 \u0634\u0631\u06A9\u062A \u0641\u0646\u0627\u0648\u0631\u06CC \u067E\u06CC\u0634\u0631\u0648 \u067E\u0627\u0631\u0633", "sales_invoice", "posted", 3, nowIso).lastInsertRowid
    );
    insertLine.run(v7, acc("1201"), partyIds[1], 14355e4, 0, "\u0628\u062F\u0647\u06A9\u0627\u0631 \u0634\u062F\u0646 \u0634\u0631\u06A9\u062A \u0641\u0646\u0627\u0648\u0631\u06CC \u067E\u06CC\u0634\u0631\u0648 \u067E\u0627\u0631\u0633");
    insertLine.run(v7, acc("4101"), null, 0, 112e6, "\u0641\u0631\u0648\u0634 \u067E\u0631\u06CC\u0646\u062A\u0631 \u0648 \u0645\u0648\u062F\u0645 \u0641\u06CC\u0628\u0631 \u0646\u0648\u0631\u06CC");
    insertLine.run(v7, acc("4102"), null, 0, 185e5, "\u062F\u0631\u0622\u0645\u062F \u062E\u062F\u0645\u0627\u062A \u0646\u0635\u0628 \u0648 \u067E\u0634\u062A\u06CC\u0628\u0627\u0646\u06CC \u0633\u0627\u0644\u0627\u0646\u0647");
    insertLine.run(v7, acc("2201"), null, 0, 1305e4, "\u0645\u0627\u0644\u06CC\u0627\u062A \u0627\u0631\u0632\u0634 \u0627\u0641\u0632\u0648\u062F\u0647");
    const inv3 = Number(
      db.prepare(
        "INSERT INTO invoices (invoice_no, kind, jalali_date, due_date, party_id, subtotal, discount, tax_amount, total, paid_amount, status, notes, voucher_id, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)"
      ).run("SAL-1404-002", "sale", "1404/08/19", "1404/09/19", partyIds[1], 1305e5, 0, 1305e4, 14355e4, 0, "unpaid", "\u0633\u0631\u0631\u0633\u06CC\u062F \u06CC\u06A9\u200C\u0645\u0627\u0647\u0647 \u0637\u0628\u0642 \u0642\u0631\u0627\u0631\u062F\u0627\u062F", v7, nowIso).lastInsertRowid
    );
    db.prepare("INSERT INTO invoice_items (invoice_id, product_id, item_name, qty, unit_price, discount, line_total) VALUES (?, ?, ?, ?, ?, ?, ?)").run(inv3, productIds[2], "\u067E\u0631\u06CC\u0646\u062A\u0631 \u0644\u06CC\u0632\u0631\u06CC \u0634\u0628\u06A9\u0647 M404", 4, 21e6, 0, 84e6);
    db.prepare("INSERT INTO invoice_items (invoice_id, product_id, item_name, qty, unit_price, discount, line_total) VALUES (?, ?, ?, ?, ?, ?, ?)").run(inv3, productIds[3], "\u0645\u0648\u062F\u0645 \u0631\u0648\u062A\u0631 \u0641\u06CC\u0628\u0631 \u0646\u0648\u0631\u06CC AX3000", 5, 58e5, 2e5, 28e6);
    db.prepare("INSERT INTO invoice_items (invoice_id, product_id, item_name, qty, unit_price, discount, line_total) VALUES (?, ?, ?, ?, ?, ?, ?)").run(inv3, productIds[4], "\u062E\u062F\u0645\u0627\u062A \u0646\u0635\u0628\u060C \u0631\u0627\u0647\u200C\u0627\u0646\u062F\u0627\u0632\u06CC \u0648 \u067E\u0634\u062A\u06CC\u0628\u0627\u0646\u06CC \u0633\u0627\u0644\u0627\u0646\u0647", 1, 185e5, 0, 185e5);
    const v8 = Number(
      insertVoucher.run(8, "1404/09/10", "\u0641\u0631\u0648\u0634 \u0646\u0642\u062F\u06CC \u062A\u062C\u0647\u06CC\u0632\u0627\u062A \u0628\u0647 \u0635\u0646\u0627\u06CC\u0639 \u062F\u06CC\u062C\u06CC\u062A\u0627\u0644 \u0627\u0644\u0628\u0631\u0632 \u0648 \u062A\u0633\u0648\u06CC\u0647 \u0646\u0642\u062F\u06CC", "sales_invoice", "posted", 4, nowIso).lastInsertRowid
    );
    insertLine.run(v8, acc("1201"), partyIds[3], 6952e4, 0, "\u0628\u062F\u0647\u06A9\u0627\u0631 \u0634\u062F\u0646 \u0635\u0646\u0627\u06CC\u0639 \u062F\u06CC\u062C\u06CC\u062A\u0627\u0644 \u0627\u0644\u0628\u0631\u0632");
    insertLine.run(v8, acc("4101"), null, 0, 632e5, "\u0641\u0631\u0648\u0634 \u0644\u067E\u200C\u062A\u0627\u067E \u0648 \u0645\u0648\u062F\u0645");
    insertLine.run(v8, acc("2201"), null, 0, 632e4, "\u0645\u0627\u0644\u06CC\u0627\u062A \u0627\u0631\u0632\u0634 \u0627\u0641\u0632\u0648\u062F\u0647");
    const inv4 = Number(
      db.prepare(
        "INSERT INTO invoices (invoice_no, kind, jalali_date, due_date, party_id, subtotal, discount, tax_amount, total, paid_amount, status, notes, voucher_id, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)"
      ).run("SAL-1404-003", "sale", "1404/09/10", "1404/09/10", partyIds[3], 632e5, 0, 632e4, 6952e4, 6952e4, "paid", "\u062A\u0633\u0648\u06CC\u0647 \u06A9\u0627\u0645\u0644 \u062F\u0631 \u0645\u062D\u0644", v8, nowIso).lastInsertRowid
    );
    db.prepare("INSERT INTO invoice_items (invoice_id, product_id, item_name, qty, unit_price, discount, line_total) VALUES (?, ?, ?, ?, ?, ?, ?)").run(inv4, productIds[0], "\u0644\u067E\u200C\u062A\u0627\u067E \u0645\u0647\u0646\u062F\u0633\u06CC ProBook 16", 1, 515e5, 0, 515e5);
    db.prepare("INSERT INTO invoice_items (invoice_id, product_id, item_name, qty, unit_price, discount, line_total) VALUES (?, ?, ?, ?, ?, ?, ?)").run(inv4, productIds[3], "\u0645\u0648\u062F\u0645 \u0631\u0648\u062A\u0631 \u0641\u06CC\u0628\u0631 \u0646\u0648\u0631\u06CC AX3000", 2, 585e4, 0, 117e5);
    const v9 = Number(
      insertVoucher.run(9, "1404/09/10", "\u062F\u0631\u06CC\u0627\u0641\u062A \u0648\u062C\u0647 \u0646\u0642\u062F\u06CC \u0641\u0627\u06A9\u062A\u0648\u0631 SAL-1404-003 \u0628\u0647 \u0635\u0646\u062F\u0648\u0642", "receipt", "posted", 4, nowIso).lastInsertRowid
    );
    insertLine.run(v9, acc("1101"), null, 6952e4, 0, "\u0648\u0627\u0631\u06CC\u0632 \u0628\u0647 \u0635\u0646\u062F\u0648\u0642 \u0631\u06CC\u0627\u0644\u06CC");
    insertLine.run(v9, acc("1201"), partyIds[3], 0, 6952e4, "\u062A\u0633\u0648\u06CC\u0647 \u0641\u0627\u06A9\u062A\u0648\u0631 \u0635\u0646\u0627\u06CC\u0639 \u062F\u06CC\u062C\u06CC\u062A\u0627\u0644 \u0627\u0644\u0628\u0631\u0632");
    db.prepare(
      "INSERT INTO payments (payment_no, kind, jalali_date, party_id, account_id, invoice_id, amount, method, reference_no, notes, voucher_id, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)"
    ).run("REC-1404-002", "receipt", "1404/09/10", partyIds[3], acc("1101"), inv4, 6952e4, "pos", "POS-99104", "\u067E\u0631\u062F\u0627\u062E\u062A \u06A9\u0627\u0631\u062A\u062E\u0648\u0627\u0646", v9, nowIso);
    const v10 = Number(
      insertVoucher.run(10, "1404/09/14", "\u067E\u0631\u062F\u0627\u062E\u062A \u062D\u0642\u0648\u0642 \u0622\u0630\u0631\u0645\u0627\u0647 \u0648 \u0627\u062C\u0627\u0631\u0647 \u062F\u0641\u062A\u0631 \u0645\u0631\u06A9\u0632\u06CC", "manual", "posted", null, nowIso).lastInsertRowid
    );
    insertLine.run(v10, acc("5202"), null, 75e6, 0, "\u062D\u0642\u0648\u0642 \u0622\u0630\u0631\u0645\u0627\u0647 \u067E\u0631\u0633\u0646\u0644");
    insertLine.run(v10, acc("5201"), null, 28e6, 0, "\u0627\u062C\u0627\u0631\u0647 \u0622\u0630\u0631\u0645\u0627\u0647 \u062F\u0641\u062A\u0631 \u0645\u0631\u06A9\u0632\u06CC");
    insertLine.run(v10, acc("1102"), null, 0, 103e6, "\u067E\u0631\u062F\u0627\u062E\u062A \u0627\u0632 \u0628\u0627\u0646\u06A9 \u0645\u0644\u062A");
    db.exec("COMMIT");
  } catch (err) {
    db.exec("ROLLBACK");
    throw err;
  }
}

// src/server/excel.ts
import ExcelJS from "exceljs";
function styleHeaderRow(row) {
  row.height = 28;
  row.eachCell((cell) => {
    cell.font = { name: "Vazirmatn", size: 11, bold: true, color: { argb: "FFFFFFFF" } };
    cell.fill = {
      type: "pattern",
      pattern: "solid",
      fgColor: { argb: "FF0F766E" }
    };
    cell.alignment = { vertical: "middle", horizontal: "center" };
    cell.border = {
      top: { style: "thin", color: { argb: "FFCBD5E1" } },
      bottom: { style: "thin", color: { argb: "FFCBD5E1" } },
      left: { style: "thin", color: { argb: "FFCBD5E1" } },
      right: { style: "thin", color: { argb: "FFCBD5E1" } }
    };
  });
}
function addRtlSheet(wb, name) {
  const ws = wb.addWorksheet(name, {
    views: [{ rightToLeft: true, state: "frozen", ySplit: 1 }]
  });
  return ws;
}
var DOC_TYPE_FA = {
  manual: "\u0633\u0646\u062F \u062F\u0633\u062A\u06CC",
  sales_invoice: "\u0641\u0627\u06A9\u062A\u0648\u0631 \u0641\u0631\u0648\u0634",
  purchase_invoice: "\u0641\u0627\u06A9\u062A\u0648\u0631 \u062E\u0631\u06CC\u062F",
  receipt: "\u062F\u0631\u06CC\u0627\u0641\u062A \u0648\u062C\u0647",
  payment: "\u067E\u0631\u062F\u0627\u062E\u062A \u0648\u062C\u0647",
  opening: "\u0633\u0646\u062F \u0627\u0641\u062A\u062A\u0627\u062D\u06CC\u0647"
};
var ACCOUNT_TYPE_FA = {
  asset: "\u062F\u0627\u0631\u0627\u06CC\u06CC",
  liability: "\u0628\u062F\u0647\u06CC",
  equity: "\u0633\u0631\u0645\u0627\u06CC\u0647",
  revenue: "\u062F\u0631\u0622\u0645\u062F",
  expense: "\u0647\u0632\u06CC\u0646\u0647"
};
var INVOICE_STATUS_FA = {
  unpaid: "\u067E\u0631\u062F\u0627\u062E\u062A\u200C\u0646\u0634\u062F\u0647",
  partial: "\u067E\u0631\u062F\u0627\u062E\u062A \u062C\u0632\u0626\u06CC",
  paid: "\u062A\u0633\u0648\u06CC\u0647\u200C\u0634\u062F\u0647"
};
async function generateFullExcelBuffer(db) {
  const wb = new ExcelJS.Workbook();
  wb.creator = "\u062A\u0631\u0627\u0632\u0646\u06AF\u0627\u0631";
  wb.created = /* @__PURE__ */ new Date();
  const wsTrial = addRtlSheet(wb, "\u062A\u0631\u0627\u0632 \u0622\u0632\u0645\u0627\u06CC\u0634\u06CC");
  wsTrial.columns = [
    { header: "\u06A9\u062F \u062D\u0633\u0627\u0628", key: "code", width: 14 },
    { header: "\u0639\u0646\u0648\u0627\u0646 \u062D\u0633\u0627\u0628", key: "name", width: 32 },
    { header: "\u06AF\u0631\u0648\u0647", key: "type", width: 14 },
    { header: "\u06AF\u0631\u062F\u0634 \u0628\u062F\u0647\u06A9\u0627\u0631", key: "total_debit", width: 20 },
    { header: "\u06AF\u0631\u062F\u0634 \u0628\u0633\u062A\u0627\u0646\u06A9\u0627\u0631", key: "total_credit", width: 20 },
    { header: "\u0645\u0627\u0646\u062F\u0647 \u0628\u062F\u0647\u06A9\u0627\u0631", key: "rem_debit", width: 20 },
    { header: "\u0645\u0627\u0646\u062F\u0647 \u0628\u0633\u062A\u0627\u0646\u06A9\u0627\u0631", key: "rem_credit", width: 20 }
  ];
  styleHeaderRow(wsTrial.getRow(1));
  const trialRows = db.prepare(
    `SELECT a.code, a.name, a.type,
              COALESCE(SUM(CASE WHEN v.status = 'posted' THEN vl.debit ELSE 0 END), 0) AS total_debit,
              COALESCE(SUM(CASE WHEN v.status = 'posted' THEN vl.credit ELSE 0 END), 0) AS total_credit
       FROM accounts a
       LEFT JOIN voucher_lines vl ON vl.account_id = a.id
       LEFT JOIN vouchers v ON v.id = vl.voucher_id
       GROUP BY a.id
       ORDER BY a.code ASC`
  ).all();
  for (const r of trialRows) {
    const diff = r.total_debit - r.total_credit;
    const row = wsTrial.addRow({
      code: r.code,
      name: r.name,
      type: ACCOUNT_TYPE_FA[r.type] || r.type,
      total_debit: r.total_debit,
      total_credit: r.total_credit,
      rem_debit: diff > 0 ? diff : 0,
      rem_credit: diff < 0 ? Math.abs(diff) : 0
    });
    ["total_debit", "total_credit", "rem_debit", "rem_credit"].forEach((k) => {
      row.getCell(k).numFmt = "#,##0";
    });
  }
  const wsJournal = addRtlSheet(wb, "\u062F\u0641\u062A\u0631 \u0631\u0648\u0632\u0646\u0627\u0645\u0647");
  wsJournal.columns = [
    { header: "\u0634\u0645\u0627\u0631\u0647 \u0633\u0646\u062F", key: "voucher_no", width: 12 },
    { header: "\u062A\u0627\u0631\u06CC\u062E", key: "jalali_date", width: 14 },
    { header: "\u0646\u0648\u0639", key: "doc_type", width: 16 },
    { header: "\u06A9\u062F \u062D\u0633\u0627\u0628", key: "account_code", width: 12 },
    { header: "\u0639\u0646\u0648\u0627\u0646 \u062D\u0633\u0627\u0628", key: "account_name", width: 28 },
    { header: "\u0637\u0631\u0641 \u062D\u0633\u0627\u0628", key: "party_name", width: 24 },
    { header: "\u0628\u062F\u0647\u06A9\u0627\u0631", key: "debit", width: 18 },
    { header: "\u0628\u0633\u062A\u0627\u0646\u06A9\u0627\u0631", key: "credit", width: 18 },
    { header: "\u0634\u0631\u062D \u0622\u0631\u062A\u06CC\u06A9\u0644", key: "line_desc", width: 36 },
    { header: "\u0634\u0631\u062D \u0633\u0646\u062F", key: "voucher_desc", width: 36 }
  ];
  styleHeaderRow(wsJournal.getRow(1));
  const journalRows = db.prepare(
    `SELECT v.voucher_no, v.jalali_date, v.doc_type, v.description AS voucher_desc,
              a.code AS account_code, a.name AS account_name,
              COALESCE(p.name, '-') AS party_name,
              vl.debit, vl.credit, vl.line_desc
       FROM voucher_lines vl
       JOIN vouchers v ON v.id = vl.voucher_id
       JOIN accounts a ON a.id = vl.account_id
       LEFT JOIN parties p ON p.id = vl.party_id
       ORDER BY v.jalali_date DESC, v.voucher_no DESC, vl.id ASC`
  ).all();
  for (const r of journalRows) {
    const row = wsJournal.addRow({
      ...r,
      doc_type: DOC_TYPE_FA[String(r.doc_type)] || r.doc_type
    });
    row.getCell("debit").numFmt = "#,##0";
    row.getCell("credit").numFmt = "#,##0";
  }
  const wsInv = addRtlSheet(wb, "\u0641\u0627\u06A9\u062A\u0648\u0631\u0647\u0627");
  wsInv.columns = [
    { header: "\u0634\u0645\u0627\u0631\u0647 \u0641\u0627\u06A9\u062A\u0648\u0631", key: "invoice_no", width: 16 },
    { header: "\u0646\u0648\u0639", key: "kind", width: 12 },
    { header: "\u062A\u0627\u0631\u06CC\u062E", key: "jalali_date", width: 14 },
    { header: "\u0637\u0631\u0641 \u062D\u0633\u0627\u0628", key: "party_name", width: 28 },
    { header: "\u062C\u0645\u0639 \u06A9\u0644", key: "subtotal", width: 18 },
    { header: "\u062A\u062E\u0641\u06CC\u0641", key: "discount", width: 14 },
    { header: "\u0645\u0627\u0644\u06CC\u0627\u062A", key: "tax_amount", width: 16 },
    { header: "\u0645\u0628\u0644\u063A \u0646\u0647\u0627\u06CC\u06CC", key: "total", width: 18 },
    { header: "\u067E\u0631\u062F\u0627\u062E\u062A\u200C\u0634\u062F\u0647", key: "paid_amount", width: 18 },
    { header: "\u0648\u0636\u0639\u06CC\u062A", key: "status", width: 16 }
  ];
  styleHeaderRow(wsInv.getRow(1));
  const invRows = db.prepare(
    `SELECT i.invoice_no, i.kind, i.jalali_date, p.name AS party_name,
              i.subtotal, i.discount, i.tax_amount, i.total, i.paid_amount, i.status
       FROM invoices i
       JOIN parties p ON p.id = i.party_id
       ORDER BY i.jalali_date DESC, i.id DESC`
  ).all();
  for (const r of invRows) {
    const row = wsInv.addRow({
      ...r,
      kind: r.kind === "sale" ? "\u0641\u0631\u0648\u0634" : "\u062E\u0631\u06CC\u062F",
      status: INVOICE_STATUS_FA[String(r.status)] || r.status
    });
    ["subtotal", "discount", "tax_amount", "total", "paid_amount"].forEach((k) => {
      row.getCell(k).numFmt = "#,##0";
    });
  }
  const wsParties = addRtlSheet(wb, "\u0637\u0631\u0641 \u062D\u0633\u0627\u0628\u200C\u0647\u0627");
  wsParties.columns = [
    { header: "\u06A9\u062F", key: "code", width: 12 },
    { header: "\u0646\u0627\u0645 \u0637\u0631\u0641 \u062D\u0633\u0627\u0628", key: "name", width: 28 },
    { header: "\u0646\u0648\u0639", key: "kind", width: 14 },
    { header: "\u062A\u0644\u0641\u0646", key: "phone", width: 18 },
    { header: "\u0634\u0646\u0627\u0633\u0647/\u06A9\u062F \u0645\u0644\u06CC", key: "national_id", width: 18 },
    { header: "\u0628\u062F\u0647\u06A9\u0627\u0631", key: "total_debit", width: 18 },
    { header: "\u0628\u0633\u062A\u0627\u0646\u06A9\u0627\u0631", key: "total_credit", width: 18 },
    { header: "\u0645\u0627\u0646\u062F\u0647 \u062E\u0627\u0644\u0635", key: "balance", width: 18 }
  ];
  styleHeaderRow(wsParties.getRow(1));
  const partyRows = db.prepare(
    `SELECT p.code, p.name, p.kind, p.phone, p.national_id,
              COALESCE(SUM(CASE WHEN v.status = 'posted' THEN vl.debit ELSE 0 END), 0) AS total_debit,
              COALESCE(SUM(CASE WHEN v.status = 'posted' THEN vl.credit ELSE 0 END), 0) AS total_credit
       FROM parties p
       LEFT JOIN voucher_lines vl ON vl.party_id = p.id
       LEFT JOIN vouchers v ON v.id = vl.voucher_id
       GROUP BY p.id
       ORDER BY p.code ASC`
  ).all();
  for (const r of partyRows) {
    const kindFa = r.kind === "customer" ? "\u0645\u0634\u062A\u0631\u06CC" : r.kind === "vendor" ? "\u062A\u0627\u0645\u06CC\u0646\u200C\u06A9\u0646\u0646\u062F\u0647" : "\u0645\u0634\u062A\u0631\u06CC \u0648 \u062A\u0627\u0645\u06CC\u0646\u200C\u06A9\u0646\u0646\u062F\u0647";
    const row = wsParties.addRow({
      ...r,
      kind: kindFa,
      balance: r.total_debit - r.total_credit
    });
    ["total_debit", "total_credit", "balance"].forEach((k) => {
      row.getCell(k).numFmt = "#,##0";
    });
  }
  const out = await wb.xlsx.writeBuffer();
  return Buffer.from(out);
}
async function generateSearchExcelBuffer(rows) {
  const wb = new ExcelJS.Workbook();
  wb.creator = "\u062A\u0631\u0627\u0632\u0646\u06AF\u0627\u0631";
  const ws = addRtlSheet(wb, "\u0646\u062A\u0627\u06CC\u062C \u062C\u0633\u062A\u062C\u0648");
  ws.columns = [
    { header: "\u0634\u0645\u0627\u0631\u0647 \u0633\u0646\u062F", key: "voucher_no", width: 12 },
    { header: "\u062A\u0627\u0631\u06CC\u062E", key: "jalali_date", width: 14 },
    { header: "\u0646\u0648\u0639", key: "doc_type", width: 16 },
    { header: "\u06A9\u062F \u062D\u0633\u0627\u0628", key: "account_code", width: 12 },
    { header: "\u0639\u0646\u0648\u0627\u0646 \u062D\u0633\u0627\u0628", key: "account_name", width: 26 },
    { header: "\u0637\u0631\u0641 \u062D\u0633\u0627\u0628", key: "party_name", width: 24 },
    { header: "\u0628\u062F\u0647\u06A9\u0627\u0631", key: "debit", width: 18 },
    { header: "\u0628\u0633\u062A\u0627\u0646\u06A9\u0627\u0631", key: "credit", width: 18 },
    { header: "\u0634\u0631\u062D \u0622\u0631\u062A\u06CC\u06A9\u0644", key: "line_desc", width: 32 },
    { header: "\u0634\u0631\u062D \u0633\u0646\u062F", key: "voucher_desc", width: 32 }
  ];
  styleHeaderRow(ws.getRow(1));
  for (const r of rows) {
    const row = ws.addRow({
      ...r,
      doc_type: DOC_TYPE_FA[r.doc_type] || r.doc_type,
      party_name: r.party_name || "-"
    });
    row.getCell("debit").numFmt = "#,##0";
    row.getCell("credit").numFmt = "#,##0";
  }
  const out = await wb.xlsx.writeBuffer();
  return Buffer.from(out);
}

// src/lib/jalali.ts
function toEnglishDigits(input) {
  return input.replace(/[۰-۹]/g, (d) => String("\u06F0\u06F1\u06F2\u06F3\u06F4\u06F5\u06F6\u06F7\u06F8\u06F9".indexOf(d))).replace(/[٠-٩]/g, (d) => String("\u0660\u0661\u0662\u0663\u0664\u0665\u0666\u0667\u0668\u0669".indexOf(d)));
}
function gregorianToJalali(gy, gm, gd) {
  const g_d_m = [0, 31, 59, 90, 120, 151, 181, 212, 243, 273, 304, 334];
  let gy2 = gm > 2 ? gy + 1 : gy;
  let days = 355666 + 365 * gy + Math.floor((gy2 + 3) / 4) - Math.floor((gy2 + 99) / 100) + Math.floor((gy2 + 399) / 400) + gd + g_d_m[gm - 1];
  let jy = -1595 + 33 * Math.floor(days / 12053);
  days %= 12053;
  jy += 4 * Math.floor(days / 1461);
  days %= 1461;
  if (days > 365) {
    jy += Math.floor((days - 1) / 365);
    days = (days - 1) % 365;
  }
  const jm = days < 186 ? 1 + Math.floor(days / 31) : 7 + Math.floor((days - 186) / 30);
  const jd = 1 + (days < 186 ? days % 31 : (days - 186) % 30);
  return [jy, jm, jd];
}
function getTodayJalali() {
  const now = /* @__PURE__ */ new Date();
  const [jy, jm, jd] = gregorianToJalali(now.getFullYear(), now.getMonth() + 1, now.getDate());
  const mm = String(jm).padStart(2, "0");
  const dd = String(jd).padStart(2, "0");
  return `${jy}/${mm}/${dd}`;
}
function normalizeJalaliDate(input) {
  const cleaned = toEnglishDigits(input.trim()).replace(/-/g, "/");
  const match = cleaned.match(/^(\d{4})\/(\d{1,2})\/(\d{1,2})$/);
  if (!match) return cleaned;
  return `${match[1]}/${match[2].padStart(2, "0")}/${match[3].padStart(2, "0")}`;
}

// server.ts
dotenv.config();
var PORT = process.env.PORT !== void 0 ? Number(process.env.PORT) : 3e3;
var SESSION_SECRET = process.env.SESSION_SECRET || crypto2.randomBytes(32).toString("hex");
var TOKEN_TTL_MS = 24 * 60 * 60 * 1e3;
function signToken(sub) {
  const now = Date.now();
  const payload = { sub, iat: now, exp: now + TOKEN_TTL_MS };
  const encoded = Buffer.from(JSON.stringify(payload)).toString("base64url");
  const sig = crypto2.createHmac("sha256", SESSION_SECRET).update(encoded).digest("base64url");
  return `${encoded}.${sig}`;
}
function verifyToken(token) {
  const parts = token.split(".");
  if (parts.length !== 2) return null;
  const [encoded, sig] = parts;
  const expected = crypto2.createHmac("sha256", SESSION_SECRET).update(encoded).digest("base64url");
  const sigBuf = Buffer.from(sig);
  const expBuf = Buffer.from(expected);
  if (sigBuf.length !== expBuf.length || !crypto2.timingSafeEqual(sigBuf, expBuf)) {
    return null;
  }
  try {
    const parsed = JSON.parse(Buffer.from(encoded, "base64url").toString("utf8"));
    if (!parsed.exp || Date.now() > parsed.exp) return null;
    return parsed;
  } catch {
    return null;
  }
}
function getSetting(key) {
  const db = getDb();
  const row = db.prepare("SELECT value FROM app_settings WHERE key = ?").get(key);
  return row ? row.value : null;
}
function setSetting(key, value) {
  const db = getDb();
  db.prepare(
    "INSERT INTO app_settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value"
  ).run(key, value);
}
function requireAuth(req, res, next) {
  const header = req.headers.authorization;
  if (!header || !header.startsWith("Bearer ")) {
    res.status(401).json({ error: "\u0627\u062D\u0631\u0627\u0632 \u0647\u0648\u06CC\u062A \u0627\u0644\u0632\u0627\u0645\u06CC \u0627\u0633\u062A" });
    return;
  }
  const token = header.slice(7).trim();
  const payload = verifyToken(token);
  if (!payload) {
    res.status(401).json({ error: "\u0646\u0634\u0633\u062A \u06A9\u0627\u0631\u0628\u0631\u06CC \u0645\u0646\u0642\u0636\u06CC \u06CC\u0627 \u0646\u0627\u0645\u0639\u062A\u0628\u0631 \u0627\u0633\u062A" });
    return;
  }
  next();
}
function getAccountByCode(code) {
  const db = getDb();
  const row = db.prepare("SELECT id, code, name FROM accounts WHERE code = ?").get(code);
  if (!row) {
    throw new Error(`\u062D\u0633\u0627\u0628 \u0627\u0633\u062A\u0627\u0646\u062F\u0627\u0631\u062F \u0628\u0627 \u06A9\u062F ${code} \u06CC\u0627\u0641\u062A \u0646\u0634\u062F`);
  }
  return row;
}
function getNextVoucherNo() {
  const db = getDb();
  const row = db.prepare("SELECT COALESCE(MAX(voucher_no), 0) AS max_no FROM vouchers").get();
  return row.max_no + 1;
}
function sanitizeSearchLike(q) {
  const clean = toEnglishDigits(q.trim());
  return `%${clean.replace(/[%_\\]/g, "\\$&")}%`;
}
async function startServer() {
  getDb();
  const app = express();
  app.use(express.json({ limit: "25mb" }));
  app.get("/api/auth/status", (_req, res) => {
    const envPasscode = process.env.ADMIN_PASSCODE?.trim();
    const storedHash = getSetting("admin_password_hash");
    const initialized = Boolean(envPasscode || storedHash);
    res.json({
      initialized,
      usesEnvPasscode: Boolean(envPasscode),
      companyName: getSetting("company_name") || "\u0634\u0631\u06A9\u062A \u062A\u0631\u0627\u0632\u0646\u06AF\u0627\u0631",
      fiscalYear: getSetting("fiscal_year") || "1404",
      currencyUnit: getSetting("currency_unit") || "\u062A\u0648\u0645\u0627\u0646",
      taxRate: Number(getSetting("tax_rate") || "10")
    });
  });
  app.post("/api/auth/setup", (req, res) => {
    const envPasscode = process.env.ADMIN_PASSCODE?.trim();
    const existingHash = getSetting("admin_password_hash");
    if (envPasscode || existingHash) {
      res.status(409).json({ error: "\u0633\u06CC\u0633\u062A\u0645 \u0642\u0628\u0644\u0627\u064B \u0631\u0627\u0647\u200C\u0627\u0646\u062F\u0627\u0632\u06CC \u0634\u062F\u0647 \u0627\u0633\u062A. \u0644\u0637\u0641\u0627\u064B \u0648\u0627\u0631\u062F \u0634\u0648\u06CC\u062F." });
      return;
    }
    const { password, companyName, fiscalYear, currencyUnit } = req.body;
    if (!password || typeof password !== "string" || password.length < 4) {
      res.status(400).json({ error: "\u0631\u0645\u0632 \u0639\u0628\u0648\u0631 \u0628\u0627\u06CC\u062F \u062D\u062F\u0627\u0642\u0644 \u06F4 \u06A9\u0627\u0631\u0627\u06A9\u062A\u0631 \u0628\u0627\u0634\u062F" });
      return;
    }
    const { hash, salt } = hashPassword(password);
    const db = getDb();
    db.exec("BEGIN IMMEDIATE");
    try {
      setSetting("admin_password_hash", hash);
      setSetting("admin_salt", salt);
      if (companyName && companyName.trim()) setSetting("company_name", companyName.trim());
      if (fiscalYear && fiscalYear.trim()) setSetting("fiscal_year", toEnglishDigits(fiscalYear.trim()));
      if (currencyUnit === "\u0631\u06CC\u0627\u0644" || currencyUnit === "\u062A\u0648\u0645\u0627\u0646") setSetting("currency_unit", currencyUnit);
      db.exec("COMMIT");
    } catch (err) {
      db.exec("ROLLBACK");
      res.status(500).json({ error: "\u062E\u0637\u0627 \u062F\u0631 \u0630\u062E\u06CC\u0631\u0647 \u062A\u0646\u0638\u06CC\u0645\u0627\u062A \u0627\u0648\u0644\u06CC\u0647" });
      return;
    }
    res.json({ token: signToken("admin") });
  });
  app.post("/api/auth/login", (req, res) => {
    const { password } = req.body;
    if (!password || typeof password !== "string") {
      res.status(400).json({ error: "\u0631\u0645\u0632 \u0639\u0628\u0648\u0631 \u0631\u0627 \u0648\u0627\u0631\u062F \u06A9\u0646\u06CC\u062F" });
      return;
    }
    const envPasscode = process.env.ADMIN_PASSCODE?.trim();
    if (envPasscode) {
      const a = Buffer.from(password);
      const b = Buffer.from(envPasscode);
      if (a.length !== b.length || !crypto2.timingSafeEqual(a, b)) {
        res.status(401).json({ error: "\u0631\u0645\u0632 \u0639\u0628\u0648\u0631 \u0646\u0627\u062F\u0631\u0633\u062A \u0627\u0633\u062A" });
        return;
      }
      res.json({ token: signToken("admin") });
      return;
    }
    const storedHash = getSetting("admin_password_hash");
    const salt = getSetting("admin_salt");
    if (!storedHash || !salt) {
      res.status(400).json({ error: "\u0627\u0628\u062A\u062F\u0627 \u0631\u0627\u0647\u200C\u0627\u0646\u062F\u0627\u0632\u06CC \u0627\u0648\u0644\u06CC\u0647 \u0631\u0627 \u062A\u06A9\u0645\u06CC\u0644 \u06A9\u0646\u06CC\u062F" });
      return;
    }
    if (!verifyPassword(password, storedHash, salt)) {
      res.status(401).json({ error: "\u0631\u0645\u0632 \u0639\u0628\u0648\u0631 \u0646\u0627\u062F\u0631\u0633\u062A \u0627\u0633\u062A" });
      return;
    }
    res.json({ token: signToken("admin") });
  });
  app.post("/api/auth/change-password", requireAuth, (req, res) => {
    if (process.env.ADMIN_PASSCODE?.trim()) {
      res.status(400).json({ error: "\u0631\u0645\u0632 \u0639\u0628\u0648\u0631 \u0627\u0632 \u0637\u0631\u06CC\u0642 \u0645\u062A\u063A\u06CC\u0631 \u0645\u062D\u06CC\u0637\u06CC \u0645\u062F\u06CC\u0631\u06CC\u062A \u0645\u06CC\u200C\u0634\u0648\u062F" });
      return;
    }
    const { currentPassword, newPassword } = req.body;
    if (!currentPassword || !newPassword || newPassword.length < 4) {
      res.status(400).json({ error: "\u0631\u0645\u0632 \u0639\u0628\u0648\u0631 \u062C\u062F\u06CC\u062F \u0628\u0627\u06CC\u062F \u062D\u062F\u0627\u0642\u0644 \u06F4 \u06A9\u0627\u0631\u0627\u06A9\u062A\u0631 \u0628\u0627\u0634\u062F" });
      return;
    }
    const storedHash = getSetting("admin_password_hash");
    const salt = getSetting("admin_salt");
    if (!storedHash || !salt || !verifyPassword(currentPassword, storedHash, salt)) {
      res.status(401).json({ error: "\u0631\u0645\u0632 \u0639\u0628\u0648\u0631 \u0641\u0639\u0644\u06CC \u0635\u062D\u06CC\u062D \u0646\u06CC\u0633\u062A" });
      return;
    }
    const updated = hashPassword(newPassword);
    setSetting("admin_password_hash", updated.hash);
    setSetting("admin_salt", updated.salt);
    res.json({ ok: true });
  });
  app.get("/api/settings", requireAuth, (_req, res) => {
    res.json({
      companyName: getSetting("company_name") || "\u0634\u0631\u06A9\u062A \u062A\u0631\u0627\u0632\u0646\u06AF\u0627\u0631",
      fiscalYear: getSetting("fiscal_year") || "1404",
      currencyUnit: getSetting("currency_unit") || "\u062A\u0648\u0645\u0627\u0646",
      taxRate: Number(getSetting("tax_rate") || "10"),
      dbPath: getDbPath()
    });
  });
  app.put("/api/settings", requireAuth, (req, res) => {
    const { companyName, fiscalYear, currencyUnit, taxRate } = req.body;
    if (companyName && companyName.trim()) setSetting("company_name", companyName.trim());
    if (fiscalYear && fiscalYear.trim()) setSetting("fiscal_year", toEnglishDigits(fiscalYear.trim()));
    if (currencyUnit === "\u0631\u06CC\u0627\u0644" || currencyUnit === "\u062A\u0648\u0645\u0627\u0646") setSetting("currency_unit", currencyUnit);
    if (typeof taxRate === "number" && taxRate >= 0 && taxRate <= 50) {
      setSetting("tax_rate", String(taxRate));
    }
    res.json({ ok: true });
  });
  app.get("/api/dashboard", requireAuth, (_req, res) => {
    const db = getDb();
    const accountSums = db.prepare(
      `SELECT a.type,
                COALESCE(SUM(CASE WHEN v.status = 'posted' THEN vl.debit ELSE 0 END), 0) AS debit,
                COALESCE(SUM(CASE WHEN v.status = 'posted' THEN vl.credit ELSE 0 END), 0) AS credit
         FROM accounts a
         LEFT JOIN voucher_lines vl ON vl.account_id = a.id
         LEFT JOIN vouchers v ON v.id = vl.voucher_id
         GROUP BY a.type`
    ).all();
    const totals = {
      asset: 0,
      liability: 0,
      equity: 0,
      revenue: 0,
      expense: 0
    };
    for (const row of accountSums) {
      if (row.type === "asset" || row.type === "expense") {
        totals[row.type] = row.debit - row.credit;
      } else {
        totals[row.type] = row.credit - row.debit;
      }
    }
    const cashBank = db.prepare(
      `SELECT COALESCE(SUM(vl.debit - vl.credit), 0) AS cash_total
         FROM voucher_lines vl
         JOIN vouchers v ON v.id = vl.voucher_id
         JOIN accounts a ON a.id = vl.account_id
         WHERE v.status = 'posted' AND a.code IN ('1101', '1102', '1103')`
    ).get();
    const monthlyRows = db.prepare(
      `SELECT SUBSTR(v.jalali_date, 6, 2) AS month,
                COALESCE(SUM(CASE WHEN a.type = 'revenue' THEN vl.credit - vl.debit ELSE 0 END), 0) AS revenue,
                COALESCE(SUM(CASE WHEN a.type = 'expense' THEN vl.debit - vl.credit ELSE 0 END), 0) AS expense
         FROM voucher_lines vl
         JOIN vouchers v ON v.id = vl.voucher_id
         JOIN accounts a ON a.id = vl.account_id
         WHERE v.status = 'posted'
         GROUP BY SUBSTR(v.jalali_date, 6, 2)
         ORDER BY month ASC`
    ).all();
    const recentVouchers = db.prepare(
      `SELECT v.id, v.voucher_no, v.jalali_date, v.description, v.doc_type, v.status,
                COALESCE(SUM(vl.debit), 0) AS total_amount
         FROM vouchers v
         LEFT JOIN voucher_lines vl ON vl.voucher_id = v.id
         GROUP BY v.id
         ORDER BY v.jalali_date DESC, v.voucher_no DESC
         LIMIT 6`
    ).all();
    const unpaidInvoices = db.prepare(
      `SELECT i.id, i.invoice_no, i.kind, i.jalali_date, i.due_date, i.total, i.paid_amount, i.status,
                p.name AS party_name
         FROM invoices i
         JOIN parties p ON p.id = i.party_id
         WHERE i.status != 'paid'
         ORDER BY i.jalali_date DESC
         LIMIT 6`
    ).all();
    const counts = db.prepare(
      `SELECT
          (SELECT COUNT(*) FROM vouchers) AS vouchers,
          (SELECT COUNT(*) FROM invoices) AS invoices,
          (SELECT COUNT(*) FROM parties) AS parties,
          (SELECT COUNT(*) FROM products) AS products`
    ).get();
    res.json({
      kpis: {
        totalAssets: totals.asset,
        cashAndBank: cashBank.cash_total,
        totalRevenue: totals.revenue,
        totalExpense: totals.expense,
        netProfit: totals.revenue - totals.expense,
        totalLiabilities: totals.liability
      },
      monthlySeries: monthlyRows,
      recentVouchers,
      unpaidInvoices,
      counts
    });
  });
  app.get("/api/accounts", requireAuth, (_req, res) => {
    const db = getDb();
    const rows = db.prepare(
      `SELECT a.*,
                COALESCE(SUM(CASE WHEN v.status = 'posted' THEN vl.debit ELSE 0 END), 0) AS total_debit,
                COALESCE(SUM(CASE WHEN v.status = 'posted' THEN vl.credit ELSE 0 END), 0) AS total_credit
         FROM accounts a
         LEFT JOIN voucher_lines vl ON vl.account_id = a.id
         LEFT JOIN vouchers v ON v.id = vl.voucher_id
         GROUP BY a.id
         ORDER BY a.code ASC`
    ).all();
    res.json(rows);
  });
  app.post("/api/accounts", requireAuth, (req, res) => {
    const { code, name, type, description } = req.body;
    const cleanCode = toEnglishDigits(String(code || "").trim());
    if (!cleanCode || !name?.trim()) {
      res.status(400).json({ error: "\u06A9\u062F \u0648 \u0639\u0646\u0648\u0627\u0646 \u062D\u0633\u0627\u0628 \u0627\u0644\u0632\u0627\u0645\u06CC \u0627\u0633\u062A" });
      return;
    }
    if (!type || !["asset", "liability", "equity", "revenue", "expense"].includes(type)) {
      res.status(400).json({ error: "\u0646\u0648\u0639 \u062D\u0633\u0627\u0628 \u0646\u0627\u0645\u0639\u062A\u0628\u0631 \u0627\u0633\u062A" });
      return;
    }
    const normalBalance = type === "asset" || type === "expense" ? "debit" : "credit";
    const db = getDb();
    try {
      const result = db.prepare(
        "INSERT INTO accounts (code, name, type, parent_code, normal_balance, is_system, description) VALUES (?, ?, ?, ?, ?, 0, ?)"
      ).run(cleanCode, name.trim(), type, cleanCode.slice(0, 2), normalBalance, (description || "").trim());
      res.status(201).json({ id: Number(result.lastInsertRowid) });
    } catch {
      res.status(409).json({ error: "\u06A9\u062F \u062D\u0633\u0627\u0628 \u062A\u06A9\u0631\u0627\u0631\u06CC \u0627\u0633\u062A" });
    }
  });
  app.delete("/api/accounts/:id", requireAuth, (req, res) => {
    const id = Number(req.params.id);
    const db = getDb();
    const acc = db.prepare("SELECT is_system FROM accounts WHERE id = ?").get(id);
    if (!acc) {
      res.status(404).json({ error: "\u062D\u0633\u0627\u0628 \u06CC\u0627\u0641\u062A \u0646\u0634\u062F" });
      return;
    }
    if (acc.is_system === 1) {
      res.status(400).json({ error: "\u062D\u0633\u0627\u0628\u200C\u0647\u0627\u06CC \u067E\u0627\u06CC\u0647 \u0633\u06CC\u0633\u062A\u0645 \u0642\u0627\u0628\u0644 \u062D\u0630\u0641 \u0646\u06CC\u0633\u062A\u0646\u062F" });
      return;
    }
    const used = db.prepare("SELECT COUNT(*) AS cnt FROM voucher_lines WHERE account_id = ?").get(id);
    if (used.cnt > 0) {
      res.status(400).json({ error: "\u0627\u06CC\u0646 \u062D\u0633\u0627\u0628 \u062F\u0627\u0631\u0627\u06CC \u06AF\u0631\u062F\u0634 \u0645\u0627\u0644\u06CC \u0627\u0633\u062A \u0648 \u0642\u0627\u0628\u0644 \u062D\u0630\u0641 \u0646\u06CC\u0633\u062A" });
      return;
    }
    db.prepare("DELETE FROM accounts WHERE id = ?").run(id);
    res.json({ ok: true });
  });
  app.get("/api/parties", requireAuth, (_req, res) => {
    const db = getDb();
    const rows = db.prepare(
      `SELECT p.*,
                COALESCE(SUM(CASE WHEN v.status = 'posted' THEN vl.debit ELSE 0 END), 0) AS total_debit,
                COALESCE(SUM(CASE WHEN v.status = 'posted' THEN vl.credit ELSE 0 END), 0) AS total_credit
         FROM parties p
         LEFT JOIN voucher_lines vl ON vl.party_id = p.id
         LEFT JOIN vouchers v ON v.id = vl.voucher_id
         GROUP BY p.id
         ORDER BY p.id DESC`
    ).all();
    res.json(rows);
  });
  app.post("/api/parties", requireAuth, (req, res) => {
    const { code, name, kind, phone, nationalId, address, creditLimit, notes } = req.body;
    if (!String(name || "").trim()) {
      res.status(400).json({ error: "\u0646\u0627\u0645 \u0637\u0631\u0641 \u062D\u0633\u0627\u0628 \u0627\u0644\u0632\u0627\u0645\u06CC \u0627\u0633\u062A" });
      return;
    }
    const validKind = ["customer", "vendor", "both"].includes(String(kind)) ? String(kind) : "customer";
    const db = getDb();
    const nextNumRow = db.prepare("SELECT COALESCE(MAX(id), 100) + 101 AS nxt FROM parties").get();
    const finalCode = String(code || `P-${nextNumRow.nxt}`).trim();
    try {
      const result = db.prepare(
        "INSERT INTO parties (code, name, kind, phone, national_id, address, credit_limit, notes, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)"
      ).run(
        finalCode,
        String(name).trim(),
        validKind,
        toEnglishDigits(String(phone || "").trim()),
        toEnglishDigits(String(nationalId || "").trim()),
        String(address || "").trim(),
        Math.max(0, Number(creditLimit || 0)),
        String(notes || "").trim(),
        (/* @__PURE__ */ new Date()).toISOString()
      );
      res.status(201).json({ id: Number(result.lastInsertRowid) });
    } catch {
      res.status(409).json({ error: "\u06A9\u062F \u0637\u0631\u0641 \u062D\u0633\u0627\u0628 \u062A\u06A9\u0631\u0627\u0631\u06CC \u0627\u0633\u062A" });
    }
  });
  app.put("/api/parties/:id", requireAuth, (req, res) => {
    const id = Number(req.params.id);
    const { name, kind, phone, nationalId, address, creditLimit, notes } = req.body;
    if (!String(name || "").trim()) {
      res.status(400).json({ error: "\u0646\u0627\u0645 \u0637\u0631\u0641 \u062D\u0633\u0627\u0628 \u0627\u0644\u0632\u0627\u0645\u06CC \u0627\u0633\u062A" });
      return;
    }
    const validKind = ["customer", "vendor", "both"].includes(String(kind)) ? String(kind) : "customer";
    const db = getDb();
    db.prepare(
      "UPDATE parties SET name = ?, kind = ?, phone = ?, national_id = ?, address = ?, credit_limit = ?, notes = ? WHERE id = ?"
    ).run(
      String(name).trim(),
      validKind,
      toEnglishDigits(String(phone || "").trim()),
      toEnglishDigits(String(nationalId || "").trim()),
      String(address || "").trim(),
      Math.max(0, Number(creditLimit || 0)),
      String(notes || "").trim(),
      id
    );
    res.json({ ok: true });
  });
  app.delete("/api/parties/:id", requireAuth, (req, res) => {
    const id = Number(req.params.id);
    const db = getDb();
    const usedInv = db.prepare("SELECT COUNT(*) AS cnt FROM invoices WHERE party_id = ?").get(id);
    const usedLines = db.prepare("SELECT COUNT(*) AS cnt FROM voucher_lines WHERE party_id = ?").get(id);
    if (usedInv.cnt > 0 || usedLines.cnt > 0) {
      res.status(400).json({ error: "\u0627\u06CC\u0646 \u0637\u0631\u0641 \u062D\u0633\u0627\u0628 \u062F\u0627\u0631\u0627\u06CC \u0641\u0627\u06A9\u062A\u0648\u0631 \u06CC\u0627 \u06AF\u0631\u062F\u0634 \u0645\u0627\u0644\u06CC \u0627\u0633\u062A \u0648 \u0642\u0627\u0628\u0644 \u062D\u0630\u0641 \u0646\u06CC\u0633\u062A" });
      return;
    }
    db.prepare("DELETE FROM parties WHERE id = ?").run(id);
    res.json({ ok: true });
  });
  app.get("/api/products", requireAuth, (_req, res) => {
    const db = getDb();
    const rows = db.prepare("SELECT * FROM products ORDER BY id DESC").all();
    res.json(rows);
  });
  app.post("/api/products", requireAuth, (req, res) => {
    const { sku, name, category, unit, buyPrice, sellPrice, stock, isService } = req.body;
    if (!String(name || "").trim()) {
      res.status(400).json({ error: "\u0646\u0627\u0645 \u06A9\u0627\u0644\u0627 \u06CC\u0627 \u062E\u062F\u0645\u062A \u0627\u0644\u0632\u0627\u0645\u06CC \u0627\u0633\u062A" });
      return;
    }
    const db = getDb();
    const nxt = db.prepare("SELECT COALESCE(MAX(id), 0) + 1001 AS n FROM products").get().n;
    const finalSku = String(sku || `PRD-${nxt}`).trim();
    try {
      const result = db.prepare(
        "INSERT INTO products (sku, name, category, unit, buy_price, sell_price, stock, is_service, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)"
      ).run(
        finalSku,
        String(name).trim(),
        String(category || "\u0639\u0645\u0648\u0645\u06CC").trim(),
        String(unit || "\u0639\u062F\u062F").trim(),
        Math.max(0, Number(buyPrice || 0)),
        Math.max(0, Number(sellPrice || 0)),
        isService ? 0 : Math.max(0, Number(stock || 0)),
        isService ? 1 : 0,
        (/* @__PURE__ */ new Date()).toISOString()
      );
      res.status(201).json({ id: Number(result.lastInsertRowid) });
    } catch {
      res.status(409).json({ error: "\u06A9\u062F \u06A9\u0627\u0644\u0627 (SKU) \u062A\u06A9\u0631\u0627\u0631\u06CC \u0627\u0633\u062A" });
    }
  });
  app.put("/api/products/:id", requireAuth, (req, res) => {
    const id = Number(req.params.id);
    const { name, category, unit, buyPrice, sellPrice, stock, isService } = req.body;
    if (!String(name || "").trim()) {
      res.status(400).json({ error: "\u0646\u0627\u0645 \u06A9\u0627\u0644\u0627 \u06CC\u0627 \u062E\u062F\u0645\u062A \u0627\u0644\u0632\u0627\u0645\u06CC \u0627\u0633\u062A" });
      return;
    }
    const db = getDb();
    db.prepare(
      "UPDATE products SET name = ?, category = ?, unit = ?, buy_price = ?, sell_price = ?, stock = ?, is_service = ? WHERE id = ?"
    ).run(
      String(name).trim(),
      String(category || "\u0639\u0645\u0648\u0645\u06CC").trim(),
      String(unit || "\u0639\u062F\u062F").trim(),
      Math.max(0, Number(buyPrice || 0)),
      Math.max(0, Number(sellPrice || 0)),
      isService ? 0 : Math.max(0, Number(stock || 0)),
      isService ? 1 : 0,
      id
    );
    res.json({ ok: true });
  });
  app.delete("/api/products/:id", requireAuth, (req, res) => {
    const id = Number(req.params.id);
    const db = getDb();
    db.prepare("DELETE FROM products WHERE id = ?").run(id);
    res.json({ ok: true });
  });
  app.get("/api/vouchers", requireAuth, (_req, res) => {
    const db = getDb();
    const rows = db.prepare(
      `SELECT v.*,
                COALESCE(SUM(vl.debit), 0) AS total_debit,
                COALESCE(SUM(vl.credit), 0) AS total_credit,
                COUNT(vl.id) AS line_count
         FROM vouchers v
         LEFT JOIN voucher_lines vl ON vl.voucher_id = v.id
         GROUP BY v.id
         ORDER BY v.jalali_date DESC, v.voucher_no DESC`
    ).all();
    res.json(rows);
  });
  app.get("/api/vouchers/:id", requireAuth, (req, res) => {
    const id = Number(req.params.id);
    const db = getDb();
    const voucher = db.prepare("SELECT * FROM vouchers WHERE id = ?").get(id);
    if (!voucher) {
      res.status(404).json({ error: "\u0633\u0646\u062F \u06CC\u0627\u0641\u062A \u0646\u0634\u062F" });
      return;
    }
    const lines = db.prepare(
      `SELECT vl.*, a.code AS account_code, a.name AS account_name, p.name AS party_name
         FROM voucher_lines vl
         JOIN accounts a ON a.id = vl.account_id
         LEFT JOIN parties p ON p.id = vl.party_id
         WHERE vl.voucher_id = ?
         ORDER BY vl.id ASC`
    ).all(id);
    res.json({ ...voucher, lines });
  });
  app.post("/api/vouchers", requireAuth, (req, res) => {
    const { jalaliDate, description, status, lines } = req.body;
    if (!description?.trim() || !Array.isArray(lines) || lines.length < 2) {
      res.status(400).json({ error: "\u0634\u0631\u062D \u0633\u0646\u062F \u0648 \u062D\u062F\u0627\u0642\u0644 \u062F\u0648 \u0622\u0631\u062A\u06CC\u06A9\u0644 \u0628\u062F\u0647\u06A9\u0627\u0631/\u0628\u0633\u062A\u0627\u0646\u06A9\u0627\u0631 \u0627\u0644\u0632\u0627\u0645\u06CC \u0627\u0633\u062A" });
      return;
    }
    const cleanDate = normalizeJalaliDate(jalaliDate || getTodayJalali());
    const finalStatus = status === "draft" ? "draft" : "posted";
    let sumDebit = 0;
    let sumCredit = 0;
    for (const l of lines) {
      const d = Math.max(0, Math.round(Number(l.debit || 0)));
      const c = Math.max(0, Math.round(Number(l.credit || 0)));
      if (d > 0 && c > 0 || d === 0 && c === 0) {
        res.status(400).json({ error: "\u0647\u0631 \u0631\u062F\u06CC\u0641 \u0633\u0646\u062F \u0628\u0627\u06CC\u062F \u062F\u0642\u06CC\u0642\u0627\u064B \u062F\u0627\u0631\u0627\u06CC \u0645\u0628\u0644\u063A \u0628\u062F\u0647\u06A9\u0627\u0631 \u06CC\u0627 \u0628\u0633\u062A\u0627\u0646\u06A9\u0627\u0631 \u0628\u0627\u0634\u062F" });
        return;
      }
      sumDebit += d;
      sumCredit += c;
    }
    if (finalStatus === "posted" && sumDebit !== sumCredit) {
      res.status(400).json({ error: "\u0628\u0631\u0627\u06CC \u0642\u0637\u0639\u06CC \u06A9\u0631\u062F\u0646 \u0633\u0646\u062F\u060C \u062C\u0645\u0639 \u0628\u062F\u0647\u06A9\u0627\u0631 \u0648 \u0628\u0633\u062A\u0627\u0646\u06A9\u0627\u0631 \u0628\u0627\u06CC\u062F \u0628\u0631\u0627\u0628\u0631 \u0628\u0627\u0634\u062F" });
      return;
    }
    const db = getDb();
    db.exec("BEGIN IMMEDIATE");
    try {
      const vNo = getNextVoucherNo();
      const vRes = db.prepare(
        "INSERT INTO vouchers (voucher_no, jalali_date, description, doc_type, status, ref_id, created_at) VALUES (?, ?, ?, ?, ?, NULL, ?)"
      ).run(vNo, cleanDate, description.trim(), "manual", finalStatus, (/* @__PURE__ */ new Date()).toISOString());
      const voucherId = Number(vRes.lastInsertRowid);
      const insertLine = db.prepare(
        "INSERT INTO voucher_lines (voucher_id, account_id, party_id, debit, credit, line_desc) VALUES (?, ?, ?, ?, ?, ?)"
      );
      for (const l of lines) {
        insertLine.run(
          voucherId,
          Number(l.accountId),
          l.partyId ? Number(l.partyId) : null,
          Math.max(0, Math.round(Number(l.debit || 0))),
          Math.max(0, Math.round(Number(l.credit || 0))),
          String(l.lineDesc || "").trim()
        );
      }
      db.exec("COMMIT");
      res.status(201).json({ id: voucherId, voucherNo: vNo });
    } catch (err) {
      db.exec("ROLLBACK");
      res.status(400).json({ error: "\u062E\u0637\u0627 \u062F\u0631 \u062B\u0628\u062A \u0633\u0646\u062F \u062D\u0633\u0627\u0628\u062F\u0627\u0631\u06CC\u061B \u0644\u0637\u0641\u0627\u064B \u062D\u0633\u0627\u0628\u200C\u0647\u0627 \u0631\u0627 \u0628\u0631\u0631\u0633\u06CC \u06A9\u0646\u06CC\u062F" });
    }
  });
  app.put("/api/vouchers/:id", requireAuth, (req, res) => {
    const id = Number(req.params.id);
    const { jalaliDate, description, status, lines } = req.body;
    const db = getDb();
    const existing = db.prepare("SELECT doc_type FROM vouchers WHERE id = ?").get(id);
    if (!existing) {
      res.status(404).json({ error: "\u0633\u0646\u062F \u06CC\u0627\u0641\u062A \u0646\u0634\u062F" });
      return;
    }
    if (existing.doc_type !== "manual" && existing.doc_type !== "opening") {
      res.status(400).json({ error: "\u0627\u0633\u0646\u0627\u062F \u0645\u06A9\u0627\u0646\u06CC\u0632\u0647 \u0641\u0627\u06A9\u062A\u0648\u0631 \u0648 \u062F\u0631\u06CC\u0627\u0641\u062A/\u067E\u0631\u062F\u0627\u062E\u062A \u0627\u0632 \u0628\u062E\u0634 \u0645\u0631\u0628\u0648\u0637\u0647 \u0645\u062F\u06CC\u0631\u06CC\u062A \u0645\u06CC\u200C\u0634\u0648\u0646\u062F" });
      return;
    }
    if (!description?.trim() || !Array.isArray(lines) || lines.length < 2) {
      res.status(400).json({ error: "\u0634\u0631\u062D \u0633\u0646\u062F \u0648 \u062D\u062F\u0627\u0642\u0644 \u062F\u0648 \u0622\u0631\u062A\u06CC\u06A9\u0644 \u0627\u0644\u0632\u0627\u0645\u06CC \u0627\u0633\u062A" });
      return;
    }
    const finalStatus = status === "draft" ? "draft" : "posted";
    let sumDebit = 0;
    let sumCredit = 0;
    for (const l of lines) {
      const d = Math.max(0, Math.round(Number(l.debit || 0)));
      const c = Math.max(0, Math.round(Number(l.credit || 0)));
      if (d > 0 && c > 0 || d === 0 && c === 0) {
        res.status(400).json({ error: "\u0647\u0631 \u0631\u062F\u06CC\u0641 \u0628\u0627\u06CC\u062F \u0641\u0642\u0637 \u0628\u062F\u0647\u06A9\u0627\u0631 \u06CC\u0627 \u0628\u0633\u062A\u0627\u0646\u06A9\u0627\u0631 \u062F\u0627\u0634\u062A\u0647 \u0628\u0627\u0634\u062F" });
        return;
      }
      sumDebit += d;
      sumCredit += c;
    }
    if (finalStatus === "posted" && sumDebit !== sumCredit) {
      res.status(400).json({ error: "\u062C\u0645\u0639 \u0628\u062F\u0647\u06A9\u0627\u0631 \u0648 \u0628\u0633\u062A\u0627\u0646\u06A9\u0627\u0631 \u062A\u0631\u0627\u0632 \u0646\u06CC\u0633\u062A" });
      return;
    }
    db.exec("BEGIN IMMEDIATE");
    try {
      db.prepare("UPDATE vouchers SET jalali_date = ?, description = ?, status = ? WHERE id = ?").run(
        normalizeJalaliDate(jalaliDate || getTodayJalali()),
        description.trim(),
        finalStatus,
        id
      );
      db.prepare("DELETE FROM voucher_lines WHERE voucher_id = ?").run(id);
      const insertLine = db.prepare(
        "INSERT INTO voucher_lines (voucher_id, account_id, party_id, debit, credit, line_desc) VALUES (?, ?, ?, ?, ?, ?)"
      );
      for (const l of lines) {
        insertLine.run(
          id,
          Number(l.accountId),
          l.partyId ? Number(l.partyId) : null,
          Math.max(0, Math.round(Number(l.debit || 0))),
          Math.max(0, Math.round(Number(l.credit || 0))),
          String(l.lineDesc || "").trim()
        );
      }
      db.exec("COMMIT");
      res.json({ ok: true });
    } catch {
      db.exec("ROLLBACK");
      res.status(400).json({ error: "\u062E\u0637\u0627 \u062F\u0631 \u0628\u0631\u0648\u0632\u0631\u0633\u0627\u0646\u06CC \u0633\u0646\u062F" });
    }
  });
  app.delete("/api/vouchers/:id", requireAuth, (req, res) => {
    const id = Number(req.params.id);
    const db = getDb();
    const existing = db.prepare("SELECT doc_type FROM vouchers WHERE id = ?").get(id);
    if (!existing) {
      res.status(404).json({ error: "\u0633\u0646\u062F \u06CC\u0627\u0641\u062A \u0646\u0634\u062F" });
      return;
    }
    if (existing.doc_type !== "manual") {
      res.status(400).json({ error: "\u0627\u0633\u0646\u0627\u062F \u0645\u06A9\u0627\u0646\u06CC\u0632\u0647 \u0631\u0627 \u0628\u0627\u06CC\u062F \u0627\u0632 \u0637\u0631\u06CC\u0642 \u062D\u0630\u0641 \u0641\u0627\u06A9\u062A\u0648\u0631 \u06CC\u0627 \u062A\u0631\u0627\u06A9\u0646\u0634 \u0645\u0627\u0644\u06CC \u062D\u0630\u0641 \u06A9\u0646\u06CC\u062F" });
      return;
    }
    db.prepare("DELETE FROM vouchers WHERE id = ?").run(id);
    res.json({ ok: true });
  });
  app.get("/api/invoices", requireAuth, (_req, res) => {
    const db = getDb();
    const rows = db.prepare(
      `SELECT i.*, p.name AS party_name, p.code AS party_code, v.voucher_no
         FROM invoices i
         JOIN parties p ON p.id = i.party_id
         LEFT JOIN vouchers v ON v.id = i.voucher_id
         ORDER BY i.jalali_date DESC, i.id DESC`
    ).all();
    res.json(rows);
  });
  app.get("/api/invoices/:id", requireAuth, (req, res) => {
    const id = Number(req.params.id);
    const db = getDb();
    const invoice = db.prepare(
      `SELECT i.*, p.name AS party_name, p.code AS party_code, p.phone AS party_phone, p.address AS party_address, p.national_id AS party_national_id
         FROM invoices i
         JOIN parties p ON p.id = i.party_id
         WHERE i.id = ?`
    ).get(id);
    if (!invoice) {
      res.status(404).json({ error: "\u0641\u0627\u06A9\u062A\u0648\u0631 \u06CC\u0627\u0641\u062A \u0646\u0634\u062F" });
      return;
    }
    const items = db.prepare("SELECT * FROM invoice_items WHERE invoice_id = ? ORDER BY id ASC").all(id);
    res.json({ ...invoice, items });
  });
  app.post("/api/invoices", requireAuth, (req, res) => {
    const { kind, jalaliDate, dueDate, partyId, discount, taxRate, paidNow, paymentAccountId, notes, items } = req.body;
    if (kind !== "sale" && kind !== "purchase" || !partyId || !Array.isArray(items) || items.length === 0) {
      res.status(400).json({ error: "\u0627\u0637\u0644\u0627\u0639\u0627\u062A \u0641\u0627\u06A9\u062A\u0648\u0631 \u0648 \u062D\u062F\u0627\u0642\u0644 \u06CC\u06A9 \u0631\u062F\u06CC\u0641 \u06A9\u0627\u0644\u0627/\u062E\u062F\u0645\u062A \u0627\u0644\u0632\u0627\u0645\u06CC \u0627\u0633\u062A" });
      return;
    }
    const db = getDb();
    const party = db.prepare("SELECT id, name FROM parties WHERE id = ?").get(Number(partyId));
    if (!party) {
      res.status(400).json({ error: "\u0637\u0631\u0641 \u062D\u0633\u0627\u0628 \u0627\u0646\u062A\u062E\u0627\u0628\u200C\u0634\u062F\u0647 \u0645\u0639\u062A\u0628\u0631 \u0646\u06CC\u0633\u062A" });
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
        itemName: String(it.itemName || "\u06A9\u0627\u0644\u0627").trim(),
        qty,
        unitPrice,
        discount: itemDisc,
        lineTotal
      };
    });
    const headerDiscount = Math.max(0, Math.round(Number(discount || 0)));
    const taxable = Math.max(0, subtotal - headerDiscount);
    const rate = Math.max(0, Math.min(50, Number(taxRate ?? 10)));
    const taxAmount = Math.round(taxable * rate / 100);
    const total = taxable + taxAmount;
    const paid = Math.min(total, Math.max(0, Math.round(Number(paidNow || 0))));
    const status = paid === 0 ? "unpaid" : paid >= total ? "paid" : "partial";
    db.exec("BEGIN IMMEDIATE");
    try {
      const countRow = db.prepare("SELECT COUNT(*) + 1 AS n FROM invoices WHERE kind = ?").get(kind);
      const prefix = kind === "sale" ? "SAL" : "PUR";
      const fiscal = getSetting("fiscal_year") || "1404";
      const invoiceNo = `${prefix}-${fiscal}-${String(countRow.n + 100)}`;
      const vNo = getNextVoucherNo();
      const docType = kind === "sale" ? "sales_invoice" : "purchase_invoice";
      const vDesc = kind === "sale" ? `\u0641\u0627\u06A9\u062A\u0648\u0631 \u0641\u0631\u0648\u0634 ${invoiceNo} \u0628\u0647 ${party.name}` : `\u0641\u0627\u06A9\u062A\u0648\u0631 \u062E\u0631\u06CC\u062F ${invoiceNo} \u0627\u0632 ${party.name}`;
      const vRes = db.prepare(
        "INSERT INTO vouchers (voucher_no, jalali_date, description, doc_type, status, ref_id, created_at) VALUES (?, ?, ?, ?, ?, NULL, ?)"
      ).run(vNo, cleanDate, vDesc, docType, "posted", (/* @__PURE__ */ new Date()).toISOString());
      const voucherId = Number(vRes.lastInsertRowid);
      const insertLine = db.prepare(
        "INSERT INTO voucher_lines (voucher_id, account_id, party_id, debit, credit, line_desc) VALUES (?, ?, ?, ?, ?, ?)"
      );
      const vatAcc = getAccountByCode("2201");
      if (kind === "sale") {
        const arAcc = getAccountByCode("1201");
        const revAcc = getAccountByCode("4101");
        insertLine.run(voucherId, arAcc.id, party.id, total, 0, `\u0628\u062F\u0647\u06A9\u0627\u0631 \u0628\u0627\u0628\u062A \u0641\u0627\u06A9\u062A\u0648\u0631 ${invoiceNo}`);
        insertLine.run(voucherId, revAcc.id, null, 0, taxable, `\u0641\u0631\u0648\u0634 \u062E\u0627\u0644\u0635 \u0641\u0627\u06A9\u062A\u0648\u0631 ${invoiceNo}`);
        if (taxAmount > 0) {
          insertLine.run(voucherId, vatAcc.id, null, 0, taxAmount, `\u0645\u0627\u0644\u06CC\u0627\u062A \u0627\u0631\u0632\u0634 \u0627\u0641\u0632\u0648\u062F\u0647 \u0641\u0627\u06A9\u062A\u0648\u0631 ${invoiceNo}`);
        }
      } else {
        const invAcc = getAccountByCode("1301");
        const apAcc = getAccountByCode("2101");
        insertLine.run(voucherId, invAcc.id, null, taxable, 0, `\u0648\u0631\u0648\u062F \u06A9\u0627\u0644\u0627 \u0628\u0627\u0628\u062A \u0641\u0627\u06A9\u062A\u0648\u0631 ${invoiceNo}`);
        if (taxAmount > 0) {
          insertLine.run(voucherId, vatAcc.id, null, taxAmount, 0, `\u0645\u0627\u0644\u06CC\u0627\u062A \u0627\u0631\u0632\u0634 \u0627\u0641\u0632\u0648\u062F\u0647 \u062E\u0631\u06CC\u062F ${invoiceNo}`);
        }
        insertLine.run(voucherId, apAcc.id, party.id, 0, total, `\u0628\u0633\u062A\u0627\u0646\u06A9\u0627\u0631 \u0628\u0627\u0628\u062A \u0641\u0627\u06A9\u062A\u0648\u0631 ${invoiceNo}`);
      }
      const invRes = db.prepare(
        `INSERT INTO invoices (invoice_no, kind, jalali_date, due_date, party_id, subtotal, discount, tax_amount, total, paid_amount, status, notes, voucher_id, created_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      ).run(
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
        String(notes || "").trim(),
        voucherId,
        (/* @__PURE__ */ new Date()).toISOString()
      );
      const invoiceId = Number(invRes.lastInsertRowid);
      const insertItem = db.prepare(
        "INSERT INTO invoice_items (invoice_id, product_id, item_name, qty, unit_price, discount, line_total) VALUES (?, ?, ?, ?, ?, ?, ?)"
      );
      const updateStock = db.prepare("UPDATE products SET stock = MAX(0, stock + ?) WHERE id = ? AND is_service = 0");
      for (const it of preparedItems) {
        insertItem.run(invoiceId, it.productId, it.itemName, it.qty, it.unitPrice, it.discount, it.lineTotal);
        if (it.productId) {
          updateStock.run(kind === "purchase" ? it.qty : -it.qty, it.productId);
        }
      }
      if (paid > 0) {
        const payAccId = paymentAccountId ? Number(paymentAccountId) : getAccountByCode("1102").id;
        const payVNo = getNextVoucherNo();
        const payKind = kind === "sale" ? "receipt" : "payment";
        const payNo = `${kind === "sale" ? "REC" : "PAY"}-${fiscal}-${Date.now().toString().slice(-5)}`;
        const payVRes = db.prepare(
          "INSERT INTO vouchers (voucher_no, jalali_date, description, doc_type, status, ref_id, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)"
        ).run(
          payVNo,
          cleanDate,
          `${kind === "sale" ? "\u062F\u0631\u06CC\u0627\u0641\u062A" : "\u067E\u0631\u062F\u0627\u062E\u062A"} \u0648\u062C\u0647 \u0641\u0627\u06A9\u062A\u0648\u0631 ${invoiceNo}`,
          payKind,
          "posted",
          invoiceId,
          (/* @__PURE__ */ new Date()).toISOString()
        );
        const payVoucherId = Number(payVRes.lastInsertRowid);
        if (kind === "sale") {
          const arAcc = getAccountByCode("1201");
          insertLine.run(payVoucherId, payAccId, null, paid, 0, `\u0648\u0627\u0631\u06CC\u0632 \u0628\u0627\u0628\u062A \u0641\u0627\u06A9\u062A\u0648\u0631 ${invoiceNo}`);
          insertLine.run(payVoucherId, arAcc.id, party.id, 0, paid, `\u062A\u0633\u0648\u06CC\u0647 \u062D\u0633\u0627\u0628 ${party.name}`);
        } else {
          const apAcc = getAccountByCode("2101");
          insertLine.run(payVoucherId, apAcc.id, party.id, paid, 0, `\u067E\u0631\u062F\u0627\u062E\u062A \u0628\u062F\u0647\u06CC \u0628\u0647 ${party.name}`);
          insertLine.run(payVoucherId, payAccId, null, 0, paid, `\u0628\u0631\u062F\u0627\u0634\u062A \u0628\u0627\u0628\u062A \u0641\u0627\u06A9\u062A\u0648\u0631 ${invoiceNo}`);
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
          "bank",
          "",
          `\u062B\u0628\u062A \u0647\u0645\u0632\u0645\u0627\u0646 \u0628\u0627 \u0635\u062F\u0648\u0631 \u0641\u0627\u06A9\u062A\u0648\u0631 ${invoiceNo}`,
          payVoucherId,
          (/* @__PURE__ */ new Date()).toISOString()
        );
      }
      db.exec("COMMIT");
      res.status(201).json({ id: invoiceId, invoiceNo, voucherNo: vNo });
    } catch (err) {
      db.exec("ROLLBACK");
      res.status(500).json({ error: "\u062E\u0637\u0627 \u062F\u0631 \u0635\u062F\u0648\u0631 \u0641\u0627\u06A9\u062A\u0648\u0631 \u0648 \u062B\u0628\u062A \u0633\u0646\u062F \u062D\u0633\u0627\u0628\u062F\u0627\u0631\u06CC" });
    }
  });
  app.delete("/api/invoices/:id", requireAuth, (req, res) => {
    const id = Number(req.params.id);
    const db = getDb();
    const inv = db.prepare("SELECT id, voucher_id FROM invoices WHERE id = ?").get(id);
    if (!inv) {
      res.status(404).json({ error: "\u0641\u0627\u06A9\u062A\u0648\u0631 \u06CC\u0627\u0641\u062A \u0646\u0634\u062F" });
      return;
    }
    db.exec("BEGIN IMMEDIATE");
    try {
      const linkedPayments = db.prepare("SELECT id, voucher_id FROM payments WHERE invoice_id = ?").all(id);
      for (const lp of linkedPayments) {
        db.prepare("DELETE FROM payments WHERE id = ?").run(lp.id);
        if (lp.voucher_id) db.prepare("DELETE FROM vouchers WHERE id = ?").run(lp.voucher_id);
      }
      db.prepare("DELETE FROM invoices WHERE id = ?").run(id);
      if (inv.voucher_id) {
        db.prepare("DELETE FROM vouchers WHERE id = ?").run(inv.voucher_id);
      }
      db.exec("COMMIT");
      res.json({ ok: true });
    } catch {
      db.exec("ROLLBACK");
      res.status(500).json({ error: "\u062E\u0637\u0627 \u062F\u0631 \u062D\u0630\u0641 \u0641\u0627\u06A9\u062A\u0648\u0631" });
    }
  });
  app.get("/api/payments", requireAuth, (_req, res) => {
    const db = getDb();
    const rows = db.prepare(
      `SELECT pay.*, p.name AS party_name, a.name AS account_name, i.invoice_no, v.voucher_no
         FROM payments pay
         JOIN parties p ON p.id = pay.party_id
         JOIN accounts a ON a.id = pay.account_id
         LEFT JOIN invoices i ON i.id = pay.invoice_id
         LEFT JOIN vouchers v ON v.id = pay.voucher_id
         ORDER BY pay.jalali_date DESC, pay.id DESC`
    ).all();
    res.json(rows);
  });
  app.post("/api/payments", requireAuth, (req, res) => {
    const { kind, jalaliDate, partyId, accountId, invoiceId, amount, method, referenceNo, notes } = req.body;
    const cleanAmt = Math.round(Number(amount || 0));
    if (kind !== "receipt" && kind !== "payment" || !partyId || !accountId || cleanAmt <= 0) {
      res.status(400).json({ error: "\u0627\u0637\u0644\u0627\u0639\u0627\u062A \u062F\u0631\u06CC\u0627\u0641\u062A/\u067E\u0631\u062F\u0627\u062E\u062A \u0646\u0627\u0642\u0635 \u06CC\u0627 \u0646\u0627\u0645\u0639\u062A\u0628\u0631 \u0627\u0633\u062A" });
      return;
    }
    const db = getDb();
    const party = db.prepare("SELECT id, name FROM parties WHERE id = ?").get(Number(partyId));
    const cashAcc = db.prepare("SELECT id, name FROM accounts WHERE id = ?").get(Number(accountId));
    if (!party || !cashAcc) {
      res.status(400).json({ error: "\u0637\u0631\u0641 \u062D\u0633\u0627\u0628 \u06CC\u0627 \u062D\u0633\u0627\u0628 \u0628\u0627\u0646\u06A9\u06CC/\u0635\u0646\u062F\u0648\u0642 \u0646\u0627\u0645\u0639\u062A\u0628\u0631 \u0627\u0633\u062A" });
      return;
    }
    const cleanDate = normalizeJalaliDate(jalaliDate || getTodayJalali());
    const validMethod = ["cash", "bank", "pos", "check"].includes(method || "") ? String(method) : "bank";
    const fiscal = getSetting("fiscal_year") || "1404";
    const payNo = `${kind === "receipt" ? "REC" : "PAY"}-${fiscal}-${Date.now().toString().slice(-5)}`;
    db.exec("BEGIN IMMEDIATE");
    try {
      const vNo = getNextVoucherNo();
      const vDesc = kind === "receipt" ? `\u062F\u0631\u06CC\u0627\u0641\u062A \u0648\u062C\u0647 \u0627\u0632 ${party.name} \u0628\u0647 ${cashAcc.name}` : `\u067E\u0631\u062F\u0627\u062E\u062A \u0648\u062C\u0647 \u0628\u0647 ${party.name} \u0627\u0632 ${cashAcc.name}`;
      const vRes = db.prepare(
        "INSERT INTO vouchers (voucher_no, jalali_date, description, doc_type, status, ref_id, created_at) VALUES (?, ?, ?, ?, ?, NULL, ?)"
      ).run(vNo, cleanDate, vDesc, kind, "posted", (/* @__PURE__ */ new Date()).toISOString());
      const voucherId = Number(vRes.lastInsertRowid);
      const insertLine = db.prepare(
        "INSERT INTO voucher_lines (voucher_id, account_id, party_id, debit, credit, line_desc) VALUES (?, ?, ?, ?, ?, ?)"
      );
      if (kind === "receipt") {
        const arAcc = getAccountByCode("1201");
        insertLine.run(voucherId, cashAcc.id, null, cleanAmt, 0, `\u062F\u0631\u06CC\u0627\u0641\u062A ${payNo}`);
        insertLine.run(voucherId, arAcc.id, party.id, 0, cleanAmt, `\u062A\u0633\u0648\u06CC\u0647 \u062D\u0633\u0627\u0628 ${party.name}`);
      } else {
        const apAcc = getAccountByCode("2101");
        insertLine.run(voucherId, apAcc.id, party.id, cleanAmt, 0, `\u067E\u0631\u062F\u0627\u062E\u062A \u0628\u0647 ${party.name}`);
        insertLine.run(voucherId, cashAcc.id, null, 0, cleanAmt, `\u067E\u0631\u062F\u0627\u062E\u062A ${payNo}`);
      }
      const payRes = db.prepare(
        `INSERT INTO payments (payment_no, kind, jalali_date, party_id, account_id, invoice_id, amount, method, reference_no, notes, voucher_id, created_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      ).run(
        payNo,
        kind,
        cleanDate,
        party.id,
        cashAcc.id,
        invoiceId ? Number(invoiceId) : null,
        cleanAmt,
        validMethod,
        toEnglishDigits(String(referenceNo || "").trim()),
        String(notes || "").trim(),
        voucherId,
        (/* @__PURE__ */ new Date()).toISOString()
      );
      if (invoiceId) {
        const inv = db.prepare("SELECT id, total, paid_amount FROM invoices WHERE id = ?").get(Number(invoiceId));
        if (inv) {
          const newPaid = Math.min(inv.total, inv.paid_amount + cleanAmt);
          const newStatus = newPaid >= inv.total ? "paid" : newPaid > 0 ? "partial" : "unpaid";
          db.prepare("UPDATE invoices SET paid_amount = ?, status = ? WHERE id = ?").run(newPaid, newStatus, inv.id);
        }
      }
      db.exec("COMMIT");
      res.status(201).json({ id: Number(payRes.lastInsertRowid), paymentNo: payNo, voucherNo: vNo });
    } catch {
      db.exec("ROLLBACK");
      res.status(500).json({ error: "\u062E\u0637\u0627 \u062F\u0631 \u062B\u0628\u062A \u062F\u0631\u06CC\u0627\u0641\u062A \u06CC\u0627 \u067E\u0631\u062F\u0627\u062E\u062A" });
    }
  });
  app.delete("/api/payments/:id", requireAuth, (req, res) => {
    const id = Number(req.params.id);
    const db = getDb();
    const pay = db.prepare("SELECT id, invoice_id, amount, voucher_id FROM payments WHERE id = ?").get(id);
    if (!pay) {
      res.status(404).json({ error: "\u062A\u0631\u0627\u06A9\u0646\u0634 \u06CC\u0627\u0641\u062A \u0646\u0634\u062F" });
      return;
    }
    db.exec("BEGIN IMMEDIATE");
    try {
      if (pay.invoice_id) {
        const inv = db.prepare("SELECT id, total, paid_amount FROM invoices WHERE id = ?").get(pay.invoice_id);
        if (inv) {
          const newPaid = Math.max(0, inv.paid_amount - pay.amount);
          const newStatus = newPaid >= inv.total ? "paid" : newPaid > 0 ? "partial" : "unpaid";
          db.prepare("UPDATE invoices SET paid_amount = ?, status = ? WHERE id = ?").run(newPaid, newStatus, inv.id);
        }
      }
      db.prepare("DELETE FROM payments WHERE id = ?").run(id);
      if (pay.voucher_id) db.prepare("DELETE FROM vouchers WHERE id = ?").run(pay.voucher_id);
      db.exec("COMMIT");
      res.json({ ok: true });
    } catch {
      db.exec("ROLLBACK");
      res.status(500).json({ error: "\u062E\u0637\u0627 \u062F\u0631 \u062D\u0630\u0641 \u062A\u0631\u0627\u06A9\u0646\u0634" });
    }
  });
  function runSearchQuery(query) {
    const db = getDb();
    const q = String(query.q || "").trim();
    const dateFrom = query.dateFrom ? normalizeJalaliDate(String(query.dateFrom)) : "";
    const dateTo = query.dateTo ? normalizeJalaliDate(String(query.dateTo)) : "";
    const minAmount = query.minAmount !== void 0 && query.minAmount !== "" ? Number(toEnglishDigits(String(query.minAmount))) : null;
    const maxAmount = query.maxAmount !== void 0 && query.maxAmount !== "" ? Number(toEnglishDigits(String(query.maxAmount))) : null;
    const docType = String(query.docType || "all");
    const accountId = query.accountId ? Number(query.accountId) : null;
    const partyId = query.partyId ? Number(query.partyId) : null;
    const status = String(query.status || "all");
    const conditions = ["1=1"];
    const params = [];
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
      conditions.push("v.jalali_date >= ?");
      params.push(dateFrom);
    }
    if (dateTo) {
      conditions.push("v.jalali_date <= ?");
      params.push(dateTo);
    }
    if (minAmount !== null && Number.isFinite(minAmount)) {
      conditions.push("MAX(vl.debit, vl.credit) >= ?");
      params.push(minAmount);
    }
    if (maxAmount !== null && Number.isFinite(maxAmount)) {
      conditions.push("MAX(vl.debit, vl.credit) <= ?");
      params.push(maxAmount);
    }
    if (docType && docType !== "all") {
      conditions.push("v.doc_type = ?");
      params.push(docType);
    }
    if (accountId && Number.isFinite(accountId)) {
      conditions.push("vl.account_id = ?");
      params.push(accountId);
    }
    if (partyId && Number.isFinite(partyId)) {
      conditions.push("vl.party_id = ?");
      params.push(partyId);
    }
    if (status === "draft" || status === "posted") {
      conditions.push("v.status = ?");
      params.push(status);
    }
    const whereClause = conditions.join(" AND ");
    const lines = db.prepare(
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
    ).all(...params);
    let matchedInvoices = [];
    let matchedParties = [];
    if (q) {
      const like = sanitizeSearchLike(q);
      matchedInvoices = db.prepare(
        `SELECT i.id, i.invoice_no, i.kind, i.jalali_date, i.total, i.status, p.name AS party_name
           FROM invoices i
           JOIN parties p ON p.id = i.party_id
           WHERE i.invoice_no LIKE ? ESCAPE '\\' OR p.name LIKE ? ESCAPE '\\' OR i.notes LIKE ? ESCAPE '\\'
           ORDER BY i.jalali_date DESC LIMIT 20`
      ).all(like, like, like);
      matchedParties = db.prepare(
        `SELECT id, code, name, kind, phone, national_id
           FROM parties
           WHERE name LIKE ? ESCAPE '\\' OR code LIKE ? ESCAPE '\\' OR phone LIKE ? ESCAPE '\\' OR national_id LIKE ? ESCAPE '\\'
           LIMIT 20`
      ).all(like, like, like, like);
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
        totalCredit
      }
    };
  }
  app.get("/api/search", requireAuth, (req, res) => {
    res.json(runSearchQuery(req.query));
  });
  app.get("/api/reports/trial-balance", requireAuth, (req, res) => {
    const db = getDb();
    const dateFrom = req.query.dateFrom ? normalizeJalaliDate(String(req.query.dateFrom)) : "";
    const dateTo = req.query.dateTo ? normalizeJalaliDate(String(req.query.dateTo)) : "";
    const joinConditions = ["v.id = vl.voucher_id", "v.status = 'posted'"];
    const params = [];
    if (dateFrom) {
      joinConditions.push("v.jalali_date >= ?");
      params.push(dateFrom);
    }
    if (dateTo) {
      joinConditions.push("v.jalali_date <= ?");
      params.push(dateTo);
    }
    const rows = db.prepare(
      `SELECT a.id, a.code, a.name, a.type, a.normal_balance,
                COALESCE(SUM(CASE WHEN v.id IS NOT NULL THEN vl.debit ELSE 0 END), 0) AS total_debit,
                COALESCE(SUM(CASE WHEN v.id IS NOT NULL THEN vl.credit ELSE 0 END), 0) AS total_credit
         FROM accounts a
         LEFT JOIN voucher_lines vl ON vl.account_id = a.id
         LEFT JOIN vouchers v ON ${joinConditions.join(" AND ")}
         GROUP BY a.id
         ORDER BY a.code ASC`
    ).all(...params);
    res.json(rows);
  });
  app.get("/api/reports/account-ledger/:accountId", requireAuth, (req, res) => {
    const accountId = Number(req.params.accountId);
    const db = getDb();
    const account = db.prepare("SELECT * FROM accounts WHERE id = ?").get(accountId);
    if (!account) {
      res.status(404).json({ error: "\u062D\u0633\u0627\u0628 \u06CC\u0627\u0641\u062A \u0646\u0634\u062F" });
      return;
    }
    const entries = db.prepare(
      `SELECT vl.id, vl.debit, vl.credit, vl.line_desc,
                v.id AS voucher_id, v.voucher_no, v.jalali_date, v.description AS voucher_desc,
                p.name AS party_name
         FROM voucher_lines vl
         JOIN vouchers v ON v.id = vl.voucher_id
         LEFT JOIN parties p ON p.id = vl.party_id
         WHERE vl.account_id = ? AND v.status = 'posted'
         ORDER BY v.jalali_date ASC, v.voucher_no ASC, vl.id ASC`
    ).all(accountId);
    res.json({ account, entries });
  });
  app.get("/api/export/excel", requireAuth, async (req, res) => {
    const mode = String(req.query.mode || "full");
    const db = getDb();
    try {
      let buffer;
      let filename = `taraznegar-full-${getTodayJalali().replace(/\//g, "-")}.xlsx`;
      if (mode === "search") {
        const result = runSearchQuery(req.query);
        buffer = await generateSearchExcelBuffer(result.lines);
        filename = `taraznegar-search-${getTodayJalali().replace(/\//g, "-")}.xlsx`;
      } else {
        buffer = await generateFullExcelBuffer(db);
      }
      res.setHeader(
        "Content-Type",
        "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
      );
      res.setHeader("Content-Disposition", `attachment; filename="${filename}"`);
      res.send(buffer);
    } catch (err) {
      res.status(500).json({ error: "\u062E\u0637\u0627 \u062F\u0631 \u062A\u0648\u0644\u06CC\u062F \u0641\u0627\u06CC\u0644 \u0627\u06A9\u0633\u0644" });
    }
  });
  app.post("/api/backup/download", requireAuth, async (req, res) => {
    const { encryptPassword } = req.body;
    const tmpName = `snapshot-${Date.now()}-${crypto2.randomBytes(4).toString("hex")}.db`;
    const tmpPath = path2.resolve(getDataDir(), tmpName);
    try {
      await createConsistentSnapshot(tmpPath);
      const rawBuf = fs2.readFileSync(tmpPath);
      fs2.unlinkSync(tmpPath);
      const dateTag = getTodayJalali().replace(/\//g, "-");
      if (encryptPassword && encryptPassword.trim().length > 0) {
        const salt = crypto2.randomBytes(16);
        const key = crypto2.pbkdf2Sync(encryptPassword.trim(), salt, 1e5, 32, "sha256");
        const iv = crypto2.randomBytes(12);
        const cipher = crypto2.createCipheriv("aes-256-gcm", key, iv);
        const encrypted = Buffer.concat([cipher.update(rawBuf), cipher.final()]);
        const tag = cipher.getAuthTag();
        const header = Buffer.from("TARAZENC1", "ascii");
        const payload = Buffer.concat([header, salt, iv, tag, encrypted]);
        res.setHeader("Content-Type", "application/octet-stream");
        res.setHeader("Content-Disposition", `attachment; filename="taraznegar-backup-${dateTag}.tbackup"`);
        res.send(payload);
      } else {
        res.setHeader("Content-Type", "application/x-sqlite3");
        res.setHeader("Content-Disposition", `attachment; filename="taraznegar-backup-${dateTag}.db"`);
        res.send(rawBuf);
      }
    } catch {
      if (fs2.existsSync(tmpPath)) fs2.unlinkSync(tmpPath);
      res.status(500).json({ error: "\u062E\u0637\u0627 \u062F\u0631 \u062A\u0647\u06CC\u0647 \u0646\u0633\u062E\u0647 \u067E\u0634\u062A\u06CC\u0628\u0627\u0646 \u062F\u06CC\u062A\u0627\u0628\u06CC\u0633" });
    }
  });
  app.post("/api/backup/restore", requireAuth, (req, res) => {
    const { fileBase64, decryptPassword } = req.body;
    if (!fileBase64 || typeof fileBase64 !== "string") {
      res.status(400).json({ error: "\u0641\u0627\u06CC\u0644 \u067E\u0634\u062A\u06CC\u0628\u0627\u0646 \u0627\u0631\u0633\u0627\u0644 \u0646\u0634\u062F\u0647 \u0627\u0633\u062A" });
      return;
    }
    let rawBuf;
    try {
      const uploaded = Buffer.from(fileBase64, "base64");
      if (uploaded.subarray(0, 9).toString("ascii") === "TARAZENC1") {
        if (!decryptPassword || !decryptPassword.trim()) {
          res.status(400).json({ error: "\u0627\u06CC\u0646 \u0641\u0627\u06CC\u0644 \u067E\u0634\u062A\u06CC\u0628\u0627\u0646 \u0631\u0645\u0632\u0646\u06AF\u0627\u0631\u06CC \u0634\u062F\u0647 \u0627\u0633\u062A\u061B \u0631\u0645\u0632 \u0628\u0627\u0632\u06CC\u0627\u0628\u06CC \u0631\u0627 \u0648\u0627\u0631\u062F \u06A9\u0646\u06CC\u062F" });
          return;
        }
        const salt = uploaded.subarray(9, 25);
        const iv = uploaded.subarray(25, 37);
        const tag = uploaded.subarray(37, 53);
        const ciphertext = uploaded.subarray(53);
        const key = crypto2.pbkdf2Sync(decryptPassword.trim(), salt, 1e5, 32, "sha256");
        const decipher = crypto2.createDecipheriv("aes-256-gcm", key, iv);
        decipher.setAuthTag(tag);
        rawBuf = Buffer.concat([decipher.update(ciphertext), decipher.final()]);
      } else {
        rawBuf = uploaded;
      }
    } catch {
      res.status(400).json({ error: "\u0631\u0645\u0632\u06AF\u0634\u0627\u06CC\u06CC \u06CC\u0627 \u062E\u0648\u0627\u0646\u062F\u0646 \u0641\u0627\u06CC\u0644 \u067E\u0634\u062A\u06CC\u0628\u0627\u0646 \u0646\u0627\u0645\u0648\u0641\u0642 \u0628\u0648\u062F" });
      return;
    }
    if (rawBuf.subarray(0, 16).toString("ascii") !== "SQLite format 3\0") {
      res.status(400).json({ error: "\u0641\u0627\u06CC\u0644 \u0627\u0646\u062A\u062E\u0627\u0628\u200C\u0634\u062F\u0647 \u06CC\u06A9 \u062F\u06CC\u062A\u0627\u0628\u06CC\u0633 \u0645\u0639\u062A\u0628\u0631 SQLite \u0646\u06CC\u0633\u062A" });
      return;
    }
    const baseDir = getDataDir();
    const verifyPath = path2.resolve(baseDir, `verify-${Date.now()}.db`);
    if (!verifyPath.startsWith(baseDir + path2.sep)) {
      res.status(400).json({ error: "\u0645\u0633\u06CC\u0631 \u0646\u0627\u0645\u0639\u062A\u0628\u0631" });
      return;
    }
    try {
      fs2.writeFileSync(verifyPath, rawBuf);
      const testDb = new DatabaseSync2(verifyPath);
      const integrity = testDb.prepare("PRAGMA integrity_check").get();
      const hasTables = testDb.prepare("SELECT COUNT(*) AS cnt FROM sqlite_master WHERE type='table' AND name IN ('accounts','vouchers','voucher_lines')").get();
      testDb.close();
      if (integrity.integrity_check !== "ok" || hasTables.cnt < 3) {
        fs2.unlinkSync(verifyPath);
        res.status(400).json({ error: "\u0633\u0627\u062E\u062A\u0627\u0631 \u062C\u062F\u0627\u0648\u0644 \u062D\u0633\u0627\u0628\u062F\u0627\u0631\u06CC \u062F\u0631 \u0641\u0627\u06CC\u0644 \u067E\u0634\u062A\u06CC\u0628\u0627\u0646 \u0645\u0639\u062A\u0628\u0631 \u0646\u06CC\u0633\u062A" });
        return;
      }
      const dbPath = getDbPath();
      closeDb();
      const walPath = `${dbPath}-wal`;
      const shmPath = `${dbPath}-shm`;
      if (fs2.existsSync(walPath)) fs2.unlinkSync(walPath);
      if (fs2.existsSync(shmPath)) fs2.unlinkSync(shmPath);
      fs2.renameSync(verifyPath, dbPath);
      getDb();
      res.json({ ok: true });
    } catch {
      if (fs2.existsSync(verifyPath)) fs2.unlinkSync(verifyPath);
      getDb();
      res.status(500).json({ error: "\u062E\u0637\u0627 \u062F\u0631 \u0628\u0627\u0632\u06CC\u0627\u0628\u06CC \u062F\u06CC\u062A\u0627\u0628\u06CC\u0633" });
    }
  });
  app.get("/api/desktop/download-setup", requireAuth, (_req, res) => {
    const rootDir = process.cwd();
    res.setHeader("Content-Type", "application/zip");
    res.setHeader("Content-Disposition", 'attachment; filename="TarazNegar-Windows-Setup.zip"');
    const archive = new ZipArchive({ zlib: { level: 9 } });
    archive.on("error", () => {
      if (!res.headersSent) {
        res.status(500).json({ error: "\u062E\u0637\u0627 \u062F\u0631 \u0633\u0627\u062E\u062A \u0628\u0633\u062A\u0647 \u0646\u0635\u0628 \u0648\u06CC\u0646\u062F\u0648\u0632" });
      }
    });
    archive.pipe(res);
    const rootFiles = [
      ".npmrc",
      "package.json",
      "tsconfig.json",
      "vite.config.ts",
      "index.html",
      "metadata.json",
      "server.ts",
      "electron-builder.yml",
      "Setup-TarazNegar.bat",
      "build-windows-exe.bat"
    ];
    for (const file of rootFiles) {
      const fullPath = path2.resolve(rootDir, file);
      if (fs2.existsSync(fullPath)) {
        archive.file(fullPath, { name: file });
      }
    }
    const dirs = ["src", "electron", "dist", "dist-server"];
    for (const dir of dirs) {
      const fullDir = path2.resolve(rootDir, dir);
      if (fs2.existsSync(fullDir)) {
        archive.directory(fullDir, dir);
      }
    }
    archive.finalize();
  });
  const httpServer = http.createServer(app);
  const isProd = process.env.NODE_ENV === "production";
  if (!isProd) {
    const { createServer: createViteServer } = await import("vite");
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        ws: { server: httpServer },
        hmr: process.env.DISABLE_HMR === "true" ? false : { server: httpServer }
      },
      appType: "spa"
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path2.resolve(process.cwd(), "dist");
    app.use(express.static(distDir));
    app.get("*", (_req, res) => {
      res.sendFile(path2.resolve(distDir, "index.html"));
    });
  }
  httpServer.listen(PORT, "0.0.0.0", () => {
    const addr = httpServer.address();
    const boundPort = typeof addr === "object" && addr ? addr.port : PORT;
    console.log(`TarazNegar Accounting Server running on http://localhost:${boundPort}`);
  });
}
startServer().catch((err) => {
  console.error("Failed to start TarazNegar server:", err);
  process.exit(1);
});
