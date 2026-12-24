'use client';

import { useAuth } from '@/contexts/AuthContext';
import { useLanguage } from '@/contexts/LanguageContext';
import { apiFetch, useApi } from '@/lib/client-api';
import { useEffect, useState } from 'react';

type Finding = {
  id?: string;
  severity: string;
  category: string;
  title: string;
  detail: string;
  recommendation?: string | null;
};

type Assessment = {
  id: string;
  score: number;
  level: string;
  integritySha256: string;
  createdAt: string;
  summary: {
    factCount?: number;
    totals?: Record<string, number>;
    institutions?: string[];
    sources?: string[];
  };
  findings: Finding[];
};

type ClientOption = { id: string; firstName: string; lastName: string; idNumber: string };

export default function AssessmentsPage() {
  const { t } = useLanguage();
  const { user, canAccess } = useAuth();
  const isAgent = canAccess('agent');
  const clientsApi = useApi<{ clients: ClientOption[] }>(isAgent ? '/api/clients' : null);
  const [clientId, setClientId] = useState('');
  useEffect(() => {
    if (!isAgent) return;
    const first = clientsApi.data?.clients[0]?.id;
    if (first && !clientId) setClientId(first);
  }, [isAgent, clientsApi.data, clientId]);
  const targetId = isAgent ? clientId : user?.id ?? '';
  const { data, refresh, error, loading } = useApi<{ assessments: Assessment[] }>(
    targetId ? `/api/assessments?clientId=${encodeURIComponent(targetId)}` : null,
  );
  const [busy, setBusy] = useState(false);
  const [importError, setImportError] = useState('');
  const assessments = data?.assessments ?? [];
  const latest = assessments[0];

  const run = async () => {
    if (!targetId) return;
    setBusy(true);
    try {
      await apiFetch('/api/assessments', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ clientId: targetId }),
      });
      await refresh();
    } finally {
      setBusy(false);
    }
  };

  const onImport = async (source: string, file: File | null) => {
    if (!file || !targetId) return;
    setBusy(true);
    setImportError('');
    try {
      const form = new FormData();
      form.set('source', source);
      form.set('clientId', targetId);
      form.set('file', file);
      await apiFetch('/api/assessments/import', { method: 'POST', body: form });
      await refresh();
    } catch (err) {
      setImportError(err instanceof Error ? err.message : 'Import failed');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="animate-fadeIn" style={{ maxWidth: '1200px', margin: '0 auto' }}>
      <h1 style={{ fontSize: '28px', fontWeight: 800, color: 'var(--primary-800)', marginBottom: 6 }}>
        {t('assessments')}
      </h1>
      <p style={{ color: 'var(--color-text-muted)', marginBottom: 20 }}>{t('assessmentsSubtitle')}</p>

      {(error || importError) && (
        <div style={{ padding: 12, borderRadius: 10, background: '#fce4ec', color: '#c62828', marginBottom: 16 }}>
          {error || importError}
        </div>
      )}

      <div className="card" style={{ padding: 20, marginBottom: 20 }}>
        {isAgent && (
          <label style={{ display: 'block', marginBottom: 12, fontWeight: 700, color: 'var(--primary-800)' }}>
            {t('selectClient')}
            <select value={clientId} onChange={(e) => setClientId(e.target.value)} style={{ display: 'block', marginTop: 6, padding: 8, minWidth: 240 }}>
              {(clientsApi.data?.clients ?? []).map((client) => (
                <option key={client.id} value={client.id}>{client.firstName} {client.lastName} · {client.idNumber}</option>
              ))}
            </select>
          </label>
        )}
        <div style={{ display: 'flex', gap: 12, flexWrap: 'wrap', alignItems: 'center' }}>
          <button onClick={run} disabled={busy} style={goldBtn}>{busy ? t('analyzing') : t('runAssessment')}</button>
          {(['maslaka', 'har_bituach', 'gamal_net'] as const).map((source) => (
            <label key={source} style={{ fontSize: 13, color: 'var(--primary-800)', fontWeight: 600 }}>
              {source === 'maslaka' ? t('maslakaTitle') : source === 'har_bituach' ? t('harBituach') : t('gamalNet')}
              <input type="file" accept=".json,.csv,.txt" style={{ display: 'block', marginTop: 6 }}
                onChange={(e) => onImport(source, e.target.files?.[0] ?? null)} />
            </label>
          ))}
        </div>
      </div>

      {loading && <div style={{ color: 'var(--color-text-muted)' }}>{t('loading')}</div>}

      {latest && (
        <div className="card" style={{ padding: 24, marginBottom: 20, background: 'var(--gradient-card)', color: 'white' }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', gap: 16, flexWrap: 'wrap' }}>
            <div>
              <div style={{ opacity: 0.8, fontSize: 13 }}>{t('riskScore')}</div>
              <div style={{ fontSize: 40, fontWeight: 800 }}>{latest.score}</div>
              <div>{latest.level}</div>
            </div>
            <div style={{ fontSize: 13, opacity: 0.9 }}>
              <div>{t('factsOnFile')}: {latest.summary.factCount ?? 0}</div>
              <div>SHA-256: {latest.integritySha256.slice(0, 16)}…</div>
              <div>{new Date(latest.createdAt).toLocaleString('he-IL')}</div>
            </div>
          </div>
        </div>
      )}

      {latest?.findings.map((f, i) => (
        <div key={f.id ?? i} className="card" style={{ padding: 16, marginBottom: 10, borderInlineStart: `4px solid ${severityColor(f.severity)}` }}>
          <div style={{ fontWeight: 700, color: 'var(--primary-800)' }}>{f.title}</div>
          <div style={{ color: 'var(--color-text-muted)', fontSize: 14, marginTop: 4 }}>{f.detail}</div>
          {f.recommendation && <div style={{ marginTop: 8, fontSize: 13 }}>{f.recommendation}</div>}
        </div>
      ))}

      {!loading && assessments.length === 0 && (
        <div className="card" style={{ padding: 24, color: 'var(--color-text-muted)' }}>{t('noAssessments')}</div>
      )}
    </div>
  );
}

const goldBtn: React.CSSProperties = {
  padding: '10px 18px', borderRadius: 10, border: 'none', cursor: 'pointer',
  background: 'var(--gradient-gold)', color: '#12203a', fontWeight: 700,
};

function severityColor(severity: string) {
  if (severity === 'high') return '#c62828';
  if (severity === 'medium') return '#c9a227';
  if (severity === 'low') return '#2c5594';
  return '#1a8c5a';
}
