import { z } from 'zod';
import { getDb } from '../db/index.js';
import { readConfig, readPrompt } from '../config/load.js';
import { askJson, requireModel } from './claude.js';
import { tenderBrief } from './brief.js';
import { log } from '../lib/log.js';

const profile = readConfig('profile.json');
const keywords = readConfig('keywords.json');

const OPEN = "('active.enquiries', 'active.tendering')";

const ScoreSchema = z.object({
  work_match_points: z.number(),
  distance_km: z.number().nullable(),
  qualification_points: z.number().nullable(),
  customer_reliability_points: z.number().nullable(),
  work_type: z.string(),
  risks: z.array(z.string()),
  summary: z.string(),
  next_step: z.string(),
});

const inRange = (v, lo, hi) => v == null || (Number.isFinite(v) && v >= lo && v <= hi);

function validateScore(o) {
  if (!inRange(o.work_match_points, 0, 30) || o.work_match_points == null) return 'work_match_points';
  if (!inRange(o.qualification_points, 0, 15)) return 'qualification_points';
  if (!inRange(o.customer_reliability_points, 0, 10)) return 'customer_reliability_points';
  if (!inRange(o.distance_km, 0, 2000)) return 'distance_km';
  if (!o.summary.trim()) return 'summary';
  return null;
}

// --- Points computed by code (no AI) ---

export function amountPoints(amount) {
  const min = profile.amount_min_uah, max = profile.amount_max_uah;
  if (amount == null) return null;
  if (min != null && amount < min) return 0;
  if (max != null && amount > max) return 5;
  return 15;
}

export function deadlinePoints(deadline, now = Date.now()) {
  if (!deadline) return null;
  const days = (new Date(deadline).getTime() - now) / 86400000;
  if (days > 5) return 10;
  if (days >= 3) return 5;
  return 0;
}

export function distancePoints(km) {
  if (km == null) return null;
  const full = profile.radius_full_score_km ?? 50;
  const zero = 300;
  if (km <= full) return 20;
  if (km >= zero) return 0;
  return Math.round((20 * (zero - km)) / (zero - full));
}

// Unknown criteria get half of their weight so missing data neither boosts nor sinks a lead.
const orHalf = (v, max) => (v == null ? max / 2 : v);

export function totalScore(p) {
  const sum =
    p.work_match + orHalf(p.distance, 20) + orHalf(p.amount, 15) +
    orHalf(p.qualification, 15) + orHalf(p.deadline, 10) + orHalf(p.customer, 10);
  return Math.max(0, Math.min(100, Math.round(sum)));
}

function systemPrompt() {
  return readPrompt('score.md')
    .replace('{{PROFILE}}', JSON.stringify(profile, null, 2))
    .replace('{{KEYWORDS_PLUS}}', keywords.plus.join(', '))
    .replace('{{KEYWORDS_MINUS}}', keywords.minus.join(', '));
}

/** Score open leads that were never scored (or all open ones with rescore=true). */
export async function scoreLeads({ rescore = false, limit = Number(process.env.SCORE_MAX_PER_RUN) || 500 } = {}) {
  const db = getDb();
  const model = requireModel('CLAUDE_MODEL_SCORE');
  const min = profile.amount_min_uah ?? 0;
  const rows = db
    .prepare(
      `SELECT * FROM leads WHERE status IN ${OPEN} AND amount_uah >= ?
       ${rescore ? '' : 'AND scored_at IS NULL'} ORDER BY deadline LIMIT ?`,
    )
    .all(min, limit);
  log.info(`score: ${rows.length} leads to score with ${model}`);

  const system = systemPrompt();
  const update = db.prepare(
    `UPDATE leads SET score = @score, work_type = @work_type, risks = @risks, summary = @summary,
       next_step = @next_step, score_details = @score_details, analysis_error = @analysis_error,
       scored_at = datetime('now'), updated_at = datetime('now') WHERE id = @id`,
  );
  const stats = { scored: 0, failed: 0 };

  for (const lead of rows) {
    const tender = JSON.parse(lead.raw_json);
    const { data, error } = await askJson({
      model,
      system,
      content: tenderBrief(tender, lead),
      schema: ScoreSchema,
      validate: validateScore,
      maxTokens: 4000,
      effort: 'low',
    });

    if (error) {
      stats.failed++;
      log.warn(`score: ${lead.external_id} failed: ${error}`);
      update.run({ id: lead.id, score: null, work_type: null, risks: null, summary: null, next_step: null, score_details: null, analysis_error: error });
      continue;
    }

    const points = {
      work_match: data.work_match_points,
      distance: distancePoints(data.distance_km),
      amount: amountPoints(lead.amount_uah),
      qualification: data.qualification_points,
      deadline: deadlinePoints(lead.deadline),
      customer: data.customer_reliability_points,
    };
    const score = totalScore(points);
    update.run({
      id: lead.id,
      score,
      work_type: data.work_type,
      risks: JSON.stringify(data.risks),
      summary: data.summary,
      next_step: data.next_step,
      score_details: JSON.stringify({ points, distance_km: data.distance_km, model }),
      analysis_error: null,
    });
    stats.scored++;
    log.info(`score: ${lead.external_id} -> ${score} (${data.work_type})`);
  }
  log.info(`score: done ${JSON.stringify(stats)}`);
  return stats;
}
