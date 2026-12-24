import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { businessOsApi } from '@/services/domainServices';
import { useAuth } from './useAuth';
import { useWorkspace } from './useWorkspace';
import type { LeadStage } from '@/types';
import type { CreateLeadInput, CreatePurchaseRequestInput, StockAdjustmentInput } from '@/schemas';

export const DB_QUERY_KEY = 'business-os-live-db' as const;

export function useBusinessData() {
  const { activeTenantId, user } = useAuth();
  return useQuery({
    queryKey: [DB_QUERY_KEY, activeTenantId, user?.id],
    enabled: Boolean(user && activeTenantId),
    queryFn: async () => {
      const res = await businessOsApi.getSnapshot(activeTenantId ?? undefined);
      const key = `gnanova-read-notifications:${activeTenantId ?? 'none'}`;
      let readIds = new Set<string>();
      try {
        readIds = new Set(JSON.parse(window.localStorage.getItem(key) || '[]') as string[]);
      } catch {
        readIds = new Set();
      }
      return {
        ...res.data,
        notifications: (res.data.notifications ?? []).map((n) => ({ ...n, read: readIds.has(n.id) })),
      };
    },
  });
}

export function useWorkspaceMeta() {
  const { activeTenantId, user } = useAuth();
  return useQuery({
    queryKey: ['business-os-meta', activeTenantId, user?.id],
    enabled: Boolean(user && activeTenantId),
    queryFn: async () => {
      const res = await businessOsApi.getSnapshotWithMeta(activeTenantId ?? undefined);
      return res.meta;
    },
  });
}

export function useBusinessMutations() {
  const qc = useQueryClient();
  const { activeTenantId } = useAuth();
  const { pushToast } = useWorkspace();

  const invalidate = () => qc.invalidateQueries({ queryKey: [DB_QUERY_KEY, activeTenantId] });

  const createLead = useMutation({
    mutationFn: (input: CreateLeadInput) => businessOsApi.createLead(input, activeTenantId ?? undefined),
    onSuccess: (res) => {
      invalidate();
      pushToast('Lead saved', `${res.data.company}`, 'success');
    },
    onError: (err: Error) => pushToast('Error', err.message, 'error'),
  });

  const updateLeadStage = useMutation({
    mutationFn: ({ id, stage }: { id: string; stage: LeadStage }) =>
      businessOsApi.updateLeadStage(id, stage, activeTenantId ?? undefined),
    onSuccess: (res) => {
      invalidate();
      pushToast('Stage updated', `Moved to ${res.data.status}`, 'success');
    },
    onError: (err: Error) => pushToast('Error', err.message, 'error'),
  });

  const convertQuote = useMutation({
    mutationFn: (quoteId: string) => businessOsApi.convertQuoteToOrder(quoteId, activeTenantId ?? undefined),
    onSuccess: () => {
      invalidate();
      pushToast('Sales order created', 'Quotation converted to a sales order.', 'success');
    },
    onError: (err: Error) => pushToast('Conversion blocked', err.message, 'error'),
  });

  const recordReceipt = useMutation({
    mutationFn: ({ invoiceId, amount }: { invoiceId: string; amount: number }) =>
      businessOsApi.recordReceipt(invoiceId, amount, activeTenantId ?? undefined),
    onSuccess: () => {
      invalidate();
      pushToast('Receipt recorded', 'Invoice balance updated.', 'success');
    },
    onError: (err: Error) => pushToast('Action blocked', err.message, 'error'),
  });

  const createPR = useMutation({
    mutationFn: (input: CreatePurchaseRequestInput) => businessOsApi.createPurchaseRequest(input, activeTenantId ?? undefined),
    onSuccess: (res) => {
      invalidate();
      pushToast('PR submitted', `${res.data} saved.`, 'success');
    },
    onError: (err: Error) => pushToast('Action blocked', err.message, 'error'),
  });

  const adjustStock = useMutation({
    mutationFn: (input: StockAdjustmentInput) => businessOsApi.adjustStock(input, activeTenantId ?? undefined),
    onSuccess: () => {
      invalidate();
      pushToast('Ledger updated', 'Stock movement recorded.', 'success');
    },
    onError: (err: Error) => pushToast('Adjustment blocked', err.message, 'error'),
  });

  const decideApproval = useMutation({
    mutationFn: ({ id, decision, comment }: { id: string; decision: 'APPROVED' | 'REJECTED'; comment: string }) =>
      businessOsApi.decideApproval(id, decision, comment, activeTenantId ?? undefined),
    onSuccess: () => {
      invalidate();
      pushToast('Decision saved', 'Approval updated.', 'success');
    },
    onError: (err: Error) => pushToast('Maker-Checker / Role Block', err.message, 'error'),
  });

  const decideLeave = useMutation({
    mutationFn: ({ id, decision, rejectionReason }: { id: string; decision: 'APPROVED' | 'REJECTED'; rejectionReason?: string }) =>
      businessOsApi.decideLeave(id, decision, activeTenantId ?? undefined, rejectionReason),
    onSuccess: () => {
      invalidate();
      qc.invalidateQueries({ queryKey: ['business-os-meta', activeTenantId] });
      pushToast('Leave updated', 'Leave decision saved and balance updated.', 'success');
    },
    onError: (err: Error) => pushToast('Action blocked', err.message, 'error'),
  });

  const resetDemo = useMutation({
    mutationFn: async () => {
      await invalidate();
      return { data: true, isMock: false, timestamp: new Date().toISOString() };
    },
    onSuccess: () => pushToast('Data refreshed', 'Reloaded live company records.', 'info'),
  });

  const uploadDoc = useMutation({
    mutationFn: (fileName: string) => businessOsApi.uploadDemoDocument(fileName),
    onSuccess: () => pushToast('Upload info', 'Use Upload Private File on Documents to store a company file.', 'info'),
  });

  const markAllRead = useMutation({
    mutationFn: async () => {
      const key = `gnanova-read-notifications:${activeTenantId ?? 'none'}`;
      const current = qc.getQueryData<{ notifications?: { id: string }[] }>([DB_QUERY_KEY, activeTenantId]);
      const ids = (current?.notifications ?? []).map((n) => n.id);
      try {
        window.localStorage.setItem(key, JSON.stringify(ids));
      } catch {
        // ignore storage errors
      }
      return { data: true, isMock: false, timestamp: new Date().toISOString() };
    },
    onSuccess: () => {
      invalidate();
      pushToast('Notifications updated', 'Live alerts were refreshed.', 'info');
    },
  });

  return {
    createLead,
    updateLeadStage,
    convertQuote,
    recordReceipt,
    createPR,
    adjustStock,
    decideApproval,
    decideLeave,
    resetDemo,
    uploadDoc,
    markAllRead,
  };
}
