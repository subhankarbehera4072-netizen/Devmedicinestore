import React, { useMemo, useState } from 'react';
import { AlertTriangle, Plus, Trash2 } from 'lucide-react';
import {
  createDocument,
  removeDocument,
  syncMedicineStockFromBatches,
  updateDocument,
} from '../../lib/firestoreService';
import {
  cleanStr,
  daysUntilDate,
  formatINR,
  isExpiredDate,
  isNearExpiryDate,
  todayISO,
} from '../../lib/utils';
import type {
  Batch,
  Medicine,
  Purchase,
  PurchaseItem,
  StoreSettings,
  Supplier,
} from '../../types';

interface AdminInventorySupplyProps {
  section: 'inventory' | 'batches' | 'expiry_alerts' | 'suppliers' | 'purchases';
  medicines: Medicine[];
  batches: Batch[];
  suppliers: Supplier[];
  purchases: Purchase[];
  settings: StoreSettings;
  onRefresh: () => Promise<void>;
}

export function AdminInventorySupply({
  section,
  medicines,
  batches,
  suppliers,
  purchases,
  settings,
  onRefresh,
}: AdminInventorySupplyProps) {
  const [msg, setMsg] = useState('');
  const [search, setSearch] = useState('');

  // Batch Form
  const [batchForm, setBatchForm] = useState({
    medicineId: '',
    batchNumber: '',
    expiryDate: '',
    purchasePrice: '',
    sellingPrice: '',
    quantity: '',
    supplierId: '',
  });

  // Supplier Form
  const [supForm, setSupForm] = useState({
    name: '',
    contactPerson: '',
    phone: '',
    email: '',
    gstin: '',
    drugLicenseNo: '',
    address: '',
  });

  // Purchase Form
  const [purForm, setPurForm] = useState({
    invoiceNo: '',
    supplierId: '',
    purchaseDate: todayISO(),
    paymentStatus: 'paid' as Purchase['paymentStatus'],
    notes: '',
    medicineId: '',
    batchNumber: '',
    expiryDate: '',
    quantity: '50',
    purchasePrice: '',
    sellingPrice: '',
    gstRate: '12',
  });
  const [purItems, setPurItems] = useState<PurchaseItem[]>([]);

  const notify = (text: string) => {
    setMsg(text);
    setTimeout(() => setMsg(''), 3500);
  };

  const handleCreateBatch = async (e: React.FormEvent) => {
    e.preventDefault();
    const med = medicines.find((m) => m.id === batchForm.medicineId);
    if (!med) {
      notify('Select a medicine first.');
      return;
    }
    const sup = suppliers.find((s) => s.id === batchForm.supplierId);
    const qty = Math.max(0, Number(batchForm.quantity) || 0);
    const expired = isExpiredDate(batchForm.expiryDate);

    await createDocument('batches', {
      medicineId: med.id,
      medicineName: med.name,
      batchNumber: cleanStr(batchForm.batchNumber, 64),
      expiryDate: batchForm.expiryDate,
      purchasePrice: Math.max(0, Number(batchForm.purchasePrice) || med.purchasePrice || 0),
      sellingPrice: Math.max(0, Number(batchForm.sellingPrice) || med.sellingPrice),
      quantity: qty,
      initialQuantity: qty,
      supplierId: sup?.id || '',
      supplierName: sup?.name || '',
      status: expired ? 'expired' : qty === 0 ? 'depleted' : 'active',
    });

    await syncMedicineStockFromBatches(med.id);
    setBatchForm({
      medicineId: '',
      batchNumber: '',
      expiryDate: '',
      purchasePrice: '',
      sellingPrice: '',
      quantity: '',
      supplierId: '',
    });
    notify('Batch added and medicine inventory synced.');
    await onRefresh();
  };

  const handleSaveSupplier = async (e: React.FormEvent) => {
    e.preventDefault();
    await createDocument('suppliers', {
      name: cleanStr(supForm.name, 140),
      contactPerson: cleanStr(supForm.contactPerson, 120),
      phone: cleanStr(supForm.phone, 20),
      email: cleanStr(supForm.email, 160),
      gstin: cleanStr(supForm.gstin, 25),
      drugLicenseNo: cleanStr(supForm.drugLicenseNo, 60),
      address: cleanStr(supForm.address, 400),
      active: true,
    });
    setSupForm({ name: '', contactPerson: '', phone: '', email: '', gstin: '', drugLicenseNo: '', address: '' });
    notify('Supplier added.');
    await onRefresh();
  };

  const handleAddPurchaseItem = () => {
    const med = medicines.find((m) => m.id === purForm.medicineId);
    if (!med || !purForm.batchNumber.trim() || !purForm.expiryDate) {
      notify('Select medicine, batch number, and expiry date.');
      return;
    }
    const qty = Math.max(1, Number(purForm.quantity) || 1);
    const pPrice = Math.max(0, Number(purForm.purchasePrice) || med.purchasePrice || 0);
    const sPrice = Math.max(0, Number(purForm.sellingPrice) || med.sellingPrice);
    const gst = Math.max(0, Number(purForm.gstRate) || med.gstRate);
    const base = qty * pPrice;
    const total = Number((base * (1 + gst / 100)).toFixed(2));
    setPurItems((prev) => [
      ...prev,
      {
        medicineId: med.id,
        medicineName: med.name,
        batchNumber: cleanStr(purForm.batchNumber, 64),
        expiryDate: purForm.expiryDate,
        quantity: qty,
        purchasePrice: pPrice,
        sellingPrice: sPrice,
        gstRate: gst,
        total,
      },
    ]);
    setPurForm((p) => ({ ...p, batchNumber: '', quantity: '50', purchasePrice: '', sellingPrice: '' }));
  };

  const handleSavePurchase = async (e: React.FormEvent) => {
    e.preventDefault();
    const sup = suppliers.find((s) => s.id === purForm.supplierId);
    if (!sup || purItems.length === 0) {
      notify('Select supplier and add at least one medicine batch item.');
      return;
    }
    let subtotal = 0;
    let gstAmount = 0;
    for (const item of purItems) {
      const base = item.quantity * item.purchasePrice;
      subtotal += base;
      gstAmount += item.total - base;
    }
    const totalAmount = Number((subtotal + gstAmount).toFixed(2));

    await createDocument('purchases', {
      invoiceNo: cleanStr(purForm.invoiceNo, 60),
      supplierId: sup.id,
      supplierName: sup.name,
      purchaseDate: purForm.purchaseDate,
      items: purItems,
      subtotal: Number(subtotal.toFixed(2)),
      gstAmount: Number(gstAmount.toFixed(2)),
      totalAmount,
      paymentStatus: purForm.paymentStatus,
      notes: cleanStr(purForm.notes, 400),
    });

    // Automatically create batches and sync stock for each purchased item
    for (const item of purItems) {
      await createDocument('batches', {
        medicineId: item.medicineId,
        medicineName: item.medicineName,
        batchNumber: item.batchNumber,
        expiryDate: item.expiryDate,
        purchasePrice: item.purchasePrice,
        sellingPrice: item.sellingPrice,
        quantity: item.quantity,
        initialQuantity: item.quantity,
        supplierId: sup.id,
        supplierName: sup.name,
        status: isExpiredDate(item.expiryDate) ? 'expired' : 'active',
      });
      await syncMedicineStockFromBatches(item.medicineId);
    }

    setPurItems([]);
    setPurForm((p) => ({ ...p, invoiceNo: '', notes: '' }));
    notify('Purchase invoice saved, batches created, and stock updated.');
    await onRefresh();
  };

  const expiredBatches = useMemo(
    () => batches.filter((b) => (isExpiredDate(b.expiryDate) || b.status === 'expired') && b.quantity > 0),
    [batches]
  );

  const nearExpiryBatches = useMemo(
    () =>
      batches.filter(
        (b) =>
          b.status === 'active' &&
          b.quantity > 0 &&
          isNearExpiryDate(b.expiryDate, settings.nearExpiryDays || 90)
      ),
    [batches, settings.nearExpiryDays]
  );

  const lowStockMeds = useMemo(
    () =>
      medicines.filter(
        (m) => m.availableStock <= (m.minStockLevel || settings.lowStockThreshold || 15)
      ),
    [medicines, settings.lowStockThreshold]
  );

  return (
    <div className="space-y-6">
      {msg ? (
        <div className="p-3 text-xs font-medium text-emerald-900 bg-emerald-50 border border-emerald-200 rounded-lg">
          {msg}
        </div>
      ) : null}

      {/* ==================== INVENTORY ==================== */}
      {section === 'inventory' ? (
        <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
          <div className="p-4 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="text-sm font-bold text-slate-900">Live Inventory Register</h2>
              <p className="text-xs text-slate-500">
                Low-stock alerts ({lowStockMeds.length}) · Expired batches blocked ({expiredBatches.length})
              </p>
            </div>
            <input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search medicine or supplier..."
              className="px-3 py-1.5 text-xs border border-slate-300 rounded-lg w-60"
            />
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-xs text-left">
              <thead className="bg-slate-50 border-b border-slate-200 text-slate-600">
                <tr>
                  <th className="px-4 py-3 font-semibold">Medicine</th>
                  <th className="px-4 py-3 font-semibold">Supplier</th>
                  <th className="px-4 py-3 font-semibold text-right">Purchase / Sell</th>
                  <th className="px-4 py-3 font-semibold text-right">Stock / Min</th>
                  <th className="px-4 py-3 font-semibold">Nearest Expiry</th>
                  <th className="px-4 py-3 font-semibold text-right">Stock Value</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {medicines
                  .filter(
                    (m) =>
                      !search.trim() ||
                      m.name.toLowerCase().includes(search.toLowerCase()) ||
                      (m.supplierName || '').toLowerCase().includes(search.toLowerCase())
                  )
                  .map((m) => {
                    const isLow = m.availableStock <= m.minStockLevel;
                    const isExp = Boolean(m.hasExpiredBatch) || isExpiredDate(m.nearestExpiry);
                    return (
                      <tr key={m.id}>
                        <td className="px-4 py-3 font-semibold text-slate-900">{m.name}</td>
                        <td className="px-4 py-3 text-slate-600">{m.supplierName || '—'}</td>
                        <td className="px-4 py-3 text-right font-mono-num">
                          {formatINR(m.purchasePrice || 0)} / {formatINR(m.sellingPrice)}
                        </td>
                        <td className={`px-4 py-3 text-right font-mono-num font-semibold ${isLow ? 'text-amber-700' : 'text-slate-900'}`}>
                          {m.availableStock} / {m.minStockLevel}
                          {isLow ? ' (Low)' : ''}
                        </td>
                        <td className={`px-4 py-3 font-mono-num ${isExp ? 'text-red-700 font-bold' : 'text-slate-600'}`}>
                          {m.nearestExpiry || '—'} {isExp ? '(Blocked)' : ''}
                        </td>
                        <td className="px-4 py-3 text-right font-mono-num font-semibold">
                          {formatINR((m.purchasePrice || m.sellingPrice) * m.availableStock)}
                        </td>
                      </tr>
                    );
                  })}
              </tbody>
            </table>
          </div>
        </div>
      ) : null}

      {/* ==================== BATCH MANAGEMENT ==================== */}
      {section === 'batches' ? (
        <>
          <form onSubmit={handleCreateBatch} className="bg-white border border-slate-200 rounded-xl p-5 space-y-4">
            <h2 className="text-base font-bold text-slate-900">Add Medicine Batch</h2>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
              <select
                required
                value={batchForm.medicineId}
                onChange={(e) => {
                  const med = medicines.find((m) => m.id === e.target.value);
                  setBatchForm({
                    ...batchForm,
                    medicineId: e.target.value,
                    purchasePrice: med?.purchasePrice ? String(med.purchasePrice) : '',
                    sellingPrice: med?.sellingPrice ? String(med.sellingPrice) : '',
                  });
                }}
                className="px-3 py-2 text-xs border border-slate-300 rounded-lg bg-white"
              >
                <option value="">Select Medicine *</option>
                {medicines.map((m) => (
                  <option key={m.id} value={m.id}>{m.name}</option>
                ))}
              </select>
              <input
                required
                placeholder="Batch Number *"
                value={batchForm.batchNumber}
                onChange={(e) => setBatchForm({ ...batchForm, batchNumber: e.target.value })}
                className="px-3 py-2 text-xs border border-slate-300 rounded-lg"
              />
              <input
                type="date"
                required
                value={batchForm.expiryDate}
                onChange={(e) => setBatchForm({ ...batchForm, expiryDate: e.target.value })}
                className="px-3 py-2 text-xs border border-slate-300 rounded-lg"
              />
              <input
                type="number"
                required
                placeholder="Quantity *"
                value={batchForm.quantity}
                onChange={(e) => setBatchForm({ ...batchForm, quantity: e.target.value })}
                className="px-3 py-2 text-xs border border-slate-300 rounded-lg"
              />
              <input
                type="number"
                step="0.01"
                required
                placeholder="Purchase Price (Rs) *"
                value={batchForm.purchasePrice}
                onChange={(e) => setBatchForm({ ...batchForm, purchasePrice: e.target.value })}
                className="px-3 py-2 text-xs border border-slate-300 rounded-lg"
              />
              <input
                type="number"
                step="0.01"
                required
                placeholder="Selling Price (Rs) *"
                value={batchForm.sellingPrice}
                onChange={(e) => setBatchForm({ ...batchForm, sellingPrice: e.target.value })}
                className="px-3 py-2 text-xs border border-slate-300 rounded-lg"
              />
              <select
                value={batchForm.supplierId}
                onChange={(e) => setBatchForm({ ...batchForm, supplierId: e.target.value })}
                className="px-3 py-2 text-xs border border-slate-300 rounded-lg bg-white"
              >
                <option value="">Supplier (Optional)</option>
                {suppliers.map((s) => (
                  <option key={s.id} value={s.id}>{s.name}</option>
                ))}
              </select>
              <button
                type="submit"
                className="inline-flex items-center justify-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-emerald-700 hover:bg-emerald-800 rounded-lg"
              >
                <Plus className="w-3.5 h-3.5" />
                Save Batch & Sync Stock
              </button>
            </div>
          </form>

          <div className="bg-white border border-slate-200 rounded-xl overflow-x-auto">
            <table className="w-full text-xs text-left">
              <thead className="bg-slate-50 border-b border-slate-200 text-slate-600">
                <tr>
                  <th className="px-4 py-3 font-semibold">Medicine</th>
                  <th className="px-4 py-3 font-semibold">Batch #</th>
                  <th className="px-4 py-3 font-semibold">Expiry Date</th>
                  <th className="px-4 py-3 font-semibold text-right">Qty</th>
                  <th className="px-4 py-3 font-semibold text-right">Purchase / Sell</th>
                  <th className="px-4 py-3 font-semibold">Status</th>
                  <th className="px-4 py-3 font-semibold text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {batches.map((b) => {
                  const expired = isExpiredDate(b.expiryDate) || b.status === 'expired';
                  return (
                    <tr key={b.id}>
                      <td className="px-4 py-3 font-semibold text-slate-900">{b.medicineName}</td>
                      <td className="px-4 py-3 font-mono-num">{b.batchNumber}</td>
                      <td className={`px-4 py-3 font-mono-num ${expired ? 'text-red-700 font-bold' : 'text-slate-700'}`}>
                        {b.expiryDate}
                      </td>
                      <td className="px-4 py-3 text-right font-mono-num font-semibold">{b.quantity}</td>
                      <td className="px-4 py-3 text-right font-mono-num">
                        {formatINR(b.purchasePrice)} / {formatINR(b.sellingPrice)}
                      </td>
                      <td className="px-4 py-3 capitalize font-medium">
                        {expired ? <span className="text-red-700">Expired (Blocked)</span> : b.status}
                      </td>
                      <td className="px-4 py-3 text-right whitespace-nowrap">
                        {!expired && b.status === 'active' ? (
                          <button
                            type="button"
                            onClick={async () => {
                              await updateDocument('batches', b.id, { status: 'expired' });
                              await syncMedicineStockFromBatches(b.medicineId);
                              notify(`Batch ${b.batchNumber} marked expired and blocked from sale.`);
                              await onRefresh();
                            }}
                            className="text-xs text-amber-700 hover:underline mr-2"
                          >
                            Block Expired
                          </button>
                        ) : null}
                        <button
                          type="button"
                          onClick={async () => {
                            await removeDocument('batches', b.id);
                            await syncMedicineStockFromBatches(b.medicineId);
                            notify('Batch removed and stock synced.');
                            await onRefresh();
                          }}
                          className="p-1 text-slate-400 hover:text-red-700"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </>
      ) : null}

      {/* ==================== EXPIRY & LOW STOCK ALERTS ==================== */}
      {section === 'expiry_alerts' ? (
        <div className="space-y-6">
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div className="bg-white border border-red-200 rounded-xl p-5">
              <p className="text-xs font-semibold text-red-700">Expired Batches (Blocked)</p>
              <p className="text-2xl font-bold font-mono-num text-red-800 mt-1">{expiredBatches.length}</p>
            </div>
            <div className="bg-white border border-amber-200 rounded-xl p-5">
              <p className="text-xs font-semibold text-amber-700">
                Near-Expiry (Within {settings.nearExpiryDays} Days)
              </p>
              <p className="text-2xl font-bold font-mono-num text-amber-800 mt-1">{nearExpiryBatches.length}</p>
            </div>
            <div className="bg-white border border-slate-200 rounded-xl p-5">
              <p className="text-xs font-semibold text-slate-600">Low-Stock Medicines</p>
              <p className="text-2xl font-bold font-mono-num text-slate-900 mt-1">{lowStockMeds.length}</p>
            </div>
          </div>

          <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-3">
            <h3 className="text-sm font-bold text-red-800 flex items-center gap-2">
              <AlertTriangle className="w-4 h-4" />
              Expired Batches (Automatically Blocked from Customer Checkout & POS Billing)
            </h3>
            {expiredBatches.length === 0 ? (
              <p className="text-xs text-slate-500">No expired batches in active inventory.</p>
            ) : (
              <div className="divide-y divide-slate-100 text-xs">
                {expiredBatches.map((b) => (
                  <div key={b.id} className="py-2.5 flex items-center justify-between gap-4">
                    <span>
                      <strong>{b.medicineName}</strong> · Batch <span className="font-mono-num">{b.batchNumber}</span> · Expired{' '}
                      <span className="font-mono-num text-red-700 font-semibold">{b.expiryDate}</span> ({b.quantity} units)
                    </span>
                    <button
                      type="button"
                      onClick={async () => {
                        await updateDocument('batches', b.id, { quantity: 0, status: 'expired' });
                        await syncMedicineStockFromBatches(b.medicineId);
                        notify('Expired batch cleared from shelf stock.');
                        await onRefresh();
                      }}
                      className="px-3 py-1 text-xs font-semibold text-red-700 bg-red-50 hover:bg-red-100 rounded-md"
                    >
                      Write Off Shelf Stock
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>

          <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-3">
            <h3 className="text-sm font-bold text-amber-800">
              Near-Expiry Batches (Next {settings.nearExpiryDays} Days)
            </h3>
            {nearExpiryBatches.length === 0 ? (
              <p className="text-xs text-slate-500">No near-expiry batches detected.</p>
            ) : (
              <div className="divide-y divide-slate-100 text-xs">
                {nearExpiryBatches.map((b) => (
                  <div key={b.id} className="py-2.5 flex items-center justify-between gap-4">
                    <span>
                      <strong>{b.medicineName}</strong> · Batch <span className="font-mono-num">{b.batchNumber}</span> · Expires{' '}
                      <span className="font-mono-num font-semibold text-amber-700">{b.expiryDate}</span> ({daysUntilDate(b.expiryDate)} days left)
                    </span>
                    <span className="font-mono-num font-semibold">{b.quantity} units</span>
                  </div>
                ))}
              </div>
            )}
          </div>

          <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-3">
            <h3 className="text-sm font-bold text-slate-900">Low-Stock Reorder Alerts</h3>
            {lowStockMeds.length === 0 ? (
              <p className="text-xs text-slate-500">All medicines are above minimum stock levels.</p>
            ) : (
              <div className="divide-y divide-slate-100 text-xs">
                {lowStockMeds.map((m) => (
                  <div key={m.id} className="py-2.5 flex items-center justify-between">
                    <span>
                      <strong>{m.name}</strong> · Supplier: {m.supplierName || 'Unassigned'}
                    </span>
                    <span className="font-mono-num font-semibold text-amber-700">
                      {m.availableStock} left (Min: {m.minStockLevel})
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      ) : null}

      {/* ==================== SUPPLIERS ==================== */}
      {section === 'suppliers' ? (
        <>
          <form onSubmit={handleSaveSupplier} className="bg-white border border-slate-200 rounded-xl p-5 space-y-4">
            <h2 className="text-base font-bold text-slate-900">Add Pharmaceutical Supplier</h2>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
              <input
                required
                placeholder="Supplier Company Name *"
                value={supForm.name}
                onChange={(e) => setSupForm({ ...supForm, name: e.target.value })}
                className="px-3 py-2 text-xs border border-slate-300 rounded-lg"
              />
              <input
                placeholder="Contact Person"
                value={supForm.contactPerson}
                onChange={(e) => setSupForm({ ...supForm, contactPerson: e.target.value })}
                className="px-3 py-2 text-xs border border-slate-300 rounded-lg"
              />
              <input
                required
                placeholder="Phone Number *"
                value={supForm.phone}
                onChange={(e) => setSupForm({ ...supForm, phone: e.target.value })}
                className="px-3 py-2 text-xs border border-slate-300 rounded-lg"
              />
              <input
                type="email"
                placeholder="Email"
                value={supForm.email}
                onChange={(e) => setSupForm({ ...supForm, email: e.target.value })}
                className="px-3 py-2 text-xs border border-slate-300 rounded-lg"
              />
              <input
                placeholder="GSTIN"
                value={supForm.gstin}
                onChange={(e) => setSupForm({ ...supForm, gstin: e.target.value })}
                className="px-3 py-2 text-xs border border-slate-300 rounded-lg"
              />
              <input
                placeholder="Drug License No."
                value={supForm.drugLicenseNo}
                onChange={(e) => setSupForm({ ...supForm, drugLicenseNo: e.target.value })}
                className="px-3 py-2 text-xs border border-slate-300 rounded-lg"
              />
              <input
                placeholder="Address"
                value={supForm.address}
                onChange={(e) => setSupForm({ ...supForm, address: e.target.value })}
                className="px-3 py-2 text-xs border border-slate-300 rounded-lg sm:col-span-2"
              />
              <button
                type="submit"
                className="px-4 py-2 text-xs font-semibold text-white bg-emerald-700 hover:bg-emerald-800 rounded-lg"
              >
                Save Supplier
              </button>
            </div>
          </form>

          <div className="bg-white border border-slate-200 rounded-xl overflow-x-auto">
            <table className="w-full text-xs text-left">
              <thead className="bg-slate-50 border-b border-slate-200 text-slate-600">
                <tr>
                  <th className="px-4 py-3 font-semibold">Supplier</th>
                  <th className="px-4 py-3 font-semibold">Phone / Email</th>
                  <th className="px-4 py-3 font-semibold">GSTIN / DL</th>
                  <th className="px-4 py-3 font-semibold text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {suppliers.map((s) => (
                  <tr key={s.id}>
                    <td className="px-4 py-3">
                      <p className="font-semibold text-slate-900">{s.name}</p>
                      <p className="text-[11px] text-slate-500">{s.contactPerson || '—'} · {s.address || ''}</p>
                    </td>
                    <td className="px-4 py-3 font-mono-num">
                      {s.phone} <span className="block text-[11px] text-slate-500 font-sans">{s.email || '—'}</span>
                    </td>
                    <td className="px-4 py-3 font-mono-num text-slate-600">
                      {s.gstin || '—'} · {s.drugLicenseNo || '—'}
                    </td>
                    <td className="px-4 py-3 text-right">
                      <button
                        type="button"
                        onClick={async () => {
                          await removeDocument('suppliers', s.id);
                          notify('Supplier deleted.');
                          await onRefresh();
                        }}
                        className="p-1.5 text-slate-400 hover:text-red-700"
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

      {/* ==================== PURCHASES ==================== */}
      {section === 'purchases' ? (
        <>
          <form onSubmit={handleSavePurchase} className="bg-white border border-slate-200 rounded-xl p-5 space-y-4">
            <h2 className="text-base font-bold text-slate-900">Record Supplier Purchase Invoice (Auto-Creates Batches)</h2>
            <div className="grid grid-cols-1 sm:grid-cols-4 gap-3">
              <input
                required
                placeholder="Supplier Invoice No. *"
                value={purForm.invoiceNo}
                onChange={(e) => setPurForm({ ...purForm, invoiceNo: e.target.value })}
                className="px-3 py-2 text-xs border border-slate-300 rounded-lg"
              />
              <select
                required
                value={purForm.supplierId}
                onChange={(e) => setPurForm({ ...purForm, supplierId: e.target.value })}
                className="px-3 py-2 text-xs border border-slate-300 rounded-lg bg-white"
              >
                <option value="">Select Supplier *</option>
                {suppliers.map((s) => (
                  <option key={s.id} value={s.id}>{s.name}</option>
                ))}
              </select>
              <input
                type="date"
                required
                value={purForm.purchaseDate}
                onChange={(e) => setPurForm({ ...purForm, purchaseDate: e.target.value })}
                className="px-3 py-2 text-xs border border-slate-300 rounded-lg"
              />
              <select
                value={purForm.paymentStatus}
                onChange={(e) => setPurForm({ ...purForm, paymentStatus: e.target.value as Purchase['paymentStatus'] })}
                className="px-3 py-2 text-xs border border-slate-300 rounded-lg bg-white"
              >
                <option value="paid">Paid</option>
                <option value="pending">Pending</option>
                <option value="partial">Partial</option>
              </select>
            </div>

            <div className="p-4 bg-slate-50 border border-slate-200 rounded-lg space-y-3">
              <p className="text-xs font-semibold text-slate-700">Add Medicine Batch Line</p>
              <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-7 gap-2">
                <select
                  value={purForm.medicineId}
                  onChange={(e) => {
                    const med = medicines.find((m) => m.id === e.target.value);
                    setPurForm({
                      ...purForm,
                      medicineId: e.target.value,
                      purchasePrice: String(med?.purchasePrice || ''),
                      sellingPrice: String(med?.sellingPrice || ''),
                      gstRate: String(med?.gstRate ?? 12),
                    });
                  }}
                  className="px-2.5 py-1.5 text-xs border border-slate-300 rounded-lg bg-white col-span-2"
                >
                  <option value="">Medicine</option>
                  {medicines.map((m) => (
                    <option key={m.id} value={m.id}>{m.name}</option>
                  ))}
                </select>
                <input
                  placeholder="Batch #"
                  value={purForm.batchNumber}
                  onChange={(e) => setPurForm({ ...purForm, batchNumber: e.target.value })}
                  className="px-2.5 py-1.5 text-xs border border-slate-300 rounded-lg bg-white"
                />
                <input
                  type="date"
                  value={purForm.expiryDate}
                  onChange={(e) => setPurForm({ ...purForm, expiryDate: e.target.value })}
                  className="px-2.5 py-1.5 text-xs border border-slate-300 rounded-lg bg-white"
                />
                <input
                  type="number"
                  placeholder="Qty"
                  value={purForm.quantity}
                  onChange={(e) => setPurForm({ ...purForm, quantity: e.target.value })}
                  className="px-2.5 py-1.5 text-xs border border-slate-300 rounded-lg bg-white"
                />
                <input
                  type="number"
                  step="0.01"
                  placeholder="Buy Rate"
                  value={purForm.purchasePrice}
                  onChange={(e) => setPurForm({ ...purForm, purchasePrice: e.target.value })}
                  className="px-2.5 py-1.5 text-xs border border-slate-300 rounded-lg bg-white"
                />
                <button
                  type="button"
                  onClick={handleAddPurchaseItem}
                  className="px-3 py-1.5 text-xs font-semibold text-white bg-slate-900 hover:bg-slate-800 rounded-lg"
                >
                  Add Line
                </button>
              </div>

              {purItems.length > 0 ? (
                <div className="divide-y divide-slate-200 text-xs pt-2">
                  {purItems.map((it, idx) => (
                    <div key={`${it.batchNumber}-${idx}`} className="py-1.5 flex items-center justify-between">
                      <span>
                        {it.medicineName} · Batch {it.batchNumber} · Exp {it.expiryDate} · {it.quantity} × {formatINR(it.purchasePrice)} (+{it.gstRate}% GST)
                      </span>
                      <span className="font-mono-num font-semibold">{formatINR(it.total)}</span>
                    </div>
                  ))}
                </div>
              ) : null}
            </div>

            <div className="flex justify-end">
              <button
                type="submit"
                className="px-4 py-2 text-xs font-semibold text-white bg-emerald-700 hover:bg-emerald-800 rounded-lg"
              >
                Save Purchase & Update Batches ({formatINR(purItems.reduce((s, i) => s + i.total, 0))})
              </button>
            </div>
          </form>

          <div className="bg-white border border-slate-200 rounded-xl overflow-x-auto">
            <table className="w-full text-xs text-left">
              <thead className="bg-slate-50 border-b border-slate-200 text-slate-600">
                <tr>
                  <th className="px-4 py-3 font-semibold">Invoice #</th>
                  <th className="px-4 py-3 font-semibold">Supplier</th>
                  <th className="px-4 py-3 font-semibold">Date</th>
                  <th className="px-4 py-3 font-semibold text-right">Total</th>
                  <th className="px-4 py-3 font-semibold">Payment</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {purchases.map((p) => (
                  <tr key={p.id}>
                    <td className="px-4 py-3 font-mono-num font-bold text-slate-900">{p.invoiceNo}</td>
                    <td className="px-4 py-3">{p.supplierName}</td>
                    <td className="px-4 py-3 font-mono-num">{p.purchaseDate}</td>
                    <td className="px-4 py-3 text-right font-mono-num font-semibold">{formatINR(p.totalAmount)}</td>
                    <td className="px-4 py-3 capitalize">{p.paymentStatus}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      ) : null}
    </div>
  );
}
