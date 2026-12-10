import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  Bell,
  Boxes,
  Building2,
  Calendar,
  CreditCard,
  FileCheck,
  FileSpreadsheet,
  FolderTree,
  Image as ImageIcon,
  LayoutDashboard,
  ListOrdered,
  Menu,
  Package,
  Pill,
  QrCode,
  Receipt,
  RefreshCw,
  Settings,
  ShieldCheck,
  ShoppingCart,
  Stethoscope,
  TrendingUp,
  Truck,
  Users,
  Wallet,
  X,
} from 'lucide-react';
import { collection, limit, onSnapshot, query } from 'firebase/firestore';
import { useApp } from '../../context/AppContext';
import { db } from '../../lib/firebase';
import {
  initializePharmacyCatalog,
  listCollection,
} from '../../lib/firestoreService';
import {
  formatINR,
  formatTimestamp,
  isExpiredDate,
  isNearExpiryDate,
  todayISO,
} from '../../lib/utils';
import {
  ASSETS,
  type AdminEmailGrant,
  type AppNotification,
  type Appointment,
  type Batch,
  Bill,
  Delivery,
  DeliveryStaff,
  Expense,
  Order,
  PaymentRequest,
  Prescription,
  Purchase,
  Supplier,
  UserProfile,
} from '../../types';
import { AuthView } from '../AuthView';
import { AdminCatalogClinic } from './AdminCatalogClinic';
import { AdminOperations } from './AdminOperations';
import { AdminInventorySupply } from './AdminInventorySupply';
import { AdminFinanceSettings } from './AdminFinanceSettings';
import { AdminStoreMedia } from './AdminStoreMedia';
import { AdminAccessManager } from './AdminAccessManager';

export type AdminSection =
  | 'dashboard'
  | 'medicines'
  | 'categories'
  | 'doctors'
  | 'doctor_schedules'
  | 'appointments'
  | 'token_queue'
  | 'customers'
  | 'prescriptions'
  | 'orders'
  | 'order_tracking'
  | 'delivery_staff'
  | 'deliveries'
  | 'suppliers'
  | 'purchases'
  | 'inventory'
  | 'batches'
  | 'expiry_alerts'
  | 'normal_billing'
  | 'gst_billing'
  | 'upi_payments'
  | 'manual_qr'
  | 'expenses'
  | 'income_reports'
  | 'sales_reports'
  | 'store_media'
  | 'admin_users'
  | 'settings';

interface AdminPanelProps {
  initialSection?: AdminSection;
  onBackToStore: () => void;
}

const NAV_GROUPS: Array<{
  group: string;
  items: Array<{ id: AdminSection; label: string; icon: React.ComponentType<{ className?: string }> }>;
}> = [
  {
    group: 'Overview',
    items: [{ id: 'dashboard', label: 'Dashboard', icon: LayoutDashboard }],
  },
  {
    group: 'Catalog & Clinic',
    items: [
      { id: 'medicines', label: 'Medicines', icon: Pill },
      { id: 'categories', label: 'Categories', icon: FolderTree },
      { id: 'doctors', label: 'Doctors', icon: Stethoscope },
      { id: 'doctor_schedules', label: 'Doctor Schedules', icon: Calendar },
      { id: 'appointments', label: 'Appointments', icon: FileCheck },
      { id: 'token_queue', label: 'Token Queue', icon: ListOrdered },
    ],
  },
  {
    group: 'Orders & Fulfillment',
    items: [
      { id: 'orders', label: 'Orders', icon: ShoppingCart },
      { id: 'order_tracking', label: 'Order Tracking', icon: Truck },
      { id: 'prescriptions', label: 'Prescriptions', icon: FileSpreadsheet },
      { id: 'customers', label: 'Customers', icon: Users },
      { id: 'delivery_staff', label: 'Delivery Staff', icon: Truck },
      { id: 'deliveries', label: 'Deliveries', icon: Package },
    ],
  },
  {
    group: 'Inventory & Supply',
    items: [
      { id: 'inventory', label: 'Inventory', icon: Boxes },
      { id: 'batches', label: 'Batch Management', icon: Package },
      { id: 'expiry_alerts', label: 'Expiry Alerts', icon: AlertTriangle },
      { id: 'suppliers', label: 'Suppliers', icon: Building2 },
      { id: 'purchases', label: 'Purchases', icon: ShoppingCart },
    ],
  },
  {
    group: 'Billing & Finance',
    items: [
      { id: 'normal_billing', label: 'Normal Billing', icon: Receipt },
      { id: 'gst_billing', label: 'GST Billing', icon: Receipt },
      { id: 'upi_payments', label: 'UPI Payments', icon: CreditCard },
      { id: 'manual_qr', label: 'Manual Payment QR', icon: QrCode },
      { id: 'expenses', label: 'Expenses', icon: Wallet },
      { id: 'income_reports', label: 'Income Reports', icon: TrendingUp },
      { id: 'sales_reports', label: 'Sales Reports', icon: TrendingUp },
    ],
  },
  {
    group: 'Configuration',
    items: [
      { id: 'store_media', label: 'Photos, Gallery & Location', icon: ImageIcon },
      { id: 'admin_users', label: 'Admin Accounts', icon: ShieldCheck },
      { id: 'settings', label: 'Settings', icon: Settings },
    ],
  },
];

export function AdminPanel({ initialSection = 'dashboard', onBackToStore }: AdminPanelProps) {
  const {
    user,
    profile,
    isAdmin,
    isPrimaryOwner,
    settings,
    categories,
    medicines,
    doctors,
    schedules,
    galleryPhotos,
    refreshCatalog,
    notifications,
    markNotificationRead,
    integrations,
    logout,
  } = useApp();

  const [section, setSection] = useState<AdminSection>(initialSection);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [notifOpen, setNotifOpen] = useState(false);
  const [liveToast, setLiveToast] = useState<AppNotification | null>(null);
  const seenNotifIdsRef = useRef<Set<string>>(new Set());
  const notifHydratedRef = useRef(false);
  const [loading, setLoading] = useState(false);
  const [initBusy, setInitBusy] = useState(false);
  const [initError, setInitError] = useState('');

  const [appointments, setAppointments] = useState<Appointment[]>([]);
  const [orders, setOrders] = useState<Order[]>([]);
  const [prescriptions, setPrescriptions] = useState<Prescription[]>([]);
  const [customers, setCustomers] = useState<UserProfile[]>([]);
  const [deliveryStaff, setDeliveryStaff] = useState<DeliveryStaff[]>([]);
  const [deliveries, setDeliveries] = useState<Delivery[]>([]);
  const [suppliers, setSuppliers] = useState<Supplier[]>([]);
  const [purchases, setPurchases] = useState<Purchase[]>([]);
  const [batches, setBatches] = useState<Batch[]>([]);
  const [bills, setBills] = useState<Bill[]>([]);
  const [payments, setPayments] = useState<PaymentRequest[]>([]);
  const [expenses, setExpenses] = useState<Expense[]>([]);
  const [adminEmails, setAdminEmails] = useState<AdminEmailGrant[]>([]);

  const refreshAllAdminData = useCallback(async () => {
    if (!user || !isAdmin) return;
    setLoading(true);
    try {
      await refreshCatalog();
      const [
        appts,
        ords,
        rxs,
        usersList,
        staffList,
        dels,
        sups,
        purs,
        batchList,
        billsList,
        payList,
        expList,
        adminEmailList,
      ] = await Promise.all([
        listCollection<Appointment>('appointments', 150).catch(() => []),
        listCollection<Order>('orders', 150).catch(() => []),
        listCollection<Prescription>('prescriptions', 150).catch(() => []),
        listCollection<UserProfile>('users', 150).catch(() => []),
        listCollection<DeliveryStaff>('deliveryStaff', 100).catch(() => []),
        listCollection<Delivery>('deliveries', 150).catch(() => []),
        listCollection<Supplier>('suppliers', 100).catch(() => []),
        listCollection<Purchase>('purchases', 100).catch(() => []),
        listCollection<Batch>('batches', 200).catch(() => []),
        listCollection<Bill>('bills', 150).catch(() => []),
        listCollection<PaymentRequest>('paymentRequests', 150).catch(() => []),
        listCollection<Expense>('expenses', 150).catch(() => []),
        listCollection<AdminEmailGrant>('adminEmails', 100).catch(() => []),
      ]);
      setAppointments(appts.sort((a, b) => (b.createdAt?.toMillis?.() || 0) - (a.createdAt?.toMillis?.() || 0)));
      setOrders(ords.sort((a, b) => (b.createdAt?.toMillis?.() || 0) - (a.createdAt?.toMillis?.() || 0)));
      setPrescriptions(rxs.sort((a, b) => (b.createdAt?.toMillis?.() || 0) - (a.createdAt?.toMillis?.() || 0)));
      setCustomers(usersList);
      setDeliveryStaff(staffList);
      setDeliveries(dels.sort((a, b) => (b.createdAt?.toMillis?.() || 0) - (a.createdAt?.toMillis?.() || 0)));
      setSuppliers(sups);
      setPurchases(purs.sort((a, b) => b.purchaseDate.localeCompare(a.purchaseDate)));
      setBatches(batchList);
      setBills(billsList.sort((a, b) => (b.createdAt?.toMillis?.() || 0) - (a.createdAt?.toMillis?.() || 0)));
      setPayments(payList.sort((a, b) => (b.createdAt?.toMillis?.() || 0) - (a.createdAt?.toMillis?.() || 0)));
      setExpenses(expList.sort((a, b) => b.expenseDate.localeCompare(a.expenseDate)));
      setAdminEmails(
        adminEmailList.sort((a, b) => (b.createdAt?.toMillis?.() || 0) - (a.createdAt?.toMillis?.() || 0))
      );
    } finally {
      setLoading(false);
    }
  }, [user, isAdmin, refreshCatalog]);

  useEffect(() => {
    refreshAllAdminData();
  }, [refreshAllAdminData]);

  // Real-time live listeners so new customer appointments & UPI payment requests appear immediately in Admin Panel
  useEffect(() => {
    if (!user || !isAdmin) return;
    const unsubAppts = onSnapshot(
      query(collection(db, 'appointments'), limit(150)),
      (snap) => {
        const liveAppts = snap.docs
          .map((d) => ({ id: d.id, ...d.data() }) as Appointment)
          .sort((a, b) => (b.createdAt?.toMillis?.() || 0) - (a.createdAt?.toMillis?.() || 0));
        setAppointments(liveAppts);
      },
      () => {}
    );
    const unsubPayments = onSnapshot(
      query(collection(db, 'paymentRequests'), limit(150)),
      (snap) => {
        const livePays = snap.docs
          .map((d) => ({ id: d.id, ...d.data() }) as PaymentRequest)
          .sort((a, b) => (b.createdAt?.toMillis?.() || 0) - (a.createdAt?.toMillis?.() || 0));
        setPayments(livePays);
      },
      () => {}
    );
    return () => {
      unsubAppts();
      unsubPayments();
    };
  }, [user, isAdmin]);

  // Play gentle chime & show live popup alert whenever a NEW booking/order notification arrives
  useEffect(() => {
    if (!user || !isAdmin) {
      notifHydratedRef.current = false;
      seenNotifIdsRef.current.clear();
      return;
    }
    if (!notifHydratedRef.current) {
      notifications.forEach((n) => seenNotifIdsRef.current.add(n.id));
      notifHydratedRef.current = true;
      return;
    }
    const brandNew = notifications.find((n) => !seenNotifIdsRef.current.has(n.id));
    notifications.forEach((n) => seenNotifIdsRef.current.add(n.id));
    if (brandNew) {
      setLiveToast(brandNew);
      try {
        const AudioCtx =
          window.AudioContext ||
          (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
        if (AudioCtx) {
          const ctx = new AudioCtx();
          const osc = ctx.createOscillator();
          const gain = ctx.createGain();
          osc.type = 'sine';
          osc.frequency.setValueAtTime(880, ctx.currentTime);
          osc.frequency.setValueAtTime(1174.66, ctx.currentTime + 0.12);
          gain.gain.setValueAtTime(0.08, ctx.currentTime);
          gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.35);
          osc.connect(gain);
          gain.connect(ctx.destination);
          osc.start();
          osc.stop(ctx.currentTime + 0.36);
        }
      } catch {
        // Audio playback may be blocked until user interacts
      }
    }
  }, [notifications, user, isAdmin]);

  const unreadApptCount = useMemo(
    () => notifications.filter((n) => n.type === 'appointment' || n.type === 'cancellation').length,
    [notifications]
  );
  const unreadOrderCount = useMemo(
    () => notifications.filter((n) => n.type === 'order').length,
    [notifications]
  );

  const dashboardMetrics = useMemo(() => {
    const today = todayISO();
    const realizedSales =
      orders
        .filter((o) => o.orderStatus !== 'cancelled' && (o.paymentStatus === 'paid' || o.orderStatus === 'delivered'))
        .reduce((s, o) => s + o.totalAmount, 0) +
      bills.filter((b) => b.paymentStatus === 'paid').reduce((s, b) => s + b.totalAmount, 0) +
      appointments
        .filter((a) => a.paymentStatus === 'paid' && a.status !== 'cancelled')
        .reduce((s, a) => s + a.consultationFee, 0);

    const pendingRx = prescriptions.filter((r) => r.status === 'pending_review').length;
    const todaysTokens = appointments.filter((a) => a.visitDate === today && a.status !== 'cancelled').length;
    const pendingOrders = orders.filter((o) => ['placed', 'awaiting_rx_review', 'confirmed'].includes(o.orderStatus)).length;
    const pendingUpi = payments.filter((p) => p.status === 'pending').length;
    const expiredCount = batches.filter((b) => (isExpiredDate(b.expiryDate) || b.status === 'expired') && b.quantity > 0).length;
    const nearExpiryCount = batches.filter(
      (b) => b.status === 'active' && b.quantity > 0 && isNearExpiryDate(b.expiryDate, settings.nearExpiryDays || 90)
    ).length;
    const lowStockCount = medicines.filter((m) => m.availableStock <= m.minStockLevel).length;

    return {
      realizedSales,
      pendingRx,
      todaysTokens,
      pendingOrders,
      pendingUpi,
      expiredCount,
      nearExpiryCount,
      lowStockCount,
    };
  }, [orders, bills, appointments, prescriptions, payments, batches, medicines, settings.nearExpiryDays]);

  if (!user) {
    return (
      <div className="min-h-screen bg-[#F8FAFC]">
        <AuthView mode="admin" onBack={onBackToStore} onSuccess={refreshAllAdminData} />
      </div>
    );
  }

  if (!isAdmin) {
    return (
      <div className="min-h-screen bg-[#F8FAFC] flex items-center justify-center p-6">
        <div className="max-w-md w-full bg-white border border-slate-200 rounded-xl p-7 text-center space-y-4">
          <h1 className="text-xl font-bold text-slate-900">Admin Access Only</h1>
          <p className="text-sm text-slate-600">
            Signed in as <strong>{user.email}</strong>. Only the store owner or an invited admin account can access the Admin Panel.
          </p>
          <div className="flex justify-center gap-3 pt-2">
            <button
              type="button"
              onClick={onBackToStore}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-sm font-semibold text-white bg-emerald-700 hover:bg-emerald-800 rounded-lg"
            >
              <ArrowLeft className="w-4 h-4" />
              Back to Website
            </button>
            <button
              type="button"
              onClick={logout}
              className="px-4 py-2 text-sm font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-lg"
            >
              Switch Account
            </button>
          </div>
        </div>
      </div>
    );
  }

  const activeLabel =
    NAV_GROUPS.flatMap((g) => g.items).find((i) => i.id === section)?.label || 'Dashboard';

  const renderSidebarContent = () => (
    <div className="flex flex-col h-full">
      <div className="px-4 h-16 flex items-center justify-between border-b border-slate-800">
        <div className="flex items-center gap-2.5 min-w-0">
          <img
            src={ASSETS.storeLogo}
            alt="Dev Medicine Store Logo"
            referrerPolicy="no-referrer"
            className="w-8 h-8 rounded-lg object-cover bg-white shrink-0"
          />
          <div className="min-w-0">
            <p className="text-sm font-bold text-white font-display truncate">Dev Medicine Admin</p>
            <p className="text-[11px] text-slate-400 truncate">Bahanaga Store Control</p>
          </div>
        </div>
        <button
          type="button"
          onClick={() => setMobileMenuOpen(false)}
          className="lg:hidden text-slate-400 hover:text-white"
        >
          <X className="w-5 h-5" />
        </button>
      </div>

      <div className="flex-1 overflow-y-auto px-3 py-4 space-y-5">
        {NAV_GROUPS.map((grp) => (
          <div key={grp.group}>
            <p className="px-3 text-[11px] font-semibold text-slate-400 mb-1.5">{grp.group}</p>
            <div className="space-y-0.5">
              {grp.items.map((item) => {
                const Icon = item.icon;
                const active = section === item.id;
                const badgeCount =
                  item.id === 'appointments'
                    ? unreadApptCount
                    : item.id === 'orders'
                    ? unreadOrderCount
                    : 0;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => {
                      setSection(item.id);
                      setMobileMenuOpen(false);
                    }}
                    className={`w-full flex items-center justify-between gap-2 px-3 py-2 text-xs font-medium rounded-lg transition-colors ${
                      active
                        ? 'bg-emerald-700 text-white'
                        : 'text-slate-300 hover:bg-slate-800 hover:text-white'
                    }`}
                  >
                    <span className="flex items-center gap-2.5 min-w-0">
                      <Icon className="w-4 h-4 shrink-0" />
                      <span className="truncate">{item.label}</span>
                    </span>
                    {badgeCount > 0 ? (
                      <span className="min-w-[18px] h-[18px] px-1 text-[10px] font-bold font-mono-num bg-red-600 text-white rounded-full flex items-center justify-center shrink-0">
                        {badgeCount}
                      </span>
                    ) : null}
                  </button>
                );
              })}
            </div>
          </div>
        ))}
      </div>

      <div className="p-3 border-t border-slate-800">
        <button
          type="button"
          onClick={onBackToStore}
          className="w-full flex items-center justify-center gap-2 px-3 py-2 text-xs font-semibold text-slate-200 bg-slate-800 hover:bg-slate-700 rounded-lg"
        >
          <ArrowLeft className="w-3.5 h-3.5" />
          Customer Storefront
        </button>
      </div>
    </div>
  );

  return (
    <div className="min-h-screen bg-[#F8FAFC] flex">
      {/* Desktop Sidebar */}
      <aside className="hidden lg:block w-64 bg-slate-900 shrink-0 sticky top-0 h-screen no-print">
        {renderSidebarContent()}
      </aside>

      {/* Mobile Drawer */}
      {mobileMenuOpen ? (
        <div className="fixed inset-0 z-50 lg:hidden flex no-print">
          <div className="w-64 bg-slate-900 h-full shadow-xl">{renderSidebarContent()}</div>
          <div className="flex-1 bg-black/40" onClick={() => setMobileMenuOpen(false)} />
        </div>
      ) : null}

      {/* Main Content Area */}
      <div className="flex-1 min-w-0 flex flex-col">
        <header className="sticky top-0 z-20 h-16 bg-white border-b border-slate-200 px-4 sm:px-6 flex items-center justify-between gap-4 no-print">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              className="lg:hidden p-2 text-slate-600 hover:text-slate-900 rounded-lg border border-slate-200"
              aria-label="Open navigation"
            >
              <Menu className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={() => (section === 'dashboard' ? onBackToStore() : setSection('dashboard'))}
              className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-semibold text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-lg whitespace-nowrap shrink-0"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              Back
            </button>
            <div className="text-sm font-medium text-slate-500 truncate">
              Admin <span className="mx-1.5 text-slate-300">/</span>
              <span className="font-bold text-slate-900">{activeLabel}</span>
            </div>
          </div>

          <div className="flex items-center gap-2.5 shrink-0">
            <button
              type="button"
              onClick={refreshAllAdminData}
              className="p-2 text-slate-600 hover:text-slate-900 border border-slate-200 rounded-lg"
              title="Refresh live Firestore data"
            >
              <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} />
            </button>

            <div className="relative">
              <button
                type="button"
                onClick={() => setNotifOpen((o) => !o)}
                className="relative p-2 text-slate-600 hover:text-slate-900 border border-slate-200 rounded-lg"
                aria-label="Admin notifications"
              >
                <Bell className="w-4 h-4" />
                {notifications.length > 0 ? (
                  <span className="absolute -top-1 -right-1 min-w-[18px] h-[18px] px-1 text-[10px] font-bold font-mono-num bg-red-600 text-white rounded-full flex items-center justify-center">
                    {notifications.length}
                  </span>
                ) : null}
              </button>

              {notifOpen ? (
                <div className="absolute right-0 mt-2 w-80 bg-white border border-slate-200 rounded-xl shadow-lg z-40 overflow-hidden">
                  <div className="px-4 py-3 border-b border-slate-100 flex items-center justify-between">
                    <span className="text-xs font-bold text-slate-900">
                      Live Alerts ({notifications.length})
                    </span>
                    <button
                      type="button"
                      onClick={() => setNotifOpen(false)}
                      className="text-xs text-slate-400 hover:text-slate-700"
                    >
                      Close
                    </button>
                  </div>
                  <div className="max-h-80 overflow-y-auto divide-y divide-slate-100">
                    {notifications.length === 0 ? (
                      <p className="p-5 text-xs text-slate-500 text-center">No unread alerts.</p>
                    ) : (
                      notifications.map((n) => (
                        <button
                          key={n.id}
                          type="button"
                          onClick={async () => {
                            await markNotificationRead(n.id);
                            setNotifOpen(false);
                            if (n.type === 'appointment' || n.type === 'cancellation') setSection('appointments');
                            else if (n.type === 'order') setSection('orders');
                            else if (n.type === 'prescription') setSection('prescriptions');
                          }}
                          className="w-full text-left p-3.5 hover:bg-slate-50 transition-colors"
                        >
                          <p className="text-xs font-semibold text-slate-900">{n.title}</p>
                          <p className="text-[11px] text-slate-600 mt-0.5">{n.message}</p>
                          <p className="text-[10px] text-slate-400 mt-1">{formatTimestamp(n.createdAt)}</p>
                        </button>
                      ))
                    )}
                  </div>
                </div>
              ) : null}
            </div>

            <button
              type="button"
              onClick={logout}
              className="px-3 py-1.5 text-xs font-semibold text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-lg whitespace-nowrap"
            >
              Sign Out
            </button>
          </div>
        </header>

        {/* Live Real-Time Toast Notification Popup */}
        {liveToast ? (
          <div className="fixed bottom-5 right-5 z-50 max-w-sm w-[calc(100vw-2.5rem)] bg-slate-900 text-white border border-emerald-500 rounded-xl shadow-2xl p-4 space-y-2.5 no-print">
            <div className="flex items-start justify-between gap-2">
              <div className="flex items-center gap-2 text-emerald-400">
                <Bell className="w-4 h-4 shrink-0" />
                <span className="text-xs font-bold uppercase tracking-wide">New Booking Alert</span>
              </div>
              <button
                type="button"
                onClick={() => setLiveToast(null)}
                className="text-slate-400 hover:text-white"
                aria-label="Dismiss alert"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div>
              <p className="text-sm font-bold">{liveToast.title}</p>
              <p className="text-xs text-slate-300 mt-0.5 leading-relaxed">{liveToast.message}</p>
            </div>
            <div className="flex items-center gap-2 pt-1">
              <button
                type="button"
                onClick={async () => {
                  await markNotificationRead(liveToast.id);
                  if (liveToast.type === 'appointment' || liveToast.type === 'cancellation') {
                    setSection('appointments');
                  } else if (liveToast.type === 'order') {
                    setSection('orders');
                  } else if (liveToast.type === 'prescription') {
                    setSection('prescriptions');
                  }
                  setLiveToast(null);
                }}
                className="px-3 py-1.5 text-xs font-semibold text-slate-900 bg-emerald-400 hover:bg-emerald-300 rounded-lg"
              >
                Open Now
              </button>
              <button
                type="button"
                onClick={async () => {
                  await markNotificationRead(liveToast.id);
                  setLiveToast(null);
                }}
                className="px-3 py-1.5 text-xs font-medium text-slate-300 hover:text-white"
              >
                Mark Read
              </button>
            </div>
          </div>
        ) : null}

        <main className="p-4 sm:p-6 max-w-[1440px] w-full mx-auto space-y-6">
          {/* Persistent Unread Notifications Alert Bar so Owner Never Misses a Booking */}
          {notifications.length > 0 ? (
            <div className="p-3.5 bg-emerald-50 border border-emerald-200 rounded-xl flex flex-wrap items-center justify-between gap-3 no-print">
              <div className="flex items-center gap-2.5 min-w-0">
                <Bell className="w-4 h-4 text-emerald-700 shrink-0" />
                <div className="text-xs min-w-0">
                  <p className="font-bold text-emerald-950 truncate">
                    {notifications.length} New Notification{notifications.length > 1 ? 's' : ''} — {notifications[0].title}
                  </p>
                  <p className="text-emerald-800 truncate">{notifications[0].message}</p>
                </div>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={async () => {
                    const top = notifications[0];
                    await markNotificationRead(top.id);
                    if (top.type === 'appointment' || top.type === 'cancellation') setSection('appointments');
                    else if (top.type === 'order') setSection('orders');
                    else if (top.type === 'prescription') setSection('prescriptions');
                  }}
                  className="px-3 py-1.5 text-xs font-semibold text-white bg-emerald-700 hover:bg-emerald-800 rounded-lg"
                >
                  View Details
                </button>
                <button
                  type="button"
                  onClick={() => setNotifOpen(true)}
                  className="px-3 py-1.5 text-xs font-semibold text-emerald-800 bg-white border border-emerald-300 hover:bg-emerald-100 rounded-lg"
                >
                  All Alerts ({notifications.length})
                </button>
              </div>
            </div>
          ) : null}
          {/* ==================== DASHBOARD ==================== */}
          {section === 'dashboard' ? (
            <div className="space-y-6">
              {medicines.length === 0 && doctors.length === 0 ? (
                <div className="bg-white border border-emerald-200 rounded-xl p-6 flex flex-wrap items-center justify-between gap-4">
                  <div>
                    <h2 className="text-base font-bold text-slate-900">Your Pharmacy Database is Ready</h2>
                    <p className="text-xs text-slate-600 mt-1">
                      Firestore is connected and currently empty. You can add items manually across the sidebar or initialize a starter Bahanaga pharmacy catalog (categories, sample medicines, batches, and 2 visiting doctors).
                    </p>
                    {initError ? (
                      <p className="text-xs text-red-700 font-medium mt-2">{initError}</p>
                    ) : null}
                  </div>
                  <button
                    type="button"
                    disabled={initBusy}
                    onClick={async () => {
                      setInitBusy(true);
                      setInitError('');
                      try {
                        await initializePharmacyCatalog(profile?.name || user.displayName || 'Admin');
                        await refreshAllAdminData();
                      } catch (err) {
                        setInitError(
                          err instanceof Error ? err.message : 'Unable to initialize starter catalog.'
                        );
                      } finally {
                        setInitBusy(false);
                      }
                    }}
                    className="px-4 py-2.5 text-xs font-semibold text-white bg-emerald-700 hover:bg-emerald-800 rounded-lg whitespace-nowrap disabled:opacity-50"
                  >
                    {initBusy ? 'Initializing...' : 'Initialize Starter Pharmacy Catalog'}
                  </button>
                </div>
              ) : null}

              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
                <div className="bg-white border border-slate-200 rounded-xl p-5">
                  <p className="text-xs text-slate-500">Realized Revenue</p>
                  <p className="text-2xl font-bold font-mono-num text-emerald-700 mt-1">
                    {formatINR(dashboardMetrics.realizedSales)}
                  </p>
                  <p className="text-[11px] text-slate-500 mt-1">
                    {orders.length} orders · {bills.length} POS bills
                  </p>
                </div>
                <div className="bg-white border border-slate-200 rounded-xl p-5">
                  <p className="text-xs text-slate-500">Today&apos;s Doctor Tokens</p>
                  <p className="text-2xl font-bold font-mono-num text-slate-900 mt-1">
                    {dashboardMetrics.todaysTokens}
                  </p>
                  <p className="text-[11px] text-slate-500 mt-1">
                    {doctors.length} verified doctors · {appointments.length} total bookings
                  </p>
                </div>
                <div className="bg-white border border-slate-200 rounded-xl p-5">
                  <p className="text-xs text-slate-500">Pending Reviews & Orders</p>
                  <p className="text-2xl font-bold font-mono-num text-amber-700 mt-1">
                    {dashboardMetrics.pendingOrders} / {dashboardMetrics.pendingRx} Rx
                  </p>
                  <p className="text-[11px] text-slate-500 mt-1">
                    {dashboardMetrics.pendingUpi} pending UPI verifications
                  </p>
                </div>
                <div className="bg-white border border-slate-200 rounded-xl p-5">
                  <p className="text-xs text-slate-500">Inventory & Expiry Alerts</p>
                  <p className="text-2xl font-bold font-mono-num text-red-700 mt-1">
                    {dashboardMetrics.expiredCount} Exp · {dashboardMetrics.lowStockCount} Low
                  </p>
                  <p className="text-[11px] text-slate-500 mt-1">
                    {dashboardMetrics.nearExpiryCount} batches nearing expiry
                  </p>
                </div>
              </div>

              <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
                <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
                  <div className="px-5 py-3.5 border-b border-slate-200 flex items-center justify-between">
                    <h3 className="text-sm font-bold text-slate-900">Recent Appointments</h3>
                    <button
                      type="button"
                      onClick={() => setSection('appointments')}
                      className="text-xs font-semibold text-emerald-700 hover:underline"
                    >
                      Manage All
                    </button>
                  </div>
                  <div className="divide-y divide-slate-100 text-xs">
                    {appointments.length === 0 ? (
                      <p className="p-6 text-center text-slate-500">No appointments booked yet.</p>
                    ) : (
                      appointments.slice(0, 6).map((a) => (
                        <div key={a.id} className="px-5 py-3 flex items-center justify-between gap-3">
                          <div>
                            <p className="font-semibold text-slate-900">
                              <span className="font-mono-num text-emerald-700 mr-1.5">{a.tokenCode}</span>
                              {a.patientName}
                            </p>
                            <p className="text-[11px] text-slate-500">
                              {a.doctorName} · {a.visitDate} ({a.timeSlot})
                            </p>
                          </div>
                          <span className="capitalize font-medium text-slate-700">
                            {a.status.replace(/_/g, ' ')}
                          </span>
                        </div>
                      ))
                    )}
                  </div>
                </div>

                <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
                  <div className="px-5 py-3.5 border-b border-slate-200 flex items-center justify-between">
                    <h3 className="text-sm font-bold text-slate-900">Recent Orders</h3>
                    <button
                      type="button"
                      onClick={() => setSection('orders')}
                      className="text-xs font-semibold text-emerald-700 hover:underline"
                    >
                      Manage All
                    </button>
                  </div>
                  <div className="divide-y divide-slate-100 text-xs">
                    {orders.length === 0 ? (
                      <p className="p-6 text-center text-slate-500">No customer orders placed yet.</p>
                    ) : (
                      orders.slice(0, 6).map((o) => (
                        <div key={o.id} className="px-5 py-3 flex items-center justify-between gap-3">
                          <div>
                            <p className="font-semibold text-slate-900 font-mono-num">
                              {o.orderNumber} · {o.customerName}
                            </p>
                            <p className="text-[11px] text-slate-500">
                              {o.paymentMethod.toUpperCase()} ({o.paymentStatus}) · {o.orderStatus.replace(/_/g, ' ')}
                            </p>
                          </div>
                          <span className="font-mono-num font-bold text-slate-900">{formatINR(o.totalAmount)}</span>
                        </div>
                      ))
                    )}
                  </div>
                </div>
              </div>
            </div>
          ) : null}

          {section === 'medicines' ||
          section === 'categories' ||
          section === 'doctors' ||
          section === 'doctor_schedules' ||
          section === 'appointments' ||
          section === 'token_queue' ? (
            <AdminCatalogClinic
              section={section}
              categories={categories}
              medicines={medicines}
              doctors={doctors}
              schedules={schedules}
              appointments={appointments}
              suppliers={suppliers}
              onRefresh={refreshAllAdminData}
            />
          ) : null}

          {section === 'orders' ||
          section === 'order_tracking' ||
          section === 'prescriptions' ||
          section === 'customers' ||
          section === 'delivery_staff' ||
          section === 'deliveries' ? (
            <AdminOperations
              section={section}
              orders={orders}
              prescriptions={prescriptions}
              customers={customers}
              deliveryStaff={deliveryStaff}
              deliveries={deliveries}
              adminName={profile?.name || user.displayName || 'Pharmacist Admin'}
              onRefresh={refreshAllAdminData}
            />
          ) : null}

          {section === 'inventory' ||
          section === 'batches' ||
          section === 'expiry_alerts' ||
          section === 'suppliers' ||
          section === 'purchases' ? (
            <AdminInventorySupply
              section={section}
              medicines={medicines}
              batches={batches}
              suppliers={suppliers}
              purchases={purchases}
              settings={settings}
              onRefresh={refreshAllAdminData}
            />
          ) : null}

          {section === 'store_media' ? (
            <AdminStoreMedia
              settings={settings}
              galleryPhotos={galleryPhotos}
              onRefresh={refreshAllAdminData}
            />
          ) : null}

          {section === 'admin_users' ? (
            <AdminAccessManager
              adminEmails={adminEmails}
              isPrimaryOwner={isPrimaryOwner}
              currentUserEmail={user.email || ''}
              onRefresh={refreshAllAdminData}
            />
          ) : null}

          {section === 'normal_billing' ||
          section === 'gst_billing' ||
          section === 'upi_payments' ||
          section === 'manual_qr' ||
          section === 'expenses' ||
          section === 'income_reports' ||
          section === 'sales_reports' ||
          section === 'settings' ? (
            <AdminFinanceSettings
              section={section}
              medicines={medicines}
              orders={orders}
              bills={bills}
              appointments={appointments}
              payments={payments}
              purchases={purchases}
              expenses={expenses}
              settings={settings}
              integrations={integrations}
              adminUid={user.uid}
              onRefresh={refreshAllAdminData}
            />
          ) : null}
        </main>
      </div>
    </div>
  );
}
