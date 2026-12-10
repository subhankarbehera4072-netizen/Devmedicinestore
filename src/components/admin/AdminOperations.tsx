import React, { useMemo, useState } from 'react';
import { Check, ExternalLink, Plus, Trash2, X } from 'lucide-react';
import {
  assignOrderToDeliveryStaff,
  createDocument,
  removeDocument,
  syncOrderTracking,
  updateDeliveryProgress,
  updateDocument,
} from '../../lib/firestoreService';
import { BOOTSTRAPPED_ADMIN_EMAIL } from '../../lib/firebase';
import { cleanStr, formatINR, formatTimestamp } from '../../lib/utils';
import type {
  Delivery,
  DeliveryStaff,
  Order,
  Prescription,
  UserProfile,
} from '../../types';

interface AdminOperationsProps {
  section: 'orders' | 'order_tracking' | 'prescriptions' | 'customers' | 'delivery_staff' | 'deliveries';
  orders: Order[];
  prescriptions: Prescription[];
  customers: UserProfile[];
  deliveryStaff: DeliveryStaff[];
  deliveries: Delivery[];
  adminName: string;
  onRefresh: () => Promise<void>;
}

export function AdminOperations({
  section,
  orders,
  prescriptions,
  customers,
  deliveryStaff,
  deliveries,
  adminName,
  onRefresh,
}: AdminOperationsProps) {
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('all');
  const [msg, setMsg] = useState('');
  const [rxNoteMap, setRxNoteMap] = useState<Record<string, string>>({});
  const [assignStaffMap, setAssignStaffMap] = useState<Record<string, string>>({});
  const [trackingNoteMap, setTrackingNoteMap] = useState<Record<string, string>>({});
  const [busyOrderId, setBusyOrderId] = useState('');

  // Delivery Staff Form
  const [staffForm, setStaffForm] = useState({
    uid: '',
    name: '',
    email: '',
    phone: '',
    vehicleNo: '',
    zone: 'Bahanaga Market',
    active: true,
  });

  const notify = (text: string) => {
    setMsg(text);
    setTimeout(() => setMsg(''), 3500);
  };

  const filteredOrders = useMemo(() => {
    const q = search.trim().toLowerCase();
    return orders.filter((o) => {
      if (statusFilter !== 'all' && o.orderStatus !== statusFilter) return false;
      if (!q) return true;
      return (
        o.orderNumber.toLowerCase().includes(q) ||
        o.customerName.toLowerCase().includes(q) ||
        o.customerPhone.includes(q)
      );
    });
  }, [orders, search, statusFilter]);

  const handleSaveStaff = async (e: React.FormEvent) => {
    e.preventDefault();
    const matchedUser = customers.find(
      (u) => u.email.toLowerCase() === staffForm.email.trim().toLowerCase()
    );
    const linkedUid = staffForm.uid.trim() || matchedUser?.uid || '';

    await createDocument('deliveryStaff', {
      uid: cleanStr(linkedUid, 128),
      name: cleanStr(staffForm.name, 120),
      email: cleanStr(staffForm.email, 160),
      phone: cleanStr(staffForm.phone, 20),
      vehicleNo: cleanStr(staffForm.vehicleNo, 40),
      zone: cleanStr(staffForm.zone, 80),
      active: staffForm.active,
    });

    if (linkedUid && matchedUser) {
      await updateDocument('users', linkedUid, { role: 'delivery', active: true });
    }

    setStaffForm({ uid: '', name: '', email: '', phone: '', vehicleNo: '', zone: 'Bahanaga Market', active: true });
    notify('Delivery staff member saved and role synced.');
    await onRefresh();
  };

  const handleReviewRx = async (rx: Prescription, decision: 'approved' | 'rejected') => {
    const notes = cleanStr(rxNoteMap[rx.id] || (decision === 'approved' ? 'Verified by pharmacist' : 'Unclear prescription'), 500);
    await updateDocument('prescriptions', rx.id, {
      status: decision,
      pharmacistNotes: notes,
      reviewedBy: cleanStr(adminName, 120),
    });

    // Update any orders linked to this prescription
    const linkedOrders = orders.filter((o) => o.prescriptionId === rx.id);
    for (const ord of linkedOrders) {
      const nextStatus: Order['orderStatus'] = decision === 'approved' ? 'confirmed' : 'cancelled';
      const note =
        decision === 'approved'
          ? 'Prescription verified by pharmacist — order confirmed.'
          : 'Prescription rejected — order cancelled.';
      await updateDocument('orders', ord.id, {
        prescriptionStatus: decision,
        orderStatus: nextStatus,
        deliveryNotes: note,
      });
      await syncOrderTracking(ord, {
        prescriptionStatus: decision,
        orderStatus: nextStatus,
        trackingNote: note,
      });
    }
    notify(`Prescription ${decision}. Linked orders & tracking updated.`);
    await onRefresh();
  };

  const DEFAULT_TRACKING_NOTES: Record<Order['orderStatus'], string> = {
    placed: 'Order received — pending verification by Dev Medicine Store.',
    awaiting_rx_review: 'Order pending pharmacist prescription review.',
    confirmed: 'Order verified and confirmed by Dev Medicine Store Bahanaga.',
    packed: 'Medicines packed and ready for dispatch.',
    assigned: 'Delivery partner assigned for your order.',
    out_for_delivery: 'Your order is out for delivery.',
    delivered: 'Order delivered successfully.',
    cancelled: 'Order has been cancelled.',
  };

  const handleUpdateOrderTracking = async (
    ord: Order,
    nextStatus: Order['orderStatus'],
    customNote?: string
  ) => {
    const rxBlocked = ord.requiresPrescription && ord.prescriptionStatus !== 'approved';
    if (
      rxBlocked &&
      ['confirmed', 'packed', 'assigned', 'out_for_delivery', 'delivered'].includes(nextStatus)
    ) {
      notify('Blocked: Prescription must be approved by a pharmacist before verifying/fulfilling this order.');
      return;
    }

    setBusyOrderId(ord.id);
    try {
      const note = cleanStr(
        (customNote !== undefined ? customNote : trackingNoteMap[ord.id]) ||
          DEFAULT_TRACKING_NOTES[nextStatus],
        300
      );
      const orderUpdate: Record<string, unknown> = {
        orderStatus: nextStatus,
        deliveryNotes: note,
      };
      if (nextStatus === 'delivered') {
        orderUpdate.deliveredAt = new Date().toISOString();
      }
      await updateDocument('orders', ord.id, orderUpdate);
      await syncOrderTracking(ord, {
        orderStatus: nextStatus,
        trackingNote: note,
      });
      notify(`Order ${ord.orderNumber} updated to ${nextStatus.replace(/_/g, ' ')} & live tracking synced.`);
      await onRefresh();
    } finally {
      setBusyOrderId('');
    }
  };

  return (
    <div className="space-y-6">
      {msg ? (
        <div className="p-3 text-xs font-medium text-emerald-900 bg-emerald-50 border border-emerald-200 rounded-lg">
          {msg}
        </div>
      ) : null}

      {/* ==================== ORDERS & ORDER TRACKING ==================== */}
      {section === 'orders' || section === 'order_tracking' ? (
        <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
          <div className="p-4 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="text-sm font-bold text-slate-900">
                {section === 'order_tracking'
                  ? `Live Order Tracking Control (${filteredOrders.length})`
                  : `Orders (${filteredOrders.length})`}
              </h2>
              <p className="text-[11px] text-slate-500 mt-0.5">
                Update status (Pending, Verified, Packed, Out for Delivery, Delivered) — customers see changes immediately by searching their Order ID.
              </p>
            </div>
            <div className="flex flex-wrap gap-2">
              <input
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search Order ID (ORD-...), customer..."
                className="px-3 py-1.5 text-xs border border-slate-300 rounded-lg"
              />
              <select
                value={statusFilter}
                onChange={(e) => setStatusFilter(e.target.value)}
                className="px-3 py-1.5 text-xs border border-slate-300 rounded-lg bg-white"
              >
                <option value="all">All Statuses</option>
                <option value="placed">Pending</option>
                <option value="awaiting_rx_review">Pending (Rx Review)</option>
                <option value="confirmed">Verified</option>
                <option value="packed">Packed</option>
                <option value="assigned">Assigned</option>
                <option value="out_for_delivery">Out for Delivery</option>
                <option value="delivered">Delivered</option>
                <option value="cancelled">Cancelled</option>
              </select>
            </div>
          </div>

          <div className="divide-y divide-slate-100">
            {filteredOrders.length === 0 ? (
              <p className="p-8 text-center text-xs text-slate-500">No orders found.</p>
            ) : (
              filteredOrders.map((ord) => {
                const rxBlocked = ord.requiresPrescription && ord.prescriptionStatus !== 'approved';
                const quickStatuses: Array<{ value: Order['orderStatus']; label: string }> = [
                  { value: 'placed', label: 'Pending' },
                  { value: 'confirmed', label: 'Verify' },
                  { value: 'packed', label: 'Packed' },
                  { value: 'out_for_delivery', label: 'Out for Delivery' },
                  { value: 'delivered', label: 'Delivered' },
                  { value: 'cancelled', label: 'Cancel' },
                ];
                return (
                  <div key={ord.id} className="p-5 space-y-3.5">
                    <div className="flex flex-wrap items-start justify-between gap-4">
                      <div>
                        <p className="text-sm font-bold text-slate-900 font-mono-num">
                          Order ID: {ord.orderNumber} · {ord.customerName} ({ord.customerPhone})
                        </p>
                        <p className="text-xs text-slate-500 mt-0.5">
                          {formatTimestamp(ord.createdAt)} · {ord.deliveryAddress}, {ord.city} {ord.pincode}
                        </p>
                        <p className="text-xs text-slate-700 mt-1">
                          Items: {ord.items.map((i) => `${i.name} ×${i.quantity}`).join(', ')}
                        </p>
                      </div>
                      <div className="text-right">
                        <p className="text-base font-bold font-mono-num text-slate-900">
                          {formatINR(ord.totalAmount)}
                        </p>
                        <p className="text-xs text-slate-600 uppercase">
                          {ord.paymentMethod} · Payment: <strong>{ord.paymentStatus}</strong>
                        </p>
                        {ord.upiPayerName || ord.utrNumber ? (
                          <div className="mt-1.5 inline-flex flex-wrap justify-end gap-1.5 text-[11px]">
                            {ord.upiPayerName ? (
                              <span className="px-2 py-0.5 bg-emerald-50 border border-emerald-200 text-emerald-900 rounded font-medium">
                                Paid By: {ord.upiPayerName}
                              </span>
                            ) : null}
                            {ord.utrNumber ? (
                              <span className="px-2 py-0.5 bg-slate-100 border border-slate-300 text-slate-900 rounded font-mono-num font-semibold">
                                UTR: {ord.utrNumber}
                              </span>
                            ) : null}
                          </div>
                        ) : null}
                        {ord.requiresPrescription ? (
                          <p className={`text-xs font-semibold ${rxBlocked ? 'text-amber-700' : 'text-emerald-700'}`}>
                            Rx: {ord.prescriptionStatus.replace('_', ' ')}
                          </p>
                        ) : null}
                      </div>
                    </div>

                    {/* Quick Status Buttons for Tracking */}
                    <div className="p-3 bg-slate-50 border border-slate-200 rounded-lg space-y-2.5">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="text-[11px] font-semibold text-slate-600 mr-1">Set Tracking Status:</span>
                        {quickStatuses.map((st) => {
                          const isActive = ord.orderStatus === st.value;
                          return (
                            <button
                              key={st.value}
                              type="button"
                              disabled={busyOrderId === ord.id}
                              onClick={() => handleUpdateOrderTracking(ord, st.value)}
                              className={`px-2.5 py-1 text-[11px] font-semibold rounded-md border transition-colors disabled:opacity-50 ${
                                isActive
                                  ? st.value === 'cancelled'
                                    ? 'bg-red-700 text-white border-red-700'
                                    : 'bg-emerald-700 text-white border-emerald-700'
                                  : 'bg-white text-slate-700 border-slate-300 hover:border-emerald-600 hover:text-emerald-800'
                              }`}
                            >
                              {st.label}
                            </button>
                          );
                        })}
                      </div>

                      <div className="flex flex-col sm:flex-row gap-2">
                        <input
                          type="text"
                          value={trackingNoteMap[ord.id] ?? ord.deliveryNotes ?? ''}
                          onChange={(e) =>
                            setTrackingNoteMap((prev) => ({ ...prev, [ord.id]: e.target.value }))
                          }
                          placeholder="Tracking update / current location note (visible to customer on Track Order)..."
                          className="flex-1 px-3 py-1.5 text-xs bg-white border border-slate-300 rounded-lg"
                        />
                        <button
                          type="button"
                          disabled={busyOrderId === ord.id}
                          onClick={() =>
                            handleUpdateOrderTracking(
                              ord,
                              ord.orderStatus,
                              trackingNoteMap[ord.id] ?? ord.deliveryNotes ?? ''
                            )
                          }
                          className="px-3 py-1.5 text-xs font-semibold text-white bg-slate-900 hover:bg-slate-800 rounded-lg whitespace-nowrap disabled:opacity-50"
                        >
                          {busyOrderId === ord.id ? 'Saving...' : 'Save Tracking Note'}
                        </button>
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <label className="text-xs text-slate-500">All Statuses:</label>
                        <select
                          value={ord.orderStatus}
                          disabled={busyOrderId === ord.id}
                          onChange={(e) =>
                            handleUpdateOrderTracking(ord, e.target.value as Order['orderStatus'])
                          }
                          className="px-2.5 py-1.5 text-xs border border-slate-300 rounded-lg bg-white"
                        >
                          <option value="placed">Pending (Placed)</option>
                          <option value="awaiting_rx_review">Pending (Rx Review)</option>
                          <option value="confirmed">Verified (Confirmed)</option>
                          <option value="packed">Packed</option>
                          <option value="assigned">Assigned</option>
                          <option value="out_for_delivery">Out for Delivery</option>
                          <option value="delivered">Delivered</option>
                          <option value="cancelled">Cancelled</option>
                        </select>
                      </div>

                      <div className="flex flex-wrap items-center gap-2">
                        <select
                          value={assignStaffMap[ord.id] || ''}
                          onChange={(e) => setAssignStaffMap((p) => ({ ...p, [ord.id]: e.target.value }))}
                          className="px-2.5 py-1.5 text-xs border border-slate-300 rounded-lg bg-white"
                        >
                          <option value="">
                            {ord.deliveryStaffName ? `Assigned: ${ord.deliveryStaffName}` : 'Assign Delivery Staff'}
                          </option>
                          {deliveryStaff
                            .filter((s) => s.active && s.uid)
                            .map((s) => (
                              <option key={s.id} value={s.id}>
                                {s.name} ({s.zone || s.phone})
                              </option>
                            ))}
                        </select>
                        <button
                          type="button"
                          disabled={rxBlocked || !assignStaffMap[ord.id]}
                          onClick={async () => {
                            const staff = deliveryStaff.find((s) => s.id === assignStaffMap[ord.id]);
                            if (!staff) return;
                            try {
                              await assignOrderToDeliveryStaff(ord, staff);
                              notify(`Assigned ${ord.orderNumber} to ${staff.name}.`);
                              await onRefresh();
                            } catch (err) {
                              notify(err instanceof Error ? err.message : 'Assignment failed.');
                            }
                          }}
                          className="px-3 py-1.5 text-xs font-semibold text-white bg-emerald-700 hover:bg-emerald-800 rounded-lg disabled:bg-slate-200 disabled:text-slate-500"
                        >
                          Assign Delivery
                        </button>
                      </div>
                    </div>
                  </div>
                );
              })
            )}
          </div>
        </div>
      ) : null}

      {/* ==================== PRESCRIPTIONS ==================== */}
      {section === 'prescriptions' ? (
        <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
          <div className="p-4 border-b border-slate-200">
            <h2 className="text-sm font-bold text-slate-900">
              Pharmacist Prescription Review Queue ({prescriptions.length})
            </h2>
          </div>
          <div className="divide-y divide-slate-100">
            {prescriptions.length === 0 ? (
              <p className="p-8 text-center text-xs text-slate-500">No prescriptions uploaded yet.</p>
            ) : (
              prescriptions.map((rx) => (
                <div key={rx.id} className="p-5 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
                  <div className="space-y-1">
                    <p className="text-sm font-bold text-slate-900">
                      {rx.customerName} · <span className="font-mono-num text-xs text-slate-600">{rx.customerPhone || '—'}</span>
                    </p>
                    <p className="text-xs text-slate-600">
                      File: <strong>{rx.fileName}</strong> · Uploaded {formatTimestamp(rx.createdAt)} · Status:{' '}
                      <strong
                        className={
                          rx.status === 'approved'
                            ? 'text-emerald-700'
                            : rx.status === 'rejected'
                            ? 'text-red-700'
                            : 'text-amber-700'
                        }
                      >
                        {rx.status.replace('_', ' ')}
                      </strong>
                    </p>
                    {rx.notes ? <p className="text-xs text-slate-500">Customer Note: {rx.notes}</p> : null}
                    <a
                      href={rx.fileUrl}
                      target="_blank"
                      rel="noreferrer"
                      className="inline-flex items-center gap-1 text-xs font-semibold text-emerald-700 hover:underline"
                    >
                      <ExternalLink className="w-3.5 h-3.5" />
                      Inspect Uploaded Prescription
                    </a>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    <input
                      type="text"
                      value={rxNoteMap[rx.id] ?? rx.pharmacistNotes ?? ''}
                      onChange={(e) => setRxNoteMap((p) => ({ ...p, [rx.id]: e.target.value }))}
                      placeholder="Pharmacist verification notes"
                      className="px-3 py-1.5 text-xs border border-slate-300 rounded-lg w-56"
                    />
                    <button
                      type="button"
                      onClick={() => handleReviewRx(rx, 'approved')}
                      className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-semibold text-white bg-emerald-700 hover:bg-emerald-800 rounded-lg"
                    >
                      <Check className="w-3.5 h-3.5" />
                      Approve
                    </button>
                    <button
                      type="button"
                      onClick={() => handleReviewRx(rx, 'rejected')}
                      className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-semibold text-red-700 bg-red-50 hover:bg-red-100 rounded-lg"
                    >
                      <X className="w-3.5 h-3.5" />
                      Reject
                    </button>
                  </div>
                </div>
              ))
            )}
          </div>
        </div>
      ) : null}

      {/* ==================== CUSTOMERS ==================== */}
      {section === 'customers' ? (
        <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
          <div className="p-4 border-b border-slate-200 flex items-center justify-between gap-4">
            <h2 className="text-sm font-bold text-slate-900">Registered Customers & Users ({customers.length})</h2>
            <input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search name, email, phone..."
              className="px-3 py-1.5 text-xs border border-slate-300 rounded-lg w-60"
            />
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-xs text-left">
              <thead className="bg-slate-50 border-b border-slate-200 text-slate-600">
                <tr>
                  <th className="px-4 py-3 font-semibold">Name & Email</th>
                  <th className="px-4 py-3 font-semibold">Phone</th>
                  <th className="px-4 py-3 font-semibold">Address</th>
                  <th className="px-4 py-3 font-semibold">Role</th>
                  <th className="px-4 py-3 font-semibold text-right">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {customers
                  .filter(
                    (c) =>
                      !search.trim() ||
                      c.name.toLowerCase().includes(search.toLowerCase()) ||
                      c.email.toLowerCase().includes(search.toLowerCase()) ||
                      (c.phone || '').includes(search)
                  )
                  .map((c) => (
                    <tr key={c.id}>
                      <td className="px-4 py-3">
                        <p className="font-semibold text-slate-900">{c.name}</p>
                        <p className="text-[11px] text-slate-500">{c.email}</p>
                      </td>
                      <td className="px-4 py-3 font-mono-num">{c.phone || '—'}</td>
                      <td className="px-4 py-3 text-slate-600">
                        {c.address ? `${c.address}, ${c.city || ''}` : '—'}
                      </td>
                      <td className="px-4 py-3">
                        {c.email.toLowerCase() === BOOTSTRAPPED_ADMIN_EMAIL.toLowerCase() ? (
                          <span className="text-xs font-semibold text-emerald-700">Sole Owner Admin</span>
                        ) : (
                          <select
                            value={c.role === 'admin' ? 'customer' : c.role}
                            onChange={async (e) => {
                              await updateDocument('users', c.id, { role: e.target.value });
                              notify(`Updated ${c.name} role to ${e.target.value}.`);
                              await onRefresh();
                            }}
                            className="px-2 py-1 text-xs border border-slate-300 rounded bg-white"
                          >
                            <option value="customer">Customer</option>
                            <option value="delivery">Delivery Staff</option>
                          </select>
                        )}
                      </td>
                      <td className="px-4 py-3 text-right">
                        {c.email.toLowerCase() === BOOTSTRAPPED_ADMIN_EMAIL.toLowerCase() ? (
                          <span className="text-xs font-semibold text-emerald-700">Active</span>
                        ) : (
                          <button
                            type="button"
                            onClick={async () => {
                              await updateDocument('users', c.id, { active: !c.active });
                              await onRefresh();
                            }}
                            className={`text-xs font-semibold ${c.active ? 'text-emerald-700' : 'text-red-700'}`}
                          >
                            {c.active ? 'Active' : 'Disabled'}
                          </button>
                        )}
                      </td>
                    </tr>
                  ))}
              </tbody>
            </table>
          </div>
        </div>
      ) : null}

      {/* ==================== DELIVERY STAFF ==================== */}
      {section === 'delivery_staff' ? (
        <>
          <form onSubmit={handleSaveStaff} className="bg-white border border-slate-200 rounded-xl p-5 space-y-4">
            <h2 className="text-base font-bold text-slate-900">Add Delivery Staff Member</h2>
            <p className="text-xs text-slate-500">
              Select a registered user account or enter their email to automatically link their Delivery Portal login.
            </p>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
              <select
                value={staffForm.uid}
                onChange={(e) => {
                  const u = customers.find((c) => c.uid === e.target.value);
                  setStaffForm({
                    ...staffForm,
                    uid: e.target.value,
                    name: u?.name || staffForm.name,
                    email: u?.email || staffForm.email,
                    phone: u?.phone || staffForm.phone,
                  });
                }}
                className="px-3 py-2 text-xs border border-slate-300 rounded-lg bg-white"
              >
                <option value="">Link Registered Account (Recommended)</option>
                {customers.map((u) => (
                  <option key={u.id} value={u.uid}>
                    {u.name} ({u.email})
                  </option>
                ))}
              </select>
              <input
                required
                placeholder="Staff Name *"
                value={staffForm.name}
                onChange={(e) => setStaffForm({ ...staffForm, name: e.target.value })}
                className="px-3 py-2 text-xs border border-slate-300 rounded-lg"
              />
              <input
                required
                type="email"
                placeholder="Login Email *"
                value={staffForm.email}
                onChange={(e) => setStaffForm({ ...staffForm, email: e.target.value })}
                className="px-3 py-2 text-xs border border-slate-300 rounded-lg"
              />
              <input
                required
                placeholder="Mobile Phone *"
                value={staffForm.phone}
                onChange={(e) => setStaffForm({ ...staffForm, phone: e.target.value })}
                className="px-3 py-2 text-xs border border-slate-300 rounded-lg"
              />
              <input
                placeholder="Vehicle No. (e.g., OD-01-XX-1234)"
                value={staffForm.vehicleNo}
                onChange={(e) => setStaffForm({ ...staffForm, vehicleNo: e.target.value })}
                className="px-3 py-2 text-xs border border-slate-300 rounded-lg"
              />
              <input
                placeholder="Delivery Zone"
                value={staffForm.zone}
                onChange={(e) => setStaffForm({ ...staffForm, zone: e.target.value })}
                className="px-3 py-2 text-xs border border-slate-300 rounded-lg"
              />
            </div>
            <div className="flex justify-end">
              <button
                type="submit"
                className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-emerald-700 hover:bg-emerald-800 rounded-lg"
              >
                <Plus className="w-3.5 h-3.5" />
                Save Delivery Staff
              </button>
            </div>
          </form>

          <div className="bg-white border border-slate-200 rounded-xl overflow-x-auto">
            <table className="w-full text-xs text-left">
              <thead className="bg-slate-50 border-b border-slate-200 text-slate-600">
                <tr>
                  <th className="px-4 py-3 font-semibold">Name</th>
                  <th className="px-4 py-3 font-semibold">Email & UID</th>
                  <th className="px-4 py-3 font-semibold">Phone</th>
                  <th className="px-4 py-3 font-semibold">Zone / Vehicle</th>
                  <th className="px-4 py-3 font-semibold text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {deliveryStaff.map((s) => (
                  <tr key={s.id}>
                    <td className="px-4 py-3 font-semibold text-slate-900">{s.name}</td>
                    <td className="px-4 py-3">
                      <p>{s.email}</p>
                      <p className="text-[11px] font-mono-num text-slate-400">{s.uid ? 'Account Linked' : 'Pending Login Link'}</p>
                    </td>
                    <td className="px-4 py-3 font-mono-num">{s.phone}</td>
                    <td className="px-4 py-3 text-slate-600">
                      {s.zone || '—'} · {s.vehicleNo || '—'}
                    </td>
                    <td className="px-4 py-3 text-right">
                      <button
                        type="button"
                        onClick={async () => {
                          await removeDocument('deliveryStaff', s.id);
                          notify('Delivery staff removed.');
                          await onRefresh();
                        }}
                        className="p-1.5 text-slate-500 hover:text-red-700"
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

      {/* ==================== DELIVERIES ==================== */}
      {section === 'deliveries' ? (
        <div className="bg-white border border-slate-200 rounded-xl overflow-x-auto">
          <div className="p-4 border-b border-slate-200">
            <h2 className="text-sm font-bold text-slate-900">All Deliveries & History ({deliveries.length})</h2>
          </div>
          <table className="w-full text-xs text-left">
            <thead className="bg-slate-50 border-b border-slate-200 text-slate-600">
              <tr>
                <th className="px-4 py-3 font-semibold">Order</th>
                <th className="px-4 py-3 font-semibold">Customer & Address</th>
                <th className="px-4 py-3 font-semibold">Delivery Staff</th>
                <th className="px-4 py-3 font-semibold text-right">Amount</th>
                <th className="px-4 py-3 font-semibold">Status</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {deliveries.map((d) => (
                <tr key={d.id}>
                  <td className="px-4 py-3 font-mono-num font-bold text-slate-900">{d.orderNumber}</td>
                  <td className="px-4 py-3">
                    <p className="font-semibold text-slate-900">{d.customerName} ({d.customerPhone})</p>
                    <p className="text-[11px] text-slate-500">{d.deliveryAddress}</p>
                  </td>
                  <td className="px-4 py-3 text-slate-700">{d.deliveryStaffName}</td>
                  <td className="px-4 py-3 text-right font-mono-num">
                    {formatINR(d.totalAmount)} ({d.paymentMethod.toUpperCase()})
                  </td>
                  <td className="px-4 py-3">
                    <select
                      value={d.status}
                      onChange={async (e) => {
                        await updateDeliveryProgress(d, e.target.value as Delivery['status'], d.remarks);
                        notify('Delivery status updated.');
                        await onRefresh();
                      }}
                      className="px-2 py-1 text-xs border border-slate-300 rounded bg-white"
                    >
                      <option value="assigned">Assigned</option>
                      <option value="picked_up">Picked Up</option>
                      <option value="out_for_delivery">Out for Delivery</option>
                      <option value="delivered">Delivered</option>
                      <option value="failed">Failed</option>
                    </select>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : null}
    </div>
  );
}
