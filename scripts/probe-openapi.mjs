import { readFileSync } from 'fs';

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
const res = await fetch(`${url}/rest/v1/`, {
  headers: {
    apikey: key,
    Authorization: `Bearer ${key}`,
    Accept: 'application/openapi+json',
  },
});
console.log('status', res.status);
const spec = await res.json();
const schemas = spec.definitions || spec.components?.schemas || {};
const purchase = Object.keys(schemas).filter((k) => /purchase|requisition/i.test(k));
console.log('purchase-related schemas:', purchase.join(', ') || '(none)');
const pr = schemas.purchase_requisitions;
if (!pr) {
  process.exit(0);
}
const props = pr.properties || {};
console.log('purchase_requisitions columns:');
for (const [name, meta] of Object.entries(props)) {
  const req = (pr.required || []).includes(name) ? ' REQUIRED' : '';
  console.log(`  ${name}: ${meta.type || meta.format || JSON.stringify(meta)}${req}`);
}
if (pr.required?.length) console.log('required:', pr.required.join(', '));