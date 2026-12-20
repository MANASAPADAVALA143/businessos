import { DEMO_TENANT_ID } from '@/data/seedData';
import { supabase } from '@/lib/supabase';
import { generateId } from '@/lib/utils';
import { Lead } from '@/types/domain';

const STORAGE_KEY = 'gnanova_pending_demo_leads';

export type DemoLeadInput = {
  company_name: string;
  contact_name: string;
  email: string;
  phone: string;
  industry?: string;
  notes?: string;
};

export function buildDemoLead(input: DemoLeadInput, tenantId: string): Lead {
  return {
    id: generateId(),
    tenant_id: tenantId || DEMO_TENANT_ID,
    company_name: input.company_name,
    contact_name: input.contact_name,
    email: input.email,
    phone: input.phone,
    source: 'WEBSITE_DEMO',
    stage: 'NEW',
    estimated_value: 250000,
    owner_id: '',
    owner_name: 'Sales Team',
    next_action: input.notes ? `Follow up: ${input.notes.slice(0, 80)}` : 'Schedule product walkthrough',
    created_at: new Date().toISOString(),
  };
}

export function readPendingDemoLeads(): Lead[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as Lead[]) : [];
  } catch {
    return [];
  }
}

export function rememberDemoLead(lead: Lead): void {
  if (typeof window === 'undefined') return;
  const existing = readPendingDemoLeads().filter(
    (row) => row.email.toLowerCase() !== lead.email.toLowerCase() || row.company_name !== lead.company_name
  );
  window.localStorage.setItem(STORAGE_KEY, JSON.stringify([lead, ...existing].slice(0, 40)));
}

export function mergeDemoLeads(fromDb: Lead[]): Lead[] {
  const pending = readPendingDemoLeads();
  const keys = new Set(
    fromDb.map((l) => `${l.email.toLowerCase()}|${l.company_name.toLowerCase()}`)
  );
  const extras = pending.filter((l) => !keys.has(`${l.email.toLowerCase()}|${l.company_name.toLowerCase()}`));
  return [...extras, ...fromDb];
}

export async function persistDemoLeadToSupabase(lead: Lead): Promise<void> {
  if (!supabase) return;
  const payloads: Record<string, unknown>[] = [
    {
      tenant_id: lead.tenant_id,
      company_name: lead.company_name,
      contact_name: lead.contact_name,
      email: lead.email,
      phone: lead.phone,
      source: lead.source,
      stage: lead.stage,
      estimated_value: lead.estimated_value,
      next_action: lead.next_action,
    },
    {
      tenant_id: lead.tenant_id,
      company: lead.company_name,
      contact: lead.contact_name,
      work_email: lead.email,
      phone: lead.phone,
      source: lead.source,
      status: lead.stage,
      notes: lead.next_action,
    },
  ];
  for (const row of payloads) {
    const { error } = await supabase.from('leads').insert(row);
    if (!error) return;
  }
}
