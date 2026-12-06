import React, { useState } from 'react';
import { Plus, Trash2, BookOpen, X, Edit3 } from 'lucide-react';
import { apiRequest } from '../lib/api';
import { formatNumber, toPersianDigits } from '../lib/jalali';
import type { Account, AccountType, Party, PartyKind, Product } from '../types/accounting';

interface AccountsPartiesViewProps {
  accounts: Account[];
  parties: Party[];
  products: Product[];
  currencyUnit: string;
  onRefresh: () => void;
}

const ACCOUNT_TYPE_LABELS: Record<AccountType, string> = {
  asset: 'دارایی',
  liability: 'بدهی',
  equity: 'سرمایه',
  revenue: 'درآمد',
  expense: 'هزینه',
};

const PARTY_KIND_LABELS: Record<PartyKind, string> = {
  customer: 'مشتری',
  vendor: 'تامین‌کننده',
  both: 'مشتری و تامین‌کننده',
};

export function AccountsPartiesView({
  accounts,
  parties,
  products,
  currencyUnit,
  onRefresh,
}: AccountsPartiesViewProps) {
  const [tab, setTab] = useState<'accounts' | 'parties' | 'products'>('accounts');
  const [error, setError] = useState('');

  // Account Modal
  const [accModal, setAccModal] = useState(false);
  const [accCode, setAccCode] = useState('');
  const [accName, setAccName] = useState('');
  const [accType, setAccType] = useState<AccountType>('expense');
  const [accDesc, setAccDesc] = useState('');

  // Ledger Drilldown
  const [ledgerData, setLedgerData] = useState<{
    account: Account;
    entries: Array<{
      id: number;
      voucher_no: number;
      jalali_date: string;
      voucher_desc: string;
      line_desc: string;
      party_name: string | null;
      debit: number;
      credit: number;
    }>;
  } | null>(null);

  // Party Modal
  const [partyModal, setPartyModal] = useState(false);
  const [editingPartyId, setEditingPartyId] = useState<number | null>(null);
  const [partyName, setPartyName] = useState('');
  const [partyKind, setPartyKind] = useState<PartyKind>('customer');
  const [partyPhone, setPartyPhone] = useState('');
  const [partyNationalId, setPartyNationalId] = useState('');
  const [partyAddress, setPartyAddress] = useState('');

  // Product Modal
  const [prodModal, setProdModal] = useState(false);
  const [editingProdId, setEditingProdId] = useState<number | null>(null);
  const [prodName, setProdName] = useState('');
  const [prodCategory, setProdCategory] = useState('عمومی');
  const [prodUnit, setProdUnit] = useState('عدد');
  const [prodBuy, setProdBuy] = useState(0);
  const [prodSell, setProdSell] = useState(0);
  const [prodStock, setProdStock] = useState(0);
  const [prodIsService, setProdIsService] = useState(false);

  const handleAddAccount = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    try {
      await apiRequest('/api/accounts', {
        method: 'POST',
        body: JSON.stringify({ code: accCode, name: accName, type: accType, description: accDesc }),
      });
      setAccModal(false);
      setAccCode('');
      setAccName('');
      setAccDesc('');
      onRefresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'خطا در ثبت حساب');
    }
  };

  const openLedger = async (id: number) => {
    const data = await apiRequest<{
      account: Account;
      entries: Array<{
        id: number;
        voucher_no: number;
        jalali_date: string;
        voucher_desc: string;
        line_desc: string;
        party_name: string | null;
        debit: number;
        credit: number;
      }>;
    }>(`/api/reports/account-ledger/${id}`);
    setLedgerData(data);
  };

  const handleSaveParty = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    try {
      const payload = {
        name: partyName,
        kind: partyKind,
        phone: partyPhone,
        nationalId: partyNationalId,
        address: partyAddress,
      };
      if (editingPartyId) {
        await apiRequest(`/api/parties/${editingPartyId}`, {
          method: 'PUT',
          body: JSON.stringify(payload),
        });
      } else {
        await apiRequest('/api/parties', {
          method: 'POST',
          body: JSON.stringify(payload),
        });
      }
      setPartyModal(false);
      onRefresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'خطا در ذخیره طرف حساب');
    }
  };

  const handleSaveProduct = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    try {
      const payload = {
        name: prodName,
        category: prodCategory,
        unit: prodUnit,
        buyPrice: prodBuy,
        sellPrice: prodSell,
        stock: prodStock,
        isService: prodIsService,
      };
      if (editingProdId) {
        await apiRequest(`/api/products/${editingProdId}`, {
          method: 'PUT',
          body: JSON.stringify(payload),
        });
      } else {
        await apiRequest('/api/products', {
          method: 'POST',
          body: JSON.stringify(payload),
        });
      }
      setProdModal(false);
      onRefresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'خطا در ذخیره کالا');
    }
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-1 p-1 bg-slate-200/70 dark:bg-slate-800/80 rounded-lg">
          {[
            { id: 'accounts', label: `کدینگ حساب‌ها (${toPersianDigits(accounts.length)})` },
            { id: 'parties', label: `طرف حساب‌ها (${toPersianDigits(parties.length)})` },
            { id: 'products', label: `کالا و خدمات (${toPersianDigits(products.length)})` },
          ].map((t) => (
            <button
              key={t.id}
              onClick={() => {
                setTab(t.id as 'accounts' | 'parties' | 'products');
                setError('');
              }}
              className={`px-3.5 py-1.5 text-xs font-medium rounded-md transition-colors cursor-pointer whitespace-nowrap ${
                tab === t.id
                  ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-xs'
                  : 'text-slate-600 dark:text-slate-400'
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>

        {tab === 'accounts' && (
          <button
            onClick={() => {
              setError('');
              setAccModal(true);
            }}
            className="px-4 py-2 bg-teal-700 hover:bg-teal-800 text-white text-xs font-medium rounded-lg flex items-center gap-1.5 cursor-pointer"
          >
            <Plus className="w-4 h-4" />
            افزودن حساب معین جدید
          </button>
        )}
        {tab === 'parties' && (
          <button
            onClick={() => {
              setEditingPartyId(null);
              setPartyName('');
              setPartyKind('customer');
              setPartyPhone('');
              setPartyNationalId('');
              setPartyAddress('');
              setError('');
              setPartyModal(true);
            }}
            className="px-4 py-2 bg-teal-700 hover:bg-teal-800 text-white text-xs font-medium rounded-lg flex items-center gap-1.5 cursor-pointer"
          >
            <Plus className="w-4 h-4" />
            تعریف طرف حساب جدید
          </button>
        )}
        {tab === 'products' && (
          <button
            onClick={() => {
              setEditingProdId(null);
              setProdName('');
              setProdCategory('عمومی');
              setProdUnit('عدد');
              setProdBuy(0);
              setProdSell(0);
              setProdStock(0);
              setProdIsService(false);
              setError('');
              setProdModal(true);
            }}
            className="px-4 py-2 bg-teal-700 hover:bg-teal-800 text-white text-xs font-medium rounded-lg flex items-center gap-1.5 cursor-pointer"
          >
            <Plus className="w-4 h-4" />
            تعریف کالا یا خدمت
          </button>
        )}
      </div>

      {error && (
        <div className="text-xs text-red-700 dark:text-red-400 bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-900 rounded-lg px-4 py-2.5">
          {error}
        </div>
      )}

      {/* Accounts Table */}
      {tab === 'accounts' && (
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-right border-collapse">
              <thead>
                <tr className="border-b border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/50 text-xs text-slate-500">
                  <th className="py-3 px-4 font-medium">کد حساب</th>
                  <th className="py-3 px-4 font-medium">عنوان حساب</th>
                  <th className="py-3 px-4 font-medium">گروه</th>
                  <th className="py-3 px-4 font-medium text-left">گردش بدهکار</th>
                  <th className="py-3 px-4 font-medium text-left">گردش بستانکار</th>
                  <th className="py-3 px-4 font-medium text-left">مانده ({currencyUnit})</th>
                  <th className="py-3 px-4 font-medium text-center">عملیات</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800 text-sm">
                {accounts.map((a) => {
                  const balance =
                    a.normal_balance === 'debit'
                      ? a.total_debit - a.total_credit
                      : a.total_credit - a.total_debit;
                  return (
                    <tr key={a.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/40">
                      <td className="py-3 px-4 font-mono-num font-semibold text-teal-700 dark:text-teal-400">
                        {toPersianDigits(a.code)}
                      </td>
                      <td className="py-3 px-4 font-medium">{a.name}</td>
                      <td className="py-3 px-4 text-xs text-slate-500">
                        {ACCOUNT_TYPE_LABELS[a.type]}
                      </td>
                      <td className="py-3 px-4 text-left tabular-nums">{formatNumber(a.total_debit)}</td>
                      <td className="py-3 px-4 text-left tabular-nums">{formatNumber(a.total_credit)}</td>
                      <td className="py-3 px-4 text-left font-bold tabular-nums">
                        {formatNumber(balance)}
                      </td>
                      <td className="py-3 px-4">
                        <div className="flex items-center justify-center gap-1.5">
                          <button
                            onClick={() => openLedger(a.id)}
                            title="مشاهده گردش دفتر معین"
                            className="p-1.5 rounded-lg text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                          >
                            <BookOpen className="w-4 h-4" />
                          </button>
                          {a.is_system === 0 && (
                            <button
                              onClick={async () => {
                                try {
                                  await apiRequest(`/api/accounts/${a.id}`, { method: 'DELETE' });
                                  onRefresh();
                                } catch (err) {
                                  setError(err instanceof Error ? err.message : 'خطا در حذف');
                                }
                              }}
                              title="حذف حساب"
                              className="p-1.5 rounded-lg text-red-600 hover:bg-red-50 dark:hover:bg-red-950/40 cursor-pointer"
                            >
                              <Trash2 className="w-4 h-4" />
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Parties Table */}
      {tab === 'parties' && (
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-right border-collapse">
              <thead>
                <tr className="border-b border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/50 text-xs text-slate-500">
                  <th className="py-3 px-4 font-medium">کد</th>
                  <th className="py-3 px-4 font-medium">نام طرف حساب</th>
                  <th className="py-3 px-4 font-medium">نوع</th>
                  <th className="py-3 px-4 font-medium">تلفن</th>
                  <th className="py-3 px-4 font-medium">شناسه/کد ملی</th>
                  <th className="py-3 px-4 font-medium text-left">مانده حساب ({currencyUnit})</th>
                  <th className="py-3 px-4 font-medium text-center">عملیات</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800 text-sm">
                {parties.map((p) => {
                  const bal = p.total_debit - p.total_credit;
                  return (
                    <tr key={p.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/40">
                      <td className="py-3 px-4 font-mono-num text-xs">{p.code}</td>
                      <td className="py-3 px-4 font-medium">{p.name}</td>
                      <td className="py-3 px-4 text-xs text-slate-500">{PARTY_KIND_LABELS[p.kind]}</td>
                      <td className="py-3 px-4 tabular-nums text-xs">{toPersianDigits(p.phone || '-')}</td>
                      <td className="py-3 px-4 tabular-nums text-xs">
                        {toPersianDigits(p.national_id || '-')}
                      </td>
                      <td
                        className={`py-3 px-4 text-left font-bold tabular-nums ${
                          bal > 0
                            ? 'text-emerald-700 dark:text-emerald-400'
                            : bal < 0
                            ? 'text-red-600 dark:text-red-400'
                            : ''
                        }`}
                      >
                        {formatNumber(Math.abs(bal))}{' '}
                        <span className="text-[11px] font-normal text-slate-500">
                          {bal > 0 ? 'بدهکار' : bal < 0 ? 'بستانکار' : 'تسویه'}
                        </span>
                      </td>
                      <td className="py-3 px-4">
                        <div className="flex items-center justify-center gap-1.5">
                          <button
                            onClick={() => {
                              setEditingPartyId(p.id);
                              setPartyName(p.name);
                              setPartyKind(p.kind);
                              setPartyPhone(p.phone);
                              setPartyNationalId(p.national_id);
                              setPartyAddress(p.address);
                              setPartyModal(true);
                            }}
                            className="p-1.5 rounded-lg text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                          >
                            <Edit3 className="w-4 h-4" />
                          </button>
                          <button
                            onClick={async () => {
                              try {
                                await apiRequest(`/api/parties/${p.id}`, { method: 'DELETE' });
                                onRefresh();
                              } catch (err) {
                                setError(err instanceof Error ? err.message : 'خطا در حذف');
                              }
                            }}
                            className="p-1.5 rounded-lg text-red-600 hover:bg-red-50 dark:hover:bg-red-950/40 cursor-pointer"
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Products Table */}
      {tab === 'products' && (
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-right border-collapse">
              <thead>
                <tr className="border-b border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/50 text-xs text-slate-500">
                  <th className="py-3 px-4 font-medium">کد کالا</th>
                  <th className="py-3 px-4 font-medium">نام کالا / خدمت</th>
                  <th className="py-3 px-4 font-medium">دسته‌بندی</th>
                  <th className="py-3 px-4 font-medium text-left">قیمت خرید</th>
                  <th className="py-3 px-4 font-medium text-left">قیمت فروش ({currencyUnit})</th>
                  <th className="py-3 px-4 font-medium text-center">موجودی انبار</th>
                  <th className="py-3 px-4 font-medium text-center">عملیات</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800 text-sm">
                {products.map((pr) => (
                  <tr key={pr.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/40">
                    <td className="py-3 px-4 font-mono-num text-xs">{pr.sku}</td>
                    <td className="py-3 px-4 font-medium">{pr.name}</td>
                    <td className="py-3 px-4 text-xs text-slate-500">
                      {pr.category} · {pr.unit}
                    </td>
                    <td className="py-3 px-4 text-left tabular-nums">{formatNumber(pr.buy_price)}</td>
                    <td className="py-3 px-4 text-left font-semibold tabular-nums">
                      {formatNumber(pr.sell_price)}
                    </td>
                    <td className="py-3 px-4 text-center tabular-nums">
                      {pr.is_service ? 'خدمت' : toPersianDigits(pr.stock)}
                    </td>
                    <td className="py-3 px-4">
                      <div className="flex items-center justify-center gap-1.5">
                        <button
                          onClick={() => {
                            setEditingProdId(pr.id);
                            setProdName(pr.name);
                            setProdCategory(pr.category);
                            setProdUnit(pr.unit);
                            setProdBuy(pr.buy_price);
                            setProdSell(pr.sell_price);
                            setProdStock(pr.stock);
                            setProdIsService(pr.is_service === 1);
                            setProdModal(true);
                          }}
                          className="p-1.5 rounded-lg text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                        >
                          <Edit3 className="w-4 h-4" />
                        </button>
                        <button
                          onClick={async () => {
                            await apiRequest(`/api/products/${pr.id}`, { method: 'DELETE' });
                            onRefresh();
                          }}
                          className="p-1.5 rounded-lg text-red-600 hover:bg-red-50 dark:hover:bg-red-950/40 cursor-pointer"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Account Add Modal */}
      {accModal && (
        <div className="fixed inset-0 z-50 bg-slate-950/50 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="w-full max-w-md bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6">
            <div className="flex items-center justify-between mb-4">
              <h3 className="text-base font-bold">افزودن حساب معین</h3>
              <button onClick={() => setAccModal(false)} className="cursor-pointer">
                <X className="w-5 h-5 text-slate-500" />
              </button>
            </div>
            <form onSubmit={handleAddAccount} className="space-y-4">
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs text-slate-500 mb-1">کد حساب</label>
                  <input
                    type="text"
                    required
                    value={accCode}
                    onChange={(e) => setAccCode(e.target.value)}
                    placeholder="مثلاً 5204"
                    className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 tabular-nums"
                  />
                </div>
                <div>
                  <label className="block text-xs text-slate-500 mb-1">گروه حساب</label>
                  <select
                    value={accType}
                    onChange={(e) => setAccType(e.target.value as AccountType)}
                    className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                  >
                    <option value="asset">دارایی</option>
                    <option value="liability">بدهی</option>
                    <option value="equity">سرمایه</option>
                    <option value="revenue">درآمد</option>
                    <option value="expense">هزینه</option>
                  </select>
                </div>
              </div>
              <div>
                <label className="block text-xs text-slate-500 mb-1">عنوان حساب</label>
                <input
                  type="text"
                  required
                  value={accName}
                  onChange={(e) => setAccName(e.target.value)}
                  className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                />
              </div>
              <div>
                <label className="block text-xs text-slate-500 mb-1">توضیحات</label>
                <input
                  type="text"
                  value={accDesc}
                  onChange={(e) => setAccDesc(e.target.value)}
                  className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                />
              </div>
              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setAccModal(false)}
                  className="px-4 py-2 text-xs border border-slate-300 dark:border-slate-700 rounded-lg cursor-pointer"
                >
                  انصراف
                </button>
                <button
                  type="submit"
                  className="px-4 py-2 text-xs bg-teal-700 text-white rounded-lg cursor-pointer"
                >
                  ثبت حساب
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Account Ledger Drilldown Modal */}
      {ledgerData && (
        <div className="fixed inset-0 z-50 bg-slate-950/50 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="w-full max-w-4xl max-h-[85vh] flex flex-col bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
            <div className="flex items-center justify-between px-6 py-4 border-b border-slate-200 dark:border-slate-800">
              <div>
                <h3 className="text-base font-bold">
                  دفتر معین حساب: {toPersianDigits(ledgerData.account.code)} — {ledgerData.account.name}
                </h3>
              </div>
              <button onClick={() => setLedgerData(null)} className="cursor-pointer">
                <X className="w-5 h-5 text-slate-500" />
              </button>
            </div>
            <div className="flex-1 overflow-y-auto">
              <table className="w-full text-right border-collapse">
                <thead>
                  <tr className="border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 text-xs text-slate-500">
                    <th className="py-2.5 px-4">تاریخ</th>
                    <th className="py-2.5 px-4">سند</th>
                    <th className="py-2.5 px-4">شرح</th>
                    <th className="py-2.5 px-4 text-left">بدهکار</th>
                    <th className="py-2.5 px-4 text-left">بستانکار</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800 text-xs">
                  {ledgerData.entries.length === 0 ? (
                    <tr>
                      <td colSpan={5} className="p-8 text-center text-slate-500">
                        گردشی برای این حساب ثبت نشده است.
                      </td>
                    </tr>
                  ) : (
                    ledgerData.entries.map((e) => (
                      <tr key={e.id}>
                        <td className="py-2.5 px-4 tabular-nums">{toPersianDigits(e.jalali_date)}</td>
                        <td className="py-2.5 px-4 tabular-nums">#{toPersianDigits(e.voucher_no)}</td>
                        <td className="py-2.5 px-4">
                          {e.line_desc || e.voucher_desc}
                          {e.party_name ? ` (${e.party_name})` : ''}
                        </td>
                        <td className="py-2.5 px-4 text-left tabular-nums">{formatNumber(e.debit)}</td>
                        <td className="py-2.5 px-4 text-left tabular-nums">{formatNumber(e.credit)}</td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* Party Modal */}
      {partyModal && (
        <div className="fixed inset-0 z-50 bg-slate-950/50 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="w-full max-w-md bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6">
            <div className="flex items-center justify-between mb-4">
              <h3 className="text-base font-bold">
                {editingPartyId ? 'ویرایش طرف حساب' : 'تعریف طرف حساب جدید'}
              </h3>
              <button onClick={() => setPartyModal(false)} className="cursor-pointer">
                <X className="w-5 h-5 text-slate-500" />
              </button>
            </div>
            <form onSubmit={handleSaveParty} className="space-y-4">
              <div>
                <label className="block text-xs text-slate-500 mb-1">نام کامل یا شرکت</label>
                <input
                  type="text"
                  required
                  value={partyName}
                  onChange={(e) => setPartyName(e.target.value)}
                  className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs text-slate-500 mb-1">نوع همکاری</label>
                  <select
                    value={partyKind}
                    onChange={(e) => setPartyKind(e.target.value as PartyKind)}
                    className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                  >
                    <option value="customer">مشتری</option>
                    <option value="vendor">تامین‌کننده</option>
                    <option value="both">هر دو</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs text-slate-500 mb-1">تلفن تماس</label>
                  <input
                    type="text"
                    value={partyPhone}
                    onChange={(e) => setPartyPhone(e.target.value)}
                    className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 tabular-nums"
                  />
                </div>
              </div>
              <div>
                <label className="block text-xs text-slate-500 mb-1">کد ملی / شناسه ملی</label>
                <input
                  type="text"
                  value={partyNationalId}
                  onChange={(e) => setPartyNationalId(e.target.value)}
                  className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 tabular-nums"
                />
              </div>
              <div>
                <label className="block text-xs text-slate-500 mb-1">آدرس</label>
                <input
                  type="text"
                  value={partyAddress}
                  onChange={(e) => setPartyAddress(e.target.value)}
                  className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                />
              </div>
              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setPartyModal(false)}
                  className="px-4 py-2 text-xs border border-slate-300 dark:border-slate-700 rounded-lg cursor-pointer"
                >
                  انصراف
                </button>
                <button
                  type="submit"
                  className="px-4 py-2 text-xs bg-teal-700 text-white rounded-lg cursor-pointer"
                >
                  ذخیره
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Product Modal */}
      {prodModal && (
        <div className="fixed inset-0 z-50 bg-slate-950/50 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="w-full max-w-md bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6">
            <div className="flex items-center justify-between mb-4">
              <h3 className="text-base font-bold">
                {editingProdId ? 'ویرایش کالا/خدمت' : 'تعریف کالا یا خدمت جدید'}
              </h3>
              <button onClick={() => setProdModal(false)} className="cursor-pointer">
                <X className="w-5 h-5 text-slate-500" />
              </button>
            </div>
            <form onSubmit={handleSaveProduct} className="space-y-4">
              <div>
                <label className="block text-xs text-slate-500 mb-1">نام کالا یا خدمت</label>
                <input
                  type="text"
                  required
                  value={prodName}
                  onChange={(e) => setProdName(e.target.value)}
                  className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs text-slate-500 mb-1">دسته‌بندی</label>
                  <input
                    type="text"
                    value={prodCategory}
                    onChange={(e) => setProdCategory(e.target.value)}
                    className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                  />
                </div>
                <div>
                  <label className="block text-xs text-slate-500 mb-1">واحد</label>
                  <input
                    type="text"
                    value={prodUnit}
                    onChange={(e) => setProdUnit(e.target.value)}
                    className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                  />
                </div>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs text-slate-500 mb-1">قیمت خرید</label>
                  <input
                    type="number"
                    min={0}
                    value={prodBuy}
                    onChange={(e) => setProdBuy(Number(e.target.value) || 0)}
                    className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 tabular-nums"
                  />
                </div>
                <div>
                  <label className="block text-xs text-slate-500 mb-1">قیمت فروش</label>
                  <input
                    type="number"
                    min={0}
                    value={prodSell}
                    onChange={(e) => setProdSell(Number(e.target.value) || 0)}
                    className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 tabular-nums"
                  />
                </div>
              </div>
              <div className="grid grid-cols-2 gap-3 items-center">
                <div>
                  <label className="block text-xs text-slate-500 mb-1">موجودی اولیه</label>
                  <input
                    type="number"
                    min={0}
                    disabled={prodIsService}
                    value={prodStock}
                    onChange={(e) => setProdStock(Number(e.target.value) || 0)}
                    className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 tabular-nums disabled:opacity-50"
                  />
                </div>
                <label className="flex items-center gap-2 text-xs pt-4 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={prodIsService}
                    onChange={(e) => setProdIsService(e.target.checked)}
                    className="rounded border-slate-300 text-teal-700"
                  />
                  این مورد «خدمت» است (بدون موجودی انبار)
                </label>
              </div>
              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setProdModal(false)}
                  className="px-4 py-2 text-xs border border-slate-300 dark:border-slate-700 rounded-lg cursor-pointer"
                >
                  انصراف
                </button>
                <button
                  type="submit"
                  className="px-4 py-2 text-xs bg-teal-700 text-white rounded-lg cursor-pointer"
                >
                  ذخیره
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
