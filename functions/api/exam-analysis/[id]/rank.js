import { getAuthenticatedActor } from '../../../_shared/authMiddleware.js';
import { jsonResponse } from '../../../_shared/security.js';
import { neonQuery } from '../../../_shared/neonClient.js';
import { findAuthorizedSubmission } from '../../../_shared/examAnalyzer/ownership.js';
import { allowExamRequest } from '../../../_shared/examAnalyzer/rateLimit.js';

function poolWhere(alias = 's') {
  return `${alias}.exam_instance_id=$1 AND ${alias}.discipline_id IS NOT DISTINCT FROM $2
    AND ${alias}.answer_key_version_id=$3 AND ${alias}.marking_scheme_id=$4
    AND ${alias}.ranking_consent=TRUE AND ${alias}.verification_status='VERIFIED' AND ${alias}.raw_score IS NOT NULL`;
}

async function subgroupRank(env, row, column, value, minimum) {
  if (!value) return null;
  const group = await neonQuery(env,
    `WITH pool AS (
       SELECT s.submission_id,s.raw_score,RANK() OVER (ORDER BY s.raw_score DESC) AS rank,
         CUME_DIST() OVER (ORDER BY s.raw_score ASC)*100 AS percentile,COUNT(*) OVER () AS participants
       FROM exam_submissions s WHERE ${poolWhere()} AND s.${column}=$5
     ) SELECT rank,percentile,participants FROM pool WHERE submission_id=$6`,
    [row.exam_instance_id,row.discipline_id,row.answer_key_version_id,row.marking_scheme_id,value,row.submission_id]);
  const found = group.rows?.[0];
  if (!found || Number(found.participants) < minimum) return { available: false, minimum_sample_size: minimum };
  return { rank: Number(found.rank), percentile: Number(Number(found.percentile).toFixed(2)), participant_count: Number(found.participants) };
}

export async function onRequestGet({ request, env, params }) {
  const ip = request.headers.get('CF-Connecting-IP') || 'local';
  if (!await allowExamRequest(env,'rank',ip,30,60000)) return jsonResponse({ error: 'RATE_LIMITED', message: 'Please wait before refreshing rank again.' }, 429, { 'Cache-Control': 'private, no-store' });
  const actor = await getAuthenticatedActor(request, env);
  const row = await findAuthorizedSubmission(env, request, actor, params.id);
  if (!row) return jsonResponse({ error: 'NOT_FOUND', message: 'This private scorecard could not be found.' }, 404, { 'Cache-Control': 'private, no-store', 'X-Robots-Tag': 'noindex, nofollow' });
  if (!row.ranking_consent || row.verification_status !== 'VERIFIED' || !row.candidate_fingerprint) {
    return jsonResponse({ data: { available: false, reason: 'This score is not in the verified participant pool.' } }, 200, { 'Cache-Control': 'private, no-store' });
  }
  const minimum = Math.max(10, Number(row.minimum_sample_size) || 10);
  const paramsBase = [row.exam_instance_id,row.discipline_id,row.answer_key_version_id,row.marking_scheme_id];
  const overall = await neonQuery(env,
    `WITH pool AS (
       SELECT s.submission_id,s.raw_score,
         RANK() OVER (ORDER BY s.raw_score DESC) AS overall_rank,
         CUME_DIST() OVER (ORDER BY s.raw_score ASC) * 100 AS percentile,
         COUNT(*) OVER () AS participant_count
       FROM exam_submissions s WHERE ${poolWhere()}
     ) SELECT overall_rank,percentile,participant_count,raw_score FROM pool WHERE submission_id=$5`,
    [...paramsBase,row.submission_id]);
  const main = overall.rows?.[0];
  if (!main || Number(main.participant_count) < minimum) {
    return jsonResponse({ data: { available: false, minimum_sample_size: minimum, message: `Rank and comparison statistics appear after at least ${minimum} verified participants join this exam pool.` } }, 200, { 'Cache-Control': 'private, no-store' });
  }
  const [shiftRes, statsRes] = await Promise.all([
    row.shift_id ? neonQuery(env,
      `WITH pool AS (
        SELECT s.submission_id,s.raw_score,RANK() OVER (ORDER BY s.raw_score DESC) AS shift_rank,
          CUME_DIST() OVER (ORDER BY s.raw_score ASC)*100 AS percentile,COUNT(*) OVER () AS participant_count
        FROM exam_submissions s WHERE ${poolWhere()} AND s.shift_id=$5
       ) SELECT shift_rank,percentile,participant_count FROM pool WHERE submission_id=$6`,
      [...paramsBase,row.shift_id,row.submission_id]) : Promise.resolve({ rows: [] }),
    neonQuery(env,
      `SELECT COUNT(*)::int AS participant_count,AVG(raw_score)::numeric AS average_score,
        MIN(raw_score)::numeric AS lowest_score,MAX(raw_score)::numeric AS highest_score,
        percentile_cont(0.5) WITHIN GROUP (ORDER BY raw_score)::numeric AS median_score,
        stddev_pop(raw_score)::numeric AS standard_deviation,
        percentile_cont(0.9) WITHIN GROUP (ORDER BY raw_score)::numeric AS top_ten_percent_threshold,
        COUNT(*) FILTER (WHERE raw_score>$5)::int AS higher_count,
        COUNT(*) FILTER (WHERE raw_score=$5)::int AS equal_count,
        COUNT(*) FILTER (WHERE raw_score<$5)::int AS lower_count
       FROM exam_submissions s WHERE ${poolWhere()}`,
      [...paramsBase,main.raw_score]),
  ]);
  const stats = statsRes.rows?.[0] || {};
  const shift = shiftRes.rows?.[0];
  let shiftStats = null;
  if (row.shift_id && shift && Number(shift.participant_count) >= minimum) {
    const res = await neonQuery(env,
      `SELECT AVG(raw_score)::numeric AS average_score,COUNT(*)::int AS participant_count
       FROM exam_submissions s WHERE ${poolWhere()} AND s.shift_id=$5`, [...paramsBase,row.shift_id]);
    shiftStats = res.rows?.[0] || null;
  }
  const categoryRank = await subgroupRank(env,row,'optional_category',row.optional_category,minimum);
  const horizontalRank = await subgroupRank(env,row,'horizontal_category',row.horizontal_category,minimum);

  const stored = typeof row.analysis_json === 'string' ? JSON.parse(row.analysis_json) : row.analysis_json || {};
  const sectionRanks = [];
  for (const section of stored.sections || []) {
    const result = await neonQuery(env,
      `WITH pool AS (
         SELECT sub.submission_id,ss.raw_score,RANK() OVER (ORDER BY ss.raw_score DESC) AS rank,COUNT(*) OVER () AS participants
         FROM exam_submissions sub JOIN exam_section_scores ss ON ss.submission_id=sub.submission_id
         WHERE ${poolWhere('sub')} AND ss.section_name=$5
       ) SELECT rank,participants FROM pool WHERE submission_id=$6`,
      [...paramsBase,section.section_name,row.submission_id]);
    const found = result.rows?.[0];
    sectionRanks.push({ section_name: section.section_name, available: Boolean(found && Number(found.participants) >= minimum), rank: found && Number(found.participants) >= minimum ? Number(found.rank) : null, participant_count: found && Number(found.participants) >= minimum ? Number(found.participants) : null });
  }
  const previousRes = await neonQuery(env,
    'SELECT overall_rank,participant_count,captured_at FROM exam_rank_snapshots WHERE submission_id=$1 ORDER BY captured_at DESC LIMIT 1', [row.submission_id]);
  const previousSnapshot = previousRes.rows?.[0];
  const previousRank = previousSnapshot?.overall_rank;
  const currentRank = Number(main.overall_rank);
  const movement = previousRank == null ? null : Number(previousRank) - currentRank;
  const shouldSnapshot = !previousSnapshot || Number(previousRank)!==currentRank || Number(previousSnapshot.participant_count)!==Number(main.participant_count)
    || Date.now()-new Date(previousSnapshot.captured_at).getTime()>30*60*1000;
  if (shouldSnapshot) {
    const snapshotId = `snapshot_${crypto.randomUUID().replace(/-/g,'').slice(0,18)}`;
    await neonQuery(env,
      `INSERT INTO exam_rank_snapshots (snapshot_id,submission_id,overall_rank,shift_rank,category_rank,participant_count,percentile)
       VALUES ($1,$2,$3,$4,$5,$6,$7)`,
      [snapshotId,row.submission_id,currentRank,shift && Number(shift.participant_count) >= minimum ? Number(shift.shift_rank) : null,
        categoryRank?.rank || null,Number(main.participant_count),Number(main.percentile)]);
  }
  const [historyRes,histogramRes] = await Promise.all([
    neonQuery(env,
      `SELECT overall_rank,participant_count,percentile,captured_at FROM exam_rank_snapshots
       WHERE submission_id=$1 ORDER BY captured_at DESC LIMIT 12`, [row.submission_id]),
    neonQuery(env,
      `WITH pool AS (
         SELECT s.raw_score FROM exam_submissions s WHERE ${poolWhere()}
       ), limits AS (SELECT MIN(raw_score) AS low,MAX(raw_score) AS high FROM pool), buckets AS (
         SELECT CASE WHEN limits.high=limits.low THEN 1 ELSE LEAST(10,width_bucket(pool.raw_score,limits.low,limits.high,10)) END AS bucket,
           MIN(pool.raw_score) AS low_score,MAX(pool.raw_score) AS high_score,COUNT(*)::int AS participant_count
         FROM pool CROSS JOIN limits GROUP BY bucket
       ) SELECT bucket,low_score,high_score,participant_count FROM buckets ORDER BY bucket`, paramsBase),
  ]);
  return jsonResponse({ data: {
    available: true,
    rank_basis: 'Raw score comparison across the same exam cycle, discipline, marking scheme and answer key. Across-shift rank is unnormalised.',
    overall_rank: currentRank,
    participant_count: Number(main.participant_count),
    shift_rank: shift && Number(shift.participant_count) >= minimum ? Number(shift.shift_rank) : null,
    shift_participant_count: shift && Number(shift.participant_count) >= minimum ? Number(shift.participant_count) : null,
    shift_percentile: shift && Number(shift.participant_count) >= minimum ? Number(Number(shift.percentile).toFixed(2)) : null,
    category_rank: categoryRank,
    horizontal_category_rank: horizontalRank,
    percentile: Number(Number(main.percentile).toFixed(2)),
    percentile_method: 'CUME_DIST ascending: participants scoring less than or equal to your score divided by eligible participants.',
    movement,
    statistics: {
      average_score: Number(stats.average_score),median_score: Number(stats.median_score),
      standard_deviation: Number(stats.standard_deviation),highest_score: Number(stats.highest_score),
      lowest_score: Number(stats.lowest_score),top_ten_percent_threshold: Number(stats.top_ten_percent_threshold),
      higher_count: Number(stats.higher_count),equal_count: Number(stats.equal_count),lower_count: Number(stats.lower_count),
      shift_average: shiftStats ? Number(shiftStats.average_score) : null,
    },
    section_ranks: sectionRanks,
    rank_history: (historyRes.rows||[]).reverse().map((item)=>({overall_rank:Number(item.overall_rank),participant_count:Number(item.participant_count),percentile:Number(item.percentile),captured_at:item.captured_at})),
    histogram: (histogramRes.rows||[]).map((item)=>({score_range:Number(item.low_score)===Number(item.high_score)?String(item.low_score):`${item.low_score}–${item.high_score}`,participant_count:Number(item.participant_count)})),
    last_updated: new Date().toISOString(),
    disclaimer: 'Based on candidates who checked their scores on GovtMatch. Your official rank may differ.',
  } }, 200, { 'Cache-Control': 'private, no-store', 'X-Robots-Tag': 'noindex, nofollow' });
}
