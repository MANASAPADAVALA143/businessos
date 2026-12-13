import { supabase } from '@/lib/supabase';

const ENUM_FALLBACKS = [
  'APPROVED',
  'OPEN',
  'CONFIRMED',
  'SENT',
  'DRAFT',
  'POSTED',
  'ACTIVE',
  'NEW',
  'PENDING',
  'SUBMITTED',
];

function unknownColumn(message: string): string | null {
  const a = message.match(/Could not find the '([^']+)' column/i);
  if (a) return a[1];
  const b = message.match(/column "([^"]+)" of relation/i);
  return b ? b[1] : null;
}

function invalidEnumValue(message: string): string | null {
  const m = message.match(/Invalid input value for enum \w+: "([^"]+)"/i);
  return m ? m[1] : null;
}

export async function insertStrippingUnknownColumns<T extends Record<string, unknown>>(
  table: string,
  row: T
): Promise<{ data: { id?: string } | null; error: string | null }> {
  if (!supabase) return { data: null, error: 'Supabase is not configured.' };
  const payload: Record<string, unknown> = { ...row };
  const triedEnum = new Set<string>();
  for (let i = 0; i < 20; i += 1) {
    const { data, error } = await supabase.from(table).insert(payload).select('id').maybeSingle();
    if (!error) return { data: data as { id?: string } | null, error: null };

    const col = unknownColumn(error.message);
    if (col && col in payload) {
      delete payload[col];
      continue;
    }

    const bad = invalidEnumValue(error.message);
    if (bad) {
      const keys = Object.keys(payload).filter((k) => String(payload[k]) === bad);
      const next = ENUM_FALLBACKS.find((v) => !triedEnum.has(v) && v !== bad);
      if (keys.length && next) {
        triedEnum.add(bad);
        triedEnum.add(next);
        for (const k of keys) payload[k] = next;
        continue;
      }
    }

    return { data: null, error: error.message };
  }
  return { data: null, error: 'Insert failed after adapting to live schema.' };
}
