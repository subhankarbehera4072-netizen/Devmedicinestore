import React, { useEffect, useMemo, useState } from 'react';
import { Plus, Printer, QrCode, RefreshCw, Save, Trash2 } from 'lucide-react';
import {
  createDocument,
  removeDocument,
  saveStoreSettings,
  syncOrderTracking,
  updateDocument,
} from '../../lib/firestoreService';
import {
  buildUpiIntentUrl,
  cleanStr,
  formatINR,
  formatTimestamp,
  generateCode,
  isExpiredDate,
  todayISO,
} from '../../lib/utils';
import type {
  Appointment,
  Bill,
  BillItem,
  Expense,
  Medicine,
  Order,
  PaymentRequest,
  Purchase,
  StoreSettings,
} from '../../types';
import type { IntegrationStatus } from '../../context/AppContext';
import { UpiPaymentPanel } from '../UpiPaymentPanel';

interface AdminFinanceSettingsProps {
  section:
    | 'normal_billing'
    | 'gst_billing'
    | 'upi_payments'
    | 'manual_qr'
    | 'expenses'
    | 'income_reports'
    | 'sales_reports'
    | 'settings';
  medicines: Medicine[];
  orders: Order[];
  bills: Bill[];
  appointments: Appointment[];
  payments: PaymentRequest[];
  purchases: Purchase[];
  expenses: Expense[];
  settings: StoreSettings;
  integrations: IntegrationStatus;
  adminUid: string;
  onRefresh: () => Promise<void>;
}

export function AdminFinanceSettings({
  section,
  medicines,
  orders,
  bills,
  appointments,
  payments,
  purchases,
  expenses,
  settings,
  integrations,
  adminUid,
  onRefresh,
}: AdminFinanceSettingsProps) {
  const [msg, setMsg] = useState('');

  // Billing POS state
  const [billCustomerName, setBillCustomerName] = useState('');
  const [billCustomerPhone, setBillCustomerPhone] = useState('');
  const [billCustomerGstin, setBillCustomerGstin] = useState('');
  const [billMedId, setBillMedId] = useState('');
  const [billQty, setBillQty] = useState('1');
  const [billDiscount, setBillDiscount] = useState('0');
  const [billPayMethod, setBillPayMethod] = useState<'cash' | 'upi' | 'card'>('cash');
  const [billItems, setBillItems] = useState<BillItem[]>([]);
  const [printedBill, setPrintedBill] = useState<Bill | null>(null);
  const [activeBillUpi, setActiveBillUpi] = useState<{
    referenceId: string;
    amount: number;
    upiIntentUrl: string;
  } | null>(null);

  // Manual QR Generator state
  const [qrCustomer, setQrCustomer] = useState('');
  const [qrPhone, setQrPhone] = useState('');
  const [qrAmount, setQrAmount] = useState('');
  const [qrNote, setQrNote] = useState('');
  const [generatedManualQr, setGeneratedManualQr] = useState<{
    referenceId: string;
    amount: number;
    upiIntentUrl: string;
    customerName: string;
  } | null>(null);

  // UPI Reconciliation UTR Map
  const [utrMap, setUtrMap] = useState<Record<string, string>>({});

  // Expense Form
  const [expForm, setExpForm] = useState({
    title: '',
    category: 'Electricity & Rent',
    amount: '',
    expenseDate: todayISO(),
    paymentMode: 'Cash',
    vendor: '',
    notes: '',
  });

  // Date filter for reports
  const [reportFrom, setReportFrom] = useState(() => {
    const d = new Date();
    d.setDate(1);
    return d.toISOString().slice(0, 10);
  });
  const [reportTo, setReportTo] = useState(todayISO());

  // Settings Form
  const [setForm, setSetForm] = useState<Omit<StoreSettings, 'updatedAt'>>({
    storeName: settings.storeName,
    tagline: settings.tagline || '',
    phone: settings.phone,
    whatsappAdminNumber: settings.whatsappAdminNumber || '',
    email: settings.email || '',
    address: settings.address,
    gstin: settings.gstin || '',
    drugLicenseNo: settings.drugLicenseNo || '',
    upiId: settings.upiId,
    upiMerchantName: settings.upiMerchantName,
    deliveryFee: settings.deliveryFee,
    freeDeliveryAbove: settings.freeDeliveryAbove,
    lowStockThreshold: settings.lowStockThreshold,
    nearExpiryDays: settings.nearExpiryDays,
    openHours: settings.openHours || '',
  });

  useEffect(() => {
    setSetForm({
      storeName: settings.storeName,
      tagline: settings.tagline || '',
      phone: settings.phone,
      whatsappAdminNumber: settings.whatsappAdminNumber || '',
      email: settings.email || '',
      address: settings.address,
      gstin: settings.gstin || '',
      drugLicenseNo: settings.drugLicenseNo || '',
      upiId: settings.upiId,
      upiMerchantName: settings.upiMerchantName,
      deliveryFee: settings.deliveryFee,
      freeDeliveryAbove: settings.freeDeliveryAbove,
      lowStockThreshold: settings.lowStockThreshold,
      nearExpiryDays: settings.nearExpiryDays,
      openHours: settings.openHours || '',
    });
  }, [settings]);

  const notify = (text: string) => {
    setMsg(text);
    setTimeout(() => setMsg(''), 3500);
  };

  // ==================== BILLING (NORMAL & GST) ====================
  const isGstMode = section === 'gst_billing';

  const handleAddBillItem = () => {
    const med = medicines.find((m) => m.id === billMedId);
    if (!med) return;
    if (med.hasExpiredBatch || isExpiredDate(med.nearestExpiry)) {
      notify(`Blocked: ${med.name} has an expired batch and cannot be billed.`);
      return;
    }
    const qty = Math.max(1, Number(billQty) || 1);
    if (med.availableStock < qty) {
      notify(`Insufficient stock for ${med.name} (${med.availableStock} available).`);
      return;
    }
    const rate = med.sellingPrice;
    const lineGross = rate * qty;
    const gstRate = isGstMode ? med.gstRate : 0;
    const taxable = gstRate > 0 ? lineGross / (1 + gstRate / 100) : lineGross;
    const taxAmount = lineGross - taxable;

    setBillItems((prev) => [
      ...prev,
      {
        medicineId: med.id,
        name: med.name,
        hsnCode: med.hsnCode || '3004',
        quantity: qty,
        unitPrice: rate,
        gstRate,
        taxAmount: Number(taxAmount.toFixed(2)),
        total: Number(lineGross.toFixed(2)),
      },
    ]);
    setBillQty('1');
  };

  const billTotals = useMemo(() => {
    let subtotal = 0;
    let gstAmount = 0;
    for (const it of billItems) {
      subtotal += it.total - it.taxAmount;
      gstAmount += it.taxAmount;
    }
    const discount = Math.max(0, Number(billDiscount) || 0);
    const totalAmount = Math.max(0, subtotal + gstAmount - discount);
    return {
      subtotal: Number(subtotal.toFixed(2)),
      gstAmount: Number(gstAmount.toFixed(2)),
      cgstAmount: Number((gstAmount / 2).toFixed(2)),
      sgstAmount: Number((gstAmount / 2).toFixed(2)),
      discount,
      totalAmount: Number(totalAmount.toFixed(2)),
    };
  }, [billItems, billDiscount]);

  const handleCreateBill = async (e: React.FormEvent) => {
    e.preventDefault();
    if (billItems.length === 0) {
      notify('Add at least one medicine to generate a bill.');
      return;
    }
    const billNumber = generateCode(isGstMode ? 'GST' : 'INV');
    let paymentRequestId = '';
    let upiIntentUrl = '';

    if (billPayMethod === 'upi') {
      upiIntentUrl = buildUpiIntentUrl({
        upiId: settings.upiId,
        merchantName: settings.upiMerchantName,
        amount: billTotals.totalAmount,
        note: `Bill ${billNumber}`,
        txRef: billNumber,
      });
      paymentRequestId = await createDocument('paymentRequests', {
        referenceType: 'billing',
        referenceId: billNumber,
        customerUid: adminUid,
        customerName: cleanStr(billCustomerName || 'Walk-in Customer', 120),
        customerPhone: cleanStr(billCustomerPhone, 20),
        amount: billTotals.totalAmount,
        upiId: settings.upiId,
        merchantName: settings.upiMerchantName,
        upiIntentUrl,
        status: 'pending',
        verifiedByWebhook: false,
        notes: `${isGstMode ? 'GST' : 'Normal'} Bill ${billNumber}`,
      });
      setActiveBillUpi({ referenceId: paymentRequestId, amount: billTotals.totalAmount, upiIntentUrl });
    } else {
      setActiveBillUpi(null);
    }

    const billPayload = {
      billNumber,
      billType: isGstMode ? ('gst' as const) : ('normal' as const),
      customerName: cleanStr(billCustomerName || 'Walk-in Customer', 120),
      customerPhone: cleanStr(billCustomerPhone, 20),
      customerGstin: isGstMode ? cleanStr(billCustomerGstin, 25) : '',
      items: billItems,
      subtotal: billTotals.subtotal,
      cgstAmount: isGstMode ? billTotals.cgstAmount : 0,
      sgstAmount: isGstMode ? billTotals.sgstAmount : 0,
      gstAmount: billTotals.gstAmount,
      discount: billTotals.discount,
      totalAmount: billTotals.totalAmount,
      paymentMethod: billPayMethod,
      paymentStatus: billPayMethod === 'upi' ? ('pending' as const) : ('paid' as const),
      paymentRequestId,
    };

    const billId = await createDocument('bills', billPayload);

    // Deduct sold quantity from medicine stock
    for (const item of billItems) {
      const med = medicines.find((m) => m.id === item.medicineId);
      if (med) {
        await updateDocument('medicines', med.id, {
          availableStock: Math.max(0, med.availableStock - item.quantity),
        });
      }
    }

    setPrintedBill({ id: billId, ...billPayload });
    setBillItems([]);
    setBillCustomerName('');
    setBillCustomerPhone('');
    setBillCustomerGstin('');
    setBillDiscount('0');
    notify(`${isGstMode ? 'GST' : 'Normal'} Invoice ${billNumber} saved.`);
    await onRefresh();
  };

  // ==================== MANUAL QR GENERATOR ====================
  const handleGenerateManualQr = async (e: React.FormEvent) => {
    e.preventDefault();
    const amt = Number(qrAmount);
    if (!Number.isFinite(amt) || amt <= 0) {
      notify('Enter a valid amount greater than Rs.0.');
      return;
    }
    const refCode = generateCode('QR');
    const upiIntentUrl = buildUpiIntentUrl({
      upiId: settings.upiId,
      merchantName: settings.upiMerchantName,
      amount: amt,
      note: qrNote.trim() || `Counter Payment ${refCode}`,
      txRef: refCode,
    });

    const payId = await createDocument('paymentRequests', {
      referenceType: 'manual_qr',
      referenceId: refCode,
      customerUid: adminUid,
      customerName: cleanStr(qrCustomer || 'Walk-in Counter Customer', 120),
      customerPhone: cleanStr(qrPhone, 20),
      amount: Number(amt.toFixed(2)),
      upiId: settings.upiId,
      merchantName: settings.upiMerchantName,
      upiIntentUrl,
      status: 'pending',
      verifiedByWebhook: false,
      notes: cleanStr(qrNote || 'Manual Counter Payment QR', 300),
    });

    setGeneratedManualQr({
      referenceId: payId,
      amount: amt,
      upiIntentUrl,
      customerName: qrCustomer || 'Walk-in Counter Customer',
    });
    notify('Tracked UPI Payment QR generated and saved to Firestore.');
    await onRefresh();
  };

  // ==================== UPI RECONCILIATION ====================
  const handleCheckWebhookForPayment = async (pay: PaymentRequest) => {
    const res = await fetch(`/api/payments/verify-status/${encodeURIComponent(pay.id)}`);
    if (!res.ok) return;
    const data = (await res.json()) as {
      status: PaymentRequest['status'];
      verifiedByWebhook: boolean;
      gatewayPaymentId?: string;
      utrNumber?: string;
    };
    if (data.verifiedByWebhook && data.status !== pay.status) {
      await updateDocument('paymentRequests', pay.id, {
        status: data.status,
        verifiedByWebhook: true,
        gatewayPaymentId: data.gatewayPaymentId || '',
        utrNumber: data.utrNumber || '',
      });
      if (pay.referenceType === 'order') {
        await updateDocument('orders', pay.referenceId, { paymentStatus: data.status });
        const matched = orders.find((o) => o.id === pay.referenceId);
        if (matched) {
          await syncOrderTracking(matched, { paymentStatus: data.status }).catch(() => {});
        }
      }
      if (pay.referenceType === 'appointment') {
        await updateDocument('appointments', pay.referenceId, { paymentStatus: data.status }).catch(() => {});
      }
      notify(`Payment ${pay.id} synced from verified gateway webhook (${data.status}).`);
      await onRefresh();
    } else {
      notify(`Gateway webhook status for ${pay.id}: ${data.status} (verified: ${data.verifiedByWebhook ? 'yes' : 'no'}).`);
    }
  };

  const handleUpdatePaymentStatus = async (
    pay: PaymentRequest,
    nextStatus: PaymentRequest['status']
  ) => {
    const utr = cleanStr(utrMap[pay.id] || pay.utrNumber || '', 64);
    if (nextStatus === 'paid' && !utr) {
      notify('Enter verified Bank UTR / RRN reference before reconciling as Paid.');
      return;
    }
    await updateDocument('paymentRequests', pay.id, {
      status: nextStatus,
      utrNumber: utr,
    });
    if (pay.referenceType === 'order') {
      const targetOrder = orders.find((o) => o.id === pay.referenceId);
      if (targetOrder) {
        await updateDocument('orders', targetOrder.id, { paymentStatus: nextStatus });
        await syncOrderTracking(targetOrder, { paymentStatus: nextStatus }).catch(() => {});
      }
    }
    if (pay.referenceType === 'appointment') {
      const targetAppt = appointments.find((a) => a.id === pay.referenceId);
      if (targetAppt) {
        await updateDocument('appointments', targetAppt.id, { paymentStatus: nextStatus });
      }
    }
    if (pay.referenceType === 'billing') {
      const targetBill = bills.find((b) => b.paymentRequestId === pay.id);
      if (targetBill) {
        await updateDocument('bills', targetBill.id, { paymentStatus: nextStatus });
      }
    }
    notify(`Payment status updated to ${nextStatus}.`);
    await onRefresh();
  };

  // ==================== REPORTS ====================
  const reportData = useMemo(() => {
    const inRange = (dateStr?: string) => {
      if (!dateStr) return true;
      const d = dateStr.slice(0, 10);
      return (!reportFrom || d >= reportFrom) && (!reportTo || d <= reportTo);
    };

    const tsToIso = (ts?: { toDate?: () => Date }) =>
      ts?.toDate ? ts.toDate().toISOString().slice(0, 10) : todayISO();

    const paidOrders = orders.filter(
      (o) => o.orderStatus !== 'cancelled' && (o.paymentStatus === 'paid' || o.orderStatus === 'delivered') && inRange(tsToIso(o.createdAt))
    );
    const paidBills = bills.filter(
      (b) => b.paymentStatus === 'paid' && inRange(tsToIso(b.createdAt))
    );
    const paidAppts = appointments.filter(
      (a) => a.paymentStatus === 'paid' && a.status !== 'cancelled' && inRange(a.visitDate)
    );
    const rangePurchases = purchases.filter((p) => inRange(p.purchaseDate));
    const rangeExpenses = expenses.filter((e) => inRange(e.expenseDate));

    const onlineRevenue = paidOrders.reduce((s, o) => s + o.totalAmount, 0);
    const counterRevenue = paidBills.reduce((s, b) => s + b.totalAmount, 0);
    const consultationRevenue = paidAppts.reduce((s, a) => s + a.consultationFee, 0);
    const totalIncome = onlineRevenue + counterRevenue + consultationRevenue;

    const totalPurchases = rangePurchases.reduce((s, p) => s + p.totalAmount, 0);
    const totalExpenses = rangeExpenses.reduce((s, e) => s + e.amount, 0);
    const netProfit = totalIncome - totalPurchases - totalExpenses;

    const gstCollected =
      paidOrders.reduce((s, o) => s + o.gstAmount, 0) +
      paidBills.reduce((s, b) => s + b.gstAmount, 0);

    const upiSales =
      paidOrders.filter((o) => o.paymentMethod === 'upi').reduce((s, o) => s + o.totalAmount, 0) +
      paidBills.filter((b) => b.paymentMethod === 'upi').reduce((s, b) => s + b.totalAmount, 0);

    const cashCodSales =
      paidOrders.filter((o) => o.paymentMethod === 'cod').reduce((s, o) => s + o.totalAmount, 0) +
      paidBills.filter((b) => b.paymentMethod === 'cash').reduce((s, b) => s + b.totalAmount, 0);

    // Top selling medicines
    const medSales = new Map<string, { name: string; qty: number; revenue: number }>();
    for (const o of paidOrders) {
      for (const i of o.items) {
        const cur = medSales.get(i.medicineId) || { name: i.name, qty: 0, revenue: 0 };
        cur.qty += i.quantity;
        cur.revenue += i.total;
        medSales.set(i.medicineId, cur);
      }
    }
    for (const b of paidBills) {
      for (const i of b.items) {
        const cur = medSales.get(i.medicineId) || { name: i.name, qty: 0, revenue: 0 };
        cur.qty += i.quantity;
        cur.revenue += i.total;
        medSales.set(i.medicineId, cur);
      }
    }
    const topMedicines = Array.from(medSales.values()).sort((a, b) => b.revenue - a.revenue).slice(0, 10);

    return {
      onlineRevenue,
      counterRevenue,
      consultationRevenue,
      totalIncome,
      totalPurchases,
      totalExpenses,
      netProfit,
      gstCollected,
      upiSales,
      cashCodSales,
      topMedicines,
      orderCount: paidOrders.length,
      billCount: paidBills.length,
      apptCount: paidAppts.length,
    };
  }, [orders, bills, appointments, purchases, expenses, reportFrom, reportTo]);

  return (
    <div className="space-y-6">
      {msg ? (
        <div className="p-3 text-xs font-medium text-emerald-900 bg-emerald-50 border border-emerald-200 rounded-lg no-print">
          {msg}
        </div>
      ) : null}

      {/* ==================== NORMAL BILLING & GST BILLING ==================== */}
      {section === 'normal_billing' || section === 'gst_billing' ? (
        <>
          <form onSubmit={handleCreateBill} className="bg-white border border-slate-200 rounded-xl p-5 space-y-4 no-print">
            <h2 className="text-base font-bold text-slate-900">
              {isGstMode ? 'Create Tax Invoice (GST Billing)' : 'Create Counter Invoice (Normal Billing)'}
            </h2>
            <div className="grid grid-cols-1 sm:grid-cols-4 gap-3">
              <input
                required
                placeholder="Customer Name *"
                value={billCustomerName}
                onChange={(e) => setBillCustomerName(e.target.value)}
                className="px-3 py-2 text-xs border border-slate-300 rounded-lg"
              />
              <input
                placeholder="Mobile Number"
                value={billCustomerPhone}
                onChange={(e) => setBillCustomerPhone(e.target.value)}
                className="px-3 py-2 text-xs border border-slate-300 rounded-lg"
              />
              {isGstMode ? (
                <input
                  placeholder="Customer GSTIN (Optional)"
                  value={billCustomerGstin}
                  onChange={(e) => setBillCustomerGstin(e.target.value)}
                  className="px-3 py-2 text-xs border border-slate-300 rounded-lg"
                />
              ) : null}
              <select
                value={billPayMethod}
                onChange={(e) => setBillPayMethod(e.target.value as 'cash' | 'upi' | 'card')}
                className="px-3 py-2 text-xs border border-slate-300 rounded-lg bg-white"
              >
                <option value="cash">Cash</option>
                <option value="upi">UPI (Generates Merchant QR)</option>
                <option value="card">Card</option>
              </select>
            </div>

            <div className="p-4 bg-slate-50 border border-slate-200 rounded-lg space-y-3">
              <div className="grid grid-cols-1 sm:grid-cols-12 gap-2">
                <select
                  value={billMedId}
                  onChange={(e) => setBillMedId(e.target.value)}
                  className="sm:col-span-6 px-3 py-2 text-xs border border-slate-300 rounded-lg bg-white"
                >
                  <option value="">Select Medicine (Expired stock blocked)</option>
                  {medicines.map((m) => {
                    const exp = Boolean(m.hasExpiredBatch) || isExpiredDate(m.nearestExpiry);
                    return (
                      <option key={m.id} value={m.id} disabled={exp || m.availableStock <= 0}>
                        {m.name} — {formatINR(m.sellingPrice)} (Stock: {m.availableStock}){exp ? ' [EXPIRED]' : ''}
                      </option>
                    );
                  })}
                </select>
                <input
                  type="number"
                  min={1}
                  value={billQty}
                  onChange={(e) => setBillQty(e.target.value)}
                  placeholder="Qty"
                  className="sm:col-span-2 px-3 py-2 text-xs border border-slate-300 rounded-lg bg-white"
                />
                <input
                  type="number"
                  min={0}
                  step="0.01"
                  value={billDiscount}
                  onChange={(e) => setBillDiscount(e.target.value)}
                  placeholder="Discount (Rs)"
                  className="sm:col-span-2 px-3 py-2 text-xs border border-slate-300 rounded-lg bg-white"
                />
                <button
                  type="button"
                  onClick={handleAddBillItem}
                  className="sm:col-span-2 px-3 py-2 text-xs font-semibold text-white bg-slate-900 hover:bg-slate-800 rounded-lg"
                >
                  Add Item
                </button>
              </div>

              {billItems.length > 0 ? (
                <div className="divide-y divide-slate-200 text-xs pt-2">
                  {billItems.map((it, idx) => (
                    <div key={`${it.medicineId}-${idx}`} className="py-1.5 flex items-center justify-between gap-4">
                      <span>
                        <strong>{it.name}</strong> × {it.quantity} @ {formatINR(it.unitPrice)}
                        {isGstMode ? ` (HSN ${it.hsnCode} · GST ${it.gstRate}%)` : ''}
                      </span>
                      <div className="flex items-center gap-3">
                        <span className="font-mono-num font-semibold">{formatINR(it.total)}</span>
                        <button
                          type="button"
                          onClick={() => setBillItems((p) => p.filter((_, i) => i !== idx))}
                          className="text-red-600"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              ) : null}
            </div>

            <div className="flex flex-wrap items-center justify-between gap-4 pt-2 border-t border-slate-100">
              <div className="text-xs text-slate-600 space-x-4 font-mono-num">
                <span>Subtotal: <strong>{formatINR(billTotals.subtotal)}</strong></span>
                {isGstMode ? (
                  <>
                    <span>CGST: <strong>{formatINR(billTotals.cgstAmount)}</strong></span>
                    <span>SGST: <strong>{formatINR(billTotals.sgstAmount)}</strong></span>
                  </>
                ) : null}
                <span>Total: <strong className="text-base text-slate-900">{formatINR(billTotals.totalAmount)}</strong></span>
              </div>
              <button
                type="submit"
                className="inline-flex items-center gap-1.5 px-5 py-2.5 text-xs font-semibold text-white bg-emerald-700 hover:bg-emerald-800 rounded-lg"
              >
                <Plus className="w-3.5 h-3.5" />
                Generate & Save Invoice
              </button>
            </div>
          </form>

          {activeBillUpi ? (
            <div className="no-print">
              <UpiPaymentPanel
                referenceId={activeBillUpi.referenceId}
                amount={activeBillUpi.amount}
                upiId={settings.upiId}
                merchantName={settings.upiMerchantName}
                upiIntentUrl={activeBillUpi.upiIntentUrl}
                status="pending"
              />
            </div>
          ) : null}

          {printedBill ? (
            <div className="bg-white border border-slate-300 rounded-xl p-6 space-y-4">
              <div className="flex items-start justify-between border-b border-slate-200 pb-4">
                <div>
                  <h3 className="text-lg font-bold text-slate-900">{settings.storeName}</h3>
                  <p className="text-xs text-slate-600">{settings.address}</p>
                  <p className="text-xs text-slate-600 font-mono-num">
                    Phone: {settings.phone} · DL: {settings.drugLicenseNo}
                    {printedBill.billType === 'gst' ? ` · GSTIN: ${settings.gstin}` : ''}
                  </p>
                </div>
                <div className="text-right">
                  <p className="text-sm font-bold text-slate-900 font-mono-num">{printedBill.billNumber}</p>
                  <p className="text-xs text-slate-500 uppercase">{printedBill.billType} Invoice</p>
                  <button
                    type="button"
                    onClick={() => window.print()}
                    className="mt-2 inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-white bg-slate-900 rounded-lg no-print"
                  >
                    <Printer className="w-3.5 h-3.5" />
                    Print Invoice
                  </button>
                </div>
              </div>
              <div className="text-xs text-slate-700">
                Billed To: <strong>{printedBill.customerName}</strong> {printedBill.customerPhone ? `(${printedBill.customerPhone})` : ''}
                {printedBill.customerGstin ? ` · Customer GSTIN: ${printedBill.customerGstin}` : ''}
              </div>
              <table className="w-full text-xs text-left border-t border-slate-200">
                <thead>
                  <tr className="border-b border-slate-200 text-slate-600">
                    <th className="py-2">Medicine</th>
                    {printedBill.billType === 'gst' ? <th className="py-2">HSN</th> : null}
                    <th className="py-2 text-right">Qty</th>
                    <th className="py-2 text-right">Rate</th>
                    {printedBill.billType === 'gst' ? <th className="py-2 text-right">GST</th> : null}
                    <th className="py-2 text-right">Amount</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {printedBill.items.map((it, idx) => (
                    <tr key={idx}>
                      <td className="py-2 font-medium">{it.name}</td>
                      {printedBill.billType === 'gst' ? <td className="py-2 font-mono-num">{it.hsnCode}</td> : null}
                      <td className="py-2 text-right font-mono-num">{it.quantity}</td>
                      <td className="py-2 text-right font-mono-num">{formatINR(it.unitPrice)}</td>
                      {printedBill.billType === 'gst' ? <td className="py-2 text-right font-mono-num">{it.gstRate}%</td> : null}
                      <td className="py-2 text-right font-mono-num">{formatINR(it.total)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
              <div className="text-right text-xs font-mono-num space-y-1 pt-2 border-t border-slate-200">
                <p>Taxable Subtotal: {formatINR(printedBill.subtotal)}</p>
                {printedBill.billType === 'gst' ? (
                  <p>
                    CGST: {formatINR(printedBill.cgstAmount || 0)} · SGST: {formatINR(printedBill.sgstAmount || 0)}
                  </p>
                ) : null}
                {printedBill.discount ? <p>Discount: -{formatINR(printedBill.discount)}</p> : null}
                <p className="text-base font-bold text-slate-900">Grand Total: {formatINR(printedBill.totalAmount)}</p>
              </div>
            </div>
          ) : null}

          <div className="bg-white border border-slate-200 rounded-xl overflow-x-auto no-print">
            <div className="p-4 border-b border-slate-200">
              <h3 className="text-sm font-bold text-slate-900">
                Recent {isGstMode ? 'GST' : 'Normal'} Bills
              </h3>
            </div>
            <table className="w-full text-xs text-left">
              <thead className="bg-slate-50 border-b border-slate-200 text-slate-600">
                <tr>
                  <th className="px-4 py-3 font-semibold">Bill #</th>
                  <th className="px-4 py-3 font-semibold">Customer</th>
                  <th className="px-4 py-3 font-semibold text-right">Total</th>
                  <th className="px-4 py-3 font-semibold">Payment</th>
                  <th className="px-4 py-3 font-semibold text-right">Invoice</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {bills
                  .filter((b) => b.billType === (isGstMode ? 'gst' : 'normal'))
                  .map((b) => (
                    <tr key={b.id}>
                      <td className="px-4 py-3 font-mono-num font-bold">{b.billNumber}</td>
                      <td className="px-4 py-3">{b.customerName}</td>
                      <td className="px-4 py-3 text-right font-mono-num font-semibold">{formatINR(b.totalAmount)}</td>
                      <td className="px-4 py-3 uppercase">
                        {b.paymentMethod} · {b.paymentStatus}
                      </td>
                      <td className="px-4 py-3 text-right">
                        <button
                          type="button"
                          onClick={() => setPrintedBill(b)}
                          className="text-emerald-700 font-semibold hover:underline"
                        >
                          View / Print
                        </button>
                      </td>
                    </tr>
                  ))}
              </tbody>
            </table>
          </div>
        </>
      ) : null}

      {/* ==================== UPI PAYMENT MANAGEMENT ==================== */}
      {section === 'upi_payments' ? (
        <div className="space-y-4">
          <div className="bg-white border border-slate-200 rounded-xl p-4 flex flex-wrap items-center justify-between gap-3 text-xs">
            <div>
              <p className="font-bold text-slate-900 text-sm">UPI Payment Management & Webhook Reconciliation</p>
              <p className="text-slate-500 mt-0.5">
                Merchant UPI ID: <strong className="font-mono text-slate-900">{settings.upiId}</strong> ·
                Gateway Webhook Secret: <strong>{integrations.paymentWebhookConfigured ? 'Configured' : 'Not Configured'}</strong>
              </p>
            </div>
            <p className="text-slate-600 max-w-md">
              Automatic confirmation requires verified HMAC-SHA256 webhooks on <code className="font-mono">/api/webhooks/payment</code>. Manual settlement requires verified Bank UTR / RRN.
            </p>
          </div>

          <div className="bg-white border border-slate-200 rounded-xl overflow-x-auto">
            <table className="w-full text-xs text-left">
              <thead className="bg-slate-50 border-b border-slate-200 text-slate-600">
                <tr>
                  <th className="px-4 py-3 font-semibold">Reference</th>
                  <th className="px-4 py-3 font-semibold">Customer & UPI ID</th>
                  <th className="px-4 py-3 font-semibold text-right">Amount</th>
                  <th className="px-4 py-3 font-semibold">Status & Verification</th>
                  <th className="px-4 py-3 font-semibold">Bank UTR / Settlement</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {payments.map((p) => (
                  <tr key={p.id}>
                    <td className="px-4 py-3">
                      <p className="font-mono-num font-bold text-slate-900">{p.referenceType.toUpperCase()}</p>
                      <p className="text-[11px] font-mono-num text-slate-500">{p.notes || p.referenceId}</p>
                      <p className="text-[11px] text-slate-400">{formatTimestamp(p.createdAt)}</p>
                    </td>
                    <td className="px-4 py-3">
                      <p className="font-semibold text-slate-900">{p.customerName}</p>
                      {p.upiPayerName ? (
                        <p className="text-[11px] font-medium text-emerald-800">
                          UPI Sender: {p.upiPayerName}
                        </p>
                      ) : null}
                      <p className="text-[11px] font-mono text-slate-500">UPI ID: {p.upiId}</p>
                    </td>
                    <td className="px-4 py-3 text-right font-mono-num font-bold">{formatINR(p.amount)}</td>
                    <td className="px-4 py-3">
                      <p
                        className={`font-semibold capitalize ${
                          p.status === 'paid'
                            ? 'text-emerald-700'
                            : p.status === 'pending'
                            ? 'text-amber-700'
                            : 'text-red-700'
                        }`}
                      >
                        {p.status}
                      </p>
                      <p className="text-[11px] text-slate-500">
                        {p.verifiedByWebhook ? 'Verified by Webhook' : p.utrNumber ? `UTR: ${p.utrNumber}` : 'Unverified'}
                      </p>
                    </td>
                    <td className="px-4 py-3">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <input
                          type="text"
                          value={utrMap[p.id] ?? p.utrNumber ?? ''}
                          onChange={(e) => setUtrMap((prev) => ({ ...prev, [p.id]: e.target.value }))}
                          placeholder="Bank UTR / RRN"
                          className="px-2 py-1 text-xs border border-slate-300 rounded w-32 font-mono-num"
                        />
                        <button
                          type="button"
                          onClick={() => handleCheckWebhookForPayment(p)}
                          className="p-1.5 text-slate-600 border border-slate-300 rounded hover:bg-slate-50"
                          title="Check Verified Webhook"
                        >
                          <RefreshCw className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => handleUpdatePaymentStatus(p, 'paid')}
                          className="px-2.5 py-1 text-xs font-semibold text-white bg-emerald-700 hover:bg-emerald-800 rounded"
                        >
                          Paid
                        </button>
                        <button
                          type="button"
                          onClick={() => handleUpdatePaymentStatus(p, 'failed')}
                          className="px-2 py-1 text-xs font-medium text-red-700 bg-red-50 hover:bg-red-100 rounded"
                        >
                          Failed
                        </button>
                        <button
                          type="button"
                          onClick={() => handleUpdatePaymentStatus(p, 'cancelled')}
                          className="px-2 py-1 text-xs font-medium text-slate-600 bg-slate-100 hover:bg-slate-200 rounded"
                        >
                          Cancel
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      ) : null}

      {/* ==================== MANUAL PAYMENT QR GENERATOR ==================== */}
      {section === 'manual_qr' ? (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          <form onSubmit={handleGenerateManualQr} className="lg:col-span-5 bg-white border border-slate-200 rounded-xl p-6 space-y-4">
            <h2 className="text-base font-bold text-slate-900 flex items-center gap-2">
              <QrCode className="w-4 h-4 text-emerald-700" />
              Manual Payment QR Generator
            </h2>
            <p className="text-xs text-slate-500">
              Generates a tracked merchant UPI QR using UPI ID <strong className="font-mono text-slate-800">{settings.upiId}</strong> and logs a Pending payment request in Firestore.
            </p>
            <input
              required
              placeholder="Customer Name *"
              value={qrCustomer}
              onChange={(e) => setQrCustomer(e.target.value)}
              className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg"
            />
            <input
              placeholder="Customer Phone (Optional)"
              value={qrPhone}
              onChange={(e) => setQrPhone(e.target.value)}
              className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg"
            />
            <input
              type="number"
              step="0.01"
              required
              min={1}
              placeholder="Amount in INR (Rs) *"
              value={qrAmount}
              onChange={(e) => setQrAmount(e.target.value)}
              className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg font-mono-num"
            />
            <input
              placeholder="Payment Reference / Note (e.g., Counter Medicine Bill)"
              value={qrNote}
              onChange={(e) => setQrNote(e.target.value)}
              className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg"
            />
            <button
              type="submit"
              className="w-full py-2.5 text-xs font-semibold text-white bg-emerald-700 hover:bg-emerald-800 rounded-lg"
            >
              Generate Merchant UPI QR
            </button>
          </form>

          <div className="lg:col-span-7">
            {generatedManualQr ? (
              <UpiPaymentPanel
                referenceId={generatedManualQr.referenceId}
                amount={generatedManualQr.amount}
                upiId={settings.upiId}
                merchantName={settings.upiMerchantName}
                upiIntentUrl={generatedManualQr.upiIntentUrl}
                status="pending"
              />
            ) : (
              <div className="bg-white border border-slate-200 rounded-xl p-12 text-center text-xs text-slate-500">
                Enter an amount on the left to generate a scannable Merchant UPI QR code for counter payments.
              </div>
            )}
          </div>
        </div>
      ) : null}

      {/* ==================== EXPENSES ==================== */}
      {section === 'expenses' ? (
        <>
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              await createDocument('expenses', {
                title: cleanStr(expForm.title, 140),
                category: cleanStr(expForm.category, 60),
                amount: Math.max(0.01, Number(expForm.amount) || 0),
                expenseDate: expForm.expenseDate,
                paymentMode: cleanStr(expForm.paymentMode, 40),
                vendor: cleanStr(expForm.vendor, 120),
                notes: cleanStr(expForm.notes, 400),
              });
              setExpForm({
                title: '',
                category: 'Electricity & Rent',
                amount: '',
                expenseDate: todayISO(),
                paymentMode: 'Cash',
                vendor: '',
                notes: '',
              });
              notify('Expense recorded.');
              await onRefresh();
            }}
            className="bg-white border border-slate-200 rounded-xl p-5 space-y-4"
          >
            <h2 className="text-base font-bold text-slate-900">Record Store Expense</h2>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <input
                required
                placeholder="Expense Title *"
                value={expForm.title}
                onChange={(e) => setExpForm({ ...expForm, title: e.target.value })}
                className="px-3 py-2 text-xs border border-slate-300 rounded-lg"
              />
              <select
                value={expForm.category}
                onChange={(e) => setExpForm({ ...expForm, category: e.target.value })}
                className="px-3 py-2 text-xs border border-slate-300 rounded-lg bg-white"
              >
                <option value="Electricity & Rent">Electricity & Rent</option>
                <option value="Staff Salary">Staff Salary</option>
                <option value="Cold Storage & Maintenance">Cold Storage & Maintenance</option>
                <option value="Delivery Fuel">Delivery Fuel</option>
                <option value="Packaging & Supplies">Packaging & Supplies</option>
                <option value="Other">Other</option>
              </select>
              <input
                type="number"
                step="0.01"
                required
                placeholder="Amount (Rs) *"
                value={expForm.amount}
                onChange={(e) => setExpForm({ ...expForm, amount: e.target.value })}
                className="px-3 py-2 text-xs border border-slate-300 rounded-lg"
              />
              <input
                type="date"
                required
                value={expForm.expenseDate}
                onChange={(e) => setExpForm({ ...expForm, expenseDate: e.target.value })}
                className="px-3 py-2 text-xs border border-slate-300 rounded-lg"
              />
              <select
                value={expForm.paymentMode}
                onChange={(e) => setExpForm({ ...expForm, paymentMode: e.target.value })}
                className="px-3 py-2 text-xs border border-slate-300 rounded-lg bg-white"
              >
                <option value="Cash">Cash</option>
                <option value="UPI">UPI</option>
                <option value="Bank Transfer">Bank Transfer</option>
              </select>
              <input
                placeholder="Vendor / Paid To"
                value={expForm.vendor}
                onChange={(e) => setExpForm({ ...expForm, vendor: e.target.value })}
                className="px-3 py-2 text-xs border border-slate-300 rounded-lg"
              />
            </div>
            <div className="flex justify-end">
              <button
                type="submit"
                className="px-4 py-2 text-xs font-semibold text-white bg-emerald-700 hover:bg-emerald-800 rounded-lg"
              >
                Save Expense
              </button>
            </div>
          </form>

          <div className="bg-white border border-slate-200 rounded-xl overflow-x-auto">
            <table className="w-full text-xs text-left">
              <thead className="bg-slate-50 border-b border-slate-200 text-slate-600">
                <tr>
                  <th className="px-4 py-3 font-semibold">Date</th>
                  <th className="px-4 py-3 font-semibold">Expense</th>
                  <th className="px-4 py-3 font-semibold">Category</th>
                  <th className="px-4 py-3 font-semibold">Mode</th>
                  <th className="px-4 py-3 font-semibold text-right">Amount</th>
                  <th className="px-4 py-3 font-semibold text-right">Delete</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {expenses.map((ex) => (
                  <tr key={ex.id}>
                    <td className="px-4 py-3 font-mono-num">{ex.expenseDate}</td>
                    <td className="px-4 py-3 font-semibold text-slate-900">{ex.title}</td>
                    <td className="px-4 py-3 text-slate-600">{ex.category}</td>
                    <td className="px-4 py-3 text-slate-600">{ex.paymentMode}</td>
                    <td className="px-4 py-3 text-right font-mono-num font-bold text-red-700">{formatINR(ex.amount)}</td>
                    <td className="px-4 py-3 text-right">
                      <button
                        type="button"
                        onClick={async () => {
                          await removeDocument('expenses', ex.id);
                          notify('Expense deleted.');
                          await onRefresh();
                        }}
                        className="p-1 text-slate-400 hover:text-red-700"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      ) : null}

      {/* ==================== INCOME REPORTS & SALES REPORTS ==================== */}
      {section === 'income_reports' || section === 'sales_reports' ? (
        <div className="space-y-6">
          <div className="bg-white border border-slate-200 rounded-xl p-4 flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="text-base font-bold text-slate-900">
                {section === 'income_reports' ? 'Income & Profit/Loss Report' : 'Sales Analytics Report'}
              </h2>
              <p className="text-xs text-slate-500">Computed live from Firestore orders, bills, appointments, purchases, and expenses</p>
            </div>
            <div className="flex items-center gap-2 text-xs">
              <input
                type="date"
                value={reportFrom}
                onChange={(e) => setReportFrom(e.target.value)}
                className="px-2.5 py-1.5 border border-slate-300 rounded-lg"
              />
              <span>to</span>
              <input
                type="date"
                value={reportTo}
                onChange={(e) => setReportTo(e.target.value)}
                className="px-2.5 py-1.5 border border-slate-300 rounded-lg"
              />
            </div>
          </div>

          {section === 'income_reports' ? (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
              <div className="bg-white border border-slate-200 rounded-xl p-5">
                <p className="text-xs text-slate-500">Total Realized Income</p>
                <p className="text-2xl font-bold font-mono-num text-emerald-700 mt-1">{formatINR(reportData.totalIncome)}</p>
                <p className="text-[11px] text-slate-500 mt-1">
                  Online {formatINR(reportData.onlineRevenue)} · POS {formatINR(reportData.counterRevenue)} · Clinic {formatINR(reportData.consultationRevenue)}
                </p>
              </div>
              <div className="bg-white border border-slate-200 rounded-xl p-5">
                <p className="text-xs text-slate-500">Supplier Purchases</p>
                <p className="text-2xl font-bold font-mono-num text-slate-900 mt-1">{formatINR(reportData.totalPurchases)}</p>
              </div>
              <div className="bg-white border border-slate-200 rounded-xl p-5">
                <p className="text-xs text-slate-500">Operating Expenses</p>
                <p className="text-2xl font-bold font-mono-num text-red-700 mt-1">{formatINR(reportData.totalExpenses)}</p>
              </div>
              <div className="bg-white border border-slate-200 rounded-xl p-5">
                <p className="text-xs text-slate-500">Net Position</p>
                <p className={`text-2xl font-bold font-mono-num mt-1 ${reportData.netProfit >= 0 ? 'text-emerald-700' : 'text-red-700'}`}>
                  {formatINR(reportData.netProfit)}
                </p>
              </div>
            </div>
          ) : (
            <>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
                <div className="bg-white border border-slate-200 rounded-xl p-5">
                  <p className="text-xs text-slate-500">Total Sales (Orders + Bills)</p>
                  <p className="text-2xl font-bold font-mono-num text-slate-900 mt-1">
                    {formatINR(reportData.onlineRevenue + reportData.counterRevenue)}
                  </p>
                  <p className="text-[11px] text-slate-500 mt-1">
                    {reportData.orderCount} orders · {reportData.billCount} POS bills
                  </p>
                </div>
                <div className="bg-white border border-slate-200 rounded-xl p-5">
                  <p className="text-xs text-slate-500">UPI Collections</p>
                  <p className="text-2xl font-bold font-mono-num text-emerald-700 mt-1">{formatINR(reportData.upiSales)}</p>
                </div>
                <div className="bg-white border border-slate-200 rounded-xl p-5">
                  <p className="text-xs text-slate-500">Cash / COD Collections</p>
                  <p className="text-2xl font-bold font-mono-num text-slate-900 mt-1">{formatINR(reportData.cashCodSales)}</p>
                </div>
                <div className="bg-white border border-slate-200 rounded-xl p-5">
                  <p className="text-xs text-slate-500">GST Collected</p>
                  <p className="text-2xl font-bold font-mono-num text-slate-900 mt-1">{formatINR(reportData.gstCollected)}</p>
                </div>
              </div>

              <div className="bg-white border border-slate-200 rounded-xl overflow-x-auto">
                <div className="p-4 border-b border-slate-200">
                  <h3 className="text-sm font-bold text-slate-900">Top Selling Medicines</h3>
                </div>
                <table className="w-full text-xs text-left">
                  <thead className="bg-slate-50 border-b border-slate-200 text-slate-600">
                    <tr>
                      <th className="px-4 py-3 font-semibold">Medicine</th>
                      <th className="px-4 py-3 font-semibold text-right">Units Sold</th>
                      <th className="px-4 py-3 font-semibold text-right">Revenue</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {reportData.topMedicines.length === 0 ? (
                      <tr>
                        <td colSpan={3} className="px-4 py-6 text-center text-slate-500">
                          No completed sales in selected date range.
                        </td>
                      </tr>
                    ) : (
                      reportData.topMedicines.map((m) => (
                        <tr key={m.name}>
                          <td className="px-4 py-3 font-semibold text-slate-900">{m.name}</td>
                          <td className="px-4 py-3 text-right font-mono-num">{m.qty}</td>
                          <td className="px-4 py-3 text-right font-mono-num font-semibold">{formatINR(m.revenue)}</td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
            </>
          )}
        </div>
      ) : null}

      {/* ==================== SETTINGS ==================== */}
      {section === 'settings' ? (
        <div className="space-y-6">
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              const nextSettings: Omit<StoreSettings, 'updatedAt'> = {
                ...setForm,
                heroImageUrl: settings.heroImageUrl || '',
                locationLandmark: settings.locationLandmark || '',
                googleMapsUrl: settings.googleMapsUrl || '',
                deliveryFee: Math.max(0, Number(setForm.deliveryFee) || 0),
                freeDeliveryAbove: Math.max(0, Number(setForm.freeDeliveryAbove) || 0),
                lowStockThreshold: Math.max(0, Number(setForm.lowStockThreshold) || 10),
                nearExpiryDays: Math.max(1, Number(setForm.nearExpiryDays) || 90),
              };
              if (typeof settings.storeLat === 'number' && Number.isFinite(settings.storeLat)) {
                nextSettings.storeLat = settings.storeLat;
              }
              if (typeof settings.storeLng === 'number' && Number.isFinite(settings.storeLng)) {
                nextSettings.storeLng = settings.storeLng;
              }
              await saveStoreSettings(nextSettings);
              notify('Store settings saved to Firestore.');
              await onRefresh();
            }}
            className="bg-white border border-slate-200 rounded-xl p-6 space-y-5"
          >
            <h2 className="text-base font-bold text-slate-900">Pharmacy Store & UPI Settings</h2>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4 text-xs">
              <div>
                <label className="block font-medium text-slate-700 mb-1">Store Name</label>
                <input
                  required
                  value={setForm.storeName}
                  onChange={(e) => setSetForm({ ...setForm, storeName: e.target.value })}
                  className="w-full px-3 py-2 border border-slate-300 rounded-lg"
                />
              </div>
              <div>
                <label className="block font-medium text-slate-700 mb-1">Store Phone</label>
                <input
                  required
                  value={setForm.phone}
                  onChange={(e) => setSetForm({ ...setForm, phone: e.target.value })}
                  className="w-full px-3 py-2 border border-slate-300 rounded-lg"
                />
              </div>
              <div>
                <label className="block font-medium text-slate-700 mb-1">Admin WhatsApp Number (with 91)</label>
                <input
                  value={setForm.whatsappAdminNumber}
                  onChange={(e) => setSetForm({ ...setForm, whatsappAdminNumber: e.target.value })}
                  className="w-full px-3 py-2 border border-slate-300 rounded-lg font-mono-num"
                />
              </div>
              <div>
                <label className="block font-medium text-slate-700 mb-1">Merchant UPI ID (Displayed as UPI ID)</label>
                <input
                  required
                  value={setForm.upiId}
                  onChange={(e) => setSetForm({ ...setForm, upiId: e.target.value })}
                  className="w-full px-3 py-2 border border-slate-300 rounded-lg font-mono"
                />
              </div>
              <div>
                <label className="block font-medium text-slate-700 mb-1">UPI Merchant Name</label>
                <input
                  required
                  value={setForm.upiMerchantName}
                  onChange={(e) => setSetForm({ ...setForm, upiMerchantName: e.target.value })}
                  className="w-full px-3 py-2 border border-slate-300 rounded-lg"
                />
              </div>
              <div>
                <label className="block font-medium text-slate-700 mb-1">Store Email</label>
                <input
                  value={setForm.email}
                  onChange={(e) => setSetForm({ ...setForm, email: e.target.value })}
                  className="w-full px-3 py-2 border border-slate-300 rounded-lg"
                />
              </div>
              <div>
                <label className="block font-medium text-slate-700 mb-1">GSTIN</label>
                <input
                  value={setForm.gstin}
                  onChange={(e) => setSetForm({ ...setForm, gstin: e.target.value })}
                  className="w-full px-3 py-2 border border-slate-300 rounded-lg font-mono-num"
                />
              </div>
              <div>
                <label className="block font-medium text-slate-700 mb-1">Drug License No.</label>
                <input
                  value={setForm.drugLicenseNo}
                  onChange={(e) => setSetForm({ ...setForm, drugLicenseNo: e.target.value })}
                  className="w-full px-3 py-2 border border-slate-300 rounded-lg"
                />
              </div>
              <div>
                <label className="block font-medium text-slate-700 mb-1">Opening Hours</label>
                <input
                  value={setForm.openHours}
                  onChange={(e) => setSetForm({ ...setForm, openHours: e.target.value })}
                  className="w-full px-3 py-2 border border-slate-300 rounded-lg"
                />
              </div>
              <div>
                <label className="block font-medium text-slate-700 mb-1">Delivery Fee (Rs)</label>
                <input
                  type="number"
                  value={setForm.deliveryFee}
                  onChange={(e) => setSetForm({ ...setForm, deliveryFee: Number(e.target.value) })}
                  className="w-full px-3 py-2 border border-slate-300 rounded-lg font-mono-num"
                />
              </div>
              <div>
                <label className="block font-medium text-slate-700 mb-1">Free Delivery Above (Rs)</label>
                <input
                  type="number"
                  value={setForm.freeDeliveryAbove}
                  onChange={(e) => setSetForm({ ...setForm, freeDeliveryAbove: Number(e.target.value) })}
                  className="w-full px-3 py-2 border border-slate-300 rounded-lg font-mono-num"
                />
              </div>
              <div>
                <label className="block font-medium text-slate-700 mb-1">Near-Expiry Alert Window (Days)</label>
                <input
                  type="number"
                  value={setForm.nearExpiryDays}
                  onChange={(e) => setSetForm({ ...setForm, nearExpiryDays: Number(e.target.value) })}
                  className="w-full px-3 py-2 border border-slate-300 rounded-lg font-mono-num"
                />
              </div>
              <div className="sm:col-span-2 lg:col-span-3">
                <label className="block font-medium text-slate-700 mb-1">Full Pharmacy Address</label>
                <input
                  required
                  value={setForm.address}
                  onChange={(e) => setSetForm({ ...setForm, address: e.target.value })}
                  className="w-full px-3 py-2 border border-slate-300 rounded-lg"
                />
              </div>
            </div>
            <div className="flex justify-end">
              <button
                type="submit"
                className="inline-flex items-center gap-2 px-5 py-2.5 text-xs font-semibold text-white bg-emerald-700 hover:bg-emerald-800 rounded-lg"
              >
                <Save className="w-4 h-4" />
                Save Store Settings
              </button>
            </div>
          </form>

          <div className="bg-white border border-slate-200 rounded-xl p-6 space-y-3 text-xs">
            <h3 className="text-sm font-bold text-slate-900">Server-Side API Configuration Status</h3>
            <p className="text-slate-600">
              Private API keys and webhook secrets are stored strictly in server environment variables (never in browser code or Firestore).
            </p>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 pt-2">
              <div className="p-3 bg-slate-50 border border-slate-200 rounded-lg">
                <p className="font-semibold text-slate-800">WhatsApp Business Cloud API</p>
                <p className={`mt-1 font-medium ${integrations.whatsappApiConfigured ? 'text-emerald-700' : 'text-amber-700'}`}>
                  {integrations.whatsappApiConfigured ? 'Configured (Live API)' : 'Not Configured (Click-to-Chat Active)'}
                </p>
              </div>
              <div className="p-3 bg-slate-50 border border-slate-200 rounded-lg">
                <p className="font-semibold text-slate-800">Payment Gateway API</p>
                <p className={`mt-1 font-medium ${integrations.paymentGatewayConfigured ? 'text-emerald-700' : 'text-amber-700'}`}>
                  {integrations.paymentGatewayConfigured ? 'Configured (Razorpay)' : 'Not Configured (Merchant UPI QR)'}
                </p>
              </div>
              <div className="p-3 bg-slate-50 border border-slate-200 rounded-lg">
                <p className="font-semibold text-slate-800">Verified Payment Webhook</p>
                <p className={`mt-1 font-medium ${integrations.paymentWebhookConfigured ? 'text-emerald-700' : 'text-amber-700'}`}>
                  {integrations.paymentWebhookConfigured ? 'Configured (/api/webhooks/payment)' : 'Awaiting PAYMENT_WEBHOOK_SECRET'}
                </p>
              </div>
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
}
