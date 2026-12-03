import fs from 'node:fs';
import path from 'node:path';
import { GoogleAuth } from 'google-auth-library';
import { getDb } from '../db/index.js';
import { readConfig } from '../config/load.js';
import { log } from '../lib/log.js';

const OPEN = "('active.enquiries', 'active.tendering')";
const DECISIONS = { new: 'нове', take: 'в роботу', skip: 'не цікаво', later: 'пізніше' };

let auth;

export function sheetsConfigured() {
  return Boolean(process.env.GOOGLE_SHEET_ID && process.env.GOOGLE_SERVICE_ACCOUNT_JSON);
}

function getAuth() {
  if (auth) return auth;
  const keyFile = path.resolve(process.env.GOOGLE_SERVICE_ACCOUNT_JSON);
  if (!fs.existsSync(keyFile)) throw new Error(`Google key file not found: ${keyFile}`);
  const credentials = JSON.parse(fs.readFileSync(keyFile, 'utf8'));
  auth = new GoogleAuth({ credentials, scopes: ['https://www.googleapis.com/auth/spreadsheets'] });
  return auth;
}

const kyiv = (v) => (v ? new Date(v).toLocaleString('uk-UA', { timeZone: 'Europe/Kyiv' }) : '');

/** Rewrite the first sheet with all open leads. Copy for viewing only: SQLite stays the source of truth. */
export async function syncSheet() {
  if (!sheetsConfigured()) return { skipped: true };
  const min = readConfig('profile.json').amount_min_uah ?? 0;
  const rows = getDb()
    .prepare(
      `SELECT * FROM leads WHERE status IN ${OPEN} AND amount_uah >= ?
       ORDER BY score IS NULL, score DESC, deadline`,
    )
    .all(min);

  const header = ['Бал', 'Номер', 'Назва', 'Замовник', 'ЄДРПОУ', 'Населений пункт', 'Область', 'Сума, грн',
    'Кінець подання', 'Тип робіт', 'Резюме', 'Наступний крок', 'Розбір ТД', 'Рішення', 'Посилання', 'Оновлено'];
  const values = [header];
  for (const l of rows) {
    const review = l.deep_review ? JSON.parse(l.deep_review) : null;
    values.push([
      l.score ?? '', l.external_id, l.title ?? '', l.customer_name ?? '', l.customer_edrpou ?? '',
      l.locality ?? '', l.region ?? '', l.amount_uah ?? '', kyiv(l.deadline), l.work_type ?? '',
      l.summary ?? '', l.next_step ?? '', review ? `${review.feasibility ?? '—'}: ${review.recommendation}` : '',
      DECISIONS[l.decision] ?? l.decision, l.url, kyiv(l.updated_at + 'Z'),
    ]);
  }

  const client = await getAuth().getClient();
  const base = `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(process.env.GOOGLE_SHEET_ID)}`;
  await client.request({ url: `${base}/values/${encodeURIComponent('A:Z')}:clear`, method: 'POST' });
  await client.request({
    url: `${base}/values/${encodeURIComponent('A1')}?valueInputOption=RAW`,
    method: 'PUT',
    data: { values },
  });
  log.info(`sheets: wrote ${rows.length} leads`);
  return { rows: rows.length };
}
