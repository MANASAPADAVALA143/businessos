import React, { createContext, useContext, useState, useCallback, useEffect, useRef } from 'react';
import { AppDatabaseState, DEMO_TENANT_ID } from '@/data/seedData';
import { DEMO_USERS, hasPermission, PermissionKey } from '@/lib/rbac';
import { insertStrippingUnknownColumns } from '@/lib/supabaseInsert';
import { isLiveBackendConfigured, supabase } from '@/lib/supabase';
import { rememberConvertedPr } from '@/lib/procurement';
import { generateId, isUniqueViolation, nextDocumentNumber, resolveTenantBranchId } from '@/lib/utils';
import { authService, ensurePublicUserRecord } from '@/services/authService';
import { BusinessEngine, loadLocalDb, resetLocalDb, saveLocalDb } from '@/services/engine';
import { createEmptyDatabaseState, loadLiveTenantDatabase } from '@/services/supabaseDataLoader';
import {
  AgentCode,
  AgentPolicy,
  DocumentLine,
  DocumentRecord,
  JournalLine,
  PurchaseOrder,
  PurchaseRequisition,
  Quotation,
  RoleCode,
  UserProfile,
} from '@/types/domain';

async function queueLiveApprovalTask(params: {
  tenantId: string;
  entityType: string;
  entityId: string;
  entityNo: string;
  title: string;
  amount: number;
  initiatorId: string;
  initiatorName: string;
}): Promise<boolean> {
  if (!supabase) return false;

  // Live schema: workflow_instances + approval_tasks(workflow_instance_id, assigned_role_id)
  // Older/demo columns (title/amount/entity_no) may not exist — strip on failure.
  let financeApproverRoleId: string | null = null;
  const { data: roleRows } = await supabase
    .from('roles')
    .select('id, code')
    .eq('tenant_id', params.tenantId)
    .eq('code', 'FINANCE_APPROVER')
    .limit(1);
  financeApproverRoleId = roleRows?.[0]?.id ? String(roleRows[0].id) : '55555555-5555-5555-5555-555555555506';

  const { data: inst, error: instErr } = await supabase
    .from('workflow_instances')
    .insert({
      tenant_id: params.tenantId,
      entity_type: params.entityType,
      entity_id: params.entityId,
      status: 'IN_PROGRESS',
      initiator_id: params.initiatorId,
    })
    .select('id')
    .maybeSingle();

  if (instErr || !inst?.id) {
    // Fallback: try legacy rich approval_tasks row
    const { error: legacyErr } = await supabase.from('approval_tasks').insert({
      tenant_id: params.tenantId,
      entity_type: params.entityType,
      entity_id: params.entityId,
      entity_no: params.entityNo,
      title: params.title,
      amount: params.amount,
      initiator_id: params.initiatorId,
      initiator_name: params.initiatorName,
      required_role: 'FINANCE_APPROVER',
      status: 'PENDING',
    });
    return !legacyErr;
  }

  const { error: taskErr } = await supabase.from('approval_tasks').insert({
    tenant_id: params.tenantId,
    workflow_instance_id: inst.id,
    assigned_role_id: financeApproverRoleId,
    status: 'PENDING',
    step_no: 1,
    due_at: new Date(Date.now() + 86400000).toISOString(),
  });
  return !taskErr;
}

export interface ToastMessage {
  id: string;
  type: 'success' | 'error' | 'info';
  title: string;
  description?: string;
}

interface AppContextValue {
  db: AppDatabaseState;
  user: UserProfile;
  isAuthenticated: boolean;
  isAuthLoading: boolean;
  isSyncing: boolean;
  busyLabel: string;
  isLiveMode: boolean;
  toasts: ToastMessage[];
  dismissToast: (id: string) => void;
  notify: (type: ToastMessage['type'], title: string, description?: string) => void;
  loginWithEmail: (
    email: string,
    password: string,
    mode?: 'signin' | 'signup',
    fullName?: string,
    preferredRole?: RoleCode
  ) => Promise<boolean>;
  loginDemo: (role?: RoleCode, email?: string, password?: string) => Promise<boolean>;
  logout: () => Promise<void>;
  refreshData: () => Promise<void>;
  switchDemoRole: (role: RoleCode) => void;
  resetDemoData: () => Promise<void>;
  can: (permission: PermissionKey) => boolean;

  // Tenant & Onboarding
  createTenantWorkspace: (params: { legal_name: string; display_name: string; tax_no: string; currency: string; timezone: string }) => Promise<boolean>;
  joinDemoTenant: () => Promise<boolean>;

  // Public Lead (WF06)
  submitDemoLead: (lead: { company_name: string; contact_name: string; email: string; phone: string; industry?: string; notes?: string }) => Promise<void>;

  // O2C
  convertLeadToCustomer: (leadId: string) => Promise<void>;
  createQuotation: (customerId: string, lines: DocumentLine[]) => Promise<boolean>;
  submitQuotation: (quotationId: string) => Promise<void>;
  convertQuoteToOrder: (quotationId: string, warehouseId: string) => Promise<void>;
  dispatchAndInvoiceOrder: (salesOrderId: string) => Promise<boolean>;
  markPickListReady: (pickListId: string) => Promise<void>;
  recordCustomerReceipt: (invoiceId: string, amount: number, method: 'NEFT' | 'RTGS' | 'UPI' | 'CHEQUE', refNo: string) => Promise<void>;

  // P2P
  createPurchaseRequisition: (reason: string, requiredDate: string, lines: PurchaseRequisition['lines']) => Promise<void>;
  submitPurchaseRequisition: (prId: string) => Promise<void>;
  convertPrToPo: (prId: string, vendorId: string, warehouseId: string) => Promise<void>;
  postGoodsReceipt: (grnId: string) => Promise<void>;
  createAndPostGoodsReceipt: (
    poId: string,
    warehouseId: string,
    lines: { purchase_order_line_id: string; item_id: string; accepted_qty: number; unit_cost: number }[]
  ) => Promise<void>;

  // Inventory
  transferStock: (itemId: string, fromWh: string, toWh: string, qty: number) => Promise<void>;
  createItem: (input: {
    sku: string;
    name: string;
    category_id: string;
    uom_id: string;
    tax_code_id: string;
    standard_cost: number;
    selling_price: number;
    reorder_point: number;
    reorder_qty: number;
    preferred_vendor_id: string;
    warehouse_id: string;
    initial_qty: number;
  }) => Promise<boolean>;
  adjustStock: (input: {
    item_id: string;
    warehouse_id: string;
    qty_delta: number;
    unit_cost: number;
    reason: string;
  }) => Promise<boolean>;

  // Finance
  postManualJournal: (entryDate: string, description: string, lines: JournalLine[]) => Promise<void>;

  // Workflows
  submitApprovalDecision: (taskId: string, decision: 'APPROVED' | 'REJECTED', comments: string) => Promise<void>;

  // Documents (WF03)
  uploadAndExtractDocument: (params: {
    file?: File | null;
    fileName: string;
    docType: DocumentRecord['doc_type'];
    fileSizeBytes: number;
  }) => Promise<void>;
  approveExtractionToBill: (jobId: string) => Promise<void>;

  // AI Agents (WF02 + WF05)
  askAgent: (agentCode: AgentCode, prompt: string) => Promise<void>;
  reviewAgentApproval: (approvalId: string, decision: 'APPROVED' | 'REJECTED', notes: string) => Promise<void>;
  updateAgentPolicy: (agentCode: AgentCode, patch: Partial<AgentPolicy>) => Promise<void>;

  // People
  approveLeave: (leaveId: string, decision: 'APPROVED' | 'REJECTED') => Promise<void>;
}

const AppContext = createContext<AppContextValue | null>(null);

export const AppProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [db, setDb] = useState<AppDatabaseState>(() =>
    isLiveBackendConfigured ? createEmptyDatabaseState(DEMO_TENANT_ID) : loadLocalDb()
  );
  const [user, setUser] = useState<UserProfile>(DEMO_USERS.OWNER_ADMIN);
  const [isAuthenticated, setIsAuthenticated] = useState<boolean>(false);
  const [isAuthLoading, setIsAuthLoading] = useState<boolean>(isLiveBackendConfigured);
  const [isSyncing, setIsSyncing] = useState<boolean>(false);
  const [busyLabel, setBusyLabel] = useState<string>('Processing…');
  const busyDepth = useRef(0);
  const [toasts, setToasts] = useState<ToastMessage[]>([]);

  const beginBusy = useCallback((label = 'Processing…') => {
    busyDepth.current += 1;
    setBusyLabel(label);
    setIsSyncing(true);
  }, []);

  const endBusy = useCallback(() => {
    busyDepth.current = Math.max(0, busyDepth.current - 1);
    if (busyDepth.current === 0) setIsSyncing(false);
  }, []);

  const withBusy = useCallback(
    async <T,>(label: string, work: () => Promise<T>): Promise<T> => {
      beginBusy(label);
      try {
        return await work();
      } finally {
        endBusy();
      }
    },
    [beginBusy, endBusy]
  );

  const dismissToast = useCallback((id: string) => {
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);

  const notify = useCallback((type: ToastMessage['type'], title: string, description?: string) => {
    const id = generateId();
    setToasts((prev) => [...prev, { id, type, title, description }]);
    setTimeout(() => {
      setToasts((prev) => prev.filter((t) => t.id !== id));
    }, 5000);
  }, []);

  const can = useCallback((permission: PermissionKey) => hasPermission(user.role, permission), [user.role]);

  const syncLiveTenant = useCallback(async (tenantId: string) => {
    if (!isLiveBackendConfigured) return;
    await withBusy('Syncing workspace…', async () => {
      const liveDb = await loadLiveTenantDatabase(tenantId);
      setDb(liveDb);
    });
  }, [withBusy]);

  const refreshData = useCallback(async () => {
    if (!isLiveBackendConfigured) return;
    await syncLiveTenant(db.activeTenantId || DEMO_TENANT_ID);
  }, [db.activeTenantId, syncLiveTenant]);

  // Restore existing Supabase session on mount
  useEffect(() => {
    if (!isLiveBackendConfigured || !supabase) {
      setIsAuthLoading(false);
      return;
    }

    let mounted = true;
    (async () => {
      try {
        const res = await authService.getCurrentSession();
        if (!mounted) return;
        if (res) {
          setUser(res.user);
          setIsAuthenticated(true);
          await syncLiveTenant(res.tenantId);
        }
      } catch (err) {
        console.warn('Session restore failed:', err);
      } finally {
        if (mounted) setIsAuthLoading(false);
      }
    })();

    const { data: sub } = supabase.auth.onAuthStateChange((event) => {
      if (event === 'SIGNED_OUT') {
        setIsAuthenticated(false);
        setDb(createEmptyDatabaseState(DEMO_TENANT_ID));
      }
    });

    return () => {
      mounted = false;
      sub.subscription.unsubscribe();
    };
  }, [syncLiveTenant]);

  const loginWithEmail = useCallback(
    async (
      email: string,
      password: string,
      mode: 'signin' | 'signup' = 'signin',
      fullName?: string,
      preferredRole: RoleCode = 'OWNER_ADMIN'
    ): Promise<boolean> => {
      return withBusy('Signing in…', async () => {
        const res =
          mode === 'signup'
            ? await authService.signUpWithPassword(email, password, fullName, preferredRole)
            : await authService.signInWithPassword(email, password, preferredRole);

        if (res.requiresEmailConfirmation) {
          notify('info', 'Confirm Your Email', `Verification link sent to ${email}. Confirm it in your inbox, then sign in.`);
          return false;
        }

        setUser(res.user);
        setIsAuthenticated(true);
        if (isLiveBackendConfigured) {
          await syncLiveTenant(res.tenantId);
        }
        notify('success', 'Signed in to Gnanova Business OS', `${res.user.full_name} (${res.user.email})`);
        return true;
      });
    },
    [notify, syncLiveTenant, withBusy]
  );

  const loginDemo = useCallback(
    async (role: RoleCode = 'OWNER_ADMIN', email?: string, password?: string): Promise<boolean> => {
      return withBusy('Signing in…', async () => {
        try {
          const res = await authService.signInAsDemoPersona(role, email, password);
          setUser(res.user);
          setIsAuthenticated(true);
          if (isLiveBackendConfigured) {
            await syncLiveTenant(res.tenantId);
            notify('success', 'Connected to Live Supabase Workspace', `Signed in as ${res.user.full_name} (${role})`);
          } else {
            notify('success', 'Signed in to Aster Trading & Distribution', `Active Role: ${res.user.full_name} (${role})`);
          }
          return true;
        } catch (e) {
          notify('error', 'Demo Sign-In Requires Supabase Auth', (e as Error).message);
          return false;
        }
      });
    },
    [notify, syncLiveTenant, withBusy]
  );

  const logout = useCallback(async () => {
    await authService.signOut();
    setIsAuthenticated(false);
    if (isLiveBackendConfigured) {
      setDb(createEmptyDatabaseState(DEMO_TENANT_ID));
    }
    notify('info', 'Signed out');
  }, [notify]);

  const switchDemoRole = useCallback(
    (role: RoleCode) => {
      // Keep the active Supabase JWT session intact; only switch the RBAC test persona
      setUser((prev) => ({
        ...DEMO_USERS[role],
        id: isLiveBackendConfigured ? prev.id : DEMO_USERS[role].id,
        email: isLiveBackendConfigured ? prev.email : DEMO_USERS[role].email,
        full_name: `${DEMO_USERS[role].full_name}`,
        role,
      }));
      notify('info', `Switched Role: ${DEMO_USERS[role].full_name}`, `Active RBAC Role: ${role}`);
    },
    [notify]
  );

  const resetDemoData = useCallback(async () => {
    if (isLiveBackendConfigured) {
      await refreshData();
      notify('success', 'Live Data Refreshed', 'Reloaded latest records from Supabase.');
      return;
    }
    const fresh = resetLocalDb();
    setDb(fresh);
    notify('success', 'Demo Data Reset', 'Restored Aster Trading & Distribution seeded dataset.');
  }, [notify, refreshData]);

  const createTenantWorkspace = async (params: {
    legal_name: string;
    display_name: string;
    tax_no: string;
    currency: string;
    timezone: string;
  }) => {
    try {
      const res = await BusinessEngine.rpcCreateTenantWorkspace(db, user, params);
      setDb(res.db);
      notify('success', 'Workspace Created', `${params.display_name} is ready.`);
      return true;
    } catch (e) {
      notify('error', 'Workspace Creation Failed', (e as Error).message);
      return false;
    }
  };

  const joinDemoTenant = async () => {
    try {
      const next = await BusinessEngine.rpcJoinDemoTenant(db, user);
      setDb(next);
      notify('success', 'Joined Demo Workspace', 'Connected to Aster Trading & Distribution Pvt Ltd.');
      return true;
    } catch (e) {
      notify('error', 'Failed to Join Demo', (e as Error).message);
      return false;
    }
  };

  const submitDemoLead = async (lead: {
    company_name: string;
    contact_name: string;
    email: string;
    phone: string;
    industry?: string;
    notes?: string;
  }) => {
    await withBusy('Submitting demo request (WF06)…', async () => {
      try {
        const next = await BusinessEngine.submitDemoLead(db, lead);
        setDb(next);
        if (isLiveBackendConfigured) {
          await refreshData();
        }
        notify('success', 'Demo Request Submitted', 'Open Sales & CRM → Leads after login (not Quotations).');
      } catch (e) {
        notify('error', 'Demo Request Failed', (e as Error).message);
        throw e;
      }
    });
  };

  const convertLeadToCustomer = async (leadId: string) => {
    const lead = db.leads.find((l) => l.id === leadId);
    if (!lead) return;
    beginBusy('Converting lead…');
    try {
    const tenantId = db.activeTenantId || DEMO_TENANT_ID;
    const custCode = `CUST-${String(db.customers.length + 1).padStart(4, '0')}`;

    if (isLiveBackendConfigured && supabase) {
      const { error: custErr } = await insertStrippingUnknownColumns('customers', {
        tenant_id: tenantId,
        code: custCode,
        customer_code: custCode,
        name: lead.company_name,
        legal_name: lead.company_name,
        gstin: '27AAACB0000A1Z5',
        tax_no: '27AAACB0000A1Z5',
        city: 'Hyderabad',
        billing_city: 'Hyderabad',
        state: 'Telangana',
        billing_state: 'Telangana',
        credit_limit: 500000,
        payment_terms_days: 30,
        outstanding_ar: 0,
        contact_name: lead.contact_name,
        contact_email: lead.email,
        email: lead.email,
        contact_phone: lead.phone,
        phone: lead.phone,
        status: 'ACTIVE',
      });
      if (custErr) {
        notify('error', 'Lead Conversion Failed', custErr);
        return;
      }
      const stageUpd = await supabase.from('leads').update({ stage: 'CONVERTED' }).eq('id', leadId);
      if (stageUpd.error) {
        await supabase.from('leads').update({ status: 'CONVERTED' }).eq('id', leadId);
      }
      await refreshData();
      notify('success', `Converted ${lead.company_name}`, `Created customer ${custCode}. Open Sales & CRM → Customers.`);
      return;
    }

    const next = structuredClone(db);
    const localLead = next.leads.find((l) => l.id === leadId);
    if (!localLead) return;
    localLead.stage = 'CONVERTED';
    next.customers.unshift({
      id: generateId(),
      tenant_id: tenantId,
      code: custCode,
      name: localLead.company_name,
      gstin: '27AAACB0000A1Z5',
      city: 'Hyderabad',
      state: 'Telangana',
      credit_limit: 500000,
      payment_terms_days: 30,
      outstanding_ar: 0,
      contact_name: localLead.contact_name,
      contact_email: localLead.email,
      contact_phone: localLead.phone,
      status: 'ACTIVE',
    });
    saveLocalDb(next);
    setDb(next);
    notify('success', `Converted ${localLead.company_name}`, `Created Customer ${custCode}.`);
    } finally {
      endBusy();
    }
  };

  const createQuotation = async (customerId: string, lines: DocumentLine[]) => {
    const cust = db.customers.find((c) => c.id === customerId);
    if (!cust) return false;
    const subtotal = lines.reduce((s, l) => s + l.line_total, 0);
    const tax_total = lines.reduce((s, l) => s + (l.line_total * l.gst_rate) / 100, 0);
    const grandTotal = subtotal + tax_total;
    const quoteNo = nextDocumentNumber(
      'QT',
      db.quotations.map((q) => q.quote_no)
    );
    const tenantId = db.activeTenantId || DEMO_TENANT_ID;

    if (isLiveBackendConfigured && supabase) {
      const branchId = resolveTenantBranchId(db.branches, user.branch_id);
      if (!branchId) {
        notify('error', 'Quotation Create Failed', 'No branch found for this tenant.');
        return false;
      }
      await ensurePublicUserRecord(user);
      const { data: liveQuoteNos } = await supabase
        .from('quotations')
        .select('quote_no')
        .eq('tenant_id', tenantId);
      let allocatedQuoteNo = nextDocumentNumber('QT', [
        ...db.quotations.map((q) => q.quote_no),
        ...((liveQuoteNos || []) as { quote_no?: string }[]).map((q) => String(q.quote_no || '')),
      ]);

      let qtRow: { id: string } | null = null;
      let qtErrMessage = '';
      for (let attempt = 0; attempt < 8; attempt += 1) {
        const { data, error } = await supabase
          .from('quotations')
          .insert({
            tenant_id: tenantId,
            branch_id: branchId,
            quote_no: allocatedQuoteNo,
            customer_id: cust.id,
            quote_date: new Date().toISOString().slice(0, 10),
            valid_until: new Date(Date.now() + 15 * 86400000).toISOString().slice(0, 10),
            status: 'DRAFT',
            subtotal,
            discount_amount: 0,
            tax_amount: tax_total,
            total_amount: grandTotal,
            created_by: user.id,
          })
          .select('id')
          .single();
        if (!error && data) {
          qtRow = data as { id: string };
          break;
        }
        qtErrMessage = error?.message || 'Insert failed';
        if (!isUniqueViolation(qtErrMessage)) break;
        allocatedQuoteNo = nextDocumentNumber('QT', [
          allocatedQuoteNo,
          ...db.quotations.map((q) => q.quote_no),
          ...((liveQuoteNos || []) as { quote_no?: string }[]).map((q) => String(q.quote_no || '')),
        ]);
      }
      if (!qtRow) {
        notify('error', 'Quotation Create Failed', qtErrMessage);
        return false;
      }
      if (lines.length > 0) {
        const { error: lineErr } = await supabase.from('quotation_lines').insert(
          lines.map((l) => ({
            quotation_id: qtRow.id,
            item_id: l.item_id,
            qty: l.qty,
            unit_price: l.unit_price,
            discount_pct: l.discount_pct,
            tax_amount: (l.line_total * l.gst_rate) / 100,
            line_total: l.line_total,
          }))
        );
        if (lineErr) {
          notify('error', 'Quotation Lines Failed', lineErr.message);
          return false;
        }
      }
      await refreshData();
      notify('success', `Quotation ${allocatedQuoteNo} Created`, `Saved to Supabase for ${cust.name}.`);
      return true;
    }

    const next = structuredClone(db);
    const qt: Quotation = {
      id: generateId(),
      tenant_id: tenantId,
      quote_no: quoteNo,
      customer_id: cust.id,
      customer_name: cust.name,
      quote_date: new Date().toISOString().slice(0, 10),
      valid_until: new Date(Date.now() + 15 * 86400000).toISOString().slice(0, 10),
      status: 'DRAFT',
      subtotal,
      tax_total,
      grand_total: subtotal + tax_total,
      lines,
      created_by: user.full_name,
    };
    next.quotations.unshift(qt);
    saveLocalDb(next);
    setDb(next);
    notify('success', `Quotation ${quoteNo} Created`, `Draft saved for ${cust.name}.`);
    return true;
  };

  const submitQuotation = async (quotationId: string) => {
    beginBusy('Submitting quotation…');
    try {
    const qt = db.quotations.find((q) => q.id === quotationId);
    if (!qt) return;
    const tenantId = db.activeTenantId || DEMO_TENANT_ID;

    if (isLiveBackendConfigured && supabase) {
      const { error: updErr } = await supabase
        .from('quotations')
        .update({ status: 'SUBMITTED' })
        .eq('id', quotationId)
        .eq('tenant_id', tenantId);
      if (updErr) {
        notify('error', 'Submit Quotation Failed', updErr.message);
        return;
      }
      const queued = await queueLiveApprovalTask({
        tenantId,
        entityType: 'QUOTATION',
        entityId: quotationId,
        entityNo: qt.quote_no,
        title: `Approve Quotation ${qt.quote_no} for ${qt.customer_name}`,
        amount: qt.grand_total,
        initiatorId: user.id,
        initiatorName: user.full_name,
      });
      await refreshData();
      notify(
        'success',
        `${qt.quote_no} Submitted`,
        queued
          ? 'Routed to Workflow Approval Inbox (Maker-Checker).'
          : 'Status SUBMITTED. Inbox row may need approval_tasks RLS — check SQL policies.'
      );
      return;
    }

    const next = structuredClone(db);
    const localQt = next.quotations.find((q) => q.id === quotationId);
    if (!localQt) return;
    localQt.status = 'SUBMITTED';
    next.approval_tasks.unshift({
      id: generateId(),
      tenant_id: localQt.tenant_id,
      entity_type: 'QUOTATION',
      entity_id: localQt.id,
      entity_no: localQt.quote_no,
      title: `Approve Quotation ${localQt.quote_no} for ${localQt.customer_name}`,
      amount: localQt.grand_total,
      initiator_id: user.id,
      initiator_name: user.full_name,
      required_role: 'FINANCE_APPROVER',
      status: 'PENDING',
      created_at: new Date().toISOString(),
    });
    saveLocalDb(next);
    setDb(next);
    notify('success', `${localQt.quote_no} Submitted`, 'Routed to Workflow Approval Inbox.');
    } finally {
      endBusy();
    }
  };

  const convertQuoteToOrder = async (quotationId: string, warehouseId: string) => {
    await withBusy('Converting quote to sales order…', async () => {
    try {
      const res = await BusinessEngine.rpcConvertQuoteToOrder(db, user, quotationId, warehouseId, crypto.randomUUID());
      setDb(res.db);
      notify(
        'success',
        `Converted to ${res.order?.order_no || 'Sales Order'}`,
        `${res.order?.quote_no ? `${res.order.quote_no} → ` : ''}${res.order?.order_no || 'SO'} created. Quotations and Sales Orders refreshed.`
      );
    } catch (e) {
      notify('error', 'Conversion Failed', (e as Error).message);
    }
    });
  };

  const markPickListReady = async (pickListId: string) => {
    await withBusy('Approving pick list…', async () => {
      const pick = db.pick_lists.find((p) => p.id === pickListId);
      if (!pick) {
        notify('error', 'Pick List Missing', 'Could not find this pick list.');
        return;
      }
      if (isLiveBackendConfigured && supabase) {
        const attempts = ['PICKED', 'APPROVED', 'READY'];
        let saved = false;
        for (const status of attempts) {
          const { error } = await supabase.from('pick_lists').update({ status }).eq('id', pickListId);
          if (!error) {
            saved = true;
            break;
          }
        }
        if (!saved) {
          notify('error', 'Approve Pick Failed', 'Could not update pick list status in Supabase.');
          return;
        }
        await refreshData();
        notify('success', `${pick.pick_no} Ready`, 'Pick approved. You can now Dispatch & Invoice.');
        return;
      }
      const next = structuredClone(db);
      const row = next.pick_lists.find((p) => p.id === pickListId);
      if (!row) return;
      row.status = 'PICKED';
      saveLocalDb(next);
      setDb(next);
      notify('success', `${pick.pick_no} Ready`, 'Pick approved. You can now Dispatch & Invoice.');
    });
  };

  const dispatchAndInvoiceOrder = async (salesOrderId: string): Promise<boolean> => {
    return withBusy('Dispatching & invoicing…', async () => {
      const order = db.sales_orders.find((s) => s.id === salesOrderId);
      const status = (order?.status || '').toUpperCase();
      if (!order || !['APPROVED', 'PICKED'].includes(status)) {
        notify(
          'error',
          'Dispatch Blocked',
          order
            ? `${order.order_no} is ${order.status}. Only open approved/picked orders can be dispatched.`
            : 'Sales order not found for this pick list.'
        );
        return false;
      }
      try {
        const res = await BusinessEngine.rpcDispatchAndInvoiceOrder(db, user, salesOrderId, crypto.randomUUID());
        setDb(res.db);
        notify(
          'success',
          `Dispatched & Invoiced (${res.invoice?.invoice_no || 'Invoice Posted'})`,
          `Posted balanced journal ${res.journal?.journal_no || ''} & deducted stock.`
        );
        return true;
      } catch (e) {
        notify('error', 'Dispatch Blocked', (e as Error).message);
        return false;
      }
    });
  };

  const recordCustomerReceipt = async (
    invoiceId: string,
    amount: number,
    method: 'NEFT' | 'RTGS' | 'UPI' | 'CHEQUE',
    refNo: string
  ) => {
    try {
      const res = await BusinessEngine.rpcRecordCustomerReceipt(db, user, {
        invoiceId,
        amount,
        paymentMethod: method,
        referenceNo: refNo,
        idempotencyKey: crypto.randomUUID(),
      });
      setDb(res.db);
      notify('success', 'Customer Receipt Recorded', `Allocated ₹${amount.toLocaleString('en-IN')} & posted Bank vs AR journal.`);
    } catch (e) {
      notify('error', 'Receipt Failed', (e as Error).message);
    }
  };

  const createPurchaseRequisition = async (reason: string, requiredDate: string, lines: PurchaseRequisition['lines']) => {
    let nextPrSeq = 0;
    for (const pr of db.purchase_requisitions) {
      const match = /PR-(\d+)/i.exec(pr.pr_no);
      if (match) nextPrSeq = Math.max(nextPrSeq, Number.parseInt(match[1], 10));
    }
    const prNo = `PR-${String(nextPrSeq + 1).padStart(5, '0')}`;
    const total = lines.reduce((s, l) => s + l.line_total, 0);
    const tenantId = db.activeTenantId || DEMO_TENANT_ID;

    if (isLiveBackendConfigured && supabase) {
      const branchId = resolveTenantBranchId(db.branches, user.branch_id);
      if (!branchId) {
        notify('error', 'PR Creation Failed', 'No branch found for this tenant. Seed at least one branch in Supabase.');
        return;
      }
      await ensurePublicUserRecord(user);
      const prReason = reason.trim() || 'Replenish stock';
      const { data: prRow, error: prErr } = await supabase
        .from('purchase_requisitions')
        .insert({
          tenant_id: tenantId,
          branch_id: branchId,
          req_no: prNo,
          required_by: requiredDate,
          reason: prReason,
          status: 'SUBMITTED',
          created_by: user.id,
          estimated_total: total,
          department: user.department,
        })
        .select('id')
        .single();
      if (prErr || !prRow) {
        notify('error', 'PR Creation Failed', prErr?.message || 'Insert failed');
        return;
      }
      if (lines.length > 0) {
        const lineRows = lines.map((l) => ({
          requisition_id: prRow.id,
          item_id: l.item_id,
          qty: l.qty,
          estimated_unit_cost: l.estimated_unit_cost,
        }));
        const { error: lineErr } = await supabase.from('requisition_lines').insert(lineRows);
        if (lineErr) {
          const { error: legacyLineErr } = await supabase.from('purchase_requisition_lines').insert(
            lines.map((l) => ({
              pr_id: prRow.id,
              item_id: l.item_id,
              qty: l.qty,
              estimated_unit_cost: l.estimated_unit_cost,
              line_total: l.line_total,
            }))
          );
          if (legacyLineErr) {
            notify('error', 'PR Lines Failed', legacyLineErr.message);
            return;
          }
        }
      }
      await queueLiveApprovalTask({
        tenantId,
        entityType: 'PURCHASE_REQUISITION',
        entityId: prRow.id,
        entityNo: prNo,
        title: `Approve Purchase Requisition ${prNo}`,
        amount: total,
        initiatorId: user.id,
        initiatorName: user.full_name,
      });
      await refreshData();
      notify('success', `${prNo} Submitted`, 'Saved to Supabase and routed to Workflow Approval Inbox.');
      return;
    }

    const next = structuredClone(db);
    const pr: PurchaseRequisition = {
      id: generateId(),
      tenant_id: tenantId,
      pr_no: prNo,
      requested_by: user.id,
      requested_by_name: user.full_name,
      department: user.department,
      required_date: requiredDate,
      reason,
      status: 'SUBMITTED',
      estimated_total: total,
      lines,
      created_at: new Date().toISOString(),
    };
    next.purchase_requisitions.unshift(pr);
    next.approval_tasks.unshift({
      id: generateId(),
      tenant_id: pr.tenant_id,
      entity_type: 'PURCHASE_REQUISITION',
      entity_id: pr.id,
      entity_no: prNo,
      title: `Approve Purchase Requisition ${prNo}`,
      amount: total,
      initiator_id: user.id,
      initiator_name: user.full_name,
      required_role: 'FINANCE_APPROVER',
      status: 'PENDING',
      created_at: new Date().toISOString(),
    });
    saveLocalDb(next);
    setDb(next);
    notify('success', `${prNo} Submitted`, 'Awaiting Maker-Checker approval in Workflow Inbox.');
  };

  const submitPurchaseRequisition = async (prId: string) => {
    const pr = db.purchase_requisitions.find((p) => p.id === prId);
    if (!pr || pr.status !== 'DRAFT') return;
    const tenantId = db.activeTenantId || DEMO_TENANT_ID;

    if (isLiveBackendConfigured && supabase) {
      const { error: prErr } = await supabase
        .from('purchase_requisitions')
        .update({ status: 'SUBMITTED' })
        .eq('id', prId)
        .eq('tenant_id', tenantId);
      if (prErr) {
        notify('error', 'Submit PR Failed', prErr.message);
        return;
      }
      await queueLiveApprovalTask({
        tenantId,
        entityType: 'PURCHASE_REQUISITION',
        entityId: prId,
        entityNo: pr.pr_no,
        title: `Approve Purchase Requisition ${pr.pr_no}`,
        amount: pr.estimated_total,
        initiatorId: user.id,
        initiatorName: user.full_name,
      });
      await refreshData();
      notify('success', `${pr.pr_no} Submitted`, 'Routed to Workflow Approval Inbox.');
      return;
    }

    const next = structuredClone(db);
    const localPr = next.purchase_requisitions.find((p) => p.id === prId);
    if (!localPr) return;
    localPr.status = 'SUBMITTED';
    next.approval_tasks.unshift({
      id: generateId(),
      tenant_id: localPr.tenant_id,
      entity_type: 'PURCHASE_REQUISITION',
      entity_id: localPr.id,
      entity_no: localPr.pr_no,
      title: `Approve Purchase Requisition ${localPr.pr_no}`,
      amount: localPr.estimated_total,
      initiator_id: user.id,
      initiator_name: user.full_name,
      required_role: 'FINANCE_APPROVER',
      status: 'PENDING',
      created_at: new Date().toISOString(),
    });
    saveLocalDb(next);
    setDb(next);
    notify('success', `${localPr.pr_no} Submitted`, 'Routed to Workflow Approval Inbox.');
  };

  const convertPrToPo = async (prId: string, vendorId: string, warehouseId: string) => {
    const pr = db.purchase_requisitions.find((p) => p.id === prId);
    const vend = db.vendors.find((v) => v.id === vendorId);
    if (!pr || !vend) return;
    if (pr.status !== 'APPROVED') {
      notify('error', 'PR Not Approved', `${pr.pr_no} must be APPROVED before creating a PO.`);
      return;
    }
    beginBusy('Creating purchase order…');
    try {
    const poNo = `PO-${String(db.purchase_orders.length + 1).padStart(5, '0')}`;
    const subtotal = pr.estimated_total;
    const taxTotal = Math.round(subtotal * 0.18);

    if (isLiveBackendConfigured && supabase) {
      const tenantId = db.activeTenantId || DEMO_TENANT_ID;
      const branchId = resolveTenantBranchId(db.branches, user.branch_id);
      if (!branchId) {
        notify('error', 'PO Creation Failed', 'No branch found for this tenant.');
        return;
      }
      await ensurePublicUserRecord(user);
      const { data: poRow, error: poErr } = await insertStrippingUnknownColumns('purchase_orders', {
        tenant_id: tenantId,
        branch_id: branchId,
        warehouse_id: warehouseId,
        po_no: poNo,
        requisition_id: pr.id,
        pr_id: pr.id,
        vendor_id: vend.id,
        order_date: new Date().toISOString().slice(0, 10),
        expected_delivery_date: pr.required_date || null,
        expected_date: pr.required_date || null,
        status: 'APPROVED',
        doc_status: 'APPROVED',
        subtotal,
        tax_amount: taxTotal,
        tax_total: taxTotal,
        total_amount: subtotal + taxTotal,
        grand_total: subtotal + taxTotal,
        created_by: user.id,
      });
      if (poErr || !poRow?.id) {
        notify('error', 'PO Creation Failed', poErr || 'Insert failed');
        return;
      }
      if (pr.lines.length > 0) {
        for (const pl of pr.lines) {
          await insertStrippingUnknownColumns('purchase_order_lines', {
            purchase_order_id: poRow.id,
            po_id: poRow.id,
            item_id: pl.item_id,
            ordered_qty: pl.qty,
            qty: pl.qty,
            received_qty: 0,
            billed_qty: 0,
            unit_cost: pl.estimated_unit_cost,
            tax_amount: pl.line_total * 0.18,
            line_total: pl.line_total,
          });
        }
      }
      const statusOptions = ['CONVERTED', 'CLOSED', 'COMPLETED', 'FULFILLED', 'ORDERED'];
      for (const status of statusOptions) {
        const prUpd = await supabase.from('purchase_requisitions').update({ status }).eq('id', pr.id);
        if (!prUpd.error) break;
      }
      rememberConvertedPr(pr.id);
      await refreshData();
      setDb((prev) => {
        const next = structuredClone(prev);
        const row = next.purchase_requisitions.find((p) => p.id === pr.id);
        if (row) row.status = 'CONVERTED';
        return next;
      });
      notify('success', `Created ${poNo}`, `PO created for ${vend.name}. This PR can no longer be converted again.`);
      return;
    }

    const next = structuredClone(db);
    const localPr = next.purchase_requisitions.find((p) => p.id === prId);
    if (!localPr) return;
    const po: PurchaseOrder = {
      id: generateId(),
      tenant_id: localPr.tenant_id,
      po_no: poNo,
      pr_id: localPr.id,
      pr_no: localPr.pr_no,
      vendor_id: vend.id,
      vendor_name: vend.name,
      warehouse_id: warehouseId,
      order_date: new Date().toISOString().slice(0, 10),
      expected_date: localPr.required_date,
      status: 'ISSUED',
      subtotal,
      tax_total: taxTotal,
      grand_total: subtotal + taxTotal,
      lines: localPr.lines.map((l) => ({
        id: generateId(),
        item_id: l.item_id,
        sku: l.sku,
        item_name: l.item_name,
        qty_ordered: l.qty,
        qty_received: 0,
        unit_cost: l.estimated_unit_cost,
        gst_rate: 18,
        line_total: l.line_total,
      })),
    };
    localPr.status = 'CONVERTED';
    next.purchase_orders.unshift(po);

    const grnNo = `GRN-${String(next.goods_receipts.length + 1).padStart(5, '0')}`;
    next.goods_receipts.unshift({
      id: generateId(),
      tenant_id: localPr.tenant_id,
      grn_no: grnNo,
      po_id: po.id,
      po_no: poNo,
      vendor_name: vend.name,
      warehouse_id: warehouseId,
      receipt_date: new Date().toISOString().slice(0, 10),
      status: 'DRAFT',
      lines: po.lines.map((pl) => ({
        id: generateId(),
        item_id: pl.item_id,
        sku: pl.sku,
        item_name: pl.item_name,
        qty_received: pl.qty_ordered,
        qty_accepted: pl.qty_ordered,
        unit_cost: pl.unit_cost,
      })),
    });

    saveLocalDb(next);
    setDb(next);
    notify('success', `Created ${poNo} & Draft ${grnNo}`, `Issued to ${vend.name}.`);
    } finally {
      endBusy();
    }
  };

  const postGoodsReceipt = async (grnId: string) => {
    try {
      const next = await BusinessEngine.rpcPostGoodsReceipt(db, user, grnId, crypto.randomUUID());
      setDb(next);
      notify('success', 'GRN Posted', 'Stock ledger updated and weighted-average cost recalculated.');
    } catch (e) {
      notify('error', 'GRN Posting Failed', (e as Error).message);
    }
  };

  const nextGrnNo = () => {
    let maxSeq = 0;
    for (const g of db.goods_receipts) {
      const match = /GRN-(\d+)/i.exec(g.grn_no);
      if (match) maxSeq = Math.max(maxSeq, Number.parseInt(match[1], 10));
    }
    return `GRN-${String(maxSeq + 1).padStart(5, '0')}`;
  };

  const createAndPostGoodsReceipt = async (
    poId: string,
    warehouseId: string,
    lines: { purchase_order_line_id: string; item_id: string; accepted_qty: number; unit_cost: number }[]
  ) => {
    const po = db.purchase_orders.find((p) => p.id === poId);
    if (!po) {
      notify('error', 'GRN Failed', 'Purchase order not found.');
      return;
    }
    const receiveLines = lines.filter((l) => l.accepted_qty > 0);
    if (receiveLines.length === 0) {
      notify('error', 'GRN Failed', 'No quantities to receive.');
      return;
    }

    const tenantId = db.activeTenantId || DEMO_TENANT_ID;
    const grnNo = nextGrnNo();
    const receiptDate = new Date().toISOString().slice(0, 10);
    const idempotencyKey = crypto.randomUUID();

    if (isLiveBackendConfigured && supabase) {
      await ensurePublicUserRecord(user);
      const headerBase = {
        tenant_id: tenantId,
        grn_no: grnNo,
        warehouse_id: warehouseId,
        receipt_date: receiptDate,
        status: 'DRAFT' as const,
        received_by: user.id,
      };

      const primaryInsert = await supabase
        .from('goods_receipts')
        .insert({ ...headerBase, purchase_order_id: poId })
        .select('id')
        .single();

      let grnId: string | undefined = primaryInsert.data?.id;
      if (primaryInsert.error || !grnId) {
        const legacyInsert = await supabase
          .from('goods_receipts')
          .insert({ ...headerBase, po_id: poId })
          .select('id')
          .single();
        if (legacyInsert.error || !legacyInsert.data) {
          notify(
            'error',
            'GRN Create Failed',
            legacyInsert.error?.message || primaryInsert.error?.message || 'Insert failed'
          );
          return;
        }
        grnId = legacyInsert.data.id;
      }
      if (!grnId) {
        notify('error', 'GRN Create Failed', 'Missing GRN id after insert.');
        return;
      }
      const resolvedGrnId = grnId;
      const canonicalLines = receiveLines.map((l) => ({
        goods_receipt_id: resolvedGrnId,
        purchase_order_line_id: l.purchase_order_line_id,
        item_id: l.item_id,
        accepted_qty: l.accepted_qty,
        rejected_qty: 0,
        unit_cost: l.unit_cost,
      }));

      const { error: lineErr } = await supabase.from('goods_receipt_lines').insert(canonicalLines);
      if (lineErr) {
        const { error: legacyErr } = await supabase.from('goods_receipt_lines').insert(
          receiveLines.map((l) => {
            const meta = po.lines.find((pl) => pl.id === l.purchase_order_line_id);
            return {
              grn_id: resolvedGrnId,
              goods_receipt_id: resolvedGrnId,
              item_id: l.item_id,
              qty_received: l.accepted_qty,
              qty_accepted: l.accepted_qty,
              unit_cost: l.unit_cost,
              purchase_order_line_id: l.purchase_order_line_id,
              sku: meta?.sku,
            };
          })
        );
        if (legacyErr) {
          notify('error', 'GRN Lines Failed', legacyErr.message);
          return;
        }
      }

      try {
        const next = await BusinessEngine.rpcPostGoodsReceipt(db, user, resolvedGrnId, idempotencyKey);
        setDb(next);
        notify(
          'success',
          `${grnNo} Posted`,
          `Received against ${po.po_no}. Stock ledger and weighted-average cost updated.`
        );
      } catch (e) {
        notify(
          'info',
          `${grnNo} Created (Draft)`,
          `Lines saved; posting failed: ${(e as Error).message}. Use Post GRN on the list.`
        );
        await refreshData();
      }
      return;
    }

    const next = structuredClone(db);
    const localPo = next.purchase_orders.find((p) => p.id === poId);
    if (!localPo) return;

    const grnLines = receiveLines.map((l) => {
      const meta = localPo.lines.find((pl) => pl.id === l.purchase_order_line_id);
      return {
        id: generateId(),
        item_id: l.item_id,
        sku: meta?.sku ?? '',
        item_name: meta?.item_name ?? '',
        qty_received: l.accepted_qty,
        qty_accepted: l.accepted_qty,
        unit_cost: l.unit_cost,
      };
    });

    const grnId = generateId();
    next.goods_receipts.unshift({
      id: grnId,
      tenant_id: tenantId,
      grn_no: grnNo,
      po_id: poId,
      po_no: localPo.po_no,
      vendor_name: localPo.vendor_name,
      warehouse_id: warehouseId,
      receipt_date: receiptDate,
      status: 'DRAFT',
      lines: grnLines,
    });

    try {
      const posted = await BusinessEngine.rpcPostGoodsReceipt(next, user, grnId, idempotencyKey);
      setDb(posted);
      notify(
        'success',
        `${grnNo} Posted`,
        `Received against ${localPo.po_no}. Stock ledger and weighted-average cost updated.`
      );
    } catch (e) {
      saveLocalDb(next);
      setDb(next);
      notify('error', 'GRN Posting Failed', (e as Error).message);
    }
  };

  const transferStock = async (itemId: string, fromWh: string, toWh: string, qty: number) => {
    if (fromWh === toWh) {
      notify('error', 'Invalid Transfer', 'Source and destination warehouses must be different.');
      return;
    }
    if (isLiveBackendConfigured && supabase) {
      const tenantId = db.activeTenantId || DEMO_TENANT_ID;
      const { error } = await supabase.rpc('rpc_transfer_stock', {
        p_tenant_id: tenantId,
        p_item_id: itemId,
        p_from_warehouse_id: fromWh,
        p_to_warehouse_id: toWh,
        p_qty: qty,
        p_idempotency_key: crypto.randomUUID(),
      });
      if (error) {
        notify('error', 'Stock Transfer Failed', error.message);
        return;
      }
      await refreshData();
      notify('success', 'Transfer Completed', `Moved ${qty} units between warehouses.`);
      return;
    }

    const next = structuredClone(db);
    const srcBal = next.stock_balances.find((b) => b.item_id === itemId && b.warehouse_id === fromWh);
    const dstBal = next.stock_balances.find((b) => b.item_id === itemId && b.warehouse_id === toWh);
    const item = next.items.find((i) => i.id === itemId);
    if (!srcBal || !dstBal || !item) return;
    if (qty <= 0 || srcBal.available_qty < qty) {
      notify('error', 'Negative Stock Blocked', `Available in source warehouse: ${srcBal.available_qty} ${item.uom}.`);
      return;
    }
    srcBal.on_hand_qty -= qty;
    srcBal.available_qty = srcBal.on_hand_qty - srcBal.reserved_qty;
    dstBal.on_hand_qty += qty;
    dstBal.available_qty = dstBal.on_hand_qty - dstBal.reserved_qty;

    const trNo = `TRF-${String(next.stock_transfers.length + 1).padStart(5, '0')}`;
    next.stock_transfers.unshift({
      id: generateId(),
      tenant_id: next.activeTenantId || DEMO_TENANT_ID,
      transfer_no: trNo,
      item_id: itemId,
      from_warehouse_id: fromWh,
      to_warehouse_id: toWh,
      qty,
      status: 'COMPLETED',
      created_by: user.full_name,
      created_at: new Date().toISOString(),
    });
    next.stock_movements.unshift(
      {
        id: generateId(),
        tenant_id: next.activeTenantId || DEMO_TENANT_ID,
        item_id: itemId,
        warehouse_id: fromWh,
        movement_type: 'TRANSFER_OUT',
        qty_delta: -qty,
        unit_cost: srcBal.avg_unit_cost,
        reference_type: 'TRANSFER',
        reference_no: trNo,
        created_by: user.full_name,
        created_at: new Date().toISOString(),
      },
      {
        id: generateId(),
        tenant_id: next.activeTenantId || DEMO_TENANT_ID,
        item_id: itemId,
        warehouse_id: toWh,
        movement_type: 'TRANSFER_IN',
        qty_delta: qty,
        unit_cost: srcBal.avg_unit_cost,
        reference_type: 'TRANSFER',
        reference_no: trNo,
        created_by: user.full_name,
        created_at: new Date().toISOString(),
      }
    );
    saveLocalDb(next);
    setDb(next);
    notify('success', `Transfer ${trNo} Completed`, `Moved ${qty} ${item.uom} of ${item.sku}.`);
  };

  const createItem = async (input: {
    sku: string;
    name: string;
    category_id: string;
    uom_id: string;
    tax_code_id: string;
    standard_cost: number;
    selling_price: number;
    reorder_point: number;
    reorder_qty: number;
    preferred_vendor_id: string;
    warehouse_id: string;
    initial_qty: number;
  }) => {
    const sku = input.sku.trim().toUpperCase();
    if (!sku || !input.name.trim()) {
      notify('error', 'Item Create Failed', 'SKU and name are required.');
      return false;
    }
    if (db.items.some((i) => i.sku.toUpperCase() === sku)) {
      notify('error', 'Item Create Failed', `${sku} already exists.`);
      return false;
    }
    const tenantId = db.activeTenantId || DEMO_TENANT_ID;
    const categoryName = db.item_categories.find((c) => c.id === input.category_id)?.name || 'General';
    const uomCode = db.units_of_measure.find((u) => u.id === input.uom_id)?.code || 'PCS';
    const gstRate = db.tax_codes.find((t) => t.id === input.tax_code_id)?.rate ?? 18;

    if (isLiveBackendConfigured && supabase) {
      if (!input.category_id || !input.uom_id) {
        notify('error', 'Item Create Failed', 'Category and UOM are required.');
        return false;
      }
      const { data: itemRow, error: itemErr } = await supabase
        .from('items')
        .insert({
          tenant_id: tenantId,
          sku,
          name: input.name.trim(),
          category_id: input.category_id || null,
          uom_id: input.uom_id,
          tax_code_id: input.tax_code_id || null,
          standard_cost: input.standard_cost,
          selling_price: input.selling_price,
          reorder_point: input.reorder_point,
          reorder_qty: input.reorder_qty,
          preferred_vendor_id: input.preferred_vendor_id || null,
          is_active: true,
        })
        .select('id')
        .single();
      if (itemErr || !itemRow) {
        notify('error', 'Item Create Failed', itemErr?.message || 'Insert failed');
        return false;
      }
      if (input.warehouse_id) {
        const { error: balErr } = await supabase.from('stock_balances').insert({
          tenant_id: tenantId,
          item_id: itemRow.id,
          warehouse_id: input.warehouse_id,
          on_hand_qty: input.initial_qty,
          reserved_qty: 0,
          in_transit_qty: 0,
          avg_unit_cost: input.standard_cost,
        });
        if (balErr) {
          notify('error', 'Opening Balance Failed', balErr.message);
          return false;
        }
        if (input.initial_qty !== 0) {
          await ensurePublicUserRecord(user);
          const { error: mvErr } = await supabase.from('stock_movements').insert({
            tenant_id: tenantId,
            item_id: itemRow.id,
            warehouse_id: input.warehouse_id,
            movement_type: 'ADJUSTMENT',
            qty_delta: input.initial_qty,
            unit_cost: input.standard_cost,
            reference_type: 'OPENING_BALANCE',
            reference_id: itemRow.id,
            notes: `Opening balance for ${sku}`,
            created_by: user.id,
          });
          if (mvErr) console.warn('[createItem] stock_movements:', mvErr.message);
        }
      }
      await refreshData();
      notify('success', `${sku} Created`, `${input.name} added to Items & Stock.`);
      return true;
    }

    const next = structuredClone(db);
    const itemId = generateId();
    next.items.unshift({
      id: itemId,
      tenant_id: tenantId,
      sku,
      name: input.name.trim(),
      category: categoryName,
      category_id: input.category_id,
      uom: uomCode,
      uom_id: input.uom_id,
      hsn_code: '',
      gst_rate: gstRate,
      tax_code_id: input.tax_code_id,
      standard_cost: input.standard_cost,
      selling_price: input.selling_price,
      reorder_point: input.reorder_point,
      reorder_qty: input.reorder_qty,
      preferred_vendor_id: input.preferred_vendor_id,
      status: 'ACTIVE',
    });
    if (input.warehouse_id) {
      next.stock_balances.unshift({
        id: generateId(),
        tenant_id: tenantId,
        item_id: itemId,
        warehouse_id: input.warehouse_id,
        on_hand_qty: input.initial_qty,
        reserved_qty: 0,
        available_qty: input.initial_qty,
        avg_unit_cost: input.standard_cost,
      });
    }
    saveLocalDb(next);
    setDb(next);
    notify('success', `${sku} Created`, `${input.name} added to Items & Stock.`);
    return true;
  };

  const adjustStock = async (input: {
    item_id: string;
    warehouse_id: string;
    qty_delta: number;
    unit_cost: number;
    reason: string;
  }) => {
    if (!input.item_id || !input.warehouse_id || !input.qty_delta) {
      notify('error', 'Stock Adjustment Failed', 'Item, warehouse, and a non-zero qty delta are required.');
      return false;
    }
    const item = db.items.find((i) => i.id === input.item_id);
    const tenantId = db.activeTenantId || DEMO_TENANT_ID;
    const adjNo = nextDocumentNumber(
      'ADJ',
      db.stock_movements.map((m) => m.reference_no)
    );

    if (isLiveBackendConfigured && supabase) {
      await ensurePublicUserRecord(user);
      const existing = db.stock_balances.find(
        (b) => b.item_id === input.item_id && b.warehouse_id === input.warehouse_id
      );
      const nextOnHand = (existing?.on_hand_qty ?? 0) + input.qty_delta;
      if (nextOnHand < 0) {
        notify('error', 'Negative Stock Blocked', 'Adjustment would take on-hand below zero.');
        return false;
      }
      if (existing) {
        const { error: updErr } = await supabase
          .from('stock_balances')
          .update({
            on_hand_qty: nextOnHand,
            available_qty: nextOnHand - (existing.reserved_qty || 0),
            avg_unit_cost: input.unit_cost || existing.avg_unit_cost,
            updated_at: new Date().toISOString(),
          })
          .eq('id', existing.id);
        if (updErr) {
          notify('error', 'Stock Adjustment Failed', updErr.message);
          return false;
        }
      } else {
        const { error: insErr } = await supabase.from('stock_balances').insert({
          tenant_id: tenantId,
          item_id: input.item_id,
          warehouse_id: input.warehouse_id,
          on_hand_qty: nextOnHand,
          reserved_qty: 0,
          in_transit_qty: 0,
          avg_unit_cost: input.unit_cost,
        });
        if (insErr) {
          notify('error', 'Stock Adjustment Failed', insErr.message);
          return false;
        }
      }
      // Live enum stock_movement_type has no ADJUSTMENT; fall back to TRANSFER_IN/OUT with audit notes.
      const preferredType = 'ADJUSTMENT';
      const fallbackType = input.qty_delta >= 0 ? 'TRANSFER_IN' : 'TRANSFER_OUT';
      const movementPayload = {
        tenant_id: tenantId,
        item_id: input.item_id,
        warehouse_id: input.warehouse_id,
        movement_type: preferredType as string,
        qty_delta: input.qty_delta,
        unit_cost: input.unit_cost,
        reference_type: 'ADJUSTMENT',
        reference_id: existing?.id || input.item_id,
        notes: `ADJUSTMENT ${adjNo}: ${input.reason || 'Stock adjustment'}`,
        created_by: user.id,
      };
      let mvErr = (await supabase.from('stock_movements').insert(movementPayload)).error;
      if (mvErr && /invalid input value for enum|ADJUSTMENT/i.test(mvErr.message)) {
        mvErr = (
          await supabase.from('stock_movements').insert({
            ...movementPayload,
            movement_type: fallbackType,
          })
        ).error;
      }
      if (mvErr) {
        notify('error', 'Movement Log Failed', mvErr.message);
        return false;
      }
      await refreshData();
      notify('success', `${adjNo} Posted`, `${input.qty_delta > 0 ? '+' : ''}${input.qty_delta} ${item?.uom || 'units'} of ${item?.sku || 'SKU'}.`);
      return true;
    }

    const next = structuredClone(db);
    const localItem = next.items.find((i) => i.id === input.item_id);
    let bal = next.stock_balances.find((b) => b.item_id === input.item_id && b.warehouse_id === input.warehouse_id);
    if (!bal) {
      bal = {
        id: generateId(),
        tenant_id: tenantId,
        item_id: input.item_id,
        warehouse_id: input.warehouse_id,
        on_hand_qty: 0,
        reserved_qty: 0,
        available_qty: 0,
        avg_unit_cost: input.unit_cost,
      };
      next.stock_balances.unshift(bal);
    }
    if (bal.on_hand_qty + input.qty_delta < 0) {
      notify('error', 'Negative Stock Blocked', 'Adjustment would take on-hand below zero.');
      return false;
    }
    bal.on_hand_qty += input.qty_delta;
    bal.available_qty = bal.on_hand_qty - bal.reserved_qty;
    if (input.unit_cost > 0) bal.avg_unit_cost = input.unit_cost;
    next.stock_movements.unshift({
      id: generateId(),
      tenant_id: tenantId,
      item_id: input.item_id,
      warehouse_id: input.warehouse_id,
      movement_type: 'ADJUSTMENT',
      qty_delta: input.qty_delta,
      unit_cost: input.unit_cost || bal.avg_unit_cost,
      reference_type: 'ADJUSTMENT',
      reference_no: adjNo,
      created_by: user.full_name,
      created_at: new Date().toISOString(),
    });
    saveLocalDb(next);
    setDb(next);
    notify('success', `${adjNo} Posted`, `${input.qty_delta > 0 ? '+' : ''}${input.qty_delta} ${localItem?.uom || 'units'}.`);
    return true;
  };

  const postManualJournal = async (entryDate: string, description: string, lines: JournalLine[]) => {
    const totalDebit = lines.reduce((s, l) => s + Number(l.debit || 0), 0);
    const totalCredit = lines.reduce((s, l) => s + Number(l.credit || 0), 0);
    if (totalDebit <= 0 || Math.abs(totalDebit - totalCredit) > 0.01) {
      notify('error', 'Unbalanced Journal Blocked', `SUM(Debit) = ₹${totalDebit} must equal SUM(Credit) = ₹${totalCredit} and be > 0.`);
      return;
    }
    const period = db.fiscal_periods.find((p) => entryDate >= p.start_date && entryDate <= p.end_date);
    if (!period || period.status === 'CLOSED') {
      notify('error', 'Closed Fiscal Period Blocked', `Cannot post into ${period ? period.name : 'unknown period'} (status: CLOSED).`);
      return;
    }

    if (isLiveBackendConfigured && supabase) {
      const tenantId = db.activeTenantId || DEMO_TENANT_ID;
      const { error } = await supabase.rpc('rpc_post_manual_journal', {
        p_tenant_id: tenantId,
        p_entry_date: entryDate,
        p_description: description,
        p_lines: lines,
        p_idempotency_key: crypto.randomUUID(),
      });
      if (error) {
        notify('error', 'Journal Post Failed', error.message);
        return;
      }
      await refreshData();
      notify('success', 'Journal Posted', 'Double-entry validation passed in PostgreSQL.');
      return;
    }

    const next = structuredClone(db);
    const jeNo = `JE-${String(next.journal_entries.length + 1).padStart(5, '0')}`;
    next.journal_entries.unshift({
      id: generateId(),
      tenant_id: next.activeTenantId || DEMO_TENANT_ID,
      journal_no: jeNo,
      entry_date: entryDate,
      period_id: period.id,
      reference_type: 'MANUAL',
      reference_no: jeNo,
      description,
      status: 'POSTED',
      total_debit: totalDebit,
      total_credit: totalCredit,
      lines,
      posted_by: user.full_name,
      created_at: new Date().toISOString(),
    });
    saveLocalDb(next);
    setDb(next);
    notify('success', `Posted ${jeNo}`, 'Double-entry validation passed.');
  };

  const submitApprovalDecision = async (taskId: string, decision: 'APPROVED' | 'REJECTED', comments: string) => {
    await withBusy(decision === 'APPROVED' ? 'Approving…' : 'Rejecting…', async () => {
      try {
        const next = await BusinessEngine.rpcSubmitApprovalDecision(db, user, taskId, decision, comments);
        setDb(next);
        notify('success', `Approval ${decision}`, 'Workflow decision recorded and audit logged.');
      } catch (e) {
        notify('error', 'Approval Blocked', (e as Error).message);
      }
    });
  };

  const uploadAndExtractDocument = async (params: {
    file?: File | null;
    fileName: string;
    docType: DocumentRecord['doc_type'];
    fileSizeBytes: number;
  }) => {
    await withBusy('Extracting document (WF03)…', async () => {
      try {
        const next = await BusinessEngine.uploadAndExtractDocument(db, user, {
          file: params.file,
          fileName: params.fileName,
          docCategory: params.docType,
          fileSizeBytes: params.fileSizeBytes,
        });
        setDb(next);
        notify('success', 'Document Uploaded & Queued for WF03', `${params.fileName} processed by Document AI.`);
      } catch (e) {
        notify('error', 'Document Extraction Failed', (e as Error).message);
      }
    });
  };

  const approveExtractionToBill = async (jobId: string) => {
    const job = db.extraction_jobs.find((j) => j.id === jobId);
    if (!job) return;
    if (isLiveBackendConfigured && supabase) {
      const tenantId = db.activeTenantId || DEMO_TENANT_ID;
      const { error } = await supabase
        .from('extraction_jobs')
        .update({ status: 'APPROVED' })
        .eq('id', jobId)
        .eq('tenant_id', tenantId);
      if (error) {
        notify('error', 'Approval Failed', error.message);
        return;
      }
      if (job.linked_bill_id) {
        await supabase
          .from('supplier_invoices')
          .update({ status: 'APPROVED' })
          .eq('id', job.linked_bill_id)
          .eq('tenant_id', tenantId);
      }
      await refreshData();
      notify('success', 'Extraction Approved', 'Supplier bill verified in Procurement.');
      return;
    }

    const next = structuredClone(db);
    const localJob = next.extraction_jobs.find((j) => j.id === jobId);
    if (!localJob) return;
    localJob.status = 'APPROVED';
    const doc = next.documents.find((d) => d.id === localJob.document_id);
    if (doc) doc.extraction_status = 'VERIFIED';

    if (localJob.linked_bill_id) {
      const bill = next.supplier_invoices.find((b) => b.id === localJob.linked_bill_id);
      if (bill) bill.status = 'APPROVED';
    } else {
      const billNo = `BILL-${String(next.supplier_invoices.length + 1).padStart(5, '0')}`;
      next.supplier_invoices.unshift({
        id: generateId(),
        tenant_id: localJob.tenant_id,
        bill_no: billNo,
        vendor_id: next.vendors[0].id,
        vendor_name: localJob.extracted_fields.vendor_name,
        po_no: localJob.extracted_fields.po_no,
        grn_no: localJob.extracted_fields.grn_no,
        bill_date: localJob.extracted_fields.invoice_date,
        due_date: new Date(Date.now() + 30 * 86400000).toISOString().slice(0, 10),
        po_amount: localJob.extracted_fields.grand_total,
        grn_amount: localJob.extracted_fields.grand_total,
        billed_amount: localJob.extracted_fields.grand_total,
        variance_amount: 0,
        match_status: localJob.validation_flags.length > 0 ? 'THREE_WAY_TOTAL_VARIANCE' : 'MATCHED',
        status: 'DRAFT',
        extraction_job_id: localJob.id,
      });
    }
    saveLocalDb(next);
    setDb(next);
    notify('success', 'Extraction Approved', 'Supplier bill verified in Procurement.');
  };

  const askAgent = async (agentCode: AgentCode, prompt: string) => {
    await withBusy('Asking Business OS…', async () => {
      try {
        const res = await BusinessEngine.askBusinessAgent(db, user, agentCode, prompt);
        setDb(res.db);
        notify('success', `${agentCode} Responded`, 'Structured analysis ready.');
      } catch (e) {
        notify('error', 'Agent Query Failed', (e as Error).message);
      }
    });
  };

  const reviewAgentApproval = async (approvalId: string, decision: 'APPROVED' | 'REJECTED', notes: string) => {
    await withBusy('Updating AI proposal…', async () => {
      try {
        const res = await BusinessEngine.rpcReviewAgentApproval(db, user, approvalId, decision, notes);
        setDb(res.db);
        notify(
          'success',
          `AI Proposal ${decision}`,
          res.wf05Triggered
            ? 'WF05 executed collection reminder & logged to audit trail.'
            : decision === 'APPROVED'
            ? 'Executed & logged to audit trail.'
            : 'Proposal declined.'
        );
      } catch (e) {
        notify('error', 'Review Failed', (e as Error).message);
      }
    });
  };

  const updateAgentPolicy = async (agentCode: AgentCode, patch: Partial<AgentPolicy>) => {
    if (isLiveBackendConfigured && supabase) {
      const tenantId = db.activeTenantId || DEMO_TENANT_ID;
      const { error } = await supabase
        .from('agent_policies')
        .update(patch)
        .eq('tenant_id', tenantId)
        .eq('agent_code', agentCode);
      if (error) {
        notify('error', 'Policy Update Failed', error.message);
        return;
      }
      await refreshData();
      notify('success', `Policy Updated: ${agentCode}`, 'Saved to Supabase agent_policies.');
      return;
    }

    const next = structuredClone(db);
    const pol = next.agent_policies.find((p) => p.agent_code === agentCode);
    if (!pol) return;
    Object.assign(pol, patch);
    saveLocalDb(next);
    setDb(next);
    notify('success', `Policy Updated: ${pol.display_name}`, `Autonomy: ${pol.max_autonomy}, Enabled: ${pol.is_enabled}`);
  };

  const approveLeave = async (leaveId: string, decision: 'APPROVED' | 'REJECTED') => {
    if (isLiveBackendConfigured && supabase) {
      const tenantId = db.activeTenantId || DEMO_TENANT_ID;
      const { error } = await supabase
        .from('leave_requests')
        .update({ status: decision })
        .eq('id', leaveId)
        .eq('tenant_id', tenantId);
      if (error) {
        notify('error', 'Leave Update Failed', error.message);
        return;
      }
      await refreshData();
      notify('success', `Leave ${decision}`, 'Updated in Supabase.');
      return;
    }

    const next = structuredClone(db);
    const lv = next.leave_requests.find((l) => l.id === leaveId);
    if (!lv) return;
    lv.status = decision;
    saveLocalDb(next);
    setDb(next);
    notify('success', `Leave ${decision}`, `${lv.employee_name} (${lv.days} days)`);
  };

  return (
    <AppContext.Provider
      value={{
        db,
        user,
        isAuthenticated,
        isAuthLoading,
        isSyncing,
        busyLabel,
        isLiveMode: BusinessEngine.isLiveMode,
        toasts,
        dismissToast,
        notify,
        loginWithEmail,
        loginDemo,
        logout,
        refreshData,
        switchDemoRole,
        resetDemoData,
        can,
        createTenantWorkspace,
        joinDemoTenant,
        submitDemoLead,
        convertLeadToCustomer,
        createQuotation,
        submitQuotation,
        convertQuoteToOrder,
        dispatchAndInvoiceOrder,
        markPickListReady,
        recordCustomerReceipt,
        createPurchaseRequisition,
        submitPurchaseRequisition,
        convertPrToPo,
        postGoodsReceipt,
        createAndPostGoodsReceipt,
        transferStock,
        createItem,
        adjustStock,
        postManualJournal,
        submitApprovalDecision,
        uploadAndExtractDocument,
        approveExtractionToBill,
        askAgent,
        reviewAgentApproval,
        updateAgentPolicy,
        approveLeave,
      }}
    >
      {children}
    </AppContext.Provider>
  );
};

export function useApp(): AppContextValue {
  const ctx = useContext(AppContext);
  if (!ctx) throw new Error('useApp must be used within AppProvider');
  return ctx;
}
