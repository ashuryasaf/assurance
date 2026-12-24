'use client';

import { useAuth } from '@/contexts/AuthContext';
import { useLanguage } from '@/contexts/LanguageContext';
import { LanguageSwitcher } from '@/components/ui/LanguageSwitcher';
import { apiFetch } from '@/lib/client-api';
import { useRouter } from 'next/navigation';
import { useEffect, useState } from 'react';

export default function ChangePasswordPage() {
  const { user, isAuthenticated, isLoading, refresh } = useAuth();
  const { t } = useLanguage();
  const router = useRouter();
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    if (!isLoading && !isAuthenticated) router.push('/login');
  }, [isAuthenticated, isLoading, router]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    if (newPassword !== confirmPassword) {
      setError(t('passwordMismatch'));
      return;
    }
    setLoading(true);
    try {
      await apiFetch('/api/auth/password', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ currentPassword, newPassword }),
      });
      await refresh();
      router.push('/dashboard');
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setLoading(false);
    }
  };

  if (isLoading || !user) return null;

  return (
    <div style={{
      minHeight: '100vh', display: 'flex', alignItems: 'center', justifyContent: 'center',
      background: 'var(--gradient-hero)',
      padding: '20px',
    }}>
      <div style={{ position: 'absolute', top: '20px', insetInlineEnd: '20px' }}>
        <LanguageSwitcher />
      </div>
      <div style={{
        background: 'white', borderRadius: '20px', padding: '40px', maxWidth: '440px', width: '100%',
        boxShadow: '0 20px 60px rgba(0,0,0,0.3)',
      }}>
        <h1 style={{ fontSize: '24px', fontWeight: '800', color: '#1e3a6e', marginBottom: '8px' }}>{t('changePassword')}</h1>
        <p style={{ color: '#6b7a9a', fontSize: '14px', marginBottom: '20px' }}>{t('passwordPolicy')}</p>
        {error && (
          <div style={{ padding: '10px 16px', borderRadius: '10px', background: '#fce4ec', color: '#c62828', fontSize: '13px', fontWeight: '600', marginBottom: '16px' }}>
            {error}
          </div>
        )}
        <form onSubmit={handleSubmit}>
          {[
            { label: t('currentPassword'), value: currentPassword, set: setCurrentPassword },
            { label: t('newPassword'), value: newPassword, set: setNewPassword },
            { label: t('confirmPassword'), value: confirmPassword, set: setConfirmPassword },
          ].map((field) => (
            <div key={field.label} style={{ marginBottom: '14px' }}>
              <label style={{ display: 'block', fontSize: '13px', fontWeight: '600', color: '#1e3a6e', marginBottom: '4px' }}>{field.label}</label>
              <input type="password" value={field.value} onChange={(e) => field.set(e.target.value)} required
                style={{ width: '100%', padding: '12px 16px', borderRadius: '10px', border: '1.5px solid #dae8f8', fontSize: '14px', outline: 'none' }} />
            </div>
          ))}
          <button type="submit" disabled={loading} style={{
            width: '100%', padding: '14px', borderRadius: '10px', border: 'none', cursor: 'pointer',
            background: 'linear-gradient(135deg, #1e3a6e, #2451a0)', color: 'white',
            fontWeight: '700', fontSize: '16px', opacity: loading ? 0.7 : 1,
          }}>
            {loading ? '⏳ ...' : t('saveChanges')}
          </button>
        </form>
      </div>
    </div>
  );
}
