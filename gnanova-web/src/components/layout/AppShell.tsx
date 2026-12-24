import { useEffect, useState } from 'react';
import { NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom';
import {
  Bell,
  ChevronDown,
  ChevronRight,
  HelpCircle,
  Layers,
  LogOut,
  Menu,
  Moon,
  PanelLeftClose,
  PanelLeftOpen,
  RefreshCw,
  Search,
  Sun,
} from 'lucide-react';
import { useAuth } from '@/hooks/useAuth';
import { useBusinessData, useBusinessMutations } from '@/hooks/useBusinessData';
import { useWorkspace } from '@/hooks/useWorkspace';
import { cn } from '@/lib/utils';
import { Button } from '@/components/ui/button';
import { Dialog } from '@/components/ui/dialog';
import { CommandPalette } from '@/components/shared/CommandPalette';
import { ToastViewport } from '@/components/shared/Common';
import { AuthModal } from '@/features/auth/AuthModal';
import { NAV_GROUPS, filterNavGroups, findActiveNavItem, findNavMeta, isNavItemActive, isNavRoleAllowed } from './navConfig';

export function AppShell() {
  const [collapsed, setCollapsed] = useState(false);
  const [mobileOpen, setMobileOpen] = useState(false);
  const [cmdOpen, setCmdOpen] = useState(false);
  const [helpOpen, setHelpOpen] = useState(false);
  const [authOpen, setAuthOpen] = useState(false);
  const [profileOpen, setProfileOpen] = useState(false);

  const location = useLocation();
  const navigate = useNavigate();
  const { user, memberships, activeTenantId, activeMembership, setActiveTenantId, backendHealth, signOut, hasPermission, permissionsReady, isOwner, roleCodes, roleNames } = useAuth();
  const shellScope = `${user?.id ?? ''}:${activeTenantId ?? ''}`;
  const [readyScope, setReadyScope] = useState<string | null>(null);
  const shellReady = Boolean(readyScope && readyScope === shellScope);
  const navGroups = filterNavGroups(NAV_GROUPS, hasPermission, roleCodes, isOwner);
  const { theme, toggleTheme } = useWorkspace();
  const { data } = useBusinessData();
  const { resetDemo: refreshLive } = useBusinessMutations();

  const meta = findNavMeta(location.pathname);
  const activeNavItem = location.pathname === '/notifications' ? null : findActiveNavItem(location.pathname);
  const moduleDenied =
    permissionsReady &&
    Boolean(
      activeNavItem &&
        ((activeNavItem.permission && !hasPermission(activeNavItem.permission)) ||
          !isNavRoleAllowed(activeNavItem, roleCodes, isOwner)),
    );
  const isReadOnlyAuditor = !isOwner && roleCodes.includes('auditor');
  const pendingApprovals = data?.approvals.filter((a) => a.status === 'PENDING').length ?? 0;
  const unreadNotifications = data?.notifications.filter((n) => !n.read).length ?? 0;

  const userEmail = user?.email ?? '';
  const userName = (user?.user_metadata?.full_name as string | undefined) || userEmail.split('@')[0] || 'User';
  const userInitials = userName
    .split(/[\s._-]+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((p) => p[0]?.toUpperCase() ?? '')
    .join('') || 'U';
  const ROLE_DISPLAY_NAMES: Record<string, string> = {
    owner: 'Owner / Admin',
    sales_manager: 'Sales',
    salesperson: 'Sales',
    procurement_manager: 'Procurement',
    warehouse_manager: 'Warehouse',
    finance_manager: 'Finance Maker',
    approver: 'Finance Approver',
    hr_manager: 'HR Manager',
    auditor: 'Auditor (Read-Only)',
  };
  const roleLabel = activeMembership?.is_owner
    ? 'Owner / Admin'
    : (roleCodes.map((c) => ROLE_DISPLAY_NAMES[c]).find(Boolean) || roleNames.join(', ') || 'Member');

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setCmdOpen((v) => !v);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  useEffect(() => {
    if (permissionsReady && user?.id && activeTenantId) {
      setReadyScope(shellScope);
    }
  }, [permissionsReady, shellScope, user?.id, activeTenantId]);

  return (
    <div className="flex h-screen w-full overflow-hidden bg-canvas">
      {mobileOpen && (
        <div
          className="fixed inset-0 z-40 bg-slate-900/40 lg:hidden"
          onClick={() => setMobileOpen(false)}
        />
      )}

      {/* Executive Deep Navy SaaS Sidebar */}
      <aside
        className={cn(
          'flex h-full shrink-0 flex-col border-r border-[var(--bg-sidebar-border)] bg-[var(--bg-sidebar)] text-[var(--bg-sidebar-text)] transition-all duration-200',
          collapsed ? 'w-16' : 'w-[250px]',
          'fixed inset-y-0 left-0 z-40 lg:static lg:translate-x-0',
          mobileOpen ? 'translate-x-0' : '-translate-x-full',
        )}
      >
        <div className="flex h-14 shrink-0 items-center justify-between gap-2 border-b border-[var(--bg-sidebar-border)] px-3">
          <button onClick={() => navigate('/')} className="flex min-w-0 items-center gap-2.5 text-left">
            <div
              className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-white shadow-md ring-1 ring-white/20"
              style={{ background: 'var(--brand-logo-bg)' }}
            >
              <Layers className="h-4 w-4" />
            </div>
            {!collapsed && (
              <div className="min-w-0 leading-tight">
                <div className="truncate text-[14px] font-semibold tracking-tight text-white">Gnanova</div>
                <div className="truncate text-[10px] font-medium tracking-wider text-[#d4af6a] uppercase">Agentic Business OS</div>
              </div>
            )}
          </button>
          {!collapsed && (
            <Button
              variant="ghost"
              size="icon"
              className="hidden lg:inline-flex h-7 w-7 text-[var(--bg-sidebar-muted)] hover:bg-white/10 hover:text-white"
              onClick={() => setCollapsed(true)}
              aria-label="Collapse sidebar"
            >
              <PanelLeftClose className="h-4 w-4" />
            </Button>
          )}
        </div>

        {/* Real Supabase Tenant Switcher */}
        {!collapsed && (
          <div className="border-b border-[var(--bg-sidebar-border)] px-2.5 py-2.5">
            <div className="relative">
              <select
                id="workspace-selector"
                name="workspace"
                value={activeTenantId ?? ''}
                onChange={(e) => setActiveTenantId(e.target.value)}
                className="h-8.5 w-full appearance-none rounded-lg border border-white/15 bg-[var(--bg-sidebar-surface)] pl-2.5 pr-7 text-[12px] font-medium text-white outline-none transition-colors hover:border-teal-400/50 focus:border-teal-400 focus:ring-2 focus:ring-teal-500/25"
                aria-label="Select company workspace"
              >
                {memberships.map((m) => (
                  <option key={m.tenant_id} value={m.tenant_id} className="bg-[#0b162c] text-white">
                    {m.tenants?.display_name || m.tenant_id.slice(0, 8)}
                  </option>
                ))}
              </select>
              <ChevronDown className="pointer-events-none absolute right-2 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[var(--bg-sidebar-muted)]" />
            </div>
          </div>
        )}

        <div className="relative flex min-h-0 flex-1 flex-col">
          <nav className="flex-1 overflow-y-auto px-2.5 py-3 space-y-5">
            {navGroups.map((group) => (
              <div key={group.label}>
                {!collapsed && (
                  <div className="mb-1.5 px-2.5 text-[10px] font-semibold uppercase tracking-[0.09em] text-[var(--bg-sidebar-muted)]">
                    {group.label}
                  </div>
                )}
                <div className="space-y-1">
                  {group.items.map((item) => {
                    const Icon = item.icon;
                    const active = isNavItemActive(item, location.pathname);
                    return (
                      <NavLink
                        key={`${group.label}-${item.label}`}
                        to={item.to}
                        onClick={() => setMobileOpen(false)}
                        title={item.label}
                        className={cn(
                          'relative flex items-center gap-2.5 rounded-lg px-2.5 py-2 text-[13px] font-medium transition-all duration-150',
                          collapsed && 'justify-center px-0',
                          active
                            ? 'bg-[var(--bg-sidebar-active)] font-semibold text-[var(--bg-sidebar-active-text)] ring-1 ring-teal-400/25'
                            : 'text-[var(--bg-sidebar-text)] hover:bg-white/[0.06] hover:text-white',
                        )}
                      >
                        {active && !collapsed && (
                          <span className="absolute left-0 top-1.5 bottom-1.5 w-[3px] rounded-r-full bg-[#d4af6a]" />
                        )}
                        <Icon className="h-4 w-4 shrink-0" />
                        {!collapsed && <span className="truncate">{item.label}</span>}
                        {!collapsed && item.to === '/approvals' && pendingApprovals > 0 && (
                          <span className="ml-auto rounded-full bg-[#c89b3c]/25 px-1.5 py-0.5 text-[10px] font-semibold text-[#f3d285] tabular-nums">
                            {pendingApprovals}
                          </span>
                        )}
                      </NavLink>
                    );
                  })}
                </div>
              </div>
            ))}
          </nav>
        </div>

        <div className="shrink-0 border-t border-[var(--bg-sidebar-border)] p-2.5">
          {collapsed ? (
            <Button
              variant="ghost"
              size="icon"
              className="mx-auto flex h-8 w-8 text-[var(--bg-sidebar-text)] hover:bg-white/10 hover:text-white"
              onClick={() => setCollapsed(false)}
              aria-label="Expand sidebar"
            >
              <PanelLeftOpen className="h-4 w-4" />
            </Button>
          ) : (
            <div className="flex items-center justify-between px-1 text-[11px] text-[var(--bg-sidebar-muted)]">
              <button
                onClick={() => setAuthOpen(true)}
                className="inline-flex items-center gap-1.5 text-[var(--bg-sidebar-text)] hover:text-white transition-colors"
              >
                <span className={cn('h-1.5 w-1.5 rounded-full', backendHealth?.supabase.schema.ready ? 'bg-teal-400' : 'bg-amber-400')} />
                Workspace live
              </button>
              <button
                onClick={() => refreshLive.mutate()}
                className="inline-flex items-center gap-1 font-medium text-[#d4af6a] hover:underline"
              >
                <RefreshCw className="h-3 w-3" /> Sync
              </button>
            </div>
          )}
        </div>
      </aside>

      {/* Main Column */}
      <div className="flex min-w-0 flex-1 flex-col overflow-hidden">
        <header className="sticky top-0 z-20 flex h-14 shrink-0 items-center justify-between gap-3 border-b border-border-subtle bg-surface/85 px-4 backdrop-blur-md lg:px-7">
          <div className="flex min-w-0 items-center gap-2">
            <Button
              variant="ghost"
              size="icon"
              className="lg:hidden"
              onClick={() => setMobileOpen(true)}
              aria-label="Open menu"
            >
              <Menu className="h-4 w-4" />
            </Button>
            <div className="flex min-w-0 items-center gap-1.5 text-[12.5px]">
              <span className="hidden text-ink-muted sm:inline">{meta.group}</span>
              <ChevronRight className="hidden h-3.5 w-3.5 shrink-0 text-ink-muted sm:inline" />
              <span className="truncate font-medium text-ink-primary">{meta.label}</span>
            </div>
          </div>

          <div className="flex shrink-0 items-center gap-2">
            <button
              onClick={() => setCmdOpen(true)}
              className="hidden h-8 w-64 items-center justify-between gap-2 rounded-md border border-border-subtle bg-[var(--bg-input)] px-2.5 text-[12.5px] text-ink-muted transition-colors hover:border-border-strong hover:text-ink-secondary sm:flex lg:w-80"
            >
              <span className="flex items-center gap-2 truncate">
                <Search className="h-3.5 w-3.5 shrink-0" />
                <span className="truncate">Search modules, records...</span>
              </span>
              <kbd className="whitespace-nowrap shrink-0 rounded border border-border-subtle bg-surface-subtle px-1.5 py-0.5 font-mono text-[10px]">
                Ctrl K
              </kbd>
            </button>
            <Button variant="ghost" size="icon" className="sm:hidden" onClick={() => setCmdOpen(true)} aria-label="Search">
              <Search className="h-4 w-4" />
            </Button>

            <button
              onClick={() => setAuthOpen(true)}
              className="hidden items-center gap-1.5 whitespace-nowrap rounded-full border border-[var(--status-success-border)] bg-[var(--status-success-bg)] px-2.5 py-1 text-[11px] font-medium text-[var(--status-success-text)] transition-colors hover:opacity-90 md:inline-flex"
              title="Inspect workspace connection status"
            >
              <span className="h-1.5 w-1.5 rounded-full bg-emerald-500" />
              Live DB
            </button>
            {isReadOnlyAuditor && (
              <span className="hidden items-center whitespace-nowrap rounded-full border border-amber-500/30 bg-amber-500/10 px-2.5 py-1 text-[11px] font-medium text-[var(--status-warning-text)] md:inline-flex">
                Read-Only Audit
              </span>
            )}

            <Button variant="ghost" size="icon" onClick={toggleTheme} aria-label="Toggle theme">
              {theme === 'light' ? <Moon className="h-4 w-4" /> : <Sun className="h-4 w-4" />}
            </Button>

            <Button
              variant="ghost"
              size="icon"
              className="relative"
              onClick={() => navigate('/notifications')}
              aria-label="Notifications"
            >
              <Bell className="h-4 w-4" />
              {unreadNotifications > 0 && (
                <span className="absolute right-1 top-1 flex h-3.5 min-w-[14px] items-center justify-center rounded-full bg-red-600 px-0.5 text-[9px] font-semibold leading-none text-white">
                  {unreadNotifications}
                </span>
              )}
            </Button>

            <Button variant="ghost" size="icon" onClick={() => setHelpOpen(true)} aria-label="Help">
              <HelpCircle className="h-4 w-4" />
            </Button>

            <div className="relative">
              <button
                onClick={() => setProfileOpen((v) => !v)}
                className="flex items-center gap-2 rounded-md py-1 pl-1 pr-2 hover:bg-surface-hover"
              >
                <div
                  className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-[11px] font-semibold text-white"
                  style={{ background: 'var(--brand-logo-bg)' }}
                >
                  {userInitials}
                </div>
                <div className="hidden text-left leading-tight xl:block">
                  <div className="text-[12px] font-medium text-ink-primary">{userName}</div>
                  <div className="text-[10.5px] text-ink-muted">{roleLabel}</div>
                </div>
                <ChevronDown className="hidden h-3.5 w-3.5 text-ink-muted xl:block" />
              </button>
              {profileOpen && (
                <>
                  <div className="fixed inset-0 z-40" onClick={() => setProfileOpen(false)} />
                  <div className="absolute right-0 z-50 mt-1.5 w-60 rounded-lg border border-border-subtle bg-surface p-1.5 shadow-[var(--shadow-lg)]">
                    <div className="mb-1 border-b border-border-subtle px-2.5 py-2">
                      <div className="text-[12px] font-semibold text-ink-primary">{userName}</div>
                      <div className="truncate text-[11px] text-ink-muted">{userEmail}</div>
                    </div>
                    <button
                      onClick={() => {
                        setProfileOpen(false);
                        setAuthOpen(true);
                      }}
                      className="flex w-full items-center gap-2 rounded px-2.5 py-1.5 text-left text-[12px] text-ink-secondary hover:bg-surface-hover"
                    >
                      Connection Status
                    </button>
                    <button
                      onClick={async () => {
                        setProfileOpen(false);
                        await signOut();
                        navigate('/');
                      }}
                      className="flex w-full items-center gap-2 rounded px-2.5 py-1.5 text-left text-[12px] text-red-600 hover:bg-surface-hover"
                    >
                      <LogOut className="h-3.5 w-3.5" /> Sign Out
                    </button>
                  </div>
                </>
              )}
            </div>
          </div>
        </header>

        <main className="flex-1 overflow-y-auto px-4 py-6 lg:px-7">
          {!moduleDenied && activeNavItem?.subNav && activeNavItem.subNav.filter((t) => !t.permission || hasPermission(t.permission)).length > 1 && (
            <div className="mb-6 flex items-center gap-1 overflow-x-auto rounded-xl border border-border-subtle bg-surface-subtle p-1 w-fit max-w-full">
              {activeNavItem.subNav
                .filter((tab) => !tab.permission || hasPermission(tab.permission))
                .map((tab) => (
                <NavLink
                  key={tab.to}
                  to={tab.to}
                  end
                  className={({ isActive }) =>
                    cn(
                      'whitespace-nowrap rounded-lg px-3 py-1.5 text-[12.5px] font-medium transition-all duration-150',
                      isActive
                        ? 'bg-surface text-ink-primary font-semibold shadow-[var(--shadow-xs)]'
                        : 'text-ink-muted hover:text-ink-primary',
                    )
                  }
                >
                  {tab.label}
                </NavLink>
              ))}
            </div>
          )}
          <div className="mx-auto max-w-[1440px]">
            {!shellReady ? (
              <div className="p-8 text-[13px] text-ink-muted">Loading role permissions...</div>
            ) : moduleDenied ? (
              <div className="mx-auto mt-10 max-w-lg rounded-xl border border-border-subtle bg-surface p-6 text-center">
                <div className="text-[15px] font-semibold text-ink-primary">This role cannot open this module</div>
                <p className="mt-2 text-[13px] text-ink-muted">
                  Your current role does not include <span className="font-mono">{activeNavItem?.permission ?? 'module access'}</span>.
                  Sign out and use another role demo button to test a different workspace view.
                </p>
                <Button className="mt-4" onClick={() => navigate('/')}>
                  Back to Home
                </Button>
              </div>
            ) : (
              <Outlet />
            )}
          </div>
        </main>
      </div>

      <CommandPalette open={cmdOpen} onClose={() => setCmdOpen(false)} />
      <AuthModal open={authOpen} onClose={() => setAuthOpen(false)} />
      <Dialog open={helpOpen} onClose={() => setHelpOpen(false)} title="Keyboard Shortcuts & Architecture">
        <div className="space-y-3 text-[12.5px]">
          <div className="flex justify-between">
            <span className="text-ink-secondary">Command Palette</span>
            <kbd className="rounded border border-border-subtle px-1.5 py-0.5 font-mono text-[11px]">Ctrl / Cmd + K</kbd>
          </div>
          <div className="flex justify-between">
            <span className="text-ink-secondary">Close dialogs / drawers</span>
            <kbd className="rounded border border-border-subtle px-1.5 py-0.5 font-mono text-[11px]">ESC</kbd>
          </div>
          <div className="border-t border-border-subtle pt-3 text-[12px] text-ink-muted">
            Connected to the live company workspace. Records shown here belong to the signed-in tenant.
          </div>
        </div>
      </Dialog>
      <ToastViewport />
    </div>
  );
}
