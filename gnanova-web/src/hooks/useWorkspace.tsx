import React, { createContext, useCallback, useContext, useEffect, useState } from 'react';
import { ROLES } from '@/data/mockSeed';
import type { DateRangeKey, RoleDefinition, RoleId, ToastMessage, WorkspaceId } from '@/types';

interface WorkspaceContextValue {
  workspace: WorkspaceId;
  setWorkspace: (w: WorkspaceId) => void;
  theme: 'light' | 'dark';
  toggleTheme: () => void;
  role: RoleDefinition;
  switchRole: (roleId: RoleId) => void;
  dateRange: DateRangeKey;
  setDateRange: (d: DateRangeKey) => void;
  toasts: ToastMessage[];
  pushToast: (title: string, detail?: string, variant?: ToastMessage['variant']) => void;
  dismissToast: (id: string) => void;
}

const WorkspaceContext = createContext<WorkspaceContextValue | null>(null);

function readStoredTheme(): 'light' | 'dark' {
  try {
    const saved = window.localStorage.getItem('gnanova-theme');
    return saved === 'dark' ? 'dark' : 'light';
  } catch {
    return 'light';
  }
}

export function WorkspaceProvider({ children }: { children: React.ReactNode }) {
  const [workspace, setWorkspace] = useState<WorkspaceId>('aster');
  const [theme, setTheme] = useState<'light' | 'dark'>(readStoredTheme);
  const [role, setRole] = useState<RoleDefinition>(ROLES[0]);
  const [dateRange, setDateRange] = useState<DateRangeKey>('30d');
  const [toasts, setToasts] = useState<ToastMessage[]>([]);

  useEffect(() => {
    document.documentElement.setAttribute('data-theme', theme);
    try {
      window.localStorage.setItem('gnanova-theme', theme);
    } catch {
      // Ignore storage quota/access errors
    }
  }, [theme]);

  const dismissToast = useCallback((id: string) => {
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);

  const pushToast = useCallback(
    (title: string, detail?: string, variant: ToastMessage['variant'] = 'info') => {
      const id = `${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
      setToasts((prev) => [...prev, { id, title, detail, variant }]);
      window.setTimeout(() => dismissToast(id), 4000);
    },
    [dismissToast],
  );

  const toggleTheme = useCallback(() => {
    setTheme((prev) => (prev === 'light' ? 'dark' : 'light'));
  }, []);

  const switchRole = useCallback(
    (roleId: RoleId) => {
      const found = ROLES.find((r) => r.id === roleId);
      if (!found) return;
      setRole(found);
      pushToast('Role perspective updated', `Viewing as ${found.user} (${found.label})`, 'info');
    },
    [pushToast],
  );

  return (
    <WorkspaceContext.Provider
      value={{
        workspace,
        setWorkspace,
        theme,
        toggleTheme,
        role,
        switchRole,
        dateRange,
        setDateRange,
        toasts,
        pushToast,
        dismissToast,
      }}
    >
      {children}
    </WorkspaceContext.Provider>
  );
}

export function useWorkspace(): WorkspaceContextValue {
  const ctx = useContext(WorkspaceContext);
  if (!ctx) throw new Error('useWorkspace must be used within WorkspaceProvider');
  return ctx;
}
