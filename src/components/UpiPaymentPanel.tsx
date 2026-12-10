import React, { useEffect, useState } from 'react';
import { Check, Copy, ExternalLink, RefreshCw, ShieldCheck } from 'lucide-react';
import { formatINR, generateQrDataUrl } from '../lib/utils';

interface UpiPaymentPanelProps {
  referenceId: string;
  amount: number;
  upiId: string;
  merchantName: string;
  upiIntentUrl: string;
  status: 'pending' | 'paid' | 'failed' | 'cancelled';
  verifiedByWebhook?: boolean;
  gatewayOrderId?: string;
  utrNumber?: string;
  onStatusChecked?: (result: {
    status: 'pending' | 'paid' | 'failed' | 'cancelled';
    verifiedByWebhook: boolean;
    utrNumber?: string;
  }) => void;
}

export function UpiPaymentPanel({
  referenceId,
  amount,
  upiId,
  merchantName,
  upiIntentUrl,
  status,
  verifiedByWebhook = false,
  gatewayOrderId,
  utrNumber,
  onStatusChecked,
}: UpiPaymentPanelProps) {
  const [qrUrl, setQrUrl] = useState('');
  const [copied, setCopied] = useState(false);
  const [checking, setChecking] = useState(false);
  const [checkMsg, setCheckMsg] = useState('');

  useEffect(() => {
    let mounted = true;
    generateQrDataUrl(upiIntentUrl)
      .then((url) => {
        if (mounted) setQrUrl(url);
      })
      .catch(() => {});
    return () => {
      mounted = false;
    };
  }, [upiIntentUrl]);

  const handleCopyUpi = async () => {
    try {
      await navigator.clipboard.writeText(upiId);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      // Clipboard blocked
    }
  };

  const handleVerifyStatus = async () => {
    setChecking(true);
    setCheckMsg('');
    try {
      const res = await fetch(`/api/payments/verify-status/${encodeURIComponent(referenceId)}`);
      if (!res.ok) throw new Error('Unable to check payment gateway status.');
      const data = (await res.json()) as {
        status: 'pending' | 'paid' | 'failed' | 'cancelled';
        verifiedByWebhook: boolean;
        utrNumber?: string;
        webhookConfigured: boolean;
      };
      onStatusChecked?.(data);
      if (data.status === 'paid' && data.verifiedByWebhook) {
        setCheckMsg('Payment confirmed via verified gateway webhook.');
      } else if (!data.webhookConfigured) {
        setCheckMsg(
          'Awaiting confirmation. Live webhook secret is not configured yet—pharmacy admin will confirm after bank settlement.'
        );
      } else {
        setCheckMsg('Still Pending — no verified gateway webhook settlement received yet.');
      }
    } catch (err) {
      setCheckMsg(err instanceof Error ? err.message : 'Status check failed.');
    } finally {
      setChecking(false);
    }
  };

  const statusLabel =
    status === 'paid'
      ? 'Paid'
      : status === 'failed'
      ? 'Failed'
      : status === 'cancelled'
      ? 'Cancelled'
      : 'Pending';

  const statusColor =
    status === 'paid'
      ? 'text-emerald-700'
      : status === 'failed' || status === 'cancelled'
      ? 'text-red-700'
      : 'text-amber-700';

  return (
    <div className="bg-white border border-slate-200 rounded-xl p-6">
      <div className="flex flex-wrap items-start justify-between gap-4 pb-4 border-b border-slate-100">
        <div>
          <p className="text-xs font-medium text-slate-500">UPI Payment Request</p>
          <h3 className="text-lg font-bold text-slate-900 mt-0.5">{merchantName}</h3>
          <p className="text-xs text-slate-500 mt-1 font-mono-num">Ref: {referenceId}</p>
        </div>
        <div className="text-right">
          <p className="text-2xl font-bold text-slate-900 font-mono-num">{formatINR(amount)}</p>
          <p className={`text-xs font-semibold mt-1 ${statusColor}`}>
            Status: {statusLabel}
            {verifiedByWebhook ? ' · Verified Webhook' : ''}
          </p>
        </div>
      </div>

      <div className="mt-5 grid grid-cols-1 md:grid-cols-2 gap-6 items-center">
        <div className="flex flex-col items-center justify-center p-4 bg-slate-50 border border-slate-200 rounded-lg">
          {qrUrl ? (
            <img
              src={qrUrl}
              alt={`Merchant UPI QR code for ${merchantName}`}
              className="w-52 h-52 bg-white p-2 rounded-lg border border-slate-200"
            />
          ) : (
            <div className="w-52 h-52 bg-white border border-slate-200 rounded-lg flex items-center justify-center text-xs text-slate-400">
              Generating UPI QR...
            </div>
          )}
          <p className="text-xs text-slate-500 mt-3 text-center">
            Scan with Google Pay, PhonePe, Paytm, or BHIM (Desktop & Counter QR)
          </p>
        </div>

        <div className="space-y-4">
          <div>
            <p className="text-xs font-medium text-slate-500">Merchant UPI ID</p>
            <div className="mt-1 flex items-center justify-between gap-2 px-3 py-2 bg-slate-50 border border-slate-200 rounded-lg">
              <span className="text-sm font-mono font-medium text-slate-900 truncate">{upiId}</span>
              <button
                type="button"
                onClick={handleCopyUpi}
                className="inline-flex items-center gap-1.5 text-xs font-medium text-emerald-700 hover:text-emerald-800 whitespace-nowrap shrink-0"
              >
                {copied ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                {copied ? 'Copied' : 'Copy UPI ID'}
              </button>
            </div>
          </div>

          {gatewayOrderId ? (
            <p className="text-xs text-slate-500 font-mono-num">Gateway Order: {gatewayOrderId}</p>
          ) : null}
          {utrNumber ? (
            <p className="text-xs text-emerald-700 font-mono-num">UTR / RRN: {utrNumber}</p>
          ) : null}

          <div className="flex flex-wrap gap-2.5">
            <a
              href={upiIntentUrl}
              className="inline-flex items-center justify-center gap-2 px-4 py-2.5 text-sm font-semibold text-white bg-emerald-700 hover:bg-emerald-800 rounded-lg transition-colors whitespace-nowrap shrink-0"
            >
              <ExternalLink className="w-4 h-4" />
              Pay with UPI App
            </a>
            <button
              type="button"
              onClick={handleVerifyStatus}
              disabled={checking}
              className="inline-flex items-center justify-center gap-2 px-4 py-2.5 text-sm font-medium text-slate-700 bg-white border border-slate-300 hover:bg-slate-50 rounded-lg transition-colors whitespace-nowrap shrink-0 disabled:opacity-50"
            >
              <RefreshCw className={`w-4 h-4 ${checking ? 'animate-spin' : ''}`} />
              {checking ? 'Checking...' : 'Check Verified Status'}
            </button>
          </div>

          {checkMsg ? (
            <p className="text-xs text-slate-700 bg-slate-50 border border-slate-200 rounded-lg p-2.5">
              {checkMsg}
            </p>
          ) : null}

          <div className="flex items-start gap-2 text-xs text-slate-500 pt-1">
            <ShieldCheck className="w-4 h-4 text-emerald-700 shrink-0 mt-0.5" />
            <p>
              Payment confirmation relies strictly on verified payment gateway webhooks or authorized bank settlement. Screenshots and UPI app return events are never accepted as proof of payment.
            </p>
          </div>
        </div>
      </div>
    </div>
  );
}
