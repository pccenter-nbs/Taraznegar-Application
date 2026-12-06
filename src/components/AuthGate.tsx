import React, { useState } from 'react';
import { Lock, ShieldCheck, KeyRound, Building2 } from 'lucide-react';
import { apiRequest, setAuthToken } from '../lib/api';
import type { AuthStatus } from '../types/accounting';

interface AuthGateProps {
  status: AuthStatus;
  onAuthenticated: () => void;
}

export function AuthGate({ status, onAuthenticated }: AuthGateProps) {
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [companyName, setCompanyName] = useState(status.companyName || 'شرکت بازرگانی و فناوری ترازنگار');
  const [fiscalYear, setFiscalYear] = useState(status.fiscalYear || '1404');
  const [currencyUnit, setCurrencyUnit] = useState<'تومان' | 'ریال'>(
    status.currencyUnit === 'ریال' ? 'ریال' : 'تومان'
  );
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');

    if (!status.initialized) {
      if (password.length < 4) {
        setError('رمز عبور باید حداقل ۴ کاراکتر باشد');
        return;
      }
      if (password !== confirmPassword) {
        setError('رمز عبور و تکرار آن مطابقت ندارند');
        return;
      }
    }

    setLoading(true);
    try {
      const endpoint = status.initialized ? '/api/auth/login' : '/api/auth/setup';
      const body = status.initialized
        ? { password }
        : { password, companyName, fiscalYear, currencyUnit };
      const data = await apiRequest<{ token: string }>(endpoint, {
        method: 'POST',
        body: JSON.stringify(body),
      });
      setAuthToken(data.token);
      onAuthenticated();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'خطا در احراز هویت');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen flex items-center justify-center bg-slate-50 dark:bg-slate-950 px-4 py-12">
      <div className="w-full max-w-md bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-8">
        <div className="flex items-center gap-3 mb-6">
          <div className="w-11 h-11 rounded-lg bg-teal-700 text-white flex items-center justify-center shrink-0">
            {status.initialized ? <Lock className="w-5 h-5" /> : <ShieldCheck className="w-5 h-5" />}
          </div>
          <div>
            <h1 className="text-xl font-bold text-slate-900 dark:text-slate-100">
              {status.initialized ? 'ورود به سامانه حسابداری ترازنگار' : 'راه‌اندازی اولیه حسابداری ترازنگار'}
            </h1>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
              {status.initialized
                ? `${status.companyName} · سال مالی ${status.fiscalYear}`
                : 'تعیین مشخصات شرکت و رمز عبور امن برای محافظت از دیتابیس SQL'}
            </p>
          </div>
        </div>

        <form onSubmit={handleSubmit} className="space-y-4">
          {!status.initialized && (
            <>
              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
                  نام شرکت یا کسب‌وکار
                </label>
                <div className="relative">
                  <Building2 className="w-4 h-4 text-slate-400 absolute right-3 top-3" />
                  <input
                    type="text"
                    required
                    value={companyName}
                    onChange={(e) => setCompanyName(e.target.value)}
                    className="w-full pr-9 pl-3 py-2.5 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-teal-600"
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
                    سال مالی
                  </label>
                  <input
                    type="text"
                    required
                    value={fiscalYear}
                    onChange={(e) => setFiscalYear(e.target.value)}
                    className="w-full px-3 py-2.5 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 tabular-nums focus:outline-none focus:ring-2 focus:ring-teal-600"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
                    واحد پول پیش‌فرض
                  </label>
                  <select
                    value={currencyUnit}
                    onChange={(e) => setCurrencyUnit(e.target.value as 'تومان' | 'ریال')}
                    className="w-full px-3 py-2.5 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-teal-600"
                  >
                    <option value="تومان">تومان</option>
                    <option value="ریال">ریال</option>
                  </select>
                </div>
              </div>
            </>
          )}

          <div>
            <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
              {status.initialized ? 'رمز عبور مدیر سیستم' : 'تعیین رمز عبور مدیر (حداقل ۴ کاراکتر)'}
            </label>
            <div className="relative">
              <KeyRound className="w-4 h-4 text-slate-400 absolute right-3 top-3" />
              <input
                type="password"
                required
                autoFocus
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="••••••••"
                className="w-full pr-9 pl-3 py-2.5 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-teal-600"
              />
            </div>
          </div>

          {!status.initialized && (
            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
                تکرار رمز عبور
              </label>
              <input
                type="password"
                required
                value={confirmPassword}
                onChange={(e) => setConfirmPassword(e.target.value)}
                placeholder="••••••••"
                className="w-full px-3 py-2.5 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-teal-600"
              />
            </div>
          )}

          {error && (
            <div className="text-xs text-red-700 dark:text-red-400 bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-900 rounded-lg px-3 py-2.5">
              {error}
            </div>
          )}

          <button
            type="submit"
            disabled={loading}
            className="w-full py-2.5 px-4 bg-teal-700 hover:bg-teal-800 disabled:opacity-60 text-white text-sm font-medium rounded-lg transition-colors cursor-pointer whitespace-nowrap"
          >
            {loading
              ? 'در حال بررسی...'
              : status.initialized
              ? 'ورود به محیط حسابداری'
              : 'ثبت رمز عبور و شروع کار'}
          </button>
        </form>
      </div>
    </div>
  );
}
