'use client';

import { useAuth } from '@/contexts/AuthContext';
import { useRouter } from 'next/navigation';
import { useEffect } from 'react';
import DashboardSidebar from '@/components/layout/DashboardSidebar';
import AIAssistantBar from '@/components/dashboard/AIAssistantBar';

export default function DashboardLayout({ children }: { children: React.ReactNode }) {
  const { user, isAuthenticated, isLoading } = useAuth();
  const router = useRouter();

  useEffect(() => {
    if (!isLoading && !isAuthenticated) {
      router.push('/login');
    }
    if (!isLoading && user?.mustChangePassword) {
      router.push('/change-password');
    }
  }, [isAuthenticated, isLoading, router, user?.mustChangePassword]);

  if (isLoading) {
    return (
      <div style={{
        minHeight: '100vh', display: 'flex', alignItems: 'center', justifyContent: 'center',
        background: 'var(--color-background)',
      }}>
        <div style={{ textAlign: 'center' }}>
          <div style={{ fontSize: '48px', marginBottom: '12px' }}>🛡️</div>
          <div style={{ color: '#1e3a6e', fontWeight: '700', fontSize: '18px' }}>Assurance</div>
          <div style={{ color: '#6b7a9a', fontSize: '14px', marginTop: '8px' }}>טוען...</div>
        </div>
      </div>
    );
  }

  if (!isAuthenticated || user?.mustChangePassword) return null;

  return (
    <div style={{
      display: 'flex',
      minHeight: '100vh',
      background: 'var(--color-background)',
    }}>
      <DashboardSidebar />
      <div style={{ flex: 1, display: 'flex', flexDirection: 'column', overflow: 'hidden' }}>
        <AIAssistantBar />
        <main style={{
          flex: 1,
          overflowY: 'auto',
          padding: '28px',
        }}>
          {children}
        </main>
      </div>
    </div>
  );
}
