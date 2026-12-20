import React, { useEffect, useState } from 'react';
import { CheckCircle2, AlertCircle, Info, X } from 'lucide-react';
import { AppShell } from '@/components/layout/AppShell';
import { FloatingChatWidget } from '@/components/layout/FloatingChatWidget';
import { isRouteAllowed, RBAC_CONFIG } from '@/config/rbac';
import { AdminReportsPage } from '@/pages/app/AdminReportsPages';
import { AiPage } from '@/pages/app/AiPages';
import { DashboardPage, TasksPage } from '@/pages/app/DashboardPage';
import { FinancePage } from '@/pages/app/FinancePages';
import { DeliveryPage, InventoryPage } from '@/pages/app/InventoryDeliveryPages';
import { DocumentsPage, PeoplePage, WorkflowsPage } from '@/pages/app/PeopleWorkflowDocsPages';
import { ProcurementPage } from '@/pages/app/ProcurementPages';
import { SalesPage } from '@/pages/app/SalesPages';
import { LoginPage } from '@/pages/auth/LoginPage';
import { AppProvider, useApp } from '@/services/store';

const ToastContainer: React.FC = () => {
  const { toasts, dismissToast } = useApp();
  if (!toasts.length) return null;
  return (
    <div className="fixed bottom-24 right-5 z-[90] space-y-2 max-w-sm w-full px-4 sm:px-0 pointer-events-none [&>*]:pointer-events-auto">
      {toasts.map((t) => (
        <div
          key={t.id}
          className={`rounded-xl border p-3.5 shadow-elevated flex items-start gap-2.5 text-xs bg-surface text-ink ${
            t.type === 'error'
              ? 'border-rose-500/40'
              : t.type === 'success'
              ? 'border-emerald-500/40'
              : 'border-line'
          }`}
        >
          {t.type === 'error' ? (
            <AlertCircle className="w-4 h-4 text-rose-400 shrink-0 mt-0.5" />
          ) : t.type === 'success' ? (
            <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0 mt-0.5" />
          ) : (
            <Info className="w-4 h-4 text-[#14B8A6] shrink-0 mt-0.5" />
          )}
          <div className="flex-1">
            <div className="font-bold text-ink">{t.title}</div>
            {t.description && <div className="text-[11px] text-muted mt-0.5">{t.description}</div>}
          </div>
          <button onClick={() => dismissToast(t.id)} className="text-muted hover:text-ink">
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      ))}
    </div>
  );
};

const BusyOverlay: React.FC = () => {
  const { isSyncing, isAuthLoading, busyLabel } = useApp();
  const [clicked, setClicked] = useState(false);

  useEffect(() => {
    let timer = 0;
    const onClick = (event: MouseEvent) => {
      const target = event.target as HTMLElement | null;
      if (!target?.closest('button, a, [role="button"]')) return;
      setClicked(true);
      window.clearTimeout(timer);
      timer = window.setTimeout(() => setClicked(false), 900);
    };
    document.addEventListener('click', onClick, true);
    return () => {
      document.removeEventListener('click', onClick, true);
      window.clearTimeout(timer);
    };
  }, []);

  const visible = clicked || (isSyncing && !isAuthLoading);
  if (!visible) return null;
  const label = isSyncing ? busyLabel || 'Processing…' : 'Processing…';
  return (
    <div
      style={{
        position: 'fixed',
        top: 18,
        left: '50%',
        transform: 'translateX(-50%)',
        zIndex: 2147483647,
        display: 'flex',
        alignItems: 'center',
        gap: 10,
        padding: '10px 16px',
        borderRadius: 999,
        background: '#050c18',
        color: '#e8eef7',
        border: '1px solid #D4AF37',
        boxShadow: '0 12px 30px rgba(0,0,0,0.45)',
        pointerEvents: 'none',
      }}
    >
      <span
        style={{
          width: 16,
          height: 16,
          borderRadius: '50%',
          border: '2px solid rgba(212,175,55,0.35)',
          borderTopColor: '#D4AF37',
          animation: 'gn-spin 0.7s linear infinite',
        }}
      />
      <span style={{ fontSize: 13, fontWeight: 600 }}>{label}</span>
    </div>
  );
};

const RouterView: React.FC = () => {
  const { isAuthenticated, isAuthLoading, user, notify } = useApp();
  const [path, setPath] = useState<string>(() =>
    typeof window !== 'undefined' && window.location.pathname && window.location.pathname !== '/'
      ? window.location.pathname
      : '/login'
  );
  const [queuedPrompt, setQueuedPrompt] = useState<{ text: string; id: number } | null>(null);

  const navigate = (nextPath: string) => {
    setPath(nextPath);
    if (typeof window !== 'undefined' && window.location.pathname !== nextPath) {
      window.history.pushState({}, '', nextPath);
    }
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  useEffect(() => {
    const onPop = () => {
      const next = window.location.pathname || '/login';
      setPath(next === '/' ? '/login' : next);
    };
    window.addEventListener('popstate', onPop);
    return () => window.removeEventListener('popstate', onPop);
  }, []);

  const handleAskCoPilot = (promptText: string) => {
    setQueuedPrompt({ text: promptText, id: Date.now() });
    navigate('/app/ai/ask');
  };

  const effectivePath = isAuthenticated && (path === '/login' || path === '/') ? '/app/dashboard' : path;

  // Enforce Role-Based Route Guard when role switches or user opens a restricted route
  useEffect(() => {
    if (!isAuthenticated || !effectivePath.startsWith('/app')) return;
    if (!isRouteAllowed(user.role, effectivePath)) {
      setPath('/app/dashboard');
      notify('info', `Switched to ${RBAC_CONFIG[user.role].label} view.`, 'Redirected to your role Command Centre.');
    }
  }, [isAuthenticated, user.role, effectivePath, notify]);

  if (isAuthLoading) {
    return (
      <div className="min-h-screen bg-canvas flex items-center justify-center text-muted text-sm font-mono">
        Connecting to Gnanova Business OS...
      </div>
    );
  }

  if (effectivePath.startsWith('/app')) {
    if (!isAuthenticated) {
      return <LoginPage path="/login" onNavigate={navigate} />;
    }

    const guardedPath = isRouteAllowed(user.role, effectivePath) ? effectivePath : '/app/dashboard';

    const renderAppPage = () => {
      if (guardedPath === '/app/dashboard') return <DashboardPage onNavigate={navigate} onAskCoPilot={handleAskCoPilot} />;
      if (guardedPath === '/app/tasks') return <TasksPage onNavigate={navigate} />;

      if (guardedPath.startsWith('/app/sales/')) return <SalesPage section={guardedPath.replace('/app/sales/', '')} />;
      if (guardedPath.startsWith('/app/procurement/')) return <ProcurementPage section={guardedPath.replace('/app/procurement/', '')} />;
      if (guardedPath.startsWith('/app/inventory/')) return <InventoryPage section={guardedPath.replace('/app/inventory/', '')} />;
      if (guardedPath.startsWith('/app/delivery/')) return <DeliveryPage section={guardedPath.replace('/app/delivery/', '')} />;
      if (guardedPath.startsWith('/app/finance/')) return <FinancePage section={guardedPath.replace('/app/finance/', '')} />;
      if (guardedPath.startsWith('/app/people/')) return <PeoplePage section={guardedPath.replace('/app/people/', '')} />;
      if (guardedPath.startsWith('/app/workflows/')) return <WorkflowsPage section={guardedPath.replace('/app/workflows/', '')} />;
      if (guardedPath.startsWith('/app/documents/')) return <DocumentsPage section={guardedPath.replace('/app/documents/', '')} />;
      if (guardedPath.startsWith('/app/ai/')) {
        return (
          <AiPage
            section={guardedPath.replace('/app/ai/', '')}
            onNavigate={navigate}
            queuedPrompt={queuedPrompt}
            onConsumeQueuedPrompt={() => setQueuedPrompt(null)}
          />
        );
      }
      if (guardedPath === '/app/reports') return <AdminReportsPage section="reports" />;
      if (guardedPath.startsWith('/app/admin/')) return <AdminReportsPage section={guardedPath.replace('/app/admin/', '')} />;

      return <DashboardPage onNavigate={navigate} onAskCoPilot={handleAskCoPilot} />;
    };

    return (
      <>
        <AppShell currentPath={guardedPath} onNavigate={navigate}>
          {renderAppPage()}
        </AppShell>
        <FloatingChatWidget currentPath={guardedPath} onNavigate={navigate} />
      </>
    );
  }

  return <LoginPage path={effectivePath} onNavigate={navigate} />;
};

export default function App() {
  return (
    <AppProvider>
      <RouterView />
      <BusyOverlay />
      <ToastContainer />
    </AppProvider>
  );
}
