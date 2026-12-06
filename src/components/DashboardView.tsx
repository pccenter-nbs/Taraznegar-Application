import React, { useState } from 'react';
import {
  TrendingUp,
  TrendingDown,
  Wallet,
  Building,
  ArrowLeft,
  CheckCircle2,
  Clock,
  AlertCircle,
} from 'lucide-react';
import { formatNumber, JALALI_MONTHS, toPersianDigits } from '../lib/jalali';
import type { DashboardData } from '../types/accounting';

interface DashboardViewProps {
  data: DashboardData | null;
  loading: boolean;
  currencyUnit: string;
  onNavigate: (tab: string) => void;
  onOpenVoucher: (voucherId: number) => void;
}

const DOC_TYPE_LABELS: Record<string, string> = {
  manual: 'سند دستی',
  sales_invoice: 'فاکتور فروش',
  purchase_invoice: 'فاکتور خرید',
  receipt: 'دریافت وجه',
  payment: 'پرداخت وجه',
  opening: 'افتتاحیه',
};

export function DashboardView({
  data,
  loading,
  currencyUnit,
  onNavigate,
  onOpenVoucher,
}: DashboardViewProps) {
  const [hoveredMonth, setHoveredMonth] = useState<string | null>(null);

  if (loading || !data) {
    return (
      <div className="space-y-6">
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          {[1, 2, 3, 4].map((i) => (
            <div
              key={i}
              className="h-28 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 animate-pulse"
            />
          ))}
        </div>
        <div className="h-72 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 animate-pulse" />
      </div>
    );
  }

  const { kpis, monthlySeries, recentVouchers, unpaidInvoices, counts } = data;

  const seriesMap = new Map(monthlySeries.map((m) => [m.month, m]));
  const full12Months = JALALI_MONTHS.map((label, idx) => {
    const key = String(idx + 1).padStart(2, '0');
    const row = seriesMap.get(key);
    return {
      key,
      label,
      revenue: row?.revenue || 0,
      expense: row?.expense || 0,
    };
  });
  const maxVal = Math.max(1, ...full12Months.flatMap((m) => [m.revenue, m.expense]));

  return (
    <div className="space-y-6">
      {/* 4-column KPI strip */}
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5">
          <div className="flex items-center justify-between text-slate-500 dark:text-slate-400 text-xs mb-3">
            <span>مجموع دارایی‌ها</span>
            <Building className="w-4 h-4 text-teal-600 dark:text-teal-400" />
          </div>
          <div className="text-2xl font-bold text-slate-900 dark:text-slate-100 tabular-nums">
            {formatNumber(kpis.totalAssets)}
          </div>
          <div className="text-xs text-slate-500 dark:text-slate-400 mt-1.5">
            {currencyUnit} · بدهی کل: <span className="tabular-nums">{formatNumber(kpis.totalLiabilities)}</span>
          </div>
        </div>

        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5">
          <div className="flex items-center justify-between text-slate-500 dark:text-slate-400 text-xs mb-3">
            <span>موجودی نقد و بانک</span>
            <Wallet className="w-4 h-4 text-teal-600 dark:text-teal-400" />
          </div>
          <div className="text-2xl font-bold text-slate-900 dark:text-slate-100 tabular-nums">
            {formatNumber(kpis.cashAndBank)}
          </div>
          <div className="text-xs text-slate-500 dark:text-slate-400 mt-1.5">
            {currencyUnit} · صندوق و حساب‌های بانکی
          </div>
        </div>

        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5">
          <div className="flex items-center justify-between text-slate-500 dark:text-slate-400 text-xs mb-3">
            <span>درآمد کل دوره</span>
            <TrendingUp className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
          </div>
          <div className="text-2xl font-bold text-emerald-700 dark:text-emerald-400 tabular-nums">
            {formatNumber(kpis.totalRevenue)}
          </div>
          <div className="text-xs text-slate-500 dark:text-slate-400 mt-1.5">
            {currencyUnit} · هزینه‌ها: <span className="tabular-nums">{formatNumber(kpis.totalExpense)}</span>
          </div>
        </div>

        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5">
          <div className="flex items-center justify-between text-slate-500 dark:text-slate-400 text-xs mb-3">
            <span>سود (زیان) خالص دوره</span>
            {kpis.netProfit >= 0 ? (
              <TrendingUp className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
            ) : (
              <TrendingDown className="w-4 h-4 text-red-600 dark:text-red-400" />
            )}
          </div>
          <div
            className={`text-2xl font-bold tabular-nums ${
              kpis.netProfit >= 0
                ? 'text-slate-900 dark:text-slate-100'
                : 'text-red-600 dark:text-red-400'
            }`}
          >
            {formatNumber(kpis.netProfit)}
          </div>
          <div className="text-xs text-slate-500 dark:text-slate-400 mt-1.5">
            {toPersianDigits(counts.vouchers)} سند · {toPersianDigits(counts.invoices)} فاکتور ثبت‌شده
          </div>
        </div>
      </div>

      {/* Monthly Revenue vs Expense Chart */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6">
        <div className="flex flex-wrap items-center justify-between gap-4 mb-6">
          <div>
            <h2 className="text-base font-bold text-slate-900 dark:text-slate-100">
              عملکرد ماهانه درآمد و هزینه
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
              مقایسه تجمیعی اسناد قطعی‌شده بر اساس ماه‌های سال مالی ({currencyUnit})
            </p>
          </div>
          <div className="flex items-center gap-5 text-xs text-slate-600 dark:text-slate-300">
            <span className="flex items-center gap-1.5">
              <span className="w-3 h-3 rounded-sm bg-teal-600 inline-block" />
              درآمد فروش و خدمات
            </span>
            <span className="flex items-center gap-1.5">
              <span className="w-3 h-3 rounded-sm bg-amber-500 inline-block" />
              هزینه‌های عملیاتی
            </span>
          </div>
        </div>

        <div className="grid grid-cols-12 gap-2 items-end h-52 pt-6 pb-2 border-b border-slate-200 dark:border-slate-800">
          {full12Months.map((m) => {
            const revH = Math.round((m.revenue / maxVal) * 100);
            const expH = Math.round((m.expense / maxVal) * 100);
            const isHovered = hoveredMonth === m.key;
            return (
              <div
                key={m.key}
                onMouseEnter={() => setHoveredMonth(m.key)}
                onMouseLeave={() => setHoveredMonth(null)}
                className="relative flex flex-col items-center justify-end h-full group cursor-pointer"
              >
                {isHovered && (m.revenue > 0 || m.expense > 0) && (
                  <div className="absolute -top-10 z-10 bg-slate-900 dark:bg-slate-800 text-white text-[11px] px-2.5 py-1.5 rounded-lg whitespace-nowrap shadow-md pointer-events-none">
                    <span>درآمد: {formatNumber(m.revenue)}</span>
                    <span className="mx-1.5 text-slate-400">|</span>
                    <span>هزینه: {formatNumber(m.expense)}</span>
                  </div>
                )}
                <div className="flex items-end gap-1 w-full justify-center h-40">
                  <div
                    style={{ height: `${Math.max(m.revenue > 0 ? 6 : 2, revH)}%` }}
                    className={`w-3 sm:w-4 rounded-t transition-colors ${
                      m.revenue > 0
                        ? 'bg-teal-600 group-hover:bg-teal-500'
                        : 'bg-slate-200 dark:bg-slate-800'
                    }`}
                  />
                  <div
                    style={{ height: `${Math.max(m.expense > 0 ? 6 : 2, expH)}%` }}
                    className={`w-3 sm:w-4 rounded-t transition-colors ${
                      m.expense > 0
                        ? 'bg-amber-500 group-hover:bg-amber-400'
                        : 'bg-slate-200 dark:bg-slate-800'
                    }`}
                  />
                </div>
              </div>
            );
          })}
        </div>
        <div className="grid grid-cols-12 gap-2 pt-2">
          {full12Months.map((m) => (
            <div
              key={m.key}
              className="text-center text-[11px] text-slate-500 dark:text-slate-400 truncate"
            >
              {m.label}
            </div>
          ))}
        </div>
      </div>

      {/* 2-Column Split: Recent Vouchers & Unpaid Invoices */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
          <div className="flex items-center justify-between px-5 py-4 border-b border-slate-200 dark:border-slate-800">
            <h2 className="text-sm font-bold text-slate-900 dark:text-slate-100">
              آخرین اسناد حسابداری
            </h2>
            <button
              onClick={() => onNavigate('vouchers')}
              className="text-xs font-medium text-teal-700 dark:text-teal-400 hover:underline flex items-center gap-1 cursor-pointer whitespace-nowrap"
            >
              مشاهده همه اسناد
              <ArrowLeft className="w-3.5 h-3.5" />
            </button>
          </div>
          <div className="divide-y divide-slate-100 dark:divide-slate-800">
            {recentVouchers.length === 0 ? (
              <div className="p-8 text-center text-sm text-slate-500">هنوز سندی ثبت نشده است.</div>
            ) : (
              recentVouchers.map((v) => (
                <button
                  key={v.id}
                  onClick={() => onOpenVoucher(v.id)}
                  className="w-full text-right px-5 py-3.5 hover:bg-slate-50 dark:hover:bg-slate-800/50 transition-colors flex items-center justify-between gap-4 cursor-pointer"
                >
                  <div className="min-w-0">
                    <div className="text-sm font-medium text-slate-900 dark:text-slate-100 truncate">
                      {v.description}
                    </div>
                    <div className="text-xs text-slate-500 dark:text-slate-400 mt-1 flex items-center gap-2">
                      <span className="tabular-nums">سند #{toPersianDigits(v.voucher_no)}</span>
                      <span aria-hidden="true">·</span>
                      <span className="tabular-nums">{toPersianDigits(v.jalali_date)}</span>
                      <span aria-hidden="true">·</span>
                      <span>{DOC_TYPE_LABELS[v.doc_type] || v.doc_type}</span>
                    </div>
                  </div>
                  <div className="text-left shrink-0">
                    <div className="text-sm font-semibold text-slate-900 dark:text-slate-100 tabular-nums">
                      {formatNumber(v.total_amount)}
                    </div>
                    <div className="text-[11px] text-emerald-700 dark:text-emerald-400 flex items-center justify-end gap-1 mt-0.5">
                      <CheckCircle2 className="w-3 h-3" />
                      {v.status === 'posted' ? 'قطعی' : 'پیش‌نویس'}
                    </div>
                  </div>
                </button>
              ))
            )}
          </div>
        </div>

        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
          <div className="flex items-center justify-between px-5 py-4 border-b border-slate-200 dark:border-slate-800">
            <h2 className="text-sm font-bold text-slate-900 dark:text-slate-100">
              فاکتورهای در انتظار تسویه
            </h2>
            <button
              onClick={() => onNavigate('invoices')}
              className="text-xs font-medium text-teal-700 dark:text-teal-400 hover:underline flex items-center gap-1 cursor-pointer whitespace-nowrap"
            >
              مدیریت فاکتورها
              <ArrowLeft className="w-3.5 h-3.5" />
            </button>
          </div>
          <div className="divide-y divide-slate-100 dark:divide-slate-800">
            {unpaidInvoices.length === 0 ? (
              <div className="p-8 text-center text-sm text-slate-500 dark:text-slate-400">
                همه فاکتورها تسویه شده‌اند.
              </div>
            ) : (
              unpaidInvoices.map((inv) => {
                const remaining = inv.total - inv.paid_amount;
                return (
                  <button
                    key={inv.id}
                    onClick={() => onNavigate('invoices')}
                    className="w-full text-right px-5 py-3.5 hover:bg-slate-50 dark:hover:bg-slate-800/50 transition-colors flex items-center justify-between gap-4 cursor-pointer"
                  >
                    <div className="min-w-0">
                      <div className="text-sm font-medium text-slate-900 dark:text-slate-100 truncate">
                        {inv.party_name}
                      </div>
                      <div className="text-xs text-slate-500 dark:text-slate-400 mt-1 flex items-center gap-2">
                        <span className="tabular-nums">{toPersianDigits(inv.invoice_no)}</span>
                        <span aria-hidden="true">·</span>
                        <span>{inv.kind === 'sale' ? 'فروش' : 'خرید'}</span>
                        <span aria-hidden="true">·</span>
                        <span className="tabular-nums">سررسید {toPersianDigits(inv.due_date || inv.jalali_date)}</span>
                      </div>
                    </div>
                    <div className="text-left shrink-0">
                      <div className="text-sm font-semibold text-amber-700 dark:text-amber-400 tabular-nums">
                        {formatNumber(remaining)}
                      </div>
                      <div className="text-[11px] text-slate-500 dark:text-slate-400 flex items-center justify-end gap-1 mt-0.5">
                        {inv.status === 'partial' ? (
                          <>
                            <Clock className="w-3 h-3 text-amber-600" />
                            <span>پرداخت جزئی</span>
                          </>
                        ) : (
                          <>
                            <AlertCircle className="w-3 h-3 text-red-600" />
                            <span>تسویه‌نشده</span>
                          </>
                        )}
                      </div>
                    </div>
                  </button>
                );
              })
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
