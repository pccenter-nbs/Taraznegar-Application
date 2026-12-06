import React, { useEffect, useState } from 'react';
import { Search, X, ArrowUpLeft } from 'lucide-react';
import { apiRequest } from '../lib/api';
import { formatNumber, toPersianDigits } from '../lib/jalali';
import type { SearchResponse } from '../types/accounting';

interface GlobalSearchModalProps {
  open: boolean;
  onClose: () => void;
  onOpenVoucher: (voucherId: number) => void;
  onGoAdvanced: () => void;
}

export function GlobalSearchModal({
  open,
  onClose,
  onOpenVoucher,
  onGoAdvanced,
}: GlobalSearchModalProps) {
  const [query, setQuery] = useState('');
  const [res, setRes] = useState<SearchResponse | null>(null);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    if (!open) return;
    const handle = setTimeout(async () => {
      if (!query.trim()) {
        setRes(null);
        return;
      }
      setLoading(true);
      try {
        const data = await apiRequest<SearchResponse>(
          `/api/search?q=${encodeURIComponent(query.trim())}`
        );
        setRes(data);
      } finally {
        setLoading(false);
      }
    }, 200);
    return () => clearTimeout(handle);
  }, [query, open]);

  if (!open) return null;

  return (
    <div className="fixed inset-0 z-50 bg-slate-950/50 backdrop-blur-xs flex items-start justify-center pt-20 p-4">
      <div className="w-full max-w-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden shadow-xl">
        <div className="flex items-center gap-3 px-4 py-3 border-b border-slate-200 dark:border-slate-800">
          <Search className="w-5 h-5 text-slate-400 shrink-0" />
          <input
            type="text"
            autoFocus
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="جستجوی سریع در اسناد، فاکتورها، طرف‌حساب‌ها، کد حساب یا مبلغ..."
            className="flex-1 bg-transparent text-sm focus:outline-none text-slate-900 dark:text-slate-100"
          />
          <button
            onClick={onClose}
            className="p-1 text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800 rounded cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="max-h-96 overflow-y-auto p-3 space-y-3">
          {!query.trim() ? (
            <div className="py-8 text-center text-xs text-slate-500 space-y-2">
              <p>برای جستجوی فوری، شماره سند، نام مشتری، کد حساب یا شرح تراکنش را تایپ کنید.</p>
              <button
                onClick={() => {
                  onClose();
                  onGoAdvanced();
                }}
                className="text-teal-700 dark:text-teal-400 font-medium hover:underline cursor-pointer"
              >
                باز کردن صفحه جستجوی پیشرفته چندشرطی
              </button>
            </div>
          ) : loading ? (
            <div className="py-8 text-center text-xs text-slate-500">در حال جستجو در دیتابیس SQL...</div>
          ) : res && res.lines.length === 0 && res.matchedInvoices.length === 0 && res.matchedParties.length === 0 ? (
            <div className="py-8 text-center text-xs text-slate-500">نتیجه‌ای یافت نشد.</div>
          ) : (
            res && (
              <>
                {res.lines.slice(0, 8).map((line) => (
                  <button
                    key={line.id}
                    onClick={() => {
                      onClose();
                      onOpenVoucher(line.voucher_id);
                    }}
                    className="w-full text-right p-3 rounded-lg hover:bg-slate-50 dark:hover:bg-slate-800/60 flex items-center justify-between gap-3 cursor-pointer"
                  >
                    <div className="min-w-0">
                      <div className="text-xs font-medium text-slate-900 dark:text-slate-100 truncate">
                        سند #{toPersianDigits(line.voucher_no)} · {line.line_desc || line.voucher_desc}
                      </div>
                      <div className="text-[11px] text-slate-500 mt-0.5">
                        {toPersianDigits(line.jalali_date)} · {toPersianDigits(line.account_code)} —{' '}
                        {line.account_name}
                        {line.party_name ? ` · ${line.party_name}` : ''}
                      </div>
                    </div>
                    <div className="flex items-center gap-2 shrink-0 text-xs font-bold tabular-nums">
                      <span>{formatNumber(Math.max(line.debit, line.credit))}</span>
                      <ArrowUpLeft className="w-3.5 h-3.5 text-teal-600" />
                    </div>
                  </button>
                ))}
              </>
            )
          )}
        </div>
      </div>
    </div>
  );
}
