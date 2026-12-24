'use client';

import { useLanguage } from '@/contexts/LanguageContext';
import { useApi } from '@/lib/client-api';

type CompaniesResp = {
  mislakaConfigured: boolean;
  mislakaTokenPresent?: boolean;
  sources: { source: string; configured: boolean; status: string; lastSyncAt: string | null }[];
  institutions: { id: string; code: string; nameHe: string; nameEn: string; kind: string }[];
};

export default function CompaniesPage() {
  const { t } = useLanguage();
  const { data, error, loading } = useApi<CompaniesResp>('/api/companies');
  const institutions = data?.institutions ?? [];

  return (
    <div className="animate-fadeIn" style={{ maxWidth: '1200px', margin: '0 auto' }}>
      <h1 style={{ fontSize: '28px', fontWeight: 800, color: 'var(--primary-800)', marginBottom: 8 }}>{t('companies')}</h1>
      <p style={{ color: 'var(--color-text-muted)', marginBottom: 20 }}>{t('companiesSubtitle')}</p>
      {error && <div style={{ color: '#c62828' }}>{error}</div>}
      {loading && <div>{t('loading')}</div>}

      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: 12, marginBottom: 24 }}>
        {(data?.sources ?? []).map((s) => (
          <div key={s.source} className="card" style={{ padding: 16 }}>
            <div style={{ fontWeight: 700 }}>{s.source}</div>
            <div style={{ color: s.status === 'connected' ? '#1a8c5a' : '#6b7a9a', fontSize: 13 }}>
              {s.status === 'connected' ? t('connected') : t('disconnected')}
            </div>
            {s.source === 'maslaka' && (
              <div style={{ fontSize: 12, marginTop: 6 }}>
                {data?.mislakaTokenPresent ? t('apiConfigured') : t('apiNotConfigured')}
              </div>
            )}
          </div>
        ))}
      </div>

      <div className="card" style={{ padding: 0, overflow: 'hidden' }}>
        <table style={{ width: '100%', borderCollapse: 'collapse' }}>
          <thead>
            <tr>
              {[t('provider'), 'EN', 'סוג'].map((h) => (
                <th key={h} style={{ textAlign: 'start', padding: 12, background: 'var(--primary-50)' }}>{h}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {institutions.map((i) => (
              <tr key={i.id}>
                <td style={{ padding: 12 }}>{i.nameHe}</td>
                <td style={{ padding: 12 }}>{i.nameEn}</td>
                <td style={{ padding: 12 }}>{i.kind}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
