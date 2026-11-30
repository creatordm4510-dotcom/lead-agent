import { getDb } from './index.js';

const FIELDS = [
  'id', 'source', 'external_id', 'title', 'customer_name', 'customer_edrpou',
  'region', 'locality', 'cpv', 'amount_uah', 'deadline', 'status', 'url', 'raw_json',
];

// Insert a new lead or refresh source data of an existing one.
// Analyst fields (score, summary, decision, ...) are never overwritten here.
// Returns 'inserted' | 'updated' | 'unchanged'.
export function upsertLead(lead) {
  const db = getDb();
  const existing = db.prepare('SELECT raw_json, status FROM leads WHERE id = ?').get(lead.id);
  if (!existing) {
    db.prepare(
      `INSERT INTO leads (${FIELDS.join(', ')}) VALUES (${FIELDS.map((f) => '@' + f).join(', ')})`,
    ).run(pick(lead));
    return 'inserted';
  }
  if (existing.raw_json === lead.raw_json) return 'unchanged';
  const sets = FIELDS.filter((f) => f !== 'id').map((f) => `${f} = @${f}`).join(', ');
  db.prepare(`UPDATE leads SET ${sets}, updated_at = datetime('now') WHERE id = @id`).run(pick(lead));
  return 'updated';
}

export function leadExists(id) {
  return !!getDb().prepare('SELECT 1 FROM leads WHERE id = ?').get(id);
}

function pick(lead) {
  return Object.fromEntries(FIELDS.map((f) => [f, lead[f] ?? null]));
}

export function isSkipped(tenderId) {
  return !!getDb().prepare('SELECT 1 FROM prozorro_skipped WHERE tender_id = ?').get(tenderId);
}

export function markSkipped(tenderId, reason) {
  getDb()
    .prepare('INSERT OR REPLACE INTO prozorro_skipped (tender_id, reason) VALUES (?, ?)')
    .run(tenderId, reason);
}

export function clearSkipped(reason) {
  getDb().prepare('DELETE FROM prozorro_skipped WHERE reason = ?').run(reason);
}
