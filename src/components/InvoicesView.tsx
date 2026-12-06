import React, { useEffect, useState } from 'react';
import {
  Plus,
  Trash2,
  Eye,
  Printer,
  X,
  CheckCircle2,
  Clock,
  AlertCircle,
  Banknote,
} from 'lucide-react';
import { apiRequest } from '../lib/api';
import { formatNumber, getTodayJalali, toPersianDigits } from '../lib/jalali';
import type {
  Account,
  Invoice,
  InvoiceDetail,
  Party,
  PaymentRecord,
  Product,
} from '../types/accounting';

interface InvoicesViewProps {
  parties: Party[];
  products: Product[];
  accounts: Account[];
  currencyUnit: string;
  defaultTaxRate: number;
  onRefresh: () => void;
}

export function InvoicesView({
  parties,
  products,
  accounts,
  currencyUnit,
  defaultTaxRate,
  onRefresh,
}: InvoicesViewProps) {
  const [subTab, setSubTab] = useState<'invoices' | 'payments'>('invoices');
  const [invoices, setInvoices] = useState<Invoice[]>([]);
  const [payments, setPayments] = useState<PaymentRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [kindFilter, setKindFilter] = useState<'all' | 'sale' | 'purchase'>('all');

  // Create invoice modal
  const [createOpen, setCreateOpen] = useState(false);
  const [kind, setKind] = useState<'sale' | 'purchase'>('sale');
  const [partyId, setPartyId] = useState<number>(parties[0]?.id || 0);
  const [jalaliDate, setJalaliDate] = useState(getTodayJalali());
  const [dueDate, setDueDate] = useState(getTodayJalali());
  const [discount, setDiscount] = useState(0);
  const [taxRate, setTaxRate] = useState(defaultTaxRate);
  const [paidNow, setPaidNow] = useState(0);
  const [paymentAccountId, setPaymentAccountId] = useState(accounts[0]?.id || 0);
  const [notes, setNotes] = useState('');
  const [items, setItems] = useState<
    Array<{ productId: number | null; itemName: string; qty: number; unitPrice: number; discount: number }>
  >([{ productId: null, itemName: '', qty: 1, unitPrice: 0, discount: 0 }]);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  // Invoice detail modal
  const [detailInvoice, setDetailInvoice] = useState<InvoiceDetail | null>(null);

  // Payment modal
  const [payModalOpen, setPayModalOpen] = useState(false);
  const [payKind, setPayKind] = useState<'receipt' | 'payment'>('receipt');
  const [payPartyId, setPayPartyId] = useState<number>(parties[0]?.id || 0);
  const [payInvoiceId, setPayInvoiceId] = useState<number | null>(null);
  const [payAccountId, setPayAccountId] = useState<number>(accounts[0]?.id || 0);
  const [payAmount, setPayAmount] = useState<number>(0);
  const [payMethod, setPayMethod] = useState<'bank' | 'cash' | 'pos' | 'check'>('bank');
  const [payRef, setPayRef] = useState('');
  const [payNotes, setPayNotes] = useState('');
  const [payDate, setPayDate] = useState(getTodayJalali());

  const cashAccounts = accounts.filter((a) => a.code.startsWith('11'));

  const loadAll = async () => {
    setLoading(true);
    try {
      const [invData, payData] = await Promise.all([
        apiRequest<Invoice[]>('/api/invoices'),
        apiRequest<PaymentRecord[]>('/api/payments'),
      ]);
      setInvoices(invData);
      setPayments(payData);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadAll();
  }, []);

  const openCreateInvoice = (k: 'sale' | 'purchase') => {
    setKind(k);
    setPartyId(parties[0]?.id || 0);
    setJalaliDate(getTodayJalali());
    setDueDate(getTodayJalali());
    setDiscount(0);
    setTaxRate(defaultTaxRate);
    setPaidNow(0);
    setPaymentAccountId(cashAccounts[0]?.id || accounts[0]?.id || 0);
    setNotes('');
    const firstProd = products[0];
    setItems([
      firstProd
        ? {
            productId: firstProd.id,
            itemName: firstProd.name,
            qty: 1,
            unitPrice: k === 'sale' ? firstProd.sell_price : firstProd.buy_price,
            discount: 0,
          }
        : { productId: null, itemName: '', qty: 1, unitPrice: 0, discount: 0 },
    ]);
    setError('');
    setCreateOpen(true);
  };

  const subtotal = items.reduce(
    (s, it) => s + Math.max(0, Math.round(it.qty * it.unitPrice - it.discount)),
    0
  );
  const taxable = Math.max(0, subtotal - discount);
  const taxAmount = Math.round((taxable * taxRate) / 100);
  const grandTotal = taxable + taxAmount;

  const handleSaveInvoice = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setSaving(true);
    try {
      await apiRequest('/api/invoices', {
        method: 'POST',
        body: JSON.stringify({
          kind,
          partyId,
          jalaliDate,
          dueDate,
          discount,
          taxRate,
          paidNow,
          paymentAccountId,
          notes,
          items,
        }),
      });
      setCreateOpen(false);
      await loadAll();
      onRefresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'خطا در صدور فاکتور');
    } finally {
      setSaving(false);
    }
  };

  const handleDeleteInvoice = async (id: number) => {
    await apiRequest(`/api/invoices/${id}`, { method: 'DELETE' });
    await loadAll();
    onRefresh();
  };

  const openQuickPayForInvoice = (inv: Invoice) => {
    setPayKind(inv.kind === 'sale' ? 'receipt' : 'payment');
    setPayPartyId(inv.party_id);
    setPayInvoiceId(inv.id);
    setPayAccountId(cashAccounts[0]?.id || accounts[0]?.id || 0);
    setPayAmount(Math.max(0, inv.total - inv.paid_amount));
    setPayMethod('bank');
    setPayRef('');
    setPayNotes(`تسویه فاکتور ${inv.invoice_no}`);
    setPayDate(getTodayJalali());
    setPayModalOpen(true);
  };

  const handleSavePayment = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      await apiRequest('/api/payments', {
        method: 'POST',
        body: JSON.stringify({
          kind: payKind,
          jalaliDate: payDate,
          partyId: payPartyId,
          accountId: payAccountId,
          invoiceId: payInvoiceId,
          amount: payAmount,
          method: payMethod,
          referenceNo: payRef,
          notes: payNotes,
        }),
      });
      setPayModalOpen(false);
      await loadAll();
      onRefresh();
    } finally {
      setSaving(false);
    }
  };

  const handleDeletePayment = async (id: number) => {
    await apiRequest(`/api/payments/${id}`, { method: 'DELETE' });
    await loadAll();
    onRefresh();
  };

  const filteredInvoices = invoices.filter((i) => kindFilter === 'all' || i.kind === kindFilter);

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          <div className="flex items-center gap-1 p-1 bg-slate-200/70 dark:bg-slate-800/80 rounded-lg">
            <button
              onClick={() => setSubTab('invoices')}
              className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors cursor-pointer whitespace-nowrap ${
                subTab === 'invoices'
                  ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-xs'
                  : 'text-slate-600 dark:text-slate-400'
              }`}
            >
              فاکتورهای فروش و خرید
            </button>
            <button
              onClick={() => setSubTab('payments')}
              className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors cursor-pointer whitespace-nowrap ${
                subTab === 'payments'
                  ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-xs'
                  : 'text-slate-600 dark:text-slate-400'
              }`}
            >
              دریافت و پرداخت ({toPersianDigits(payments.length)})
            </button>
          </div>

          {subTab === 'invoices' && (
            <div className="flex items-center gap-1 p-1 bg-slate-100 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg">
              {[
                { id: 'all', label: 'همه' },
                { id: 'sale', label: 'فروش' },
                { id: 'purchase', label: 'خرید' },
              ].map((f) => (
                <button
                  key={f.id}
                  onClick={() => setKindFilter(f.id as 'all' | 'sale' | 'purchase')}
                  className={`px-2.5 py-1 text-xs rounded-md cursor-pointer ${
                    kindFilter === f.id
                      ? 'bg-teal-700 text-white'
                      : 'text-slate-600 dark:text-slate-400'
                  }`}
                >
                  {f.label}
                </button>
              ))}
            </div>
          )}
        </div>

        <div className="flex items-center gap-2">
          <button
            onClick={() => openCreateInvoice('sale')}
            className="px-3.5 py-2 bg-teal-700 hover:bg-teal-800 text-white text-xs font-medium rounded-lg flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
          >
            <Plus className="w-4 h-4" />
            صدور فاکتور فروش
          </button>
          <button
            onClick={() => openCreateInvoice('purchase')}
            className="px-3.5 py-2 border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800 text-slate-800 dark:text-slate-100 text-xs font-medium rounded-lg flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
          >
            <Plus className="w-4 h-4" />
            ثبت فاکتور خرید
          </button>
          <button
            onClick={() => {
              setPayKind('receipt');
              setPayPartyId(parties[0]?.id || 0);
              setPayInvoiceId(null);
              setPayAccountId(cashAccounts[0]?.id || accounts[0]?.id || 0);
              setPayAmount(0);
              setPayDate(getTodayJalali());
              setPayModalOpen(true);
            }}
            className="px-3.5 py-2 border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800 text-slate-800 dark:text-slate-100 text-xs font-medium rounded-lg flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
          >
            <Banknote className="w-4 h-4" />
            ثبت دریافت/پرداخت
          </button>
        </div>
      </div>

      {subTab === 'invoices' ? (
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-right border-collapse">
              <thead>
                <tr className="border-b border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/50 text-xs text-slate-500 dark:text-slate-400">
                  <th className="py-3 px-4 font-medium">شماره فاکتور</th>
                  <th className="py-3 px-4 font-medium">نوع</th>
                  <th className="py-3 px-4 font-medium">تاریخ</th>
                  <th className="py-3 px-4 font-medium">طرف حساب</th>
                  <th className="py-3 px-4 font-medium text-left">مبلغ کل ({currencyUnit})</th>
                  <th className="py-3 px-4 font-medium text-left">پرداخت‌شده</th>
                  <th className="py-3 px-4 font-medium">وضعیت</th>
                  <th className="py-3 px-4 font-medium text-center">عملیات</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800 text-sm">
                {loading ? (
                  <tr>
                    <td colSpan={8} className="p-8 text-center text-slate-500">
                      در حال بارگذاری...
                    </td>
                  </tr>
                ) : filteredInvoices.length === 0 ? (
                  <tr>
                    <td colSpan={8} className="p-8 text-center text-slate-500">
                      فاکتوری ثبت نشده است.
                    </td>
                  </tr>
                ) : (
                  filteredInvoices.map((inv) => (
                    <tr
                      key={inv.id}
                      className="hover:bg-slate-50 dark:hover:bg-slate-800/40 transition-colors"
                    >
                      <td className="py-3 px-4 font-semibold tabular-nums">
                        {toPersianDigits(inv.invoice_no)}
                      </td>
                      <td className="py-3 px-4 text-xs text-slate-600 dark:text-slate-300">
                        {inv.kind === 'sale' ? 'فروش' : 'خرید'}
                      </td>
                      <td className="py-3 px-4 tabular-nums text-slate-600 dark:text-slate-300">
                        {toPersianDigits(inv.jalali_date)}
                      </td>
                      <td className="py-3 px-4 font-medium">{inv.party_name}</td>
                      <td className="py-3 px-4 text-left font-semibold tabular-nums">
                        {formatNumber(inv.total)}
                      </td>
                      <td className="py-3 px-4 text-left tabular-nums text-slate-600 dark:text-slate-300">
                        {formatNumber(inv.paid_amount)}
                      </td>
                      <td className="py-3 px-4 whitespace-nowrap text-xs">
                        {inv.status === 'paid' ? (
                          <span className="inline-flex items-center gap-1 text-emerald-700 dark:text-emerald-400">
                            <CheckCircle2 className="w-3.5 h-3.5" />
                            تسویه کامل
                          </span>
                        ) : inv.status === 'partial' ? (
                          <span className="inline-flex items-center gap-1 text-amber-600 dark:text-amber-400">
                            <Clock className="w-3.5 h-3.5" />
                            پرداخت جزئی
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1 text-red-600 dark:text-red-400">
                            <AlertCircle className="w-3.5 h-3.5" />
                            تسویه‌نشده
                          </span>
                        )}
                      </td>
                      <td className="py-3 px-4">
                        <div className="flex items-center justify-center gap-1.5">
                          <button
                            onClick={async () => {
                              const d = await apiRequest<InvoiceDetail>(`/api/invoices/${inv.id}`);
                              setDetailInvoice(d);
                            }}
                            title="مشاهده و چاپ"
                            className="p-1.5 rounded-lg text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                          >
                            <Eye className="w-4 h-4" />
                          </button>
                          {inv.status !== 'paid' && (
                            <button
                              onClick={() => openQuickPayForInvoice(inv)}
                              title="ثبت تسویه"
                              className="p-1.5 rounded-lg text-teal-700 dark:text-teal-400 hover:bg-teal-50 dark:hover:bg-teal-950/40 cursor-pointer"
                            >
                              <Banknote className="w-4 h-4" />
                            </button>
                          )}
                          <button
                            onClick={() => handleDeleteInvoice(inv.id)}
                            title="حذف فاکتور"
                            className="p-1.5 rounded-lg text-red-600 hover:bg-red-50 dark:hover:bg-red-950/40 cursor-pointer"
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      ) : (
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-right border-collapse">
              <thead>
                <tr className="border-b border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/50 text-xs text-slate-500">
                  <th className="py-3 px-4 font-medium">شماره</th>
                  <th className="py-3 px-4 font-medium">نوع</th>
                  <th className="py-3 px-4 font-medium">تاریخ</th>
                  <th className="py-3 px-4 font-medium">طرف حساب</th>
                  <th className="py-3 px-4 font-medium">حساب بانکی/صندوق</th>
                  <th className="py-3 px-4 font-medium text-left">مبلغ ({currencyUnit})</th>
                  <th className="py-3 px-4 font-medium">بابت فاکتور</th>
                  <th className="py-3 px-4 font-medium text-center">حذف</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800 text-sm">
                {payments.map((p) => (
                  <tr key={p.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/40">
                    <td className="py-3 px-4 font-semibold tabular-nums">
                      {toPersianDigits(p.payment_no)}
                    </td>
                    <td className="py-3 px-4 text-xs">
                      {p.kind === 'receipt' ? (
                        <span className="text-emerald-700 dark:text-emerald-400">دریافت</span>
                      ) : (
                        <span className="text-amber-700 dark:text-amber-400">پرداخت</span>
                      )}
                    </td>
                    <td className="py-3 px-4 tabular-nums">{toPersianDigits(p.jalali_date)}</td>
                    <td className="py-3 px-4">{p.party_name}</td>
                    <td className="py-3 px-4 text-xs text-slate-600 dark:text-slate-300">
                      {p.account_name}
                    </td>
                    <td className="py-3 px-4 text-left font-semibold tabular-nums">
                      {formatNumber(p.amount)}
                    </td>
                    <td className="py-3 px-4 text-xs tabular-nums text-slate-500">
                      {p.invoice_no ? toPersianDigits(p.invoice_no) : '-'}
                    </td>
                    <td className="py-3 px-4 text-center">
                      <button
                        onClick={() => handleDeletePayment(p.id)}
                        className="p-1.5 rounded-lg text-red-600 hover:bg-red-50 dark:hover:bg-red-950/40 cursor-pointer"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Create Invoice Modal */}
      {createOpen && (
        <div className="fixed inset-0 z-50 bg-slate-950/50 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="w-full max-w-4xl max-h-[90vh] flex flex-col bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
            <div className="flex items-center justify-between px-6 py-4 border-b border-slate-200 dark:border-slate-800">
              <h3 className="text-base font-bold">
                {kind === 'sale' ? 'صدور فاکتور فروش جدید' : 'ثبت فاکتور خرید جدید'}
              </h3>
              <button
                onClick={() => setCreateOpen(false)}
                className="p-1.5 rounded-lg text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <form onSubmit={handleSaveInvoice} className="flex-1 overflow-y-auto p-6 space-y-5">
              <div className="grid grid-cols-1 md:grid-cols-4 gap-4">
                <div className="md:col-span-2">
                  <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
                    طرف حساب ({kind === 'sale' ? 'مشتری' : 'فروشنده'})
                  </label>
                  <select
                    value={partyId}
                    onChange={(e) => setPartyId(Number(e.target.value))}
                    className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                  >
                    {parties.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.name} ({p.code})
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
                    تاریخ صدور
                  </label>
                  <input
                    type="text"
                    required
                    value={jalaliDate}
                    onChange={(e) => setJalaliDate(e.target.value)}
                    className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 tabular-nums"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
                    تاریخ سررسید
                  </label>
                  <input
                    type="text"
                    value={dueDate}
                    onChange={(e) => setDueDate(e.target.value)}
                    className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 tabular-nums"
                  />
                </div>
              </div>

              <div className="border border-slate-200 dark:border-slate-800 rounded-lg overflow-hidden">
                <table className="w-full text-right border-collapse">
                  <thead>
                    <tr className="bg-slate-50 dark:bg-slate-950 border-b border-slate-200 dark:border-slate-800 text-xs text-slate-500">
                      <th className="py-2.5 px-3">انتخاب کالا/خدمت</th>
                      <th className="py-2.5 px-3 w-24">تعداد</th>
                      <th className="py-2.5 px-3 w-36">قیمت واحد</th>
                      <th className="py-2.5 px-3 w-28">تخفیف ردیف</th>
                      <th className="py-2.5 px-3 w-36 text-left">جمع ردیف</th>
                      <th className="py-2.5 px-2 w-10" />
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800 text-sm">
                    {items.map((it, idx) => {
                      const lineTotal = Math.max(0, Math.round(it.qty * it.unitPrice - it.discount));
                      return (
                        <tr key={idx}>
                          <td className="p-2">
                            <select
                              value={it.productId || ''}
                              onChange={(e) => {
                                const pid = e.target.value ? Number(e.target.value) : null;
                                const prod = products.find((pr) => pr.id === pid);
                                setItems((prev) =>
                                  prev.map((row, i) =>
                                    i === idx
                                      ? {
                                          ...row,
                                          productId: pid,
                                          itemName: prod ? prod.name : row.itemName,
                                          unitPrice: prod
                                            ? kind === 'sale'
                                              ? prod.sell_price
                                              : prod.buy_price
                                            : row.unitPrice,
                                        }
                                      : row
                                  )
                                );
                              }}
                              className="w-full px-2.5 py-1.5 text-xs rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                            >
                              <option value="">انتخاب کالا یا خدمت...</option>
                              {products.map((pr) => (
                                <option key={pr.id} value={pr.id}>
                                  {pr.name} (موجودی: {toPersianDigits(pr.stock)})
                                </option>
                              ))}
                            </select>
                          </td>
                          <td className="p-2">
                            <input
                              type="number"
                              min={0.1}
                              step="any"
                              value={it.qty}
                              onChange={(e) =>
                                setItems((prev) =>
                                  prev.map((row, i) =>
                                    i === idx ? { ...row, qty: Number(e.target.value) || 1 } : row
                                  )
                                )
                              }
                              className="w-full px-2.5 py-1.5 text-xs rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 tabular-nums"
                            />
                          </td>
                          <td className="p-2">
                            <input
                              type="number"
                              min={0}
                              value={it.unitPrice}
                              onChange={(e) =>
                                setItems((prev) =>
                                  prev.map((row, i) =>
                                    i === idx ? { ...row, unitPrice: Number(e.target.value) || 0 } : row
                                  )
                                )
                              }
                              className="w-full px-2.5 py-1.5 text-xs rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 tabular-nums"
                            />
                          </td>
                          <td className="p-2">
                            <input
                              type="number"
                              min={0}
                              value={it.discount}
                              onChange={(e) =>
                                setItems((prev) =>
                                  prev.map((row, i) =>
                                    i === idx ? { ...row, discount: Number(e.target.value) || 0 } : row
                                  )
                                )
                              }
                              className="w-full px-2.5 py-1.5 text-xs rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 tabular-nums"
                            />
                          </td>
                          <td className="p-2 text-left font-medium tabular-nums">
                            {formatNumber(lineTotal)}
                          </td>
                          <td className="p-2 text-center">
                            {items.length > 1 && (
                              <button
                                type="button"
                                onClick={() => setItems((prev) => prev.filter((_, i) => i !== idx))}
                                className="p-1 text-red-500 hover:bg-red-50 rounded cursor-pointer"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            )}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>

              <button
                type="button"
                onClick={() =>
                  setItems((prev) => [
                    ...prev,
                    { productId: null, itemName: 'کالای جدید', qty: 1, unitPrice: 0, discount: 0 },
                  ])
                }
                className="px-3 py-1.5 text-xs font-medium border border-slate-300 dark:border-slate-700 rounded-lg hover:bg-slate-50 dark:hover:bg-slate-800 flex items-center gap-1.5 cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" />
                افزودن ردیف کالا
              </button>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-6 pt-2">
                <div className="space-y-3">
                  <div className="grid grid-cols-2 gap-3">
                    <div>
                      <label className="block text-xs text-slate-500 mb-1">تخفیف کلی ({currencyUnit})</label>
                      <input
                        type="number"
                        min={0}
                        value={discount}
                        onChange={(e) => setDiscount(Number(e.target.value) || 0)}
                        className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 tabular-nums"
                      />
                    </div>
                    <div>
                      <label className="block text-xs text-slate-500 mb-1">مالیات ارزش افزوده (٪)</label>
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
                  <div className="grid grid-cols-2 gap-3">
                    <div>
                      <label className="block text-xs text-slate-500 mb-1">پرداخت همزمان ({currencyUnit})</label>
                      <input
                        type="number"
                        min={0}
                        value={paidNow}
                        onChange={(e) => setPaidNow(Number(e.target.value) || 0)}
                        className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 tabular-nums"
                      />
                    </div>
                    <div>
                      <label className="block text-xs text-slate-500 mb-1">حساب بانک/صندوق</label>
                      <select
                        value={paymentAccountId}
                        onChange={(e) => setPaymentAccountId(Number(e.target.value))}
                        className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                      >
                        {cashAccounts.map((a) => (
                          <option key={a.id} value={a.id}>
                            {a.name}
                          </option>
                        ))}
                      </select>
                    </div>
                  </div>
                  <div>
                    <label className="block text-xs text-slate-500 mb-1">توضیحات فاکتور</label>
                    <input
                      type="text"
                      value={notes}
                      onChange={(e) => setNotes(e.target.value)}
                      className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                    />
                  </div>
                </div>

                <div className="bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-lg p-4 space-y-2.5 text-sm">
                  <div className="flex justify-between text-slate-600 dark:text-slate-300">
                    <span>جمع ردیف‌ها:</span>
                    <span className="tabular-nums">{formatNumber(subtotal)}</span>
                  </div>
                  <div className="flex justify-between text-slate-600 dark:text-slate-300">
                    <span>تخفیف کلی:</span>
                    <span className="tabular-nums">{formatNumber(discount)}</span>
                  </div>
                  <div className="flex justify-between text-slate-600 dark:text-slate-300">
                    <span>مالیات ({toPersianDigits(taxRate)}٪):</span>
                    <span className="tabular-nums">{formatNumber(taxAmount)}</span>
                  </div>
                  <div className="pt-2 border-t border-slate-200 dark:border-slate-800 flex justify-between font-bold text-base text-slate-900 dark:text-slate-100">
                    <span>مبلغ قابل پرداخت:</span>
                    <span className="tabular-nums text-teal-700 dark:text-teal-400">
                      {formatNumber(grandTotal)} {currencyUnit}
                    </span>
                  </div>
                </div>
              </div>

              {error && (
                <div className="text-xs text-red-700 bg-red-50 border border-red-200 rounded-lg px-3 py-2">
                  {error}
                </div>
              )}

              <div className="flex justify-end gap-3 pt-2 border-t border-slate-200 dark:border-slate-800">
                <button
                  type="button"
                  onClick={() => setCreateOpen(false)}
                  className="px-4 py-2 text-xs font-medium border border-slate-300 dark:border-slate-700 rounded-lg cursor-pointer"
                >
                  انصراف
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="px-5 py-2 text-xs font-medium bg-teal-700 hover:bg-teal-800 text-white rounded-lg cursor-pointer"
                >
                  {saving ? 'در حال ثبت...' : 'صدور فاکتور و ثبت سند خودکار'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Printable Invoice Detail Modal */}
      {detailInvoice && (
        <div className="fixed inset-0 z-50 bg-slate-950/50 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="w-full max-w-3xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
            <div className="flex items-center justify-between px-6 py-4 border-b border-slate-200 dark:border-slate-800 no-print">
              <h3 className="text-base font-bold">
                پیش‌نمایش فاکتور {toPersianDigits(detailInvoice.invoice_no)}
              </h3>
              <div className="flex items-center gap-2">
                <button
                  onClick={() => window.print()}
                  className="px-3 py-1.5 text-xs font-medium bg-teal-700 text-white rounded-lg flex items-center gap-1.5 cursor-pointer"
                >
                  <Printer className="w-3.5 h-3.5" />
                  چاپ فاکتور
                </button>
                <button
                  onClick={() => setDetailInvoice(null)}
                  className="p-1.5 rounded-lg text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>
            </div>
            <div className="p-6 space-y-5 text-sm">
              <div className="flex justify-between items-start border-b border-slate-200 dark:border-slate-800 pb-4">
                <div>
                  <div className="text-lg font-bold">
                    {detailInvoice.kind === 'sale' ? 'صورتحساب فروش کالا و خدمات' : 'سند ثبت خرید'}
                  </div>
                  <div className="text-xs text-slate-500 mt-1">
                    طرف حساب: {detailInvoice.party_name} · تلفن: {toPersianDigits(detailInvoice.party_phone || '-')}
                  </div>
                </div>
                <div className="text-left text-xs space-y-1">
                  <div>شماره: <span className="font-bold tabular-nums">{toPersianDigits(detailInvoice.invoice_no)}</span></div>
                  <div>تاریخ: <span className="tabular-nums">{toPersianDigits(detailInvoice.jalali_date)}</span></div>
                </div>
              </div>

              <table className="w-full text-right border-collapse">
                <thead>
                  <tr className="border-b border-slate-200 dark:border-slate-800 text-xs text-slate-500">
                    <th className="py-2">ردیف</th>
                    <th className="py-2">شرح کالا / خدمات</th>
                    <th className="py-2">تعداد</th>
                    <th className="py-2 text-left">فی</th>
                    <th className="py-2 text-left">مبلغ کل</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {detailInvoice.items.map((it, idx) => (
                    <tr key={idx}>
                      <td className="py-2.5 tabular-nums">{toPersianDigits(idx + 1)}</td>
                      <td className="py-2.5">{it.item_name}</td>
                      <td className="py-2.5 tabular-nums">{toPersianDigits(it.qty)}</td>
                      <td className="py-2.5 text-left tabular-nums">{formatNumber(it.unit_price)}</td>
                      <td className="py-2.5 text-left font-medium tabular-nums">{formatNumber(it.line_total)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>

              <div className="flex justify-end">
                <div className="w-72 space-y-1.5 text-xs bg-slate-50 dark:bg-slate-950 p-4 rounded-lg border border-slate-200 dark:border-slate-800">
                  <div className="flex justify-between">
                    <span>جمع کل:</span>
                    <span className="tabular-nums">{formatNumber(detailInvoice.subtotal)}</span>
                  </div>
                  <div className="flex justify-between">
                    <span>مالیات ارزش افزوده:</span>
                    <span className="tabular-nums">{formatNumber(detailInvoice.tax_amount)}</span>
                  </div>
                  <div className="flex justify-between font-bold text-sm pt-1.5 border-t border-slate-200 dark:border-slate-800">
                    <span>مبلغ نهایی:</span>
                    <span className="tabular-nums">{formatNumber(detailInvoice.total)} {currencyUnit}</span>
                  </div>
                  <div className="flex justify-between text-emerald-700 dark:text-emerald-400">
                    <span>پرداخت‌شده:</span>
                    <span className="tabular-nums">{formatNumber(detailInvoice.paid_amount)}</span>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Payment / Receipt Modal */}
      {payModalOpen && (
        <div className="fixed inset-0 z-50 bg-slate-950/50 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="w-full max-w-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
            <div className="flex items-center justify-between px-6 py-4 border-b border-slate-200 dark:border-slate-800">
              <h3 className="text-base font-bold">ثبت دریافت یا پرداخت وجه</h3>
              <button
                onClick={() => setPayModalOpen(false)}
                className="p-1.5 rounded-lg text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <form onSubmit={handleSavePayment} className="p-6 space-y-4">
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs text-slate-500 mb-1">نوع تراکنش</label>
                  <select
                    value={payKind}
                    onChange={(e) => setPayKind(e.target.value as 'receipt' | 'payment')}
                    className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                  >
                    <option value="receipt">دریافت از مشتری</option>
                    <option value="payment">پرداخت به تامین‌کننده</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs text-slate-500 mb-1">تاریخ شمسی</label>
                  <input
                    type="text"
                    required
                    value={payDate}
                    onChange={(e) => setPayDate(e.target.value)}
                    className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 tabular-nums"
                  />
                </div>
              </div>
              <div>
                <label className="block text-xs text-slate-500 mb-1">طرف حساب</label>
                <select
                  value={payPartyId}
                  onChange={(e) => setPayPartyId(Number(e.target.value))}
                  className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                >
                  {parties.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name}
                    </option>
                  ))}
                </select>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs text-slate-500 mb-1">حساب بانک یا صندوق</label>
                  <select
                    value={payAccountId}
                    onChange={(e) => setPayAccountId(Number(e.target.value))}
                    className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                  >
                    {cashAccounts.map((a) => (
                      <option key={a.id} value={a.id}>
                        {a.name}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs text-slate-500 mb-1">مبلغ ({currencyUnit})</label>
                  <input
                    type="number"
                    min={1}
                    required
                    value={payAmount || ''}
                    onChange={(e) => setPayAmount(Number(e.target.value) || 0)}
                    className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 tabular-nums"
                  />
                </div>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs text-slate-500 mb-1">روش پرداخت</label>
                  <select
                    value={payMethod}
                    onChange={(e) => setPayMethod(e.target.value as 'bank' | 'cash' | 'pos' | 'check')}
                    className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                  >
                    <option value="bank">حواله بانکی / شبا</option>
                    <option value="pos">کارتخوان</option>
                    <option value="cash">نقدی صندوق</option>
                    <option value="check">چک صیادی</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs text-slate-500 mb-1">شماره پیگیری / چک</label>
                  <input
                    type="text"
                    value={payRef}
                    onChange={(e) => setPayRef(e.target.value)}
                    className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 tabular-nums"
                  />
                </div>
              </div>
              <div>
                <label className="block text-xs text-slate-500 mb-1">توضیحات</label>
                <input
                  type="text"
                  value={payNotes}
                  onChange={(e) => setPayNotes(e.target.value)}
                  className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                />
              </div>
              <div className="flex justify-end gap-3 pt-2">
                <button
                  type="button"
                  onClick={() => setPayModalOpen(false)}
                  className="px-4 py-2 text-xs border border-slate-300 dark:border-slate-700 rounded-lg cursor-pointer"
                >
                  انصراف
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="px-5 py-2 text-xs bg-teal-700 hover:bg-teal-800 text-white rounded-lg cursor-pointer"
                >
                  {saving ? 'در حال ثبت...' : 'ثبت تراکنش و سند حسابداری'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
