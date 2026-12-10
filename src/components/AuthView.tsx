import React, { useState } from 'react';
import { ArrowLeft, Lock, Mail, Truck } from 'lucide-react';
import { useApp } from '../context/AppContext';
import { auth, BOOTSTRAPPED_ADMIN_EMAIL } from '../lib/firebase';
import { ASSETS } from '../types';

interface AuthViewProps {
  mode?: 'customer' | 'delivery' | 'admin';
  onBack: () => void;
  onSuccess: () => void;
}

export function AuthView({ mode = 'customer', onBack, onSuccess }: AuthViewProps) {
  const { signInGoogle, signInEmail, logout, t } = useApp();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  const verifyAdminAccess = async (): Promise<boolean> => {
    if (mode !== 'admin') return true;
    const current = auth.currentUser;
    const isOwner =
      Boolean(current?.emailVerified) &&
      (current?.email || '').toLowerCase() === BOOTSTRAPPED_ADMIN_EMAIL.toLowerCase();
    if (!isOwner) {
      await logout();
      setError('Access denied. Only the sole authorized store owner can sign in to the Admin Panel.');
      return false;
    }
    return true;
  };

  const handleGoogle = async () => {
    setError('');
    setLoading(true);
    try {
      await signInGoogle();
      const allowed = await verifyAdminAccess();
      if (allowed) {
        onSuccess();
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Google sign-in failed.';
      if (msg.includes('unauthorized-domain')) {
        const host = typeof window !== 'undefined' ? window.location.hostname : 'this domain';
        setError(
          `Domain "${host}" is not yet authorized in Firebase Authentication. Open Firebase Console -> Authentication -> Settings -> Authorized domains -> Add "${host}", then try Google Sign-In again.`
        );
      } else {
        setError(msg);
      }
    } finally {
      setLoading(false);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');

    if (
      mode === 'admin' &&
      email.trim().toLowerCase() !== BOOTSTRAPPED_ADMIN_EMAIL.toLowerCase()
    ) {
      setError('Access denied. Only the sole authorized store owner can sign in to the Admin Panel.');
      return;
    }

    setLoading(true);
    try {
      await signInEmail(email, password);
      const allowed = await verifyAdminAccess();
      if (allowed) {
        onSuccess();
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Authentication failed.';
      if (msg.includes('operation-not-allowed')) {
        setError(
          'Email/Password sign-in is not yet enabled in your Firebase Console (Authentication -> Sign-in method -> Email/Password). Please sign in using Continue with Google.'
        );
      } else {
        setError(msg);
      }
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="max-w-md mx-auto py-10 px-4">
      <button
        type="button"
        onClick={onBack}
        className="inline-flex items-center gap-2 text-sm font-medium text-slate-600 hover:text-slate-900 mb-6"
      >
        <ArrowLeft className="w-4 h-4" />
        {t('back')}
      </button>

      <div className="bg-white border border-slate-200 rounded-xl p-7">
        <div className="flex items-center gap-3 mb-2">
          {mode === 'delivery' ? (
            <div className="w-10 h-10 rounded-lg bg-emerald-50 text-emerald-700 flex items-center justify-center shrink-0">
              <Truck className="w-5 h-5" />
            </div>
          ) : (
            <img
              src={ASSETS.storeLogo}
              alt="Dev Medicine Store Logo"
              referrerPolicy="no-referrer"
              className="w-10 h-10 rounded-lg object-cover border border-emerald-200 bg-white shrink-0"
            />
          )}
          <div>
            <h1 className="text-xl font-bold text-slate-900">
              {mode === 'delivery'
                ? t('deliveryPortal')
                : mode === 'admin'
                ? 'Owner Admin Login'
                : t('signIn')}
            </h1>
            <p className="text-xs text-slate-500">
              {mode === 'delivery'
                ? 'Authorized delivery staff login for assigned orders'
                : mode === 'admin'
                ? 'Restricted to the sole authorized store owner account'
                : 'Dev Medicine Store Bahanaga'}
            </p>
          </div>
        </div>

        <button
          type="button"
          onClick={handleGoogle}
          disabled={loading}
          className="mt-5 w-full flex items-center justify-center gap-2.5 px-4 py-2.5 text-sm font-semibold text-slate-900 bg-white border border-slate-300 hover:bg-slate-50 rounded-lg transition-colors disabled:opacity-50"
        >
          <svg className="w-4 h-4" viewBox="0 0 24 24" aria-hidden="true">
            <path
              fill="#4285F4"
              d="M23.49 12.27c0-.79-.07-1.54-.2-2.27H12v4.3h6.44a5.5 5.5 0 0 1-2.39 3.61v3h3.87c2.26-2.08 3.57-5.15 3.57-8.64Z"
            />
            <path
              fill="#34A853"
              d="M12 24c3.24 0 5.95-1.07 7.93-2.91l-3.87-3c-1.07.72-2.45 1.15-4.06 1.15-3.12 0-5.77-2.11-6.72-4.95H1.28v3.1A12 12 0 0 0 12 24Z"
            />
            <path
              fill="#FBBC05"
              d="M5.28 14.29a7.2 7.2 0 0 1 0-4.58v-3.1H1.28a12 12 0 0 0 0 10.78l4-3.1Z"
            />
            <path
              fill="#EA4335"
              d="M12 4.76c1.76 0 3.34.61 4.58 1.8l3.44-3.44C17.94 1.19 15.24 0 12 0A12 12 0 0 0 1.28 6.61l4 3.1c.95-2.84 3.6-4.95 6.72-4.95Z"
            />
          </svg>
          {t('continueWithGoogle')}
        </button>

        <div className="my-5 flex items-center gap-3 text-xs text-slate-400">
          <div className="h-px bg-slate-200 flex-1" />
          <span>or sign in with email</span>
          <div className="h-px bg-slate-200 flex-1" />
        </div>

        <form onSubmit={handleSubmit} className="space-y-3.5">
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">Email Address</label>
            <div className="relative">
              <Mail className="w-4 h-4 text-slate-400 absolute left-3 top-2.5" />
              <input
                type="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="you@example.com"
                className="w-full pl-9 pr-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:border-emerald-600"
              />
            </div>
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">Password</label>
            <div className="relative">
              <Lock className="w-4 h-4 text-slate-400 absolute left-3 top-2.5" />
              <input
                type="password"
                required
                minLength={6}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="Minimum 6 characters"
                className="w-full pl-9 pr-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:border-emerald-600"
              />
            </div>
          </div>

          {error ? (
            <div className="p-3 text-xs text-red-700 bg-red-50 border border-red-200 rounded-lg">{error}</div>
          ) : null}

          <button
            type="submit"
            disabled={loading}
            className="w-full py-2.5 px-4 text-sm font-semibold text-white bg-emerald-700 hover:bg-emerald-800 rounded-lg transition-colors disabled:opacity-50"
          >
            {loading ? 'Please wait...' : t('signIn')}
          </button>
        </form>
      </div>
    </div>
  );
}
