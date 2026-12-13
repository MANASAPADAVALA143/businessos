import { readFileSync } from 'fs';
import { createClient } from '@supabase/supabase-js';

const envText = readFileSync('.env', 'utf8');
const env = Object.fromEntries(
  envText
    .split('\n')
    .map((l) => l.trim())
    .filter((l) => l && !l.startsWith('#'))
    .map((l) => {
      const i = l.indexOf('=');
      return [l.slice(0, i), l.slice(i + 1)];
    })
);

const url = env.VITE_SUPABASE_URL;
const key = env.VITE_SUPABASE_ANON_KEY;
if (!url || !key) {
  console.error('Missing Supabase env');
  process.exit(1);
}

const sb = createClient(url, key);

const { data: rows, error } = await sb.from('purchase_requisitions').select('*').limit(1);
if (error) {
  console.error('select error:', error.message);
  process.exit(1);
}

const row = rows?.[0];
if (!row) {
  console.log('No PR rows returned (RLS or empty table)');
  process.exit(0);
}

console.log('columns:', Object.keys(row).sort().join(', '));
console.log('sample:', JSON.stringify(row, null, 2));