import React, { useEffect, useState } from 'react';
import { FileSpreadsheet, Printer, Filter } from 'lucide-react';
import { apiDownload, apiRequest } from '../lib/api';
import { formatNumber, toPersianDigits } from '../lib/jalali';
import type { Account } from '../types/accounting';

interface ReportsViewProps {
  currencyUnit: string;
}

export function ReportsView({ currencyUnit }: ReportsViewProps) {
  const [reportTab, setReportTab] = useState<'trial' | 'pnl' | 'balance'>('trial');
  const [dateFrom, setDateFrom] = useState('');
  const [dateTo, setDateTo] = useState('');
  const [rows, setRows] = useState<Account[]>([]);
  const [loading, setLoading] = useState(true);

  const loadTrial = async () => {
    setLoading(true);
    try {
      const qs = new URLSearchParams();
      if (dateFrom.trim()) qs.set('dateFrom', dateFrom.trim());
      if (dateTo.trim()) qs.set('dateTo', dateTo.trim());
      const data = await apiRequest<Account[]>(`/api/reports/trial-balance?${qs.toString()}`);
      setRows(data);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadTrial();
  }, []);

  const totalDebit = rows.reduce((s, r) => s + r.total_debit, 0);
  const totalCredit = rows.reduce((s, r) => s + r.total_credit, 0);
  let totalRemDebit = 0;
  let totalRemCredit = 0;
  for (const r of rows) {
    const diff = r.total_debit - r.total_credit;
    if (diff > 0) totalRemDebit += diff;
    if (diff < 0) totalRemCredit += Math.abs(diff);
  }

  const revenues = rows.filter((r) => r.type === 'revenue');
  const expenses = rows.filter((r) => r.type === 'expense');
  const sumRevenue = revenues.reduce((s, r) => s + (r.total_credit - r.total_debit), 0);
  const sumExpense = expenses.reduce((s, r) => s + (r.total_debit - r.total_credit), 0);
  const netProfit = sumRevenue - sumExpense;

  const assets = rows.filter((r) => r.type === 'asset');
  const liabilities = rows.filter((r) => r.type === 'liability');
  const equities = rows.filter((r) => r.type === 'equity');
  const sumAssets = assets.reduce((s, r) => s + (r.total_debit - r.total_credit), 0);
  const sumLiabilities = liabilities.reduce((s, r) => s + (r.total_credit - r.total_debit), 0);
  const sumEquity = equities.reduce((s, r) => s + (r.total_credit - r.total_debit), 0);

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3 no-print">
        <div className="flex items-center gap-1 p-1 bg-slate-200/70 dark:bg-slate-800/80 rounded-lg">
          {[
            { id: 'trial', label: 'تراز آزمایشی ۴ ستونی' },
            { id: 'pnl', label: 'صورت سود و زیان' },
            { id: 'balance', label: 'ترازنامه' },
          ].map((t) => (
            <button
              key={t.id}
              onClick={() => setReportTab(t.id as 'trial' | 'pnl' | 'balance')}
              className={`px-3.5 py-1.5 text-xs font-medium rounded-md transition-colors cursor-pointer whitespace-nowrap ${
                reportTab === t.id
                  ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-xs'
                  : 'text-slate-600 dark:text-slate-400'
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <input
            type="text"
            value={dateFrom}
            onChange={(e) => setDateFrom(e.target.value)}
            placeholder="از تاریخ 1404/01/01"
            className="w-36 px-3 py-1.5 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 tabular-nums"
          />
          <input
            type="text"
            value={dateTo}
            onChange={(e) => setDateTo(e.target.value)}
            placeholder="تا تاریخ 1404/12/29"
            className="w-36 px-3 py-1.5 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 tabular-nums"
          />
          <button
            onClick={loadTrial}
            className="px-3 py-1.5 text-xs font-medium border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 rounded-lg hover:bg-slate-50 dark:hover:bg-slate-800 flex items-center gap-1.5 cursor-pointer"
          >
            <Filter className="w-3.5 h-3.5" />
            اعمال بازه
          </button>
          <button
            onClick={() => apiDownload('/api/export/excel?mode=full', {}, 'taraznegar-reports.xlsx')}
            className="px-3.5 py-1.5 text-xs font-medium bg-emerald-700 hover:bg-emerald-800 text-white rounded-lg flex items-center gap-1.5 cursor-pointer"
          >
            <FileSpreadsheet className="w-4 h-4" />
            خروجی کامل اکسل
          </button>
          <button
            onClick={() => window.print()}
            className="px-3.5 py-1.5 text-xs font-medium border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 rounded-lg hover:bg-slate-50 dark:hover:bg-slate-800 flex items-center gap-1.5 cursor-pointer"
          >
            <Printer className="w-3.5 h-3.5" />
            چاپ
          </button>
        </div>
      </div>

      {loading ? (
        <div className="h-64 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 animate-pulse" />
      ) : reportTab === 'trial' ? (
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-right border-collapse">
              <thead>
                <tr className="border-b border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/50 text-xs text-slate-500">
                  <th className="py-3 px-4 font-medium">کد حساب</th>
                  <th className="py-3 px-4 font-medium">عنوان حساب</th>
                  <th className="py-3 px-4 font-medium text-left">گردش بدهکار</th>
                  <th className="py-3 px-4 font-medium text-left">گردش بستانکار</th>
                  <th className="py-3 px-4 font-medium text-left">مانده بدهکار</th>
                  <th className="py-3 px-4 font-medium text-left">مانده بستانکار</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800 text-sm">
                {rows.map((r) => {
                  const diff = r.total_debit - r.total_credit;
                  return (
                    <tr key={r.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/40">
                      <td className="py-2.5 px-4 font-mono-num text-xs text-teal-700 dark:text-teal-400">
                        {toPersianDigits(r.code)}
                      </td>
                      <td className="py-2.5 px-4 font-medium">{r.name}</td>
                      <td className="py-2.5 px-4 text-left tabular-nums">{formatNumber(r.total_debit)}</td>
                      <td className="py-2.5 px-4 text-left tabular-nums">{formatNumber(r.total_credit)}</td>
                      <td className="py-2.5 px-4 text-left tabular-nums font-medium">
                        {diff > 0 ? formatNumber(diff) : '-'}
                      </td>
                      <td className="py-2.5 px-4 text-left tabular-nums font-medium">
                        {diff < 0 ? formatNumber(Math.abs(diff)) : '-'}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
              <tfoot>
                <tr className="border-t-2 border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 font-bold text-sm">
                  <td colSpan={2} className="py-3 px-4">
                    جمع کل تراز آزمایشی ({currencyUnit})
                  </td>
                  <td className="py-3 px-4 text-left tabular-nums">{formatNumber(totalDebit)}</td>
                  <td className="py-3 px-4 text-left tabular-nums">{formatNumber(totalCredit)}</td>
                  <td className="py-3 px-4 text-left tabular-nums">{formatNumber(totalRemDebit)}</td>
                  <td className="py-3 px-4 text-left tabular-nums">{formatNumber(totalRemCredit)}</td>
                </tr>
              </tfoot>
            </table>
          </div>
        </div>
      ) : reportTab === 'pnl' ? (
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-6">
          <div>
            <h3 className="text-base font-bold mb-3 text-emerald-700 dark:text-emerald-400">درآمدها</h3>
            <div className="divide-y divide-slate-100 dark:divide-slate-800 text-sm">
              {revenues.map((r) => (
                <div key={r.id} className="py-2.5 flex justify-between">
                  <span>
                    {toPersianDigits(r.code)} — {r.name}
                  </span>
                  <span className="font-semibold tabular-nums">
                    {formatNumber(r.total_credit - r.total_debit)}
                  </span>
                </div>
              ))}
              <div className="py-3 flex justify-between font-bold text-slate-900 dark:text-slate-100">
                <span>جمع درآمدهای عملیاتی</span>
                <span className="tabular-nums">{formatNumber(sumRevenue)}</span>
              </div>
            </div>
          </div>

          <div>
            <h3 className="text-base font-bold mb-3 text-amber-700 dark:text-amber-400">هزینه‌ها</h3>
            <div className="divide-y divide-slate-100 dark:divide-slate-800 text-sm">
              {expenses.map((r) => (
                <div key={r.id} className="py-2.5 flex justify-between">
                  <span>
                    {toPersianDigits(r.code)} — {r.name}
                  </span>
                  <span className="font-semibold tabular-nums">
                    {formatNumber(r.total_debit - r.total_credit)}
                  </span>
                </div>
              ))}
              <div className="py-3 flex justify-between font-bold text-slate-900 dark:text-slate-100">
                <span>جمع کل هزینه‌ها</span>
                <span className="tabular-nums">{formatNumber(sumExpense)}</span>
              </div>
            </div>
          </div>

          <div className="p-4 rounded-lg bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 flex justify-between items-center text-base font-bold">
            <span>سود (زیان) خالص دوره</span>
            <span
              className={`tabular-nums ${
                netProfit >= 0 ? 'text-emerald-700 dark:text-emerald-400' : 'text-red-600'
              }`}
            >
              {formatNumber(netProfit)} {currencyUnit}
            </span>
          </div>
        </div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6">
            <h3 className="text-base font-bold mb-4">دارایی‌ها</h3>
            <div className="divide-y divide-slate-100 dark:divide-slate-800 text-sm">
              {assets.map((r) => (
                <div key={r.id} className="py-2.5 flex justify-between">
                  <span>
                    {toPersianDigits(r.code)} — {r.name}
                  </span>
                  <span className="tabular-nums font-medium">
                    {formatNumber(r.total_debit - r.total_credit)}
                  </span>
                </div>
              ))}
              <div className="py-3 flex justify-between font-bold text-base">
                <span>جمع کل دارایی‌ها</span>
                <span className="tabular-nums text-teal-700 dark:text-teal-400">
                  {formatNumber(sumAssets)} {currencyUnit}
                </span>
              </div>
            </div>
          </div>

          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-6">
            <div>
              <h3 className="text-base font-bold mb-3">بدهی‌ها</h3>
              <div className="divide-y divide-slate-100 dark:divide-slate-800 text-sm">
                {liabilities.map((r) => (
                  <div key={r.id} className="py-2.5 flex justify-between">
                    <span>
                      {toPersianDigits(r.code)} — {r.name}
                    </span>
                    <span className="tabular-nums font-medium">
                      {formatNumber(r.total_credit - r.total_debit)}
                    </span>
                  </div>
                ))}
              </div>
            </div>

            <div>
              <h3 className="text-base font-bold mb-3">حقوق صاحبان سهام</h3>
              <div className="divide-y divide-slate-100 dark:divide-slate-800 text-sm">
                {equities.map((r) => (
                  <div key={r.id} className="py-2.5 flex justify-between">
                    <span>
                      {toPersianDigits(r.code)} — {r.name}
                    </span>
                    <span className="tabular-nums font-medium">
                      {formatNumber(r.total_credit - r.total_debit)}
                    </span>
                  </div>
                ))}
                <div className="py-2.5 flex justify-between">
                  <span>سود (زیان) انباشته دوره جاری</span>
                  <span className="tabular-nums font-medium">{formatNumber(netProfit)}</span>
                </div>
                <div className="py-3 flex justify-between font-bold text-base">
                  <span>جمع بدهی‌ها و سرمایه</span>
                  <span className="tabular-nums text-teal-700 dark:text-teal-400">
                    {formatNumber(sumLiabilities + sumEquity + netProfit)} {currencyUnit}
                  </span>
                </div>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
