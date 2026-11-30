// Print leads as a table. Usage: node scripts/list-leads.js [--all]
// By default shows only tenders still open for bids.
import 'dotenv/config';
import { getDb, closeDb } from '../src/db/index.js';

const all = process.argv.includes('--all');
const rows = getDb()
  .prepare(
    `SELECT external_id, customer_name, region, locality, amount_uah, deadline, status, title, url
     FROM leads
     ${all ? '' : "WHERE status IN ('active.enquiries', 'active.tendering')"}
     ORDER BY deadline IS NULL, deadline`,
  )
  .all();

const money = (v) => (v == null ? '—' : Math.round(v).toLocaleString('uk-UA') + ' грн');
const date = (v) => (v ? new Date(v).toLocaleString('uk-UA', { timeZone: 'Europe/Kyiv', dateStyle: 'short', timeStyle: 'short' }) : '—');
const cut = (s, n) => (!s ? '—' : s.length > n ? s.slice(0, n - 1) + '…' : s);

for (const r of rows) {
  console.log(`${r.external_id} | до ${date(r.deadline)} | ${money(r.amount_uah)} | ${cut(r.locality, 25)}, ${cut((r.region || '').replace(' область', ' обл.'), 20)}`);
  console.log(`  ${cut(r.customer_name, 80)}`);
  console.log(`  ${cut(r.title, 110)}`);
  console.log(`  ${r.url}\n`);
}
console.log(`Усього: ${rows.length}${all ? '' : ' (відкриті для подання; --all показує всі)'}`);
closeDb();
