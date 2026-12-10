import React, { useState } from 'react';
import {
  CheckCircle2,
  Mail,
  ShieldCheck,
  Trash2,
  UserPlus,
} from 'lucide-react';
import { BOOTSTRAPPED_ADMIN_EMAIL } from '../../lib/firebase';
import {
  addDelegatedAdminEmail,
  removeDelegatedAdminEmail,
  toggleDelegatedAdminEmail,
} from '../../lib/firestoreService';
import { formatTimestamp } from '../../lib/utils';
import type { AdminEmailGrant } from '../../types';

interface AdminAccessManagerProps {
  adminEmails: AdminEmailGrant[];
  isPrimaryOwner: boolean;
  currentUserEmail: string;
  onRefresh: () => Promise<void>;
}

export function AdminAccessManager({
  adminEmails,
  isPrimaryOwner,
  currentUserEmail,
  onRefresh,
}: AdminAccessManagerProps) {
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [saving, setSaving] = useState(false);
  const [busyId, setBusyId] = useState('');
  const [msg, setMsg] = useState('');
  const [errMsg, setErrMsg] = useState('');

  const handleAddAdmin = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrMsg('');
    setMsg('');
    setSaving(true);
    try {
      await addDelegatedAdminEmail({
        email,
        name: name.trim() || email.split('@')[0] || 'Store Admin',
        addedBy: currentUserEmail || BOOTSTRAPPED_ADMIN_EMAIL,
      });
      setMsg(`Admin access granted to ${email.trim().toLowerCase()}. They can now sign in to Admin Panel with Google.`);
      setName('');
      setEmail('');
      await onRefresh();
    } catch (err) {
      setErrMsg(err instanceof Error ? err.message : 'Unable to add admin account.');
    } finally {
      setSaving(false);
    }
  };

  const handleToggle = async (item: AdminEmailGrant) => {
    setErrMsg('');
    setMsg('');
    setBusyId(item.id);
    try {
      await toggleDelegatedAdminEmail(item.id, !item.active);
      setMsg(`${item.email} is now ${!item.active ? 'Active' : 'Paused'}.`);
      await onRefresh();
    } catch (err) {
      setErrMsg(err instanceof Error ? err.message : 'Unable to update admin status.');
    } finally {
      setBusyId('');
    }
  };

  const handleRemove = async (item: AdminEmailGrant) => {
    setErrMsg('');
    setMsg('');
    setBusyId(item.id);
    try {
      await removeDelegatedAdminEmail(item.id);
      setMsg(`Admin access removed for ${item.email}.`);
      await onRefresh();
    } catch (err) {
      setErrMsg(err instanceof Error ? err.message : 'Unable to remove admin account.');
    } finally {
      setBusyId('');
    }
  };

  return (
    <div className="space-y-6">
      {msg ? (
        <div className="p-3.5 text-xs font-medium text-emerald-900 bg-emerald-50 border border-emerald-200 rounded-lg flex items-center gap-2">
          <CheckCircle2 className="w-4 h-4 text-emerald-700 shrink-0" />
          <span>{msg}</span>
        </div>
      ) : null}
      {errMsg ? (
        <div className="p-3.5 text-xs font-medium text-red-900 bg-red-50 border border-red-200 rounded-lg">
          {errMsg}
        </div>
      ) : null}

      {/* Primary Owner Card */}
      <div className="bg-white border border-slate-200 rounded-xl p-5 flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-lg bg-emerald-50 text-emerald-700 flex items-center justify-center shrink-0">
            <ShieldCheck className="w-5 h-5" />
          </div>
          <div>
            <p className="text-xs font-semibold text-emerald-700">Primary Store Owner (Permanent Admin)</p>
            <p className="text-sm font-bold text-slate-900 font-mono">{BOOTSTRAPPED_ADMIN_EMAIL}</p>
          </div>
        </div>
        <span className="text-xs font-semibold text-emerald-800 bg-emerald-50 border border-emerald-200 px-3 py-1 rounded-md">
          Full Owner Control
        </span>
      </div>

      {/* Add New Admin Form (Primary Owner Only) */}
      {isPrimaryOwner ? (
        <form onSubmit={handleAddAdmin} className="bg-white border border-slate-200 rounded-xl p-6 space-y-4">
          <div>
            <h2 className="text-base font-bold text-slate-900 flex items-center gap-2">
              <UserPlus className="w-4 h-4 text-emerald-700" />
              Add New Admin by Email
            </h2>
            <p className="text-xs text-slate-500 mt-1">
              Enter the Gmail / Google email address of the person you want to make an Admin. They can then open the website → Admin Panel and sign in using <strong>Continue with Google</strong>.
            </p>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-xs">
            <div>
              <label className="block font-medium text-slate-700 mb-1">Admin Name *</label>
              <input
                type="text"
                required
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="e.g., Pharmacist / Manager Name"
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:border-emerald-600"
              />
            </div>
            <div>
              <label className="block font-medium text-slate-700 mb-1">Google / Email Address *</label>
              <div className="relative">
                <Mail className="w-4 h-4 text-slate-400 absolute left-3 top-2.5" />
                <input
                  type="email"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="newadmin@gmail.com"
                  className="w-full pl-9 pr-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:border-emerald-600"
                />
              </div>
            </div>
          </div>

          <div className="flex justify-end">
            <button
              type="submit"
              disabled={saving}
              className="inline-flex items-center gap-2 px-5 py-2.5 text-xs font-semibold text-white bg-emerald-700 hover:bg-emerald-800 rounded-lg disabled:opacity-50"
            >
              <UserPlus className="w-4 h-4" />
              {saving ? 'Adding Admin...' : 'Add Admin Account'}
            </button>
          </div>
        </form>
      ) : (
        <div className="p-4 bg-slate-50 border border-slate-200 rounded-xl text-xs text-slate-600">
          Only the Primary Store Owner (<span className="font-mono font-semibold">{BOOTSTRAPPED_ADMIN_EMAIL}</span>) can add, pause, or remove Admin accounts.
        </div>
      )}

      {/* List of Added Admins */}
      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between">
          <div>
            <h3 className="text-sm font-bold text-slate-900">Added Admin Accounts ({adminEmails.length})</h3>
            <p className="text-xs text-slate-500 mt-0.5">
              Active accounts below can sign in to the Admin Panel and manage medicines, doctors, appointments, gallery photos, and billing.
            </p>
          </div>
        </div>

        {adminEmails.length === 0 ? (
          <div className="p-8 text-center text-xs text-slate-500">
            No extra admin accounts added yet. Use the form above to grant admin access by email.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-xs text-left">
              <thead className="bg-slate-50 border-b border-slate-200 text-slate-600">
                <tr>
                  <th className="px-4 py-3 font-semibold">Name</th>
                  <th className="px-4 py-3 font-semibold">Email</th>
                  <th className="px-4 py-3 font-semibold">Status</th>
                  <th className="px-4 py-3 font-semibold">Added On</th>
                  {isPrimaryOwner ? <th className="px-4 py-3 font-semibold text-right">Actions</th> : null}
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {adminEmails.map((item) => (
                  <tr key={item.id}>
                    <td className="px-4 py-3 font-semibold text-slate-900">{item.name}</td>
                    <td className="px-4 py-3 font-mono text-slate-700">{item.email}</td>
                    <td className="px-4 py-3">
                      <span
                        className={`font-semibold ${
                          item.active ? 'text-emerald-700' : 'text-amber-700'
                        }`}
                      >
                        {item.active ? 'Active' : 'Paused'}
                      </span>
                    </td>
                    <td className="px-4 py-3 text-slate-500">{formatTimestamp(item.createdAt)}</td>
                    {isPrimaryOwner ? (
                      <td className="px-4 py-3 text-right whitespace-nowrap space-x-2">
                        <button
                          type="button"
                          disabled={busyId === item.id}
                          onClick={() => handleToggle(item)}
                          className="px-2.5 py-1 text-xs font-semibold text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-md disabled:opacity-50"
                        >
                          {item.active ? 'Pause' : 'Activate'}
                        </button>
                        <button
                          type="button"
                          disabled={busyId === item.id}
                          onClick={() => handleRemove(item)}
                          className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-semibold text-red-700 bg-red-50 hover:bg-red-100 rounded-md disabled:opacity-50"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                          Remove
                        </button>
                      </td>
                    ) : null}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}
