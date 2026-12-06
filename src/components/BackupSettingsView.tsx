import React, { useEffect, useState } from 'react';
import {
  Database,
  Download,
  Upload,
  FileSpreadsheet,
  ShieldCheck,
  Monitor,
  CheckCircle2,
  KeyRound,
} from 'lucide-react';
import { apiDownload, apiRequest } from '../lib/api';

interface BackupSettingsViewProps {
  onSettingsUpdated: () => void;
}

export function BackupSettingsView({ onSettingsUpdated }: BackupSettingsViewProps) {
  const [companyName, setCompanyName] = useState('');
  const [fiscalYear, setFiscalYear] = useState('1404');
  const [currencyUnit, setCurrencyUnit] = useState<'تومان' | 'ریال'>('تومان');
  const [taxRate, setTaxRate] = useState(10);
  const [dbPath, setDbPath] = useState('');

  // Backup state
  const [encryptPass, setEncryptPass] = useState('');
  const [restorePass, setRestorePass] = useState('');
  const [restoreFile, setRestoreFile] = useState<File | null>(null);

  // Password change state
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');

  const [notice, setNotice] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    apiRequest<{
      companyName: string;
      fiscalYear: string;
      currencyUnit: 'تومان' | 'ریال';
      taxRate: number;
      dbPath: string;
    }>('/api/settings').then((s) => {
      setCompanyName(s.companyName);
      setFiscalYear(s.fiscalYear);
      setCurrencyUnit(s.currencyUnit);
      setTaxRate(s.taxRate);
      setDbPath(s.dbPath);
    });
  }, []);

  const handleDownloadBackup = async (encrypted: boolean) => {
    setError('');
    setNotice('');
    if (encrypted && encryptPass.trim().length < 4) {
      setError('برای نسخه پشتیبان رمزنگاری‌شده، رمز حداقل ۴ کاراکتر وارد کنید');
      return;
    }
    setBusy(true);
    try {
      await apiDownload(
        '/api/backup/download',
        {
          method: 'POST',
          body: JSON.stringify({ encryptPassword: encrypted ? encryptPass.trim() : '' }),
        },
        encrypted ? 'taraznegar-backup.tbackup' : 'taraznegar-backup.db'
      );
      setNotice(
        encrypted
          ? 'فایل پشتیبان رمزنگاری‌شده (AES-256) با موفقیت دانلود شد.'
          : 'فایل دیتابیس SQLite (.db) با موفقیت دانلود شد.'
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'خطا در تهیه نسخه پشتیبان');
    } finally {
      setBusy(false);
    }
  };

  const handleRestore = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!restoreFile) {
      setError('لطفاً فایل پشتیبان (.db یا .tbackup) را انتخاب کنید');
      return;
    }
    setError('');
    setNotice('');
    setBusy(true);
    try {
      const buf = await restoreFile.arrayBuffer();
      const bytes = new Uint8Array(buf);
      let binary = '';
      for (let i = 0; i < bytes.byteLength; i++) {
        binary += String.fromCharCode(bytes[i]);
      }
      const fileBase64 = btoa(binary);
      await apiRequest('/api/backup/restore', {
        method: 'POST',
        body: JSON.stringify({ fileBase64, decryptPassword: restorePass }),
      });
      setNotice('دیتابیس با موفقیت از فایل پشتیبان بازیابی شد.');
      setRestoreFile(null);
      setRestorePass('');
      onSettingsUpdated();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'خطا در بازیابی دیتابیس');
    } finally {
      setBusy(false);
    }
  };

  const handleSaveSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setNotice('');
    await apiRequest('/api/settings', {
      method: 'PUT',
      body: JSON.stringify({ companyName, fiscalYear, currencyUnit, taxRate }),
    });
    setNotice('تنظیمات شرکت و سال مالی ذخیره شد.');
    onSettingsUpdated();
  };

  const handleChangePassword = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setNotice('');
    try {
      await apiRequest('/api/auth/change-password', {
        method: 'POST',
        body: JSON.stringify({ currentPassword, newPassword }),
      });
      setCurrentPassword('');
      setNewPassword('');
      setNotice('رمز عبور ورود با موفقیت تغییر یافت.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'خطا در تغییر رمز عبور');
    }
  };

  return (
    <div className="space-y-6">
      {notice && (
        <div className="flex items-center gap-2 text-xs text-emerald-800 dark:text-emerald-300 bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-900 rounded-lg px-4 py-3">
          <CheckCircle2 className="w-4 h-4 shrink-0" />
          <span>{notice}</span>
        </div>
      )}
      {error && (
        <div className="text-xs text-red-700 dark:text-red-400 bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-900 rounded-lg px-4 py-3">
          {error}
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {/* SQL Backup & Restore */}
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-5">
          <div className="flex items-center gap-2.5">
            <Database className="w-5 h-5 text-teal-700 dark:text-teal-400" />
            <div>
              <h2 className="text-base font-bold">پشتیبان‌گیری و بازیابی دیتابیس SQL</h2>
              <p className="text-xs text-slate-500 mt-0.5">
                تهیه اسنپ‌شات استاندارد SQLite و بکاپ رمزنگاری‌شده با الگوریتم AES-256-GCM
              </p>
            </div>
          </div>

          <div className="p-3 rounded-lg bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-xs text-slate-600 dark:text-slate-400">
            مسیر فایل دیتابیس SQLite: <span className="font-mono-num select-all" dir="ltr">{dbPath}</span>
          </div>

          <div className="space-y-3">
            <label className="block text-xs font-medium text-slate-600 dark:text-slate-300">
              رمز اختیاری برای بکاپ رمزنگاری‌شده (.tbackup)
            </label>
            <input
              type="password"
              value={encryptPass}
              onChange={(e) => setEncryptPass(e.target.value)}
              placeholder="در صورت نیاز به رمزنگاری، رمز بکاپ را وارد کنید..."
              className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
            />
            <div className="flex flex-wrap gap-2.5">
              <button
                type="button"
                disabled={busy}
                onClick={() => handleDownloadBackup(false)}
                className="px-4 py-2 text-xs font-medium bg-teal-700 hover:bg-teal-800 text-white rounded-lg flex items-center gap-1.5 cursor-pointer"
              >
                <Download className="w-4 h-4" />
                دانلود فایل دیتابیس (.db)
              </button>
              <button
                type="button"
                disabled={busy}
                onClick={() => handleDownloadBackup(true)}
                className="px-4 py-2 text-xs font-medium border border-teal-700 text-teal-700 dark:text-teal-400 hover:bg-teal-50 dark:hover:bg-teal-950/30 rounded-lg flex items-center gap-1.5 cursor-pointer"
              >
                <ShieldCheck className="w-4 h-4" />
                دانلود بکاپ رمزنگاری‌شده (.tbackup)
              </button>
            </div>
          </div>

          <form onSubmit={handleRestore} className="pt-4 border-t border-slate-200 dark:border-slate-800 space-y-3">
            <h3 className="text-xs font-bold text-slate-800 dark:text-slate-200">
              بازیابی اطلاعات از فایل پشتیبان
            </h3>
            <input
              type="file"
              accept=".db,.sqlite,.tbackup"
              onChange={(e) => setRestoreFile(e.target.files?.[0] || null)}
              className="block w-full text-xs text-slate-600 dark:text-slate-300 file:ml-3 file:py-1.5 file:px-3 file:rounded-lg file:border-0 file:text-xs file:font-medium file:bg-slate-100 dark:file:bg-slate-800 file:text-slate-800 dark:file:text-slate-200 cursor-pointer"
            />
            <input
              type="password"
              value={restorePass}
              onChange={(e) => setRestorePass(e.target.value)}
              placeholder="رمز فایل (فقط برای فایل‌های .tbackup)"
              className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
            />
            <button
              type="submit"
              disabled={busy}
              className="px-4 py-2 text-xs font-medium bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900 rounded-lg flex items-center gap-1.5 cursor-pointer"
            >
              <Upload className="w-4 h-4" />
              بررسی صحت و بازیابی دیتابیس
            </button>
          </form>
        </div>

        {/* Excel Export & Windows EXE Info */}
        <div className="space-y-6">
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-4">
            <div className="flex items-center gap-2.5">
              <FileSpreadsheet className="w-5 h-5 text-emerald-700 dark:text-emerald-400" />
              <div>
                <h2 className="text-base font-bold">خروجی جامع اکسل (.xlsx)</h2>
                <p className="text-xs text-slate-500 mt-0.5">
                  شامل شیت‌های راست‌به‌چپ تراز آزمایشی، دفتر روزنامه، فاکتورها و طرف‌حساب‌ها
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => apiDownload('/api/export/excel?mode=full', {}, 'taraznegar-full.xlsx')}
              className="px-4 py-2.5 text-xs font-medium bg-emerald-700 hover:bg-emerald-800 text-white rounded-lg flex items-center gap-2 cursor-pointer"
            >
              <FileSpreadsheet className="w-4 h-4" />
              دریافت فایل کامل اکسل حسابداری
            </button>
          </div>

          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-4">
            <div className="flex items-center gap-2.5">
              <Monitor className="w-5 h-5 text-teal-700 dark:text-teal-400" />
              <div>
                <h2 className="text-base font-bold">نصب روی ویندوز و ساخت فایل Setup EXE</h2>
                <p className="text-xs text-slate-500 mt-0.5">
                  دانلود مستقیم بسته نصابی آماده شامل فایل‌های اجرایی و اسکریپت Setup-TarazNegar.bat
                </p>
              </div>
            </div>
            <p className="text-xs leading-6 text-slate-600 dark:text-slate-300">
              بسته نصب ویندوز را دانلود کرده، فایل ZIP را از حالت فشرده خارج کنید و روی <span className="font-mono-num font-semibold" dir="ltr">Setup-TarazNegar.bat</span> دابل‌کلیک کنید. با انتخاب گزینه ۱ نرم‌افزار بلافاصله روی ویندوز نصب و میانبر دسکتاپ ساخته می‌شود، و با گزینه ۲ فایل نصابی <span className="font-mono-num" dir="ltr">TarazNegar-Setup.exe</span> تولید می‌گردد.
            </p>
            <button
              type="button"
              onClick={() =>
                apiDownload('/api/desktop/download-setup', {}, 'TarazNegar-Windows-Setup.zip')
              }
              className="px-4 py-2.5 text-xs font-medium bg-teal-700 hover:bg-teal-800 text-white rounded-lg flex items-center gap-2 cursor-pointer"
            >
              <Download className="w-4 h-4" />
              دانلود بسته نصب ویندوز (Setup Package)
            </button>
          </div>
        </div>
      </div>

      {/* Company Settings & Security */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <form
          onSubmit={handleSaveSettings}
          className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-4"
        >
          <h2 className="text-base font-bold">تنظیمات شرکت و دوره مالی</h2>
          <div>
            <label className="block text-xs text-slate-500 mb-1">نام شرکت / مجموعه</label>
            <input
              type="text"
              value={companyName}
              onChange={(e) => setCompanyName(e.target.value)}
              className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
            />
          </div>
          <div className="grid grid-cols-3 gap-3">
            <div>
              <label className="block text-xs text-slate-500 mb-1">سال مالی</label>
              <input
                type="text"
                value={fiscalYear}
                onChange={(e) => setFiscalYear(e.target.value)}
                className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 tabular-nums"
              />
            </div>
            <div>
              <label className="block text-xs text-slate-500 mb-1">واحد پول</label>
              <select
                value={currencyUnit}
                onChange={(e) => setCurrencyUnit(e.target.value as 'تومان' | 'ریال')}
                className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
              >
                <option value="تومان">تومان</option>
                <option value="ریال">ریال</option>
              </select>
            </div>
            <div>
              <label className="block text-xs text-slate-500 mb-1">مالیات پیش‌فرض (٪)</label>
              <input
                type="number"
                min={0}
                max={50}
                value={taxRate}
                onChange={(e) => setTaxRate(Number(e.target.value) || 0)}
                className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 tabular-nums"
              />
            </div>
          </div>
          <button
            type="submit"
            className="px-4 py-2 text-xs font-medium bg-teal-700 hover:bg-teal-800 text-white rounded-lg cursor-pointer"
          >
            ذخیره تنظیمات
          </button>
        </form>

        <form
          onSubmit={handleChangePassword}
          className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-4"
        >
          <div className="flex items-center gap-2">
            <KeyRound className="w-4 h-4 text-teal-700 dark:text-teal-400" />
            <h2 className="text-base font-bold">تغییر رمز عبور ورود</h2>
          </div>
          <div>
            <label className="block text-xs text-slate-500 mb-1">رمز عبور فعلی</label>
            <input
              type="password"
              required
              value={currentPassword}
              onChange={(e) => setCurrentPassword(e.target.value)}
              className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
            />
          </div>
          <div>
            <label className="block text-xs text-slate-500 mb-1">رمز عبور جدید (حداقل ۴ کاراکتر)</label>
            <input
              type="password"
              required
              value={newPassword}
              onChange={(e) => setNewPassword(e.target.value)}
              className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
            />
          </div>
          <button
            type="submit"
            className="px-4 py-2 text-xs font-medium bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900 rounded-lg cursor-pointer"
          >
            بروزرسانی رمز عبور
          </button>
        </form>
      </div>
    </div>
  );
}
