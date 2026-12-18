import { isNeonConfigured, neonQuery } from '../../_shared/neonClient.js';
import { hmacSha256Hex, jsonResponse, sha256Hex } from '../../_shared/security.js';
import { CBT_COMMUNITY_DDL } from '../../_shared/cbtCommunitySchema.js';
import { allowExamRequest } from '../../_shared/examAnalyzer/rateLimit.js';
import { fetchApprovedResponseSheet, validateResponseSheetUrl } from '../../_shared/examAnalyzer/secureFetch.js';
import { parseDigialmResponseSheet } from '../../_shared/examAnalyzer/parsers/digialm.js';
import { validateParsedResponse } from '../../_shared/examAnalyzer/responseValidator.js';
import { CBT_PROFILE_OPTIONS } from '../../../public/assets/js/cbt-profile-options.js';

const MINIMUM_SAMPLE = 10;
const allowlist = { allowedHostnames: ['cdn.digialm.com'], allowedUrlPrefixes: ['/per/', '//per/'] };
const headers = { 'Cache-Control': 'private, no-store', 'X-Robots-Tag': 'noindex, nofollow' };
let schemaPromise;

function configured(env) {
  return isNeonConfigured(env) && String(env?.EXAM_ANALYSIS_HMAC_SECRET || '').trim().length >= 32;
}

async function ensureTable(env) {
  if (!schemaPromise) {
    schemaPromise = (async () => {
      for (const sql of CBT_COMMUNITY_DDL) await neonQuery(env, sql, [], { skipBootstrap: true });
    })().catch((error) => { schemaPromise = null; throw error; });
  }
  await schemaPromise;
}

function validProfile(profile) {
  if (!profile || profile.participate !== true) return false;
  return Object.entries(CBT_PROFILE_OPTIONS).every(([key, options]) =>
    (key === 'paper_language' && !profile[key]) || options.includes(profile[key]));
}

async function getRanks(env, cohort, profile, score) {
  const result = await neonQuery(env, `
    WITH pool AS (
      SELECT score,category,horizontal_category,gender,paper_language,state
      FROM cbt_community_scores WHERE cohort_hash=$1
    ), groups AS (
      SELECT 'Overall' AS label,score FROM pool
      UNION ALL SELECT 'Category',score FROM pool WHERE $3 <> 'Other' AND category=$3
      UNION ALL SELECT 'Horizontal category',score FROM pool WHERE $4 <> 'None' AND $4 <> 'Other' AND horizontal_category=$4
      UNION ALL SELECT 'Gender',score FROM pool WHERE $5 <> 'Prefer not to disclose' AND gender=$5
      UNION ALL SELECT 'Paper language',score FROM pool WHERE $6 <> '' AND $6 <> 'Other' AND paper_language=$6
      UNION ALL SELECT 'State / UT',score FROM pool WHERE $7 <> 'Prefer not to disclose' AND state=$7
    )
    SELECT label,COUNT(*) AS participants,COUNT(*) FILTER (WHERE score > $2) AS ahead
    FROM groups GROUP BY label`, [cohort, score, profile.category, profile.horizontal_category,
    profile.gender, profile.paper_language || '', profile.state], { skipBootstrap: true });
  const order = ['Overall', 'Category', 'Horizontal category', 'Gender', 'Paper language', 'State / UT'];
  return (result.rows || []).sort((a, b) => order.indexOf(a.label) - order.indexOf(b.label)).map((row) => {
    const count = Number(row.participants);
    return count >= MINIMUM_SAMPLE
      ? { label: row.label, available: true, rank: Number(row.ahead) + 1, participants: count }
      : { label: row.label, available: false, rank: null, participants: null };
  });
}

export async function onRequestGet({ env }) {
  if (!configured(env)) return jsonResponse({ data: { available: false } }, 200, headers);
  try {
    await neonQuery(env, 'SELECT 1', [], { skipBootstrap: true });
    return jsonResponse({ data: { available: true, minimum_sample_size: MINIMUM_SAMPLE } }, 200, headers);
  } catch {
    return jsonResponse({ data: { available: false } }, 200, headers);
  }
}

export async function onRequestPost({ request, env }) {
  const fail = (error, message, status) => jsonResponse({ error, message }, status, headers);
  if (!configured(env)) return fail('RANK_UNAVAILABLE', 'Community rankings are not configured yet.', 503);
  const origin = request.headers.get('Origin');
  try {
    if (origin && new URL(origin).origin !== new URL(request.url).origin) throw new Error();
  } catch { return fail('CROSS_ORIGIN', 'This request is not allowed.', 403); }
  if (!String(request.headers.get('Content-Type') || '').toLowerCase().includes('application/json')) {
    return fail('CONTENT_TYPE', 'Send a JSON request.', 415);
  }
  if (Number(request.headers.get('Content-Length') || 0) > 8192) return fail('TOO_LARGE', 'Request is too large.', 413);
  const ip = request.headers.get('CF-Connecting-IP') || 'local';
  if (!await allowExamRequest(env, 'community-rank', ip, 8, 60000)) return fail('RATE_LIMITED', 'Please wait a minute and try again.', 429);
  let body;
  try {
    const text = await request.text();
    if (text.length > 8192) return fail('TOO_LARGE', 'Request is too large.', 413);
    body = JSON.parse(text);
  } catch { return fail('BAD_REQUEST', 'Send valid JSON.', 400); }
  if (!body || !['join', 'withdraw'].includes(body.action)) return fail('BAD_REQUEST', 'Choose a ranking action.', 400);
  if (body.action === 'join' && !validProfile(body.profile)) return fail('INVALID_PROFILE', 'Check your ranking selections and consent.', 400);
  let url;
  try {
    url = validateResponseSheetUrl(body.response_sheet_url, allowlist);
    if (!/^\/+per\/g\d+\/pub\/\d+\/touchstone\/AssessmentQPHTMLMode1\//i.test(url.pathname)) throw new Error();
    url.pathname = url.pathname.replace(/\/{2,}/g, '/');
  } catch { return fail('URL_NOT_ALLOWED', 'Enter a public DigiAlm response sheet link.', 400); }
  try {
    const html = await fetchApprovedResponseSheet(url.toString(), allowlist, (target, options) => fetch(target, {
      ...options, headers: { ...options.headers, 'User-Agent': 'Mozilla/5.0 GovtMatch/1.0' },
    }));
    const parsed = parseDigialmResponseSheet(html);
    const validation = validateParsedResponse(parsed);
    const candidate = String(parsed.candidate_id || '').trim().toUpperCase();
    const pairs = parsed.questions.map((q) => [String(q.question_id || '').trim().toUpperCase(), String(q.correct_option_id || '').trim().toUpperCase()]);
    const ids = new Set(pairs.map(([id]) => id));
    const validId = (id) => /^[A-Z0-9_-]{1,100}$/.test(id);
    if (!validation.ok || !/^[A-Z0-9_-]{4,80}$/.test(candidate) || ids.size !== pairs.length ||
        pairs.some(([id, key]) => !validId(id) || /^QUESTION-\d+$/.test(id) || !validId(key))) {
      return fail('SHEET_UNVERIFIABLE', 'This sheet cannot be safely matched to a ranking group.', 422);
    }
    const score = parsed.questions.filter((q) => !q.response_status.startsWith('UNANSWERED') &&
      q.chosen_option_id.toUpperCase() === q.correct_option_id.toUpperCase()).length;
    if (body.action === 'join' && (!Number.isInteger(body.expected_score) || body.expected_score !== score)) {
      return fail('SCORE_MISMATCH', 'The sheet could not be matched to the displayed score. Please analyze it again.', 409);
    }
    pairs.sort(([a], [b]) => a.localeCompare(b));
    const cohort = await sha256Hex(JSON.stringify(['digialm-plus-one-zero-v1', pairs]));
    const candidateHash = await hmacSha256Hex(String(env.EXAM_ANALYSIS_HMAC_SECRET).trim(), `${cohort}|${candidate}`);
    await ensureTable(env);
    if (body.action === 'withdraw') {
      const deleted = await neonQuery(env, 'DELETE FROM cbt_community_scores WHERE cohort_hash=$1 AND candidate_hash=$2 RETURNING candidate_hash', [cohort, candidateHash], { skipBootstrap: true });
      return jsonResponse({ data: { removed: Boolean(deleted.rows?.length) } }, 200, headers);
    }
    const p = body.profile;
    await neonQuery(env, `
      INSERT INTO cbt_community_scores (cohort_hash,candidate_hash,score,total_questions,category,horizontal_category,gender,paper_language,state)
      VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)
      ON CONFLICT (cohort_hash,candidate_hash) DO UPDATE SET score=EXCLUDED.score,total_questions=EXCLUDED.total_questions,
        category=EXCLUDED.category,horizontal_category=EXCLUDED.horizontal_category,gender=EXCLUDED.gender,
        paper_language=EXCLUDED.paper_language,state=EXCLUDED.state,updated_at=now()`,
      [cohort, candidateHash, score, pairs.length, p.category, p.horizontal_category, p.gender, p.paper_language || '', p.state], { skipBootstrap: true });
    const groups = await getRanks(env, cohort, p, score);
    return jsonResponse({ data: { joined: true, minimum_sample_size: MINIMUM_SAMPLE, groups,
      message: 'Community estimates use participating candidates. Official ranks may differ.' } }, 200, headers);
  } catch (error) {
    if (['FETCH_FAILED', 'FETCH_TIMEOUT', 'SHEET_UNAVAILABLE', 'SHEET_TOO_LARGE'].includes(error.code)) {
      return fail(error.code, 'The response sheet could not be retrieved for ranking.', error.status || 502);
    }
    return fail('RANK_UNAVAILABLE', 'Community rankings are temporarily unavailable. Your scorecard still works.', 503);
  }
}
