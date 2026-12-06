import React, { useEffect, useState } from 'react';
import { Search, RotateCcw, FileSpreadsheet, ArrowUpLeft } from 'lucide-react';
import { apiDownload, apiRequest } from '../lib/api';
import { formatNumber, toPersianDigits } from '../lib/jalali';
import type { Account, Party, SearchResponse } from '../types/accounting';

interface AdvancedSearchViewProps {
  accounts: Account[];
  parties: Party[];
  currencyUnit: string;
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

export function AdvancedSearchView({
  accounts,
  parties,
  currencyUnit,
  onOpenVoucher,
}: AdvancedSearchViewProps) {
  const [q, setQ] = useState('');
  const [dateFrom, setDateFrom] = useState('');
  const [dateTo, setDateTo] = useState('');
  const [minAmount, setMinAmount] = useState('');
  const [maxAmount, setMaxAmount] = useState('');
  const [docType, setDocType] = useState('all');
  const [accountId, setAccountId] = useState('');
  const [partyId, setPartyId] = useState('');
  const [status, setStatus] = useState('all');

  const [results, setResults] = useState<SearchResponse | null>(null);
  const [loading, setLoading] = useState(false);

  const buildQueryString = () => {
    const params = new URLSearchParams();
    if (q.trim()) params.set('q', q.trim());
    if (dateFrom.trim()) params.set('dateFrom', dateFrom.trim());
    if (dateTo.trim()) params.set('dateTo', dateTo.trim());
    if (minAmount.trim()) params.set('minAmount', minAmount.trim());
    if (maxAmount.trim()) params.set('maxAmount', maxAmount.trim());
    if (docType !== 'all') params.set('docType', docType);
    if (accountId) params.set('accountId', accountId);
    if (partyId) params.set('partyId', partyId);
    if (status !== 'all') params.set('status', status);
    return params.toString();
  };

  const runSearch = async (overrideParams?: string) => {
    setLoading(true);
    try {
      const qs = overrideParams !== undefined ? overrideParams : buildQueryString();
      const data = await apiRequest<SearchResponse>(`/api/search?${qs}`);
      setResults(data);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    runSearch('');
  }, []);

  const handleReset = () => {
    setQ('');
    setDateFrom('');
    setDateTo('');
    setMinAmount('');
    setMaxAmount('');
    setDocType('all');
    setAccountId('');
    setPartyId('');
    setStatus('all');
    runSearch('');
  };

  const applyPreset = (preset: 'high' | 'sales' | 'azar') => {
    if (preset === 'high') {
      setQ('');
      setDateFrom('');
      setDateTo('');
      setMinAmount('50000000');
      setMaxAmount('');
      setDocType('all');
      setAccountId('');
      setPartyId('');
      setStatus('all');
      runSearch('minAmount=50000000');
    } else if (preset === 'sales') {
      setQ('');
      setDateFrom('');
      setDateTo('');
      setMinAmount('');
      setMaxAmount('');
      setDocType('sales_invoice');
      setAccountId('');
      setPartyId('');
      setStatus('all');
      runSearch('docType=sales_invoice');
    } else {
      setQ('');
      setDateFrom('1404/09/01');
      setDateTo('1404/09/30');
      setMinAmount('');
      setMaxAmount('');
      setDocType('all');
      setAccountId('');
      setPartyId('');
      setStatus('all');
      runSearch('dateFrom=1404/09/01&dateTo=1404/09/30');
    }
  };

  const handleExportExcel = async () => {
    const qs = buildQueryString();
    await apiDownload(`/api/export/excel?mode=search&${qs}`, {}, 'taraznegar-search.xlsx');
  };

  return (
    <div className="space-y-6">
      {/* Multi-Criteria Search Panel */}
      <form
        onSubmit={(e) => {
          e.preventDefault();
          runSearch();
        }}
        className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-5"
      >
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-base font-bold text-slate-900 dark:text-slate-100">
              جستجوی پیشرفته و چندشرطی در دیتابیس SQL
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
              جستجو همزمان بر اساس شرح سند، شماره سند، طرف حساب، کد حساب، بازه تاریخ شمسی و محدوده مبلغ
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => applyPreset('high')}
              className="px-2.5 py-1.5 text-xs border border-slate-200 dark:border-slate-700 rounded-lg hover:bg-slate-50 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-300 cursor-pointer"
            >
              تراکنش‌های بالای ۵۰ میلیون
            </button>
            <button
              type="button"
              onClick={() => applyPreset('sales')}
              className="px-2.5 py-1.5 text-xs border border-slate-200 dark:border-slate-700 rounded-lg hover:bg-slate-50 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-300 cursor-pointer"
            >
              اسناد فروش
            </button>
            <button
              type="button"
              onClick={() => applyPreset('azar')}
              className="px-2.5 py-1.5 text-xs border border-slate-200 dark:border-slate-700 rounded-lg hover:bg-slate-50 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-300 cursor-pointer"
            >
              اسناد آذر ۱۴۰۴
            </button>
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-4 gap-4">
          <div className="md:col-span-2">
            <label className="block text-xs text-slate-500 mb-1">عبارت جستجو (متن، شماره سند، کد، نام)</label>
            <div className="relative">
              <Search className="w-4 h-4 text-slate-400 absolute right-3 top-2.5" />
              <input
                type="text"
                value={q}
                onChange={(e) => setQ(e.target.value)}
                placeholder="مثلاً: افق نوین، بانک ملت، حقوق، SAL-1404..."
                className="w-full pr-9 pl-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
              />
            </div>
          </div>

          <div>
            <label className="block text-xs text-slate-500 mb-1">از تاریخ شمسی</label>
            <input
              type="text"
              value={dateFrom}
              onChange={(e) => setDateFrom(e.target.value)}
              placeholder="1404/01/01"
              className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 tabular-nums"
            />
          </div>

          <div>
            <label className="block text-xs text-slate-500 mb-1">تا تاریخ شمسی</label>
            <input
              type="text"
              value={dateTo}
              onChange={(e) => setDateTo(e.target.value)}
              placeholder="1404/12/29"
              className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 tabular-nums"
            />
          </div>

          <div>
            <label className="block text-xs text-slate-500 mb-1">حداقل مبلغ ({currencyUnit})</label>
            <input
              type="number"
              min={0}
              value={minAmount}
              onChange={(e) => setMinAmount(e.target.value)}
              placeholder="0"
              className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 tabular-nums"
            />
          </div>

          <div>
            <label className="block text-xs text-slate-500 mb-1">حداکثر مبلغ ({currencyUnit})</label>
            <input
              type="number"
              min={0}
              value={maxAmount}
              onChange={(e) => setMaxAmount(e.target.value)}
              placeholder="بدون محدودیت"
              className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 tabular-nums"
            />
          </div>

          <div>
            <label className="block text-xs text-slate-500 mb-1">نوع سند</label>
            <select
              value={docType}
              onChange={(e) => setDocType(e.target.value)}
              className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
            >
              <option value="all">همه انواع</option>
              <option value="manual">سند دستی</option>
              <option value="sales_invoice">فاکتور فروش</option>
              <option value="purchase_invoice">فاکتور خرید</option>
              <option value="receipt">دریافت وجه</option>
              <option value="payment">پرداخت وجه</option>
              <option value="opening">سند افتتاحیه</option>
            </select>
          </div>

          <div>
            <label className="block text-xs text-slate-500 mb-1">حساب معین</label>
            <select
              value={accountId}
              onChange={(e) => setAccountId(e.target.value)}
              className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
            >
              <option value="">همه حساب‌ها</option>
              {accounts.map((a) => (
                <option key={a.id} value={a.id}>
                  {a.code} — {a.name}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="block text-xs text-slate-500 mb-1">طرف حساب</label>
            <select
              value={partyId}
              onChange={(e) => setPartyId(e.target.value)}
              className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
            >
              <option value="">همه طرف‌حساب‌ها</option>
              {parties.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="block text-xs text-slate-500 mb-1">وضعیت سند</label>
            <select
              value={status}
              onChange={(e) => setStatus(e.target.value)}
              className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
            >
              <option value="all">همه</option>
              <option value="posted">قطعی</option>
              <option value="draft">پیش‌نویس</option>
            </select>
          </div>

          <div className="md:col-span-2 flex items-end justify-end gap-2.5">
            <button
              type="button"
              onClick={handleReset}
              className="px-4 py-2 text-xs font-medium border border-slate-300 dark:border-slate-700 rounded-lg hover:bg-slate-50 dark:hover:bg-slate-800 flex items-center gap-1.5 cursor-pointer"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              پاک‌کردن فیلترها
            </button>
            <button
              type="button"
              onClick={handleExportExcel}
              className="px-4 py-2 text-xs font-medium border border-emerald-600 text-emerald-700 dark:text-emerald-400 rounded-lg hover:bg-emerald-50 dark:hover:bg-emerald-950/30 flex items-center gap-1.5 cursor-pointer"
            >
              <FileSpreadsheet className="w-4 h-4" />
              خروجی اکسل نتایج
            </button>
            <button
              type="submit"
              disabled={loading}
              className="px-5 py-2 text-xs font-medium bg-teal-700 hover:bg-teal-800 text-white rounded-lg flex items-center gap-1.5 cursor-pointer"
            >
              <Search className="w-3.5 h-3.5" />
              {loading ? 'در حال جستجو...' : 'اجرای جستجو'}
            </button>
          </div>
        </div>
      </form>

      {/* Summary & Results */}
      {results && (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-4 px-1 text-xs text-slate-600 dark:text-slate-300">
            <div>
              تعداد آرتیکل‌های یافت‌شده:{' '}
              <span className="font-bold text-slate-900 dark:text-slate-100 tabular-nums">
                {toPersianDigits(results.summary.count)}
              </span>
            </div>
            <div className="flex items-center gap-6">
              <span>
                جمع بدهکار نتایج:{' '}
                <strong className="tabular-nums text-slate-900 dark:text-slate-100">
                  {formatNumber(results.summary.totalDebit)} {currencyUnit}
                </strong>
              </span>
              <span>
                جمع بستانکار نتایج:{' '}
                <strong className="tabular-nums text-slate-900 dark:text-slate-100">
                  {formatNumber(results.summary.totalCredit)} {currencyUnit}
                </strong>
              </span>
            </div>
          </div>

          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-right border-collapse">
                <thead>
                  <tr className="border-b border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/50 text-xs text-slate-500">
                    <th className="py-3 px-4 font-medium">سند</th>
                    <th className="py-3 px-4 font-medium">تاریخ</th>
                    <th className="py-3 px-4 font-medium">حساب معین</th>
                    <th className="py-3 px-4 font-medium">طرف حساب</th>
                    <th className="py-3 px-4 font-medium">شرح آرتیکل / سند</th>
                    <th className="py-3 px-4 font-medium text-left">بدهکار</th>
                    <th className="py-3 px-4 font-medium text-left">بستانکار</th>
                    <th className="py-3 px-4 font-medium text-center">مشاهده</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800 text-sm">
                  {results.lines.length === 0 ? (
                    <tr>
                      <td colSpan={8} className="p-10 text-center text-slate-500">
                        هیچ رکوردی مطابق شرایط جستجو یافت نشد.
                      </td>
                    </tr>
                  ) : (
                    results.lines.map((row) => (
                      <tr key={row.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/40">
                        <td className="py-2.5 px-4 font-semibold tabular-nums whitespace-nowrap">
                          #{toPersianDigits(row.voucher_no)}
                          <span className="block text-[11px] font-normal text-slate-400">
                            {DOC_TYPE_LABELS[row.doc_type] || row.doc_type}
                          </span>
                        </td>
                        <td className="py-2.5 px-4 tabular-nums text-xs whitespace-nowrap">
                          {toPersianDigits(row.jalali_date)}
                        </td>
                        <td className="py-2.5 px-4 text-xs">
                          <span className="font-mono-num text-teal-700 dark:text-teal-400">
                            {toPersianDigits(row.account_code)}
                          </span>{' '}
                          — {row.account_name}
                        </td>
                        <td className="py-2.5 px-4 text-xs text-slate-600 dark:text-slate-300">
                          {row.party_name || '-'}
                        </td>
                        <td className="py-2.5 px-4 text-xs max-w-xs truncate">
                          {row.line_desc || row.voucher_desc}
                        </td>
                        <td className="py-2.5 px-4 text-left font-medium tabular-nums">
                          {row.debit > 0 ? formatNumber(row.debit) : '-'}
                        </td>
                        <td className="py-2.5 px-4 text-left font-medium tabular-nums">
                          {row.credit > 0 ? formatNumber(row.credit) : '-'}
                        </td>
                        <td className="py-2.5 px-4 text-center">
                          <button
                            onClick={() => onOpenVoucher(row.voucher_id)}
                            className="p-1.5 rounded-lg text-teal-700 dark:text-teal-400 hover:bg-teal-50 dark:hover:bg-teal-950/40 cursor-pointer"
                            title="باز کردن سند"
                          >
                            <ArrowUpLeft className="w-4 h-4" />
                          </button>
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>

          {(results.matchedInvoices.length > 0 || results.matchedParties.length > 0) && (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {results.matchedInvoices.length > 0 && (
                <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4">
                  <h3 className="text-xs font-bold text-slate-700 dark:text-slate-300 mb-3">
                    فاکتورهای همخوان با جستجو
                  </h3>
                  <div className="divide-y divide-slate-100 dark:divide-slate-800 text-xs">
                    {results.matchedInvoices.map((inv) => (
                      <div key={inv.id} className="py-2 flex justify-between">
                        <span>
                          {toPersianDigits(inv.invoice_no)} · {inv.party_name}
                        </span>
                        <span className="font-bold tabular-nums">{formatNumber(inv.total)}</span>
                      </div>
                    ))}
                  </div>
                </div>
              )}
              {results.matchedParties.length > 0 && (
                <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4">
                  <h3 className="text-xs font-bold text-slate-700 dark:text-slate-300 mb-3">
                    طرف‌حساب‌های همخوان با جستجو
                  </h3>
                  <div className="divide-y divide-slate-100 dark:divide-slate-800 text-xs">
                    {results.matchedParties.map((p) => (
                      <div key={p.id} className="py-2 flex justify-between">
                        <span>
                          {p.name} ({p.code})
                        </span>
                        <span className="tabular-nums text-slate-500">{toPersianDigits(p.phone || '-')}</span>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
