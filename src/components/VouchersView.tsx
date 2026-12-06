import React, { useEffect, useState } from 'react';
import {
  Plus,
  Trash2,
  Eye,
  Edit3,
  CheckCircle2,
  Clock,
  X,
  Scale,
  Printer,
} from 'lucide-react';
import { apiRequest } from '../lib/api';
import { formatNumber, getTodayJalali, toPersianDigits } from '../lib/jalali';
import type { Account, Party, Voucher, VoucherDetail, VoucherLine } from '../types/accounting';

interface VouchersViewProps {
  accounts: Account[];
  parties: Party[];
  currencyUnit: string;
  initialOpenVoucherId?: number | null;
  openCreateSignal?: number;
  onRefresh: () => void;
}

const DOC_TYPE_LABELS: Record<string, string> = {
  manual: 'سند دستی',
  sales_invoice: 'فاکتور فروش',
  purchase_invoice: 'فاکتور خرید',
  receipt: 'دریافت وجه',
  payment: 'پرداخت وجه',
  opening: 'افتتاحیه',
};

export function VouchersView({
  accounts,
  parties,
  currencyUnit,
  initialOpenVoucherId,
  openCreateSignal,
  onRefresh,
}: VouchersViewProps) {
  const [vouchers, setVouchers] = useState<Voucher[]>([]);
  const [loading, setLoading] = useState(true);
  const [filterType, setFilterType] = useState<string>('all');
  const [modalOpen, setModalOpen] = useState(false);
  const [editingId, setEditingId] = useState<number | null>(null);
  const [readOnly, setReadOnly] = useState(false);

  // Form state
  const [jalaliDate, setJalaliDate] = useState(getTodayJalali());
  const [description, setDescription] = useState('');
  const [status, setStatus] = useState<'posted' | 'draft'>('posted');
  const [lines, setLines] = useState<VoucherLine[]>([
    { account_id: 0, party_id: null, debit: 0, credit: 0, line_desc: '' },
    { account_id: 0, party_id: null, debit: 0, credit: 0, line_desc: '' },
  ]);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  const loadVouchers = async () => {
    setLoading(true);
    try {
      const data = await apiRequest<Voucher[]>('/api/vouchers');
      setVouchers(data);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadVouchers();
  }, []);

  useEffect(() => {
    if (initialOpenVoucherId) {
      openVoucherModal(initialOpenVoucherId);
    }
  }, [initialOpenVoucherId]);

  useEffect(() => {
    if (openCreateSignal && openCreateSignal > 0) {
      openNewVoucherModal();
    }
  }, [openCreateSignal]);

  const openNewVoucherModal = () => {
    setEditingId(null);
    setReadOnly(false);
    setJalaliDate(getTodayJalali());
    setDescription('');
    setStatus('posted');
    const defaultAcc1 = accounts[0]?.id || 0;
    const defaultAcc2 = accounts[1]?.id || defaultAcc1;
    setLines([
      { account_id: defaultAcc1, party_id: null, debit: 0, credit: 0, line_desc: '' },
      { account_id: defaultAcc2, party_id: null, debit: 0, credit: 0, line_desc: '' },
    ]);
    setError('');
    setModalOpen(true);
  };

  const openVoucherModal = async (id: number) => {
    setError('');
    const detail = await apiRequest<VoucherDetail>(`/api/vouchers/${id}`);
    setEditingId(detail.id);
    setReadOnly(detail.doc_type !== 'manual' && detail.doc_type !== 'opening');
    setJalaliDate(detail.jalali_date);
    setDescription(detail.description);
    setStatus(detail.status);
    setLines(
      detail.lines.map((l) => ({
        account_id: l.account_id,
        party_id: l.party_id,
        debit: l.debit,
        credit: l.credit,
        line_desc: l.line_desc,
      }))
    );
    setModalOpen(true);
  };

  const totalDebit = lines.reduce((sum, l) => sum + (Number(l.debit) || 0), 0);
  const totalCredit = lines.reduce((sum, l) => sum + (Number(l.credit) || 0), 0);
  const diff = totalDebit - totalCredit;

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    if (status === 'posted' && diff !== 0) {
      setError('برای قطعی کردن سند، جمع بدهکار و بستانکار باید دقیقاً برابر باشد.');
      return;
    }

    setSaving(true);
    try {
      const payload = {
        jalaliDate,
        description,
        status,
        lines: lines.map((l) => ({
          accountId: l.account_id,
          partyId: l.party_id || null,
          debit: Number(l.debit) || 0,
          credit: Number(l.credit) || 0,
          lineDesc: l.line_desc,
        })),
      };
      if (editingId) {
        await apiRequest(`/api/vouchers/${editingId}`, {
          method: 'PUT',
          body: JSON.stringify(payload),
        });
      } else {
        await apiRequest('/api/vouchers', {
          method: 'POST',
          body: JSON.stringify(payload),
        });
      }
      setModalOpen(false);
      await loadVouchers();
      onRefresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'خطا در ذخیره سند');
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async (id: number) => {
    try {
      await apiRequest(`/api/vouchers/${id}`, { method: 'DELETE' });
      await loadVouchers();
      onRefresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'خطا در حذف سند');
    }
  };

  const updateLine = (idx: number, patch: Partial<VoucherLine>) => {
    setLines((prev) =>
      prev.map((l, i) => {
        if (i !== idx) return l;
        const next = { ...l, ...patch };
        if (patch.debit !== undefined && Number(patch.debit) > 0) next.credit = 0;
        if (patch.credit !== undefined && Number(patch.credit) > 0) next.debit = 0;
        return next;
      })
    );
  };

  const filtered = vouchers.filter((v) => filterType === 'all' || v.doc_type === filterType);

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-1 p-1 bg-slate-200/70 dark:bg-slate-800/80 rounded-lg overflow-x-auto">
          {[
            { id: 'all', label: 'همه اسناد' },
            { id: 'manual', label: 'اسناد دستی' },
            { id: 'sales_invoice', label: 'فروش' },
            { id: 'purchase_invoice', label: 'خرید' },
            { id: 'receipt', label: 'دریافت' },
            { id: 'payment', label: 'پرداخت' },
          ].map((t) => (
            <button
              key={t.id}
              onClick={() => setFilterType(t.id)}
              className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                filterType === t.id
                  ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-xs'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>

        <button
          onClick={openNewVoucherModal}
          className="px-4 py-2 bg-teal-700 hover:bg-teal-800 text-white text-xs font-medium rounded-lg flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap shrink-0"
        >
          <Plus className="w-4 h-4" />
          ثبت سند حسابداری جدید
        </button>
      </div>

      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-right border-collapse">
            <thead>
              <tr className="border-b border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/50 text-xs text-slate-500 dark:text-slate-400">
                <th className="py-3 px-4 font-medium">شماره سند</th>
                <th className="py-3 px-4 font-medium">تاریخ</th>
                <th className="py-3 px-4 font-medium">شرح سند</th>
                <th className="py-3 px-4 font-medium">نوع</th>
                <th className="py-3 px-4 font-medium text-left">جمع بدهکار ({currencyUnit})</th>
                <th className="py-3 px-4 font-medium text-left">جمع بستانکار</th>
                <th className="py-3 px-4 font-medium">وضعیت</th>
                <th className="py-3 px-4 font-medium text-center">عملیات</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800 text-sm">
              {loading ? (
                <tr>
                  <td colSpan={8} className="p-8 text-center text-slate-500">
                    در حال بارگذاری اسناد...
                  </td>
                </tr>
              ) : filtered.length === 0 ? (
                <tr>
                  <td colSpan={8} className="p-10 text-center text-slate-500">
                    سندی در این دسته یافت نشد.
                  </td>
                </tr>
              ) : (
                filtered.map((v) => (
                  <tr
                    key={v.id}
                    className="hover:bg-slate-50 dark:hover:bg-slate-800/40 transition-colors"
                  >
                    <td className="py-3 px-4 font-semibold tabular-nums">
                      #{toPersianDigits(v.voucher_no)}
                    </td>
                    <td className="py-3 px-4 text-slate-600 dark:text-slate-300 tabular-nums whitespace-nowrap">
                      {toPersianDigits(v.jalali_date)}
                    </td>
                    <td className="py-3 px-4 text-slate-900 dark:text-slate-100 max-w-md truncate">
                      {v.description}
                    </td>
                    <td className="py-3 px-4 text-xs text-slate-500 dark:text-slate-400 whitespace-nowrap">
                      {DOC_TYPE_LABELS[v.doc_type] || v.doc_type} · {toPersianDigits(v.line_count)} ردیف
                    </td>
                    <td className="py-3 px-4 text-left font-medium tabular-nums">
                      {formatNumber(v.total_debit)}
                    </td>
                    <td className="py-3 px-4 text-left font-medium tabular-nums">
                      {formatNumber(v.total_credit)}
                    </td>
                    <td className="py-3 px-4 whitespace-nowrap">
                      {v.status === 'posted' ? (
                        <span className="inline-flex items-center gap-1 text-xs text-emerald-700 dark:text-emerald-400">
                          <CheckCircle2 className="w-3.5 h-3.5" />
                          قطعی
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1 text-xs text-amber-600 dark:text-amber-400">
                          <Clock className="w-3.5 h-3.5" />
                          پیش‌نویس
                        </span>
                      )}
                    </td>
                    <td className="py-3 px-4">
                      <div className="flex items-center justify-center gap-2">
                        <button
                          onClick={() => openVoucherModal(v.id)}
                          title={v.doc_type === 'manual' ? 'ویرایش سند' : 'مشاهده سند'}
                          className="p-1.5 rounded-lg text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                        >
                          {v.doc_type === 'manual' ? (
                            <Edit3 className="w-4 h-4" />
                          ) : (
                            <Eye className="w-4 h-4" />
                          )}
                        </button>
                        {v.doc_type === 'manual' && (
                          <button
                            onClick={() => handleDelete(v.id)}
                            title="حذف سند"
                            className="p-1.5 rounded-lg text-red-600 hover:bg-red-50 dark:hover:bg-red-950/40 cursor-pointer"
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Voucher Editor / Viewer Modal */}
      {modalOpen && (
        <div className="fixed inset-0 z-50 bg-slate-950/50 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="w-full max-w-5xl max-h-[90vh] flex flex-col bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
            <div className="flex items-center justify-between px-6 py-4 border-b border-slate-200 dark:border-slate-800">
              <div>
                <h3 className="text-base font-bold text-slate-900 dark:text-slate-100">
                  {editingId
                    ? readOnly
                      ? 'مشاهده جزئیات سند مکانیزه'
                      : 'ویرایش سند حسابداری'
                    : 'ثبت سند حسابداری جدید (دوبل)'}
                </h3>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                  جمع ستون بدهکار و بستانکار برای ثبت قطعی سند باید برابر باشد
                </p>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => window.print()}
                  className="px-3 py-1.5 text-xs font-medium border border-slate-300 dark:border-slate-700 rounded-lg text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 flex items-center gap-1.5 cursor-pointer no-print"
                >
                  <Printer className="w-3.5 h-3.5" />
                  چاپ
                </button>
                <button
                  onClick={() => setModalOpen(false)}
                  className="p-1.5 rounded-lg text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer no-print"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>
            </div>

            <form onSubmit={handleSave} className="flex-1 overflow-y-auto p-6 space-y-5">
              <div className="grid grid-cols-1 md:grid-cols-4 gap-4">
                <div>
                  <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
                    تاریخ شمسی
                  </label>
                  <input
                    type="text"
                    required
                    disabled={readOnly}
                    value={jalaliDate}
                    onChange={(e) => setJalaliDate(e.target.value)}
                    placeholder="1404/09/15"
                    className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 tabular-nums disabled:opacity-60"
                  />
                </div>
                <div className="md:col-span-2">
                  <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
                    شرح کلی سند
                  </label>
                  <input
                    type="text"
                    required
                    disabled={readOnly}
                    value={description}
                    onChange={(e) => setDescription(e.target.value)}
                    placeholder="مثلاً: پرداخت هزینه اجاره آذرماه"
                    className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 disabled:opacity-60"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
                    وضعیت ثبت
                  </label>
                  <select
                    disabled={readOnly}
                    value={status}
                    onChange={(e) => setStatus(e.target.value as 'posted' | 'draft')}
                    className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 disabled:opacity-60"
                  >
                    <option value="posted">قطعی (تأثیر در تراز)</option>
                    <option value="draft">پیش‌نویس</option>
                  </select>
                </div>
              </div>

              <div className="border border-slate-200 dark:border-slate-800 rounded-lg overflow-hidden">
                <table className="w-full text-right border-collapse">
                  <thead>
                    <tr className="bg-slate-50 dark:bg-slate-950 border-b border-slate-200 dark:border-slate-800 text-xs text-slate-500">
                      <th className="py-2.5 px-3">حساب معین</th>
                      <th className="py-2.5 px-3">طرف حساب (اختیاری)</th>
                      <th className="py-2.5 px-3">شرح آرتیکل</th>
                      <th className="py-2.5 px-3 w-36">بدهکار</th>
                      <th className="py-2.5 px-3 w-36">بستانکار</th>
                      {!readOnly && <th className="py-2.5 px-2 w-10" />}
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800 text-sm">
                    {lines.map((line, idx) => (
                      <tr key={idx}>
                        <td className="p-2">
                          <select
                            disabled={readOnly}
                            value={line.account_id}
                            onChange={(e) => updateLine(idx, { account_id: Number(e.target.value) })}
                            className="w-full px-2.5 py-1.5 text-xs rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 disabled:opacity-70"
                          >
                            {accounts.map((a) => (
                              <option key={a.id} value={a.id}>
                                {a.code} — {a.name}
                              </option>
                            ))}
                          </select>
                        </td>
                        <td className="p-2">
                          <select
                            disabled={readOnly}
                            value={line.party_id || ''}
                            onChange={(e) =>
                              updateLine(idx, { party_id: e.target.value ? Number(e.target.value) : null })
                            }
                            className="w-full px-2.5 py-1.5 text-xs rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 disabled:opacity-70"
                          >
                            <option value="">بدون طرف حساب</option>
                            {parties.map((p) => (
                              <option key={p.id} value={p.id}>
                                {p.name}
                              </option>
                            ))}
                          </select>
                        </td>
                        <td className="p-2">
                          <input
                            type="text"
                            disabled={readOnly}
                            value={line.line_desc}
                            onChange={(e) => updateLine(idx, { line_desc: e.target.value })}
                            placeholder="توضیح ردیف..."
                            className="w-full px-2.5 py-1.5 text-xs rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 disabled:opacity-70"
                          />
                        </td>
                        <td className="p-2">
                          <input
                            type="number"
                            min={0}
                            disabled={readOnly}
                            value={line.debit || ''}
                            onChange={(e) => updateLine(idx, { debit: Number(e.target.value) || 0 })}
                            placeholder="0"
                            className="w-full px-2.5 py-1.5 text-xs text-left rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 tabular-nums disabled:opacity-70"
                          />
                        </td>
                        <td className="p-2">
                          <input
                            type="number"
                            min={0}
                            disabled={readOnly}
                            value={line.credit || ''}
                            onChange={(e) => updateLine(idx, { credit: Number(e.target.value) || 0 })}
                            placeholder="0"
                            className="w-full px-2.5 py-1.5 text-xs text-left rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 tabular-nums disabled:opacity-70"
                          />
                        </td>
                        {!readOnly && (
                          <td className="p-2 text-center">
                            {lines.length > 2 && (
                              <button
                                type="button"
                                onClick={() => setLines((prev) => prev.filter((_, i) => i !== idx))}
                                className="p-1 text-red-500 hover:bg-red-50 dark:hover:bg-red-950/40 rounded cursor-pointer"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            )}
                          </td>
                        )}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-4 pt-2">
                {!readOnly ? (
                  <button
                    type="button"
                    onClick={() =>
                      setLines((prev) => [
                        ...prev,
                        {
                          account_id: accounts[0]?.id || 0,
                          party_id: null,
                          debit: diff < 0 ? Math.abs(diff) : 0,
                          credit: diff > 0 ? diff : 0,
                          line_desc: '',
                        },
                      ])
                    }
                    className="px-3 py-1.5 text-xs font-medium border border-slate-300 dark:border-slate-700 rounded-lg hover:bg-slate-50 dark:hover:bg-slate-800 flex items-center gap-1.5 cursor-pointer"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    افزودن ردیف (تراز خودکار)
                  </button>
                ) : (
                  <div />
                )}

                <div className="flex items-center gap-6 text-xs">
                  <div>
                    جمع بدهکار:{' '}
                    <span className="font-bold text-slate-900 dark:text-slate-100 tabular-nums">
                      {formatNumber(totalDebit)}
                    </span>
                  </div>
                  <div>
                    جمع بستانکار:{' '}
                    <span className="font-bold text-slate-900 dark:text-slate-100 tabular-nums">
                      {formatNumber(totalCredit)}
                    </span>
                  </div>
                  <div
                    className={`flex items-center gap-1 font-bold tabular-nums ${
                      diff === 0 ? 'text-emerald-700 dark:text-emerald-400' : 'text-red-600 dark:text-red-400'
                    }`}
                  >
                    <Scale className="w-4 h-4" />
                    {diff === 0 ? 'تراز است' : `اختلاف: ${formatNumber(Math.abs(diff))}`}
                  </div>
                </div>
              </div>

              {error && (
                <div className="text-xs text-red-700 dark:text-red-400 bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-900 rounded-lg px-3 py-2">
                  {error}
                </div>
              )}

              {!readOnly && (
                <div className="flex justify-end gap-3 pt-2 border-t border-slate-200 dark:border-slate-800">
                  <button
                    type="button"
                    onClick={() => setModalOpen(false)}
                    className="px-4 py-2 text-xs font-medium border border-slate-300 dark:border-slate-700 rounded-lg hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
                  >
                    انصراف
                  </button>
                  <button
                    type="submit"
                    disabled={saving}
                    className="px-5 py-2 text-xs font-medium bg-teal-700 hover:bg-teal-800 text-white rounded-lg cursor-pointer disabled:opacity-60"
                  >
                    {saving ? 'در حال ثبت...' : editingId ? 'ذخیره تغییرات' : 'ثبت سند حسابداری'}
                  </button>
                </div>
              )}
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
