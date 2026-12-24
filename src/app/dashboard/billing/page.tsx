'use client';

import { useAuth } from '@/contexts/AuthContext';
import { useLanguage } from '@/contexts/LanguageContext';
import { apiFetch, useApi } from '@/lib/client-api';
import { useState } from 'react';

type Invoice = {
  id: string;
  policyNumber: string;
  provider: string;
  amount: number;
  status: string;
  dueDate: string;
  payments?: { amount: number }[];
};

type BillingResp = {
  summary: { billed: number; collected: number; outstanding: number; overdue: number };
  invoices: Invoice[];
};

export default function BillingPage() {
  const { t } = useLanguage();
  const { canAccess } = useAuth();
  const canRecordPayment = canAccess('agent');
  const { data, refresh, error, loading } = useApi<BillingResp>('/api/billing');
  const [busyId, setBusyId] = useState<string | null>(null);

  const remainingOf = (invoice: Invoice) => {
    const paid = (invoice.payments ?? []).reduce((sum, payment) => sum + payment.amount, 0);
    return Math.round((invoice.amount - paid) * 100) / 100;
  };

  const pay = async (invoice: Invoice) => {
    const remaining = remainingOf(invoice);
    if (remaining <= 0) return;
    setBusyId(invoice.id);
    try {
      await apiFetch('/api/billing', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ invoiceId: invoice.id, amount: remaining, method: 'manual' }),
      });
      await refresh();
    } finally {
      setBusyId(null);
    }
  };

  const summary = data?.summary;
  const invoices = data?.invoices ?? [];

  return (
    <div className="animate-fadeIn" style={{ maxWidth: '1200px', margin: '0 auto' }}>
      <h1 style={{ fontSize: '28px', fontWeight: 800, color: 'var(--primary-800)', marginBottom: 16 }}>{t('billing')}</h1>
      {error && <div style={{ color: '#c62828', marginBottom: 12 }}>{error}</div>}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))', gap: 12, marginBottom: 20 }}>
        {[
          [t('billed'), summary?.billed],
          [t('collected'), summary?.collected],
          [t('outstanding'), summary?.outstanding],
        ].map(([label, value]) => (
          <div key={String(label)} className="card" style={{ padding: 16 }}>
            <div style={{ color: 'var(--color-text-muted)', fontSize: 13 }}>{label}</div>
            <div style={{ fontSize: 24, fontWeight: 800, color: 'var(--primary-800)' }}>₪{Number(value ?? 0).toLocaleString()}</div>
          </div>
        ))}
      </div>
      {loading && <div>{t('loading')}</div>}
      {invoices.length === 0 && !loading && (
        <div className="card" style={{ padding: 24, color: 'var(--color-text-muted)' }}>{t('noInvoices')}</div>
      )}
      {invoices.map((inv) => (
        <div key={inv.id} className="card" style={{ padding: 16, marginBottom: 10, display: 'flex', justifyContent: 'space-between', gap: 12, flexWrap: 'wrap' }}>
          <div>
            <div style={{ fontWeight: 700 }}>{inv.policyNumber} · {inv.provider}</div>
            <div style={{ fontSize: 13, color: 'var(--color-text-muted)' }}>{inv.dueDate} · {inv.status}</div>
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
            <strong>₪{inv.amount.toLocaleString()}</strong>
            {canRecordPayment && inv.status !== 'paid' && (
              <button onClick={() => pay(inv)} disabled={busyId === inv.id} style={{
                padding: '8px 14px', borderRadius: 8, border: 'none', cursor: 'pointer',
                background: 'var(--gradient-gold)', fontWeight: 700,
              }}>{t('recordPayment')}</button>
            )}
          </div>
        </div>
      ))}
    </div>
  );
}
