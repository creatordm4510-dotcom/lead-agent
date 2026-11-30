import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { getJson } from '../lib/http.js';
import { readState, writeState } from '../lib/state.js';
import { log } from '../lib/log.js';
import { upsertLead, leadExists, isSkipped, markSkipped, clearSkipped } from '../db/leads.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const readConfig = (name) => JSON.parse(fs.readFileSync(path.join(here, '..', 'config', name), 'utf8'));
const cpvConfig = readConfig('cpv.json');
const profile = readConfig('profile.json');

const API = (process.env.PROZORRO_API_URL || 'https://public-api.prozorro.gov.ua/api/2.5').replace(/\/$/, '');
const SOURCE = 'prozorro';
const STATE_KEY = 'prozorro_tenders_offset';
const OPEN_STATUSES = new Set(['active.enquiries', 'active.tendering']);
// priceQuotation is the goods-only catalogue procedure: never construction works.
const SKIP_METHODS = new Set(['priceQuotation', 'reporting']);
const PAGE_LIMIT = 1000;
const LIST_FIELDS = 'status,procuringEntity,tenderID,procurementMethodType';

const REGIONS_MAIN = (profile.regions_main || ['черкаськ']).map((r) => r.toLowerCase());
const REGIONS_NEIGHBOR = (profile.regions_neighbor || []).map((r) => r.toLowerCase());

const matches = (region, stems) => stems.some((s) => region.toLowerCase().includes(s));

/**
 * Where the works are done: items[].deliveryAddress (the customer's office may be anywhere).
 * Falls back to the customer's address only when no item has a delivery address.
 * Returns { region, locality, zone: 'main' | 'neighbor' } or null if outside the work area.
 */
export function objectLocation(t) {
  const addrs = (t.items || []).map((i) => i?.deliveryAddress).filter((a) => a?.region);
  if (!addrs.length && t.procuringEntity?.address?.region) addrs.push(t.procuringEntity.address);
  const main = addrs.find((a) => matches(a.region, REGIONS_MAIN));
  if (main) return { region: main.region, locality: main.locality ?? null, zone: 'main' };
  const near = addrs.find((a) => matches(a.region, REGIONS_NEIGHBOR));
  if (near) return { region: near.region, locality: near.locality ?? null, zone: 'neighbor' };
  return null;
}

export function hasConstructionCpv(tender) {
  const prefix = cpvConfig.required_prefix || '45';
  return (tender.items || []).some((i) => String(i?.classification?.id || '').startsWith(prefix));
}

// Map a full Prozorro tender to a leads row. Facts come only from API data.
export function toLead(t, loc = objectLocation(t)) {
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
    region: loc?.region ?? pe.address?.region ?? null,
    locality: loc?.locality ?? pe.address?.locality ?? null,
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
 * and store matching tenders. Status is filtered on the list page; CPV and object region after details.
 */
export async function collectProzorro({ sinceDays = Number(process.env.PROZORRO_BACKFILL_DAYS) || 14, reset = false } = {}) {
  const state = readState();
  let offset = reset ? null : state[STATE_KEY];
  // Region rules live in profile.json and may have been edited: re-check region rejects on a full refill.
  if (reset) clearSkipped('region');
  if (!offset) {
    offset = String(Math.floor(Date.now() / 1000 - sinceDays * 86400));
    log.info(`prozorro: starting from ${sinceDays} days ago`);
  } else {
    log.info(`prozorro: resuming from saved offset`);
  }

  const stats = { pages: 0, scanned: 0, candidates: 0, inserted: 0, updated: 0, unchanged: 0, skippedCpv: 0, skippedRegion: 0, cached: 0, errors: 0 };
  const seen = new Set();

  for (;;) {
    const url = `${API}/tenders?limit=${PAGE_LIMIT}&opt_fields=${LIST_FIELDS}&offset=${encodeURIComponent(offset)}`;
    const page = await getJson(url);
    const rows = page.data || [];
    stats.pages++;
    stats.scanned += rows.length;

    for (const row of rows) {
      if (seen.has(row.id)) continue;
      seen.add(row.id);
      const leadId = row.tenderID ? `${SOURCE}:${row.tenderID}` : null;
      const known = leadId && leadExists(leadId);
      // Unknown tenders are checked only while open for bids; known ones are refreshed to track status.
      if (!known) {
        if (!OPEN_STATUSES.has(row.status) || SKIP_METHODS.has(row.procurementMethodType)) continue;
        if (isSkipped(row.id)) {
          stats.cached++;
          continue;
        }
      }
      stats.candidates++;
      try {
        const { data: tender } = await getJson(`${API}/tenders/${row.id}`);
        if (!hasConstructionCpv(tender)) {
          stats.skippedCpv++;
          markSkipped(row.id, 'cpv');
          continue;
        }
        const loc = objectLocation(tender);
        if (!loc && !known) {
          stats.skippedRegion++;
          markSkipped(row.id, 'region');
          continue;
        }
        stats[upsertLead(toLead(tender, loc))]++;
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
    if (stats.pages % 10 === 0) log.info(`prozorro: ${stats.pages} pages, ${stats.scanned} scanned, ${stats.candidates} checked, ${stats.inserted} new`);
    if (rows.length < PAGE_LIMIT || !next) break;
  }

  log.info(`prozorro: done ${JSON.stringify(stats)}`);
  return stats;
}
