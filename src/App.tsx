import React, { useCallback, useEffect, useState } from 'react';
import {
  LayoutDashboard,
  FileText,
  Receipt,
  BookOpen,
  Search,
  BarChart3,
  Database,
  Plus,
  Sun,
  Moon,
  LogOut,
  Menu,
  X,
} from 'lucide-react';
import { apiRequest, setAuthToken } from './lib/api';
import { toPersianDigits } from './lib/jalali';
import type { Account, AuthStatus, DashboardData, Party, Product } from './types/accounting';
import { AuthGate } from './components/AuthGate';
import { DashboardView } from './components/DashboardView';
import { VouchersView } from './components/VouchersView';
import { InvoicesView } from './components/InvoicesView';
import { AccountsPartiesView } from './components/AccountsPartiesView';
import { AdvancedSearchView } from './components/AdvancedSearchView';
import { ReportsView } from './components/ReportsView';
import { BackupSettingsView } from './components/BackupSettingsView';
import { GlobalSearchModal } from './components/GlobalSearchModal';

type NavTab =
  | 'dashboard'
  | 'vouchers'
  | 'invoices'
  | 'accounts'
  | 'search'
  | 'reports'
  | 'backup';

const NAV_ITEMS: Array<{ id: NavTab; label: string; icon: React.ComponentType<{ className?: string }> }> = [
  { id: 'dashboard', label: 'داشبورد مالی', icon: LayoutDashboard },
  { id: 'vouchers', label: 'اسناد حسابداری', icon: FileText },
  { id: 'invoices', label: 'فاکتور و خزانه', icon: Receipt },
  { id: 'accounts', label: 'کدینگ، اشخاص و کالا', icon: BookOpen },
  { id: 'search', label: 'جستجوی پیشرفته', icon: Search },
  { id: 'reports', label: 'گزارش‌ها و اکسل', icon: BarChart3 },
  { id: 'backup', label: 'پشتیبان‌گیری و ویندوز', icon: Database },
];

export default function App() {
  const [authStatus, setAuthStatus] = useState<AuthStatus | null>(null);
  const [authenticated, setAuthenticated] = useState(false);
  const [activeTab, setActiveTab] = useState<NavTab>('dashboard');
  const [darkMode, setDarkMode] = useState(false);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  // Core state
  const [dashboardData, setDashboardData] = useState<DashboardData | null>(null);
  const [accounts, setAccounts] = useState<Account[]>([]);
  const [parties, setParties] = useState<Party[]>([]);
  const [products, setProducts] = useState<Product[]>([]);
  const [loadingCore, setLoadingCore] = useState(false);

  // Cross-view triggers
  const [openVoucherId, setOpenVoucherId] = useState<number | null>(null);
  const [createVoucherSignal, setCreateVoucherSignal] = useState(0);
  const [searchModalOpen, setSearchModalOpen] = useState(false);

  const loadAuthStatus = useCallback(async () => {
    const st = await apiRequest<AuthStatus>('/api/auth/status');
    setAuthStatus(st);
  }, []);

  const loadCoreData = useCallback(async () => {
    setLoadingCore(true);
    try {
      const [dash, accs, prts, prods, st] = await Promise.all([
        apiRequest<DashboardData>('/api/dashboard'),
        apiRequest<Account[]>('/api/accounts'),
        apiRequest<Party[]>('/api/parties'),
        apiRequest<Product[]>('/api/products'),
        apiRequest<AuthStatus>('/api/auth/status'),
      ]);
      setDashboardData(dash);
      setAccounts(accs);
      setParties(prts);
      setProducts(prods);
      setAuthStatus(st);
    } finally {
      setLoadingCore(false);
    }
  }, []);

  useEffect(() => {
    loadAuthStatus();
  }, [loadAuthStatus]);

  useEffect(() => {
    if (authenticated) {
      loadCoreData();
    }
  }, [authenticated, loadCoreData]);

  useEffect(() => {
    document.documentElement.classList.toggle('dark', darkMode);
  }, [darkMode]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        if (authenticated) setSearchModalOpen((v) => !v);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [authenticated]);

  const handleOpenVoucher = (voucherId: number) => {
    setOpenVoucherId(voucherId);
    setActiveTab('vouchers');
  };

  const handleLogout = () => {
    setAuthToken(null);
    setAuthenticated(false);
  };

  if (!authStatus) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-slate-50 dark:bg-slate-950 text-sm text-slate-500">
        در حال آماده‌سازی سامانه ترازنگار...
      </div>
    );
  }

  if (!authenticated) {
    return <AuthGate status={authStatus} onAuthenticated={() => setAuthenticated(true)} />;
  }

  const activeNav = NAV_ITEMS.find((n) => n.id === activeTab)!;

  return (
    <div className="min-h-screen flex bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100">
      {/* Desktop Sidebar (260px) */}
      <aside className="hidden lg:flex lg:w-[260px] lg:shrink-0 flex-col border-l border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 no-print">
        <div className="h-16 px-5 flex items-center border-b border-slate-200 dark:border-slate-800">
          <div className="min-w-0">
            <div className="text-base font-bold text-teal-800 dark:text-teal-400 whitespace-nowrap truncate">
              ترازنگار
            </div>
            <div className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
              {authStatus.companyName} · {toPersianDigits(authStatus.fiscalYear)}
            </div>
          </div>
        </div>

        <nav className="flex-1 p-3 space-y-1 overflow-y-auto">
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            const active = activeTab === item.id;
            return (
              <button
                key={item.id}
                onClick={() => {
                  setOpenVoucherId(null);
                  setActiveTab(item.id);
                }}
                className={`w-full flex items-center gap-3 px-3.5 py-2.5 rounded-lg text-sm font-medium transition-colors cursor-pointer whitespace-nowrap ${
                  active
                    ? 'bg-teal-50 dark:bg-teal-950/50 text-teal-800 dark:text-teal-300'
                    : 'text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800/60 hover:text-slate-900 dark:hover:text-slate-100'
                }`}
              >
                <Icon className="w-4 h-4 shrink-0" />
                <span className="truncate">{item.label}</span>
              </button>
            );
          })}
        </nav>

        <div className="p-3 border-t border-slate-200 dark:border-slate-800 flex items-center justify-between gap-2">
          <button
            onClick={() => setDarkMode((d) => !d)}
            className="flex-1 py-2 px-3 rounded-lg text-xs font-medium text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 flex items-center justify-center gap-1.5 cursor-pointer whitespace-nowrap"
          >
            {darkMode ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
            {darkMode ? 'حالت روز' : 'حالت شب'}
          </button>
          <button
            onClick={handleLogout}
            title="خروج از حساب"
            className="py-2 px-3 rounded-lg text-xs font-medium text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/30 flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
          >
            <LogOut className="w-4 h-4" />
            خروج
          </button>
        </div>
      </aside>

      {/* Mobile Drawer */}
      {mobileMenuOpen && (
        <div className="fixed inset-0 z-50 lg:hidden flex">
          <div className="w-64 bg-white dark:bg-slate-900 border-l border-slate-200 dark:border-slate-800 flex flex-col">
            <div className="h-16 px-4 flex items-center justify-between border-b border-slate-200 dark:border-slate-800">
              <span className="font-bold text-teal-800 dark:text-teal-400">ترازنگار</span>
              <button onClick={() => setMobileMenuOpen(false)} className="p-1 cursor-pointer">
                <X className="w-5 h-5" />
              </button>
            </div>
            <nav className="flex-1 p-3 space-y-1">
              {NAV_ITEMS.map((item) => {
                const Icon = item.icon;
                return (
                  <button
                    key={item.id}
                    onClick={() => {
                      setActiveTab(item.id);
                      setMobileMenuOpen(false);
                    }}
                    className={`w-full flex items-center gap-3 px-3 py-2.5 rounded-lg text-sm font-medium ${
                      activeTab === item.id
                        ? 'bg-teal-50 dark:bg-teal-950/50 text-teal-800 dark:text-teal-300'
                        : 'text-slate-600 dark:text-slate-400'
                    }`}
                  >
                    <Icon className="w-4 h-4" />
                    <span>{item.label}</span>
                  </button>
                );
              })}
            </nav>
          </div>
          <div className="flex-1 bg-slate-950/40" onClick={() => setMobileMenuOpen(false)} />
        </div>
      )}

      {/* Main Content Area */}
      <div className="flex-1 min-w-0 flex flex-col">
        {/* Top Header */}
        <header className="h-16 px-4 sm:px-8 border-b border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 flex items-center justify-between gap-8 no-print">
          <div className="flex items-center gap-3 min-w-0">
            <button
              onClick={() => setMobileMenuOpen(true)}
              className="lg:hidden p-2 rounded-lg text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
            >
              <Menu className="w-5 h-5" />
            </button>
            <div className="text-sm font-medium text-slate-500 dark:text-slate-400 flex items-center gap-2 whitespace-nowrap truncate">
              <span>ترازنگار</span>
              <span aria-hidden="true">/</span>
              <h1 className="text-slate-900 dark:text-slate-100 font-bold">{activeNav.label}</h1>
            </div>
          </div>

          <div className="flex items-center gap-3 shrink-0">
            <button
              onClick={() => setSearchModalOpen(true)}
              className="hidden sm:flex items-center gap-2 px-3 py-1.5 text-xs text-slate-500 dark:text-slate-400 border border-slate-200 dark:border-slate-700 rounded-lg hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer whitespace-nowrap"
            >
              <Search className="w-3.5 h-3.5" />
              <span>جستجوی سریع</span>
              <kbd className="text-[10px] font-mono-num px-1.5 py-0.5 rounded bg-slate-100 dark:bg-slate-800">
                Ctrl+K
              </kbd>
            </button>

            <button
              onClick={() => {
                setActiveTab('vouchers');
                setCreateVoucherSignal((n) => n + 1);
              }}
              className="px-4 py-2 bg-teal-700 hover:bg-teal-800 text-white text-xs font-medium rounded-lg flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap shrink-0"
            >
              <Plus className="w-4 h-4" />
              ثبت سند جدید
            </button>
          </div>
        </header>

        <main className="flex-1 p-4 sm:p-8 max-w-[1440px] w-full mx-auto">
          {activeTab === 'dashboard' && (
            <DashboardView
              data={dashboardData}
              loading={loadingCore}
              currencyUnit={authStatus.currencyUnit}
              onNavigate={(tab) => setActiveTab(tab as NavTab)}
              onOpenVoucher={handleOpenVoucher}
            />
          )}

          {activeTab === 'vouchers' && (
            <VouchersView
              accounts={accounts}
              parties={parties}
              currencyUnit={authStatus.currencyUnit}
              initialOpenVoucherId={openVoucherId}
              openCreateSignal={createVoucherSignal}
              onRefresh={loadCoreData}
            />
          )}

          {activeTab === 'invoices' && (
            <InvoicesView
              parties={parties}
              products={products}
              accounts={accounts}
              currencyUnit={authStatus.currencyUnit}
              defaultTaxRate={authStatus.taxRate}
              onRefresh={loadCoreData}
            />
          )}

          {activeTab === 'accounts' && (
            <AccountsPartiesView
              accounts={accounts}
              parties={parties}
              products={products}
              currencyUnit={authStatus.currencyUnit}
              onRefresh={loadCoreData}
            />
          )}

          {activeTab === 'search' && (
            <AdvancedSearchView
              accounts={accounts}
              parties={parties}
              currencyUnit={authStatus.currencyUnit}
              onOpenVoucher={handleOpenVoucher}
            />
          )}

          {activeTab === 'reports' && <ReportsView currencyUnit={authStatus.currencyUnit} />}

          {activeTab === 'backup' && <BackupSettingsView onSettingsUpdated={loadCoreData} />}
        </main>
      </div>

      <GlobalSearchModal
        open={searchModalOpen}
        onClose={() => setSearchModalOpen(false)}
        onOpenVoucher={handleOpenVoucher}
        onGoAdvanced={() => setActiveTab('search')}
      />
    </div>
  );
}
