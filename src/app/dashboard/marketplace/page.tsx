'use client';

import { useAuth } from '@/contexts/AuthContext';
import { useLanguage } from '@/contexts/LanguageContext';
import { apiFetch, useApi } from '@/lib/client-api';
import { useState } from 'react';

type Product = {
  id: string;
  name: string;
  provider: string;
  category: string;
  price: string;
  rating: number;
  features: string[];
};

type ClientOption = { id: string; firstName: string; lastName: string; idNumber: string };

export default function MarketplacePage() {
  const { t } = useLanguage();
  const { canAccess } = useAuth();
  const isAgent = canAccess('agent');
  const clientsApi = useApi<{ clients: ClientOption[] }>(isAgent ? '/api/clients' : null);
  const [clientId, setClientId] = useState('');
  const selectedClientId = clientId || clientsApi.data?.clients[0]?.id || '';
  const [search, setSearch] = useState('');
  const [category, setCategory] = useState('all');
  const [quoteMsg, setQuoteMsg] = useState('');
  const [quoteError, setQuoteError] = useState('');
  const { data, loading, error } = useApi<{ products: Product[]; institutions?: { id: string; nameHe: string; kind: string }[] }>('/api/marketplace');
  const products = data?.products ?? [];
  const institutions = data?.institutions ?? [];

  const categories = ['all', ...new Set(products.map(p => p.category))];
  const filtered = products.filter(p => {
    const matchSearch = !search || p.name.includes(search) || p.provider.includes(search);
    const matchCat = category === 'all' || p.category === category;
    return matchSearch && matchCat;
  });

  const requestQuote = async (payload: { productId?: string; institutionId?: string }) => {
    setQuoteMsg('');
    setQuoteError('');
    try {
      await apiFetch('/api/marketplace/quote', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          ...payload,
          ...(isAgent ? { clientId: selectedClientId } : {}),
        }),
      });
      setQuoteMsg(t('requestQuote'));
    } catch (err) {
      setQuoteError(err instanceof Error ? err.message : 'Quote request failed');
    }
  };

  return (
    <div className="animate-fadeIn" style={{ maxWidth: '1400px', margin: '0 auto' }}>
      <h1 style={{ fontSize: '28px', fontWeight: '800', color: '#1e3a6e', marginBottom: '24px' }}>
        🛒 {t('marketplace')}
      </h1>

      {(error || quoteError) && <div style={{ color: '#c62828', marginBottom: '16px' }}>⚠️ {error || quoteError}</div>}
      {quoteMsg && <div style={{ color: '#2e7d32', marginBottom: '16px' }}>{quoteMsg}</div>}

      {isAgent && (
        <label style={{ display: 'block', marginBottom: 16, fontWeight: 700, color: '#1e3a6e' }}>
          {t('selectClient')}
          <select value={selectedClientId} onChange={(e) => setClientId(e.target.value)} style={{ display: 'block', marginTop: 6, padding: 8, minWidth: 240 }}>
            {(clientsApi.data?.clients ?? []).map((client) => (
              <option key={client.id} value={client.id}>{client.firstName} {client.lastName} · {client.idNumber}</option>
            ))}
          </select>
        </label>
      )}

      <div style={{ display: 'flex', gap: '12px', marginBottom: '24px', flexWrap: 'wrap' }}>
        <input value={search} onChange={e => setSearch(e.target.value)} placeholder={t('search')}
          style={{ flex: 1, minWidth: '200px', padding: '10px 16px', borderRadius: '10px', border: '1.5px solid #dae8f8', fontSize: '14px', outline: 'none' }} />
        <div style={{ display: 'flex', gap: '6px' }}>
          {categories.map(cat => (
            <button key={cat} onClick={() => setCategory(cat)} style={{
              padding: '8px 16px', borderRadius: '20px', border: 'none', cursor: 'pointer', fontSize: '12px', fontWeight: '600',
              background: category === cat ? '#1e3a6e' : '#f0f6ff', color: category === cat ? 'white' : '#1e3a6e',
            }}>
              {cat === 'all' ? 'הכל' : cat}
            </button>
          ))}
        </div>
      </div>

      {loading && <div style={{ color: '#6b7a9a' }}>טוען מוצרים...</div>}
      {!loading && products.length === 0 && (
        <div className="card" style={{ padding: 20, marginBottom: 20, color: '#6b7a9a' }}>
          אין מוצרים מתומחרים במאגר. להלן מאגר היצרנים המורשים לחיבור והשוואה.
        </div>
      )}
      {products.length === 0 && (
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(220px, 1fr))', gap: 12, marginBottom: 20 }}>
          {institutions.map((inst) => (
            <div key={inst.id} className="card" style={{ padding: 16 }}>
              <div style={{ fontWeight: 700, color: '#1e3a6e' }}>{inst.nameHe}</div>
              <div style={{ fontSize: 12, color: '#6b7a9a', marginBottom: 10 }}>{inst.kind}</div>
              <button onClick={() => requestQuote({ institutionId: inst.id })} disabled={isAgent && !selectedClientId} style={{
                width: '100%', padding: '8px', borderRadius: '10px', border: 'none', cursor: 'pointer',
                background: 'linear-gradient(135deg, #1e3a6e, #2451a0)', color: 'white', fontWeight: '700', fontSize: '13px',
              }}>
                {t('requestQuote')}
              </button>
            </div>
          ))}
        </div>
      )}

      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(320px, 1fr))', gap: '16px' }}>
        {filtered.map(product => (
          <div key={product.id} className="card" style={{ padding: '22px', transition: 'transform 0.15s' }}
            onMouseEnter={e => (e.currentTarget.style.transform = 'translateY(-3px)')}
            onMouseLeave={e => (e.currentTarget.style.transform = 'none')}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', marginBottom: '12px' }}>
              <div>
                <h3 style={{ fontSize: '17px', fontWeight: '700', color: '#1e3a6e', marginBottom: '4px' }}>{product.name}</h3>
                <div style={{ color: '#6b7a9a', fontSize: '13px' }}>{product.provider} • {product.category}</div>
              </div>
              <div style={{ display: 'flex', alignItems: 'center', gap: '4px', color: '#c9a227', fontWeight: '700' }}>
                ⭐ {product.rating}
              </div>
            </div>
            <div style={{ fontSize: '20px', fontWeight: '800', color: '#c9a227', marginBottom: '12px' }}>
              {product.price}
            </div>
            <div style={{ display: 'flex', flexDirection: 'column', gap: '6px', marginBottom: '16px' }}>
              {product.features.map(f => (
                <div key={f} style={{ display: 'flex', alignItems: 'center', gap: '6px', fontSize: '13px', color: '#6b7a9a' }}>
                  <span style={{ color: '#22c55e' }}>✓</span> {f}
                </div>
              ))}
            </div>
            <button onClick={() => requestQuote({ productId: product.id })} disabled={isAgent && !selectedClientId} style={{
              width: '100%', padding: '10px', borderRadius: '10px', border: 'none', cursor: 'pointer',
              background: 'linear-gradient(135deg, #1e3a6e, #2451a0)', color: 'white', fontWeight: '700', fontSize: '14px',
            }}>
              {t('requestQuote')}
            </button>
          </div>
        ))}
      </div>
    </div>
  );
}
