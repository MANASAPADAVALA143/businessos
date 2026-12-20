import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Plus, TrendingUp } from 'lucide-react';
import { useAuth } from '@/hooks/useAuth';
import { useWorkspace } from '@/hooks/useWorkspace';
import { apiRequest } from '@/lib/apiClient';
import { formatINR } from '@/lib/utils';
import { KpiCard, LoadingSkeleton, PageHeader, QueryError } from '@/components/shared/Common';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Dialog } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { StatusBadge } from '@/components/ui/status-badge';
import { Table, TableBody, TableCell, TableContainer, TableHead, TableHeader, TableRow } from '@/components/ui/table';

interface CustomerIntel {
  customer_id: string;
  customer_code: string;
  name: string;
  total_revenue: string;
  order_count: number;
  invoice_count: number;
  outstanding_balance: string;
  overdue_balance: string;
  last_purchase_date: string | null;
  inactive_90d: boolean;
}

interface CampaignRow {
  source_id: string;
  code: string;
  name: string;
  channel: string;
  campaign_spend: string | null;
  lead_count: number;
  qualified_count: number;
  won_count: number;
  attributed_value: string;
  roi_pct: string | null;
  roi_note: string;
}

export function SalesIntelligencePage() {
  const { activeTenantId } = useAuth();
  const { pushToast } = useWorkspace();
  const qc = useQueryClient();
  const [open, setOpen] = useState(false);
  const [code, setCode] = useState('');
  const [name, setName] = useState('');
  const [channel, setChannel] = useState('Digital');
  const [spend, setSpend] = useState('');

  const custQ = useQuery({
    queryKey: ['sales-intel-customers', activeTenantId],
    enabled: Boolean(activeTenantId),
    queryFn: () =>
      apiRequest<{ top_customers: CustomerIntel[]; overdue_customers: CustomerIntel[]; inactive_90d_customers: CustomerIntel[]; total_customers: number }>(
        '/api/v1/sales/intelligence/customers',
        { tenantId: activeTenantId ?? undefined },
      ),
  });

  const campQ = useQuery({
    queryKey: ['sales-intel-campaigns', activeTenantId],
    enabled: Boolean(activeTenantId),
    queryFn: () => apiRequest<{ items: CampaignRow[] }>('/api/v1/sales/intelligence/campaigns', { tenantId: activeTenantId ?? undefined }),
  });

  const addSourceMut = useMutation({
    mutationFn: () =>
      apiRequest('/api/v1/sales/lead-sources', {
        method: 'POST',
        tenantId: activeTenantId ?? undefined,
        body: JSON.stringify({
          code: code.trim(),
          name: name.trim(),
          channel: channel.trim() || null,
          campaign_spend: spend ? Number(spend) : null,
        }),
      }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['sales-intel-campaigns', activeTenantId] });
      pushToast('Campaign added', 'Lead source registered for attribution.', 'success');
      setOpen(false);
      setCode('');
      setName('');
      setSpend('');
    },
    onError: (err: Error) => pushToast('Add campaign failed', err.message, 'error'),
  });

  if (custQ.isLoading || campQ.isLoading) return <LoadingSkeleton />;
  if (custQ.isError || campQ.isError) return <QueryError message="Unable to load sales intelligence." onRetry={() => { void custQ.refetch(); void campQ.refetch(); }} />;
  const top = custQ.data?.top_customers ?? [];
  const overdue = custQ.data?.overdue_customers ?? [];
  const inactive = custQ.data?.inactive_90d_customers ?? [];
  const campaigns = campQ.data?.items ?? [];

  return (
    <div className="space-y-6">
      <PageHeader
        title="Customer & Campaign Intelligence"
        description="Live revenue rankings, overdue AR visibility, 90-day inactivity flags, and marketing attribution (ROI shown only when spend is recorded)."
        actions={
          <Button onClick={() => setOpen(true)}>
            <Plus className="h-3.5 w-3.5" /> Add Campaign Source
          </Button>
        }
      />

      <div className="grid grid-cols-1 gap-3 md:grid-cols-3">
        <KpiCard label="Total Customers" value={String(custQ.data?.total_customers ?? 0)} sublabel="Ranked by invoiced revenue" to="/sales/customers" />
        <KpiCard label="Overdue AR Customers" value={String(overdue.length)} sublabel="Open past due date" trend={overdue.length > 0 ? 'Follow up' : 'Clear'} trendPositive={overdue.length === 0} to="/sales/invoices" />
        <KpiCard label="Inactive > 90 Days" value={String(inactive.length)} sublabel="Previous buyers with no recent order" to="/sales/customers" />
      </div>

      <div>
        <h3 className="mb-2 flex items-center gap-2 text-[13.5px] font-semibold">
          <TrendingUp className="h-4 w-4 text-brand-accent" /> Top Customers by Revenue
        </h3>
        <TableContainer>
          <Table>
            <TableHeader>
              <tr>
                <TableHead>Code</TableHead>
                <TableHead>Customer</TableHead>
                <TableHead className="text-right">Orders</TableHead>
                <TableHead className="text-right">Revenue</TableHead>
                <TableHead className="text-right">Outstanding</TableHead>
                <TableHead className="text-right">Overdue</TableHead>
                <TableHead>Last Purchase</TableHead>
                <TableHead>Flag</TableHead>
              </tr>
            </TableHeader>
            <TableBody>
              {top.map((c) => (
                <TableRow key={c.customer_id}>
                  <TableCell className="font-mono-num text-ink-muted">{c.customer_code}</TableCell>
                  <TableCell className="font-medium">{c.name}</TableCell>
                  <TableCell className="text-right font-mono-num">{c.order_count}</TableCell>
                  <TableCell className="text-right font-mono-num font-semibold">{formatINR(Number(c.total_revenue))}</TableCell>
                  <TableCell className="text-right font-mono-num">{formatINR(Number(c.outstanding_balance))}</TableCell>
                  <TableCell className={`text-right font-mono-num ${Number(c.overdue_balance) > 0 ? 'font-semibold text-red-600' : 'text-ink-muted'}`}>
                    {formatINR(Number(c.overdue_balance))}
                  </TableCell>
                  <TableCell className="font-mono-num text-ink-muted">{c.last_purchase_date ?? '—'}</TableCell>
                  <TableCell>
                    <StatusBadge status={Number(c.overdue_balance) > 0 ? 'OVERDUE' : c.inactive_90d && c.invoice_count > 0 ? 'WARNING' : 'HEALTHY'} />
                  </TableCell>
                </TableRow>
              ))}
              {top.length === 0 && <TableRow><TableCell colSpan={8} className="py-8 text-center text-ink-muted">No customer transactions recorded yet.</TableCell></TableRow>}
            </TableBody>
          </Table>
        </TableContainer>
      </div>

      <div>
        <h3 className="mb-2 text-[13.5px] font-semibold">Marketing Campaign Attribution</h3>
        <TableContainer>
          <Table>
            <TableHeader>
              <tr>
                <TableHead>Source</TableHead>
                <TableHead>Channel</TableHead>
                <TableHead className="text-right">Leads</TableHead>
                <TableHead className="text-right">Qualified</TableHead>
                <TableHead className="text-right">Won</TableHead>
                <TableHead className="text-right">Spend</TableHead>
                <TableHead className="text-right">Attributed Value</TableHead>
                <TableHead className="text-right">ROI</TableHead>
              </tr>
            </TableHeader>
            <TableBody>
              {campaigns.map((cp) => (
                <TableRow key={cp.source_id}>
                  <TableCell className="font-medium">{cp.name}</TableCell>
                  <TableCell>{cp.channel}</TableCell>
                  <TableCell className="text-right font-mono-num">{cp.lead_count}</TableCell>
                  <TableCell className="text-right font-mono-num">{cp.qualified_count}</TableCell>
                  <TableCell className="text-right font-mono-num">{cp.won_count}</TableCell>
                  <TableCell className="text-right font-mono-num">{cp.campaign_spend ? formatINR(Number(cp.campaign_spend)) : '—'}</TableCell>
                  <TableCell className="text-right font-mono-num font-semibold">{formatINR(Number(cp.attributed_value))}</TableCell>
                  <TableCell className="text-right font-mono-num">
                    {cp.roi_pct !== null ? `${cp.roi_pct}%` : <span className="text-[11px] text-ink-muted">No spend</span>}
                  </TableCell>
                </TableRow>
              ))}
              {campaigns.length === 0 && (
                <TableRow><TableCell colSpan={8} className="py-8 text-center text-ink-muted">No lead sources or campaigns registered yet.</TableCell></TableRow>
              )}
            </TableBody>
          </Table>
        </TableContainer>
        <Card className="mt-3 p-3 text-[11.5px] text-ink-muted">
          ROI is computed strictly from recorded campaign spend and converted lead value. When spend is missing, ROI is omitted rather than estimated.
        </Card>
      </div>

      <Dialog open={open} onClose={() => setOpen(false)} title="Add Campaign / Lead Source">
        <form onSubmit={(e) => { e.preventDefault(); addSourceMut.mutate(); }} className="space-y-3 text-[12.5px]">
          <div className="grid grid-cols-2 gap-3">
            <div><label className="mb-1 block font-medium text-ink-secondary">Code</label><Input required value={code} onChange={(e) => setCode(e.target.value)} placeholder="EXPO-2026" /></div>
            <div><label className="mb-1 block font-medium text-ink-secondary">Channel</label><Input value={channel} onChange={(e) => setChannel(e.target.value)} placeholder="Events / Ads" /></div>
          </div>
          <div><label className="mb-1 block font-medium text-ink-secondary">Campaign Name</label><Input required value={name} onChange={(e) => setName(e.target.value)} placeholder="India Trade Expo 2026" /></div>
          <div><label className="mb-1 block font-medium text-ink-secondary">Campaign Spend (INR, Optional)</label><Input type="number" min="0" step="0.01" value={spend} onChange={(e) => setSpend(e.target.value)} placeholder="Leave blank if unknown" /></div>
          <div className="flex justify-end gap-2 pt-2">
            <Button type="button" variant="secondary" onClick={() => setOpen(false)}>Cancel</Button>
            <Button type="submit" disabled={addSourceMut.isPending}>Save Source</Button>
          </div>
        </form>
      </Dialog>
    </div>
  );
}
