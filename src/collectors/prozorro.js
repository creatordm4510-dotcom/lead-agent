import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { getJson } from '../lib/http.js';
import { readState, writeState } from '../lib/state.js';
import { log } from '../lib/log.js';
import { upsertLead, leadExists } from '../db/leads.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const cpvConfig = JSON.parse(fs.readFileSync(path.join(here, '..', 'config', 'cpv.json'), 'utf8'));

const API = (process.env.PROZORRO_API_URL || 'https://public-api.prozorro.gov.ua/api/2.5').replace(/\/$/, '');
const SOURCE = 'prozorro';
const STATE_KEY = 'prozorro_tenders_offset';
const REGION_MATCH = 'черкаськ';
const OPEN_STATUSES = new Set(['active.enquiries', 'active.tendering']);
const PAGE_LIMIT = 1000;
const LIST_FIELDS = 'status,procuringEntity,tenderID';

const regionOf = (t) => t?.procuringEntity?.address?.region || '';
const isCherkasy = (t) => regionOf(t).toLowerCase().includes(REGION_MATCH);

export function hasConstructionCpv(tender) {
  const prefix = cpvConfig.required_prefix || '45';
  return (tender.items || []).some((i) => String(i?.classification?.id || '').startsWith(prefix));
}

// Map a full Prozorro tender to a leads row. Facts come only from API data.
export function toLead(t) {
  const cpvs = [...new Set((t.items || []).map((i) => i?.classification?.id).filter(Boolean))];
  const pe = t.procuringEntity || {};
  const amount = t.value?.currency === 'UAH' ? t.value.amount : null;
  return {
    id: `${SOURCE}:${t.tenderID}`,
    source: SOURCE,
    external_id: t.tenderID,
    title: t.title ?? null,
    customer_name: pe.identifier?.legalName || pe.name || null,
    customer_edrpou: pe.identifier?.id ?? null,
    region: pe.address?.region ?? null,
    locality: pe.address?.locality ?? null,
    cpv: cpvs.join(', ') || null,
    amount_uah: amount ?? null,
    deadline: t.tenderPeriod?.endDate ?? null,
    status: t.status ?? null,
    url: `https://prozorro.gov.ua/tender/${t.tenderID}`,
    raw_json: JSON.stringify(t),
  };
}

/**
 * Read the Prozorro change feed from the saved offset (or from `sinceDays` ago on first run)
 * and store matching tenders. Region and status are filtered on the list page; CPV after details.
 */
export async function collectProzorro({ sinceDays = Number(process.env.PROZORRO_BACKFILL_DAYS) || 14, reset = false } = {}) {
  const state = readState();
  let offset = reset ? null : state[STATE_KEY];
  if (!offset) {
    offset = String(Math.floor(Date.now() / 1000 - sinceDays * 86400));
    log.info(`prozorro: starting from ${sinceDays} days ago`);
  } else {
    log.info(`prozorro: resuming from saved offset`);
  }

  const stats = { pages: 0, scanned: 0, candidates: 0, inserted: 0, updated: 0, unchanged: 0, skippedCpv: 0, errors: 0 };
  const seen = new Set();

  for (;;) {
    const url = `${API}/tenders?limit=${PAGE_LIMIT}&opt_fields=${LIST_FIELDS}&offset=${encodeURIComponent(offset)}`;
    const page = await getJson(url);
    const rows = page.data || [];
    stats.pages++;
    stats.scanned += rows.length;

    for (const row of rows) {
      if (!isCherkasy(row) || seen.has(row.id)) continue;
      const known = row.tenderID && leadExists(`${SOURCE}:${row.tenderID}`);
      // New tenders only while open; already known ones are refreshed to track status changes.
      if (!OPEN_STATUSES.has(row.status) && !known) continue;
      seen.add(row.id);
      stats.candidates++;
      try {
        const { data: tender } = await getJson(`${API}/tenders/${row.id}`);
        if (!hasConstructionCpv(tender)) {
          stats.skippedCpv++;
          continue;
        }
        stats[upsertLead(toLead(tender))]++;
      } catch (err) {
        stats.errors++;
        log.warn(`prozorro: failed tender ${row.id}: ${err.message}`);
      }
    }

    const next = page.next_page?.offset;
    if (next) {
      offset = next;
      writeState({ [STATE_KEY]: offset, prozorro_last_run: new Date().toISOString() });
    }
    if (stats.pages % 10 === 0) log.info(`prozorro: ${stats.pages} pages, ${stats.scanned} scanned, ${stats.inserted} new`);
    if (rows.length < PAGE_LIMIT || !next) break;
  }

  log.info(`prozorro: done ${JSON.stringify(stats)}`);
  return stats;
}
