import { z } from 'zod';
import WordExtractor from 'word-extractor';
import { getDb } from '../db/index.js';
import { readConfig, readPrompt } from '../config/load.js';
import { askJson, requireModel } from './claude.js';
import { tenderBrief } from './brief.js';
import { getBuffer } from '../lib/http.js';
import { log } from '../lib/log.js';

const profile = readConfig('profile.json');
const OPEN = "('active.enquiries', 'active.tendering')";

const MAX_PDF_BYTES_TOTAL = 20 * 1024 * 1024; // stays under the 32 MB request limit after base64
const MAX_TEXT_CHARS_TOTAL = 400_000;
const MAX_DOCS = 12;

const ReviewSchema = z.object({
  summary: z.string(),
  scope_of_work: z.string().nullable(),
  work_deadline: z.string().nullable(),
  qualification_requirements: z.array(z.string()),
  experience_requirements: z.array(z.string()),
  equipment_and_staff_requirements: z.array(z.string()),
  required_documents: z.array(z.string()),
  bid_guarantee: z.string().nullable(),
  payment_terms: z.string().nullable(),
  penalties: z.array(z.string()),
  red_flags: z.array(z.string()),
  feasibility: z.enum(['так', 'частково', 'ні']).nullable(),
  recommendation: z.string(),
});

const kindOf = (d) => {
  const name = `${d.title || ''} ${d.format || ''}`.toLowerCase();
  if (/p7s|pkcs7|signature/.test(name)) return null;
  if (/\.pdf\b|application\/pdf/.test(name)) return 'pdf';
  if (/\.docx?\b|msword|wordprocessingml/.test(name)) return 'word';
  return null; // archives, spreadsheets, images: skipped for now
};

// Prefer tender documentation, then contract draft, then the rest; keep only the newest version of each document id.
function pickDocuments(tender) {
  const latest = new Map();
  for (const d of tender.documents || []) {
    const prev = latest.get(d.id);
    if (!prev || (d.dateModified || '') > (prev.dateModified || '')) latest.set(d.id, d);
  }
  const rank = (d) => (d.documentType === 'biddingDocuments' ? 0 : d.documentType === 'contractProforma' ? 1 : 2);
  return [...latest.values()]
    .map((d) => ({ ...d, kind: kindOf(d) }))
    .filter((d) => d.kind)
    .sort((a, b) => rank(a) - rank(b))
    .slice(0, MAX_DOCS);
}

const extractor = new WordExtractor();

async function loadDocuments(tender) {
  const blocks = [];
  const used = [];
  const skipped = [];
  let pdfBytes = 0;
  let textChars = 0;
  for (const d of pickDocuments(tender)) {
    try {
      const buf = await getBuffer(d.url);
      if (d.kind === 'pdf') {
        if (pdfBytes + buf.length > MAX_PDF_BYTES_TOTAL) {
          skipped.push(`${d.title} (ліміт розміру)`);
          continue;
        }
        pdfBytes += buf.length;
        blocks.push({ type: 'text', text: `Документ: ${d.title}` });
        blocks.push({ type: 'document', source: { type: 'base64', media_type: 'application/pdf', data: buf.toString('base64') } });
      } else {
        const text = (await extractor.extract(buf)).getBody().trim();
        if (!text) {
          skipped.push(`${d.title} (порожній текст)`);
          continue;
        }
        if (textChars + text.length > MAX_TEXT_CHARS_TOTAL) {
          skipped.push(`${d.title} (ліміт обсягу)`);
          continue;
        }
        textChars += text.length;
        blocks.push({ type: 'text', text: `Документ: ${d.title}\n\n${text}` });
      }
      used.push(d.title);
    } catch (err) {
      skipped.push(`${d.title} (${err.message})`);
    }
  }
  return { blocks, used, skipped };
}

/** Deep review of tender documents for high-scoring open leads. */
export async function deepReviewLeads({
  minScore = Number(process.env.DEEP_REVIEW_MIN_SCORE) || 60,
  limit = Number(process.env.DEEP_REVIEW_MAX_PER_RUN) || 10,
  only = null,
} = {}) {
  const db = getDb();
  const model = requireModel('CLAUDE_MODEL_DEEP');
  const rows = only
    ? db.prepare('SELECT * FROM leads WHERE external_id = ?').all(only)
    : db
        .prepare(
          `SELECT * FROM leads WHERE status IN ${OPEN} AND score > ? AND deep_reviewed_at IS NULL
           ORDER BY score DESC LIMIT ?`,
        )
        .all(minScore, limit);
  log.info(`deep-review: ${rows.length} leads with ${model}`);

  const system = readPrompt('deep-review.md').replace('{{PROFILE}}', JSON.stringify(profile, null, 2));
  const update = db.prepare(
    `UPDATE leads SET deep_review = @deep_review, analysis_error = @analysis_error,
       deep_reviewed_at = datetime('now'), updated_at = datetime('now') WHERE id = @id`,
  );
  const stats = { reviewed: 0, failed: 0 };

  for (const lead of rows) {
    const tender = JSON.parse(lead.raw_json);
    const docs = await loadDocuments(tender);
    if (!docs.blocks.length) log.warn(`deep-review: ${lead.external_id} has no readable documents, using tender data only`);
    const content = [
      ...docs.blocks,
      { type: 'text', text: `Дані тендера з Prozorro:\n${tenderBrief(tender, lead)}` },
    ];
    const { data, error } = await askJson({ model, system, content, schema: ReviewSchema, maxTokens: 16000, effort: 'high' });
    if (error) {
      stats.failed++;
      log.warn(`deep-review: ${lead.external_id} failed: ${error}`);
      update.run({ id: lead.id, deep_review: null, analysis_error: `deep-review: ${error}` });
      continue;
    }
    update.run({
      id: lead.id,
      deep_review: JSON.stringify({ ...data, documents_used: docs.used, documents_skipped: docs.skipped, model }),
      analysis_error: null,
    });
    stats.reviewed++;
    log.info(`deep-review: ${lead.external_id} done (${docs.used.length} docs, feasibility: ${data.feasibility ?? '—'})`);
  }
  log.info(`deep-review: done ${JSON.stringify(stats)}`);
  return stats;
}
