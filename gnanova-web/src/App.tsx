import { Suspense, lazy } from 'react';
import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import { QueryClientProvider } from '@tanstack/react-query';
import { queryClient } from '@/lib/queryClient';
import { AuthProvider, useAuth } from '@/hooks/useAuth';
import { WorkspaceProvider } from '@/hooks/useWorkspace';
import { AppShell } from '@/components/layout/AppShell';
import { LoadingSkeleton } from '@/components/shared/Common';
import { ErrorBoundary } from '@/components/shared/ErrorBoundary';
import { AcceptInvitePage } from '@/features/auth/AcceptInvitePage';
import { LoginOnboardingPage } from '@/features/auth/LoginOnboardingPage';

const CommandCentrePage = lazy(() => import('@/features/dashboard/CommandCentrePage'));
const SalesDashboardPage = lazy(() => import('@/features/sales/SalesPages').then((m) => ({ default: m.SalesDashboardPage })));
const LeadsPage = lazy(() => import('@/features/sales/SalesPages').then((m) => ({ default: m.LeadsPage })));
const CustomersPage = lazy(() => import('@/features/sales/SalesPages').then((m) => ({ default: m.CustomersPage })));
const QuotationsPage = lazy(() => import('@/features/sales/SalesWorkflows').then((m) => ({ default: m.QuotationsFullPage })));
const SalesOrdersPage = lazy(() => import('@/features/sales/SalesWorkflows').then((m) => ({ default: m.SalesOrdersFullPage })));
const InvoicesPage = lazy(() => import('@/features/sales/SalesPages').then((m) => ({ default: m.InvoicesPage })));
const FollowUpsPage = lazy(() => import('@/features/sales/SalesWorkflows').then((m) => ({ default: m.FollowUpsFullPage })));
const SalesIntelligencePage = lazy(() => import('@/features/sales/SalesIntelligencePage').then((m) => ({ default: m.SalesIntelligencePage })));

const StockAdjustmentsPage = lazy(() => import('@/features/operations/OperationsPages').then((m) => ({ default: m.StockAdjustmentsPage })));
const StockCountsPage = lazy(() => import('@/features/operations/OperationsPages').then((m) => ({ default: m.StockCountsPage })));
const PickListsPage = lazy(() => import('@/features/operations/OperationsPages').then((m) => ({ default: m.PickListsPage })));
const DispatchPage = lazy(() => import('@/features/operations/OperationsPages').then((m) => ({ default: m.DispatchPage })));
const DeliveriesPage = lazy(() => import('@/features/operations/OperationsPages').then((m) => ({ default: m.DeliveriesPage })));
const SalesReturnsPage = lazy(() => import('@/features/operations/OperationsPages').then((m) => ({ default: m.SalesReturnsPage })));
const EmployeeExpensesPage = lazy(() => import('@/features/hr/HRExtraPages').then((m) => ({ default: m.EmployeeExpensesPage })));
const LandingPage = lazy(() => import('@/features/public/LandingPage').then((m) => ({ default: m.LandingPage })));

const ProcurementOverviewPage = lazy(() => import('@/features/procurement/ProcurementPages').then((m) => ({ default: m.ProcurementOverviewPage })));
const VendorsPage = lazy(() => import('@/features/procurement/ProcurementPages').then((m) => ({ default: m.VendorsPage })));
const PurchaseOrdersPage = lazy(() => import('@/features/procurement/ProcurementPages').then((m) => ({ default: m.PurchaseOrdersPage })));
const GoodsReceiptsPage = lazy(() => import('@/features/procurement/ProcurementPages').then((m) => ({ default: m.GoodsReceiptsPage })));

const ProductsPage = lazy(() => import('@/features/inventory/InventoryPages').then((m) => ({ default: m.ProductsPage })));
const WarehousesPage = lazy(() => import('@/features/inventory/InventoryPages').then((m) => ({ default: m.WarehousesPage })));
const StockMovementsPage = lazy(() => import('@/features/inventory/InventoryPages').then((m) => ({ default: m.StockMovementsPage })));
const TransfersPage = lazy(() => import('@/features/inventory/InventoryPages').then((m) => ({ default: m.TransfersPage })));

const FinanceOverviewPage = lazy(() => import('@/features/finance/FinancePages').then((m) => ({ default: m.FinanceOverviewPage })));
const AccountsPayablePage = lazy(() => import('@/features/finance/FinancePages').then((m) => ({ default: m.AccountsPayablePage })));
const ExpensesPage = lazy(() => import('@/features/finance/FinancePages').then((m) => ({ default: m.ExpensesPage })));
const CashBankPage = lazy(() => import('@/features/finance/FinancePages').then((m) => ({ default: m.CashBankPage })));
const JournalsPage = lazy(() => import('@/features/finance/FinancePages').then((m) => ({ default: m.JournalsPage })));
const FinancialReportsPage = lazy(() => import('@/features/finance/FinancePages').then((m) => ({ default: m.FinancialReportsPage })));

const HRDashboardPage = lazy(() => import('@/features/hr/HRPages').then((m) => ({ default: m.HRDashboardPage })));
const EmployeesPage = lazy(() => import('@/features/hr/HRPages').then((m) => ({ default: m.EmployeesPage })));
const RecruitmentPage = lazy(() => import('@/features/hr/HRWorkflows').then((m) => ({ default: m.RecruitmentFullPage })));
const AttendancePage = lazy(() => import('@/features/hr/HRWorkflows').then((m) => ({ default: m.AttendanceFullPage })));
const LeavesPage = lazy(() => import('@/features/hr/HRPages').then((m) => ({ default: m.LeavesPage })));
const PayrollIntelligencePage = lazy(() => import('@/features/hr/HRPages').then((m) => ({ default: m.PayrollIntelligencePage })));

const AIWorkspacePage = lazy(() => import('@/features/intelligence/IntelligencePages').then((m) => ({ default: m.AIWorkspacePage })));
const AssistantChatPage = lazy(() => import('@/features/intelligence/IntelligencePages').then((m) => ({ default: m.AssistantChatPage })));
const AgentActivityPage = lazy(() => import('@/features/intelligence/IntelligencePages').then((m) => ({ default: m.AgentActivityPage })));
const RecommendationsPage = lazy(() => import('@/features/intelligence/IntelligencePages').then((m) => ({ default: m.RecommendationsPage })));

const ApprovalsPage = lazy(() => import('@/features/workspace/WorkspacePages').then((m) => ({ default: m.ApprovalsPage })));
const DocumentsPage = lazy(() => import('@/features/workspace/WorkspacePages').then((m) => ({ default: m.DocumentsPage })));
const WorkflowsPage = lazy(() => import('@/features/workspace/WorkspacePages').then((m) => ({ default: m.WorkflowsPage })));
const TasksPage = lazy(() => import('@/features/workspace/WorkspacePages').then((m) => ({ default: m.TasksPage })));
const NotificationsPage = lazy(() => import('@/features/workspace/WorkspacePages').then((m) => ({ default: m.NotificationsPage })));

const CompanySettingsPage = lazy(() => import('@/features/admin/AdminPages').then((m) => ({ default: m.CompanySettingsPage })));
const BranchesPage = lazy(() => import('@/features/admin/AdminPages').then((m) => ({ default: m.BranchesPage })));
const UsersRolesPage = lazy(() => import('@/features/admin/AdminPages').then((m) => ({ default: m.UsersRolesPage })));
const PermissionsPage = lazy(() => import('@/features/admin/AdminPages').then((m) => ({ default: m.PermissionsPage })));
const IntegrationsPage = lazy(() => import('@/features/admin/AdminPages').then((m) => ({ default: m.IntegrationsPage })));
const AuditLogsPage = lazy(() => import('@/features/admin/AdminPages').then((m) => ({ default: m.AuditLogsPage })));

function AuthGate({ children }: { children: React.ReactNode }) {
  const { user, activeTenantId, isLoading, membershipsLoading, membershipsError, refreshMemberships } = useAuth();
  if (isLoading || (user && membershipsLoading && !activeTenantId)) {
    return (
      <div className="min-h-screen bg-canvas p-8">
        <LoadingSkeleton />
      </div>
    );
  }
  if (user && !activeTenantId && membershipsError) {
    return (
      <div className="min-h-screen bg-canvas p-8">
        <div className="mx-auto max-w-lg rounded-xl border border-border-subtle bg-surface p-6 text-center">
          <div className="text-[15px] font-semibold text-ink-primary">Could not load your workspace</div>
          <p className="mt-2 text-[13px] text-ink-muted">{membershipsError}</p>
          <button
            type="button"
            onClick={() => void refreshMemberships()}
            className="mt-4 rounded-lg bg-brand-primary px-4 py-2 text-[13px] font-semibold text-white"
          >
            Retry
          </button>
        </div>
      </div>
    );
  }
  if (!user || !activeTenantId) {
    return <LoginOnboardingPage />;
  }
  return <>{children}</>;
}

export default function App() {
  return (
    <ErrorBoundary>
    <QueryClientProvider client={queryClient}>
      <AuthProvider>
      <WorkspaceProvider>
        <BrowserRouter future={{ v7_startTransition: true, v7_relativeSplatPath: true }}>
          <Routes>
            <Route path="/invite" element={<AcceptInvitePage />} />
            <Route path="/landing" element={<Suspense fallback={<LoadingSkeleton />}><LandingPage /></Suspense>} />
            <Route path="/platform" element={<Suspense fallback={<LoadingSkeleton />}><LandingPage /></Suspense>} />
            <Route path="/solutions" element={<Suspense fallback={<LoadingSkeleton />}><LandingPage /></Suspense>} />
            <Route path="/agents" element={<Suspense fallback={<LoadingSkeleton />}><LandingPage /></Suspense>} />
            <Route path="/security" element={<Suspense fallback={<LoadingSkeleton />}><LandingPage /></Suspense>} />
            <Route path="/pricing" element={<Suspense fallback={<LoadingSkeleton />}><LandingPage /></Suspense>} />
            <Route path="/demo" element={<Suspense fallback={<LoadingSkeleton />}><LandingPage /></Suspense>} />
            <Route path="/*" element={
              <AuthGate>
              <Routes>
            <Route element={<AppShell />}>
              <Route path="/" element={<Suspense fallback={<LoadingSkeleton />}><CommandCentrePage /></Suspense>} />
              <Route path="/tasks" element={<Suspense fallback={<LoadingSkeleton />}><TasksPage /></Suspense>} />
              <Route path="/notifications" element={<Suspense fallback={<LoadingSkeleton />}><NotificationsPage /></Suspense>} />

              <Route path="/sales" element={<Suspense fallback={<LoadingSkeleton />}><SalesDashboardPage /></Suspense>} />
              <Route path="/sales/leads" element={<Suspense fallback={<LoadingSkeleton />}><LeadsPage key="leads" defaultMode="table" view="leads" /></Suspense>} />
              <Route path="/sales/opportunities" element={<Suspense fallback={<LoadingSkeleton />}><LeadsPage key="pipeline" defaultMode="board" view="pipeline" /></Suspense>} />
              <Route path="/sales/customers" element={<Suspense fallback={<LoadingSkeleton />}><CustomersPage /></Suspense>} />
              <Route path="/sales/quotations" element={<Suspense fallback={<LoadingSkeleton />}><QuotationsPage /></Suspense>} />
              <Route path="/sales/orders" element={<Suspense fallback={<LoadingSkeleton />}><SalesOrdersPage /></Suspense>} />
              <Route path="/sales/invoices" element={<Suspense fallback={<LoadingSkeleton />}><InvoicesPage /></Suspense>} />
              <Route path="/sales/follow-ups" element={<Suspense fallback={<LoadingSkeleton />}><FollowUpsPage /></Suspense>} />
              <Route path="/sales/intelligence" element={<Suspense fallback={<LoadingSkeleton />}><SalesIntelligencePage /></Suspense>} />

              <Route path="/procurement" element={<Suspense fallback={<LoadingSkeleton />}><ProcurementOverviewPage /></Suspense>} />
              <Route path="/procurement/requests" element={<Suspense fallback={<LoadingSkeleton />}><ProcurementOverviewPage /></Suspense>} />
              <Route path="/procurement/vendors" element={<Suspense fallback={<LoadingSkeleton />}><VendorsPage /></Suspense>} />
              <Route path="/procurement/orders" element={<Suspense fallback={<LoadingSkeleton />}><PurchaseOrdersPage /></Suspense>} />
              <Route path="/procurement/grn" element={<Suspense fallback={<LoadingSkeleton />}><GoodsReceiptsPage /></Suspense>} />

              <Route path="/inventory" element={<Suspense fallback={<LoadingSkeleton />}><ProductsPage /></Suspense>} />
              <Route path="/inventory/products" element={<Suspense fallback={<LoadingSkeleton />}><ProductsPage /></Suspense>} />
              <Route path="/inventory/warehouses" element={<Suspense fallback={<LoadingSkeleton />}><WarehousesPage /></Suspense>} />
              <Route path="/inventory/movements" element={<Suspense fallback={<LoadingSkeleton />}><StockMovementsPage /></Suspense>} />
              <Route path="/inventory/transfers" element={<Suspense fallback={<LoadingSkeleton />}><TransfersPage /></Suspense>} />
              <Route path="/inventory/adjustments" element={<Suspense fallback={<LoadingSkeleton />}><StockAdjustmentsPage /></Suspense>} />
              <Route path="/inventory/counts" element={<Suspense fallback={<LoadingSkeleton />}><StockCountsPage /></Suspense>} />

              <Route path="/operations/pick-lists" element={<Suspense fallback={<LoadingSkeleton />}><PickListsPage /></Suspense>} />
              <Route path="/operations/dispatch" element={<Suspense fallback={<LoadingSkeleton />}><DispatchPage /></Suspense>} />
              <Route path="/operations/deliveries" element={<Suspense fallback={<LoadingSkeleton />}><DeliveriesPage /></Suspense>} />
              <Route path="/operations/returns" element={<Suspense fallback={<LoadingSkeleton />}><SalesReturnsPage /></Suspense>} />

              <Route path="/finance" element={<Suspense fallback={<LoadingSkeleton />}><FinanceOverviewPage /></Suspense>} />
              <Route path="/finance/ar" element={<Suspense fallback={<LoadingSkeleton />}><InvoicesPage /></Suspense>} />
              <Route path="/finance/ap" element={<Suspense fallback={<LoadingSkeleton />}><AccountsPayablePage /></Suspense>} />
              <Route path="/finance/expenses" element={<Suspense fallback={<LoadingSkeleton />}><ExpensesPage /></Suspense>} />
              <Route path="/finance/banking" element={<Suspense fallback={<LoadingSkeleton />}><CashBankPage /></Suspense>} />
              <Route path="/finance/journals" element={<Suspense fallback={<LoadingSkeleton />}><JournalsPage /></Suspense>} />
              <Route path="/finance/reports" element={<Suspense fallback={<LoadingSkeleton />}><FinancialReportsPage /></Suspense>} />

              <Route path="/people" element={<Suspense fallback={<LoadingSkeleton />}><HRDashboardPage /></Suspense>} />
              <Route path="/people/employees" element={<Suspense fallback={<LoadingSkeleton />}><EmployeesPage /></Suspense>} />
              <Route path="/people/recruitment" element={<Suspense fallback={<LoadingSkeleton />}><RecruitmentPage /></Suspense>} />
              <Route path="/people/attendance" element={<Suspense fallback={<LoadingSkeleton />}><AttendancePage /></Suspense>} />
              <Route path="/people/leave" element={<Suspense fallback={<LoadingSkeleton />}><LeavesPage /></Suspense>} />
              <Route path="/people/payroll" element={<Suspense fallback={<LoadingSkeleton />}><PayrollIntelligencePage /></Suspense>} />
              <Route path="/people/expenses" element={<Suspense fallback={<LoadingSkeleton />}><EmployeeExpensesPage /></Suspense>} />

              <Route path="/ai" element={<Suspense fallback={<LoadingSkeleton />}><AIWorkspacePage /></Suspense>} />
              <Route path="/ai/hr-assistant" element={<Suspense fallback={<LoadingSkeleton />}><AssistantChatPage kind="hr" /></Suspense>} />
              <Route path="/ai/sales-agent" element={<Suspense fallback={<LoadingSkeleton />}><AssistantChatPage kind="sales" /></Suspense>} />
              <Route path="/ai/orchestrator" element={<Suspense fallback={<LoadingSkeleton />}><AssistantChatPage kind="orchestrator" /></Suspense>} />
              <Route path="/ai/cfo-agent" element={<Suspense fallback={<LoadingSkeleton />}><AssistantChatPage kind="finance" /></Suspense>} />
              <Route path="/ai/procurement-agent" element={<Suspense fallback={<LoadingSkeleton />}><AssistantChatPage kind="procurement" /></Suspense>} />
              <Route path="/ai/inventory-agent" element={<Suspense fallback={<LoadingSkeleton />}><AssistantChatPage kind="inventory" /></Suspense>} />
              <Route path="/ai/collections-agent" element={<Suspense fallback={<LoadingSkeleton />}><AssistantChatPage kind="collections" /></Suspense>} />
              <Route path="/ai/document-agent" element={<Suspense fallback={<LoadingSkeleton />}><AssistantChatPage kind="documents" /></Suspense>} />
              <Route path="/ai/activity" element={<Suspense fallback={<LoadingSkeleton />}><AgentActivityPage /></Suspense>} />
              <Route path="/ai/recommendations" element={<Suspense fallback={<LoadingSkeleton />}><RecommendationsPage /></Suspense>} />

              <Route path="/approvals" element={<Suspense fallback={<LoadingSkeleton />}><ApprovalsPage /></Suspense>} />
              <Route path="/workspace/documents" element={<Suspense fallback={<LoadingSkeleton />}><DocumentsPage /></Suspense>} />
              <Route path="/workspace/workflows" element={<Suspense fallback={<LoadingSkeleton />}><WorkflowsPage /></Suspense>} />

              <Route path="/admin/company" element={<Suspense fallback={<LoadingSkeleton />}><CompanySettingsPage /></Suspense>} />
              <Route path="/admin/branches" element={<Suspense fallback={<LoadingSkeleton />}><BranchesPage /></Suspense>} />
              <Route path="/admin/users" element={<Suspense fallback={<LoadingSkeleton />}><UsersRolesPage /></Suspense>} />
              <Route path="/admin/permissions" element={<Suspense fallback={<LoadingSkeleton />}><PermissionsPage /></Suspense>} />
              <Route path="/admin/integrations" element={<Suspense fallback={<LoadingSkeleton />}><IntegrationsPage /></Suspense>} />
              <Route path="/admin/audit-logs" element={<Suspense fallback={<LoadingSkeleton />}><AuditLogsPage /></Suspense>} />
              <Route path="/login" element={<Navigate to="/" replace />} />
              <Route path="/documents" element={<Navigate to="/workspace/documents" replace />} />
              <Route
                path="*"
                element={
                  <div className="mx-auto mt-10 max-w-lg rounded-xl border border-border-subtle bg-surface p-6 text-center">
                    <div className="text-[15px] font-semibold text-ink-primary">Page not found</div>
                    <p className="mt-2 text-[13px] text-ink-muted">This screen is not part of the workspace. Use the left menu or search to open a module.</p>
                  </div>
                }
              />
            </Route>
              </Routes>
              </AuthGate>
            } />
          </Routes>
        </BrowserRouter>
      </WorkspaceProvider>
      </AuthProvider>
    </QueryClientProvider>
    </ErrorBoundary>
  );
}
