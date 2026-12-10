import React, { useCallback, useEffect, useState } from 'react';
import {
  ArrowLeft,
  CheckCircle2,
  MapPin,
  Package,
  Phone,
  RefreshCw,
  Truck,
} from 'lucide-react';
import { useApp } from '../context/AppContext';
import {
  listCollection,
  listScopedCollection,
  updateDeliveryProgress,
} from '../lib/firestoreService';
import { formatINR, formatTimestamp } from '../lib/utils';
import type { Delivery } from '../types';
import { AuthView } from './AuthView';

interface DeliveryPortalProps {
  onBackToStore: () => void;
}

export function DeliveryPortal({ onBackToStore }: DeliveryPortalProps) {
  const { user, profile, isAdmin, isDelivery, logout } = useApp();
  const [deliveries, setDeliveries] = useState<Delivery[]>([]);
  const [loading, setLoading] = useState(false);
  const [tab, setTab] = useState<'active' | 'history'>('active');
  const [remarksMap, setRemarksMap] = useState<Record<string, string>>({});
  const [busyId, setBusyId] = useState('');
  const [error, setError] = useState('');

  const loadDeliveries = useCallback(async () => {
    if (!user || !isDelivery) return;
    setLoading(true);
    setError('');
    try {
      const list = isAdmin
        ? await listCollection<Delivery>('deliveries', 100)
        : await listScopedCollection<Delivery>('deliveries', 'deliveryStaffUid', user.uid, 100);
      setDeliveries(list.sort((a, b) => (b.createdAt?.toMillis?.() || 0) - (a.createdAt?.toMillis?.() || 0)));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load deliveries.');
    } finally {
      setLoading(false);
    }
  }, [user, isAdmin, isDelivery]);

  useEffect(() => {
    loadDeliveries();
  }, [loadDeliveries]);

  if (!user) {
    return (
      <div className="min-h-screen bg-[#F8FAFC]">
        <AuthView mode="delivery" onBack={onBackToStore} onSuccess={loadDeliveries} />
      </div>
    );
  }

  if (!isDelivery) {
    return (
      <div className="min-h-screen bg-[#F8FAFC] flex items-center justify-center p-6">
        <div className="max-w-md w-full bg-white border border-slate-200 rounded-xl p-7 text-center space-y-4">
          <div className="w-12 h-12 rounded-xl bg-amber-50 text-amber-700 mx-auto flex items-center justify-center">
            <Truck className="w-6 h-6" />
          </div>
          <h1 className="text-xl font-bold text-slate-900">Delivery Access Required</h1>
          <p className="text-sm text-slate-600">
            Signed in as <strong>{user.email}</strong>. Ask the Pharmacy Admin to activate your account in Admin Panel → Delivery Staff (role: delivery).
          </p>
          <div className="flex justify-center gap-3 pt-2">
            <button
              type="button"
              onClick={onBackToStore}
              className="px-4 py-2 text-sm font-semibold text-white bg-emerald-700 hover:bg-emerald-800 rounded-lg"
            >
              Back to Storefront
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

  const activeDeliveries = deliveries.filter((d) =>
    ['assigned', 'picked_up', 'out_for_delivery'].includes(d.status)
  );
  const completedDeliveries = deliveries.filter((d) => ['delivered', 'failed'].includes(d.status));
  const visible = tab === 'active' ? activeDeliveries : completedDeliveries;

  const handleStatusUpdate = async (del: Delivery, nextStatus: Delivery['status']) => {
    setBusyId(del.id);
    setError('');
    try {
      await updateDeliveryProgress(del, nextStatus, remarksMap[del.id] ?? del.remarks ?? '');
      await loadDeliveries();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Status update failed.');
    } finally {
      setBusyId('');
    }
  };

  return (
    <div className="min-h-screen bg-[#F8FAFC] text-slate-900">
      <header className="bg-white border-b border-slate-200 sticky top-0 z-20">
        <div className="max-w-5xl mx-auto px-4 sm:px-6 h-16 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={onBackToStore}
              className="inline-flex items-center gap-1.5 text-sm font-medium text-slate-600 hover:text-slate-900 whitespace-nowrap"
            >
              <ArrowLeft className="w-4 h-4" />
              Store
            </button>
            <span className="text-slate-300">/</span>
            <span className="text-base font-bold font-display text-slate-900 whitespace-nowrap">
              Delivery Portal
            </span>
          </div>

          <div className="flex items-center gap-3">
            <span className="hidden sm:inline text-xs text-slate-500">
              {profile?.name || user.displayName || user.email}
            </span>
            <button
              type="button"
              onClick={loadDeliveries}
              className="p-2 text-slate-600 hover:text-slate-900 border border-slate-200 rounded-lg"
              aria-label="Refresh deliveries"
            >
              <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} />
            </button>
            <button
              type="button"
              onClick={logout}
              className="px-3 py-1.5 text-xs font-semibold text-red-700 bg-red-50 hover:bg-red-100 rounded-lg"
            >
              Sign Out
            </button>
          </div>
        </div>
      </header>

      <main className="max-w-5xl mx-auto px-4 sm:px-6 py-8 space-y-6">
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-4">
          <div className="bg-white border border-slate-200 rounded-xl p-4">
            <p className="text-xs text-slate-500">Assigned Active</p>
            <p className="text-2xl font-bold font-mono-num mt-1">{activeDeliveries.length}</p>
          </div>
          <div className="bg-white border border-slate-200 rounded-xl p-4">
            <p className="text-xs text-slate-500">Out for Delivery</p>
            <p className="text-2xl font-bold font-mono-num mt-1 text-amber-700">
              {deliveries.filter((d) => d.status === 'out_for_delivery').length}
            </p>
          </div>
          <div className="bg-white border border-slate-200 rounded-xl p-4">
            <p className="text-xs text-slate-500">Completed</p>
            <p className="text-2xl font-bold font-mono-num mt-1 text-emerald-700">
              {deliveries.filter((d) => d.status === 'delivered').length}
            </p>
          </div>
          <div className="bg-white border border-slate-200 rounded-xl p-4">
            <p className="text-xs text-slate-500">COD To Collect</p>
            <p className="text-xl font-bold font-mono-num mt-1">
              {formatINR(
                activeDeliveries
                  .filter((d) => d.paymentMethod === 'cod')
                  .reduce((sum, d) => sum + d.totalAmount, 0)
              )}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-1 p-1 bg-slate-200/70 rounded-lg w-fit">
          <button
            type="button"
            onClick={() => setTab('active')}
            className={`px-4 py-2 text-xs font-semibold rounded-md transition-colors ${
              tab === 'active' ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600'
            }`}
          >
            Active Assignments ({activeDeliveries.length})
          </button>
          <button
            type="button"
            onClick={() => setTab('history')}
            className={`px-4 py-2 text-xs font-semibold rounded-md transition-colors ${
              tab === 'history' ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600'
            }`}
          >
            Delivery History ({completedDeliveries.length})
          </button>
        </div>

        {error ? (
          <p className="p-3 text-xs text-red-700 bg-red-50 border border-red-200 rounded-lg">{error}</p>
        ) : null}

        {visible.length === 0 ? (
          <div className="bg-white border border-slate-200 rounded-xl p-10 text-center text-sm text-slate-500">
            {tab === 'active'
              ? 'No active deliveries assigned right now.'
              : 'No completed delivery history yet.'}
          </div>
        ) : (
          <div className="space-y-4">
            {visible.map((del) => (
              <div key={del.id} className="bg-white border border-slate-200 rounded-xl p-6 space-y-4">
                <div className="flex flex-wrap items-start justify-between gap-4">
                  <div>
                    <p className="text-sm font-bold text-slate-900 font-mono-num">
                      {del.orderNumber} · {del.customerName}
                    </p>
                    <p className="text-xs text-slate-500 mt-0.5">
                      Assigned: {formatTimestamp(del.createdAt)} · Staff: {del.deliveryStaffName}
                    </p>
                  </div>
                  <div className="text-right">
                    <p className="text-base font-bold text-slate-900 font-mono-num">
                      {formatINR(del.totalAmount)}
                    </p>
                    <p className="text-xs font-semibold text-emerald-700 uppercase">
                      {del.paymentMethod} · {del.paymentStatus}
                    </p>
                  </div>
                </div>

                <div className="p-3.5 bg-slate-50 border border-slate-200 rounded-lg space-y-1.5 text-xs text-slate-700">
                  <p className="flex items-start gap-2">
                    <MapPin className="w-4 h-4 text-emerald-700 shrink-0 mt-0.5" />
                    <span>
                      {del.deliveryAddress}
                      {del.city ? `, ${del.city}` : ''}
                      {del.pincode ? ` - ${del.pincode}` : ''}
                    </span>
                  </p>
                  <p className="flex items-center gap-2">
                    <Phone className="w-4 h-4 text-emerald-700 shrink-0" />
                    <a href={`tel:${del.customerPhone}`} className="font-mono-num font-semibold text-emerald-700 hover:underline">
                      {del.customerPhone}
                    </a>
                  </p>
                </div>

                {tab === 'active' ? (
                  <div className="space-y-3 pt-2 border-t border-slate-100">
                    <input
                      type="text"
                      value={remarksMap[del.id] ?? del.remarks ?? ''}
                      onChange={(e) => setRemarksMap((prev) => ({ ...prev, [del.id]: e.target.value }))}
                      placeholder="Delivery note (e.g., Handed to family member / COD collected)"
                      className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg"
                    />
                    <div className="flex flex-wrap items-center gap-2.5">
                      {del.status === 'assigned' ? (
                        <button
                          type="button"
                          disabled={busyId === del.id}
                          onClick={() => handleStatusUpdate(del, 'picked_up')}
                          className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-slate-800 bg-slate-100 hover:bg-slate-200 rounded-lg"
                        >
                          <Package className="w-3.5 h-3.5" />
                          Mark Picked Up
                        </button>
                      ) : null}
                      {del.status === 'assigned' || del.status === 'picked_up' ? (
                        <button
                          type="button"
                          disabled={busyId === del.id}
                          onClick={() => handleStatusUpdate(del, 'out_for_delivery')}
                          className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-amber-600 hover:bg-amber-700 rounded-lg"
                        >
                          <Truck className="w-3.5 h-3.5" />
                          Out for Delivery
                        </button>
                      ) : null}
                      <button
                        type="button"
                        disabled={busyId === del.id}
                        onClick={() => handleStatusUpdate(del, 'delivered')}
                        className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-emerald-700 hover:bg-emerald-800 rounded-lg"
                      >
                        <CheckCircle2 className="w-3.5 h-3.5" />
                        Record Delivery Completed
                      </button>
                      <button
                        type="button"
                        disabled={busyId === del.id}
                        onClick={() => handleStatusUpdate(del, 'failed')}
                        className="px-3.5 py-2 text-xs font-semibold text-red-700 bg-red-50 hover:bg-red-100 rounded-lg"
                      >
                        Mark Failed
                      </button>
                    </div>
                  </div>
                ) : (
                  <div className="text-xs text-slate-600 flex flex-wrap justify-between gap-2 pt-2 border-t border-slate-100">
                    <span>
                      Status: <strong className={del.status === 'delivered' ? 'text-emerald-700' : 'text-red-700'}>{del.status}</strong>
                      {del.remarks ? ` · ${del.remarks}` : ''}
                    </span>
                    <span>Completed: {formatTimestamp(del.completedAt || del.updatedAt)}</span>
                  </div>
                )}
              </div>
            ))}
          </div>
        )}
      </main>
    </div>
  );
}
