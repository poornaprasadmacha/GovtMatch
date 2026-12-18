import { analyzeRequest } from './analyze.js';
import { neonQuery } from '../../_shared/neonClient.js';
import { jsonResponse } from '../../_shared/security.js';
import { allowExamRequest } from '../../_shared/examAnalyzer/rateLimit.js';
import { getResponseSheetParser } from '../../_shared/examAnalyzer/parserRegistry.js';
import { validateResponseSheetUrl, fetchApprovedResponseSheet } from '../../_shared/examAnalyzer/secureFetch.js';
import { parseDigialmResponseSheet } from '../../_shared/examAnalyzer/parsers/digialm.js';
import { publicSheetSummary } from '../../_shared/examAnalyzer/publicSheetSummary.js';

const asArray = (value) => Array.isArray(value) ? value : typeof value === 'string' ? JSON.parse(value || '[]') : [];
const normalize = (value) => String(value || '').toLowerCase()
  .replace(/\bcil\b/g, ' coal india limited ')
  .replace(/\bmt\b/g, ' management trainee ')
  .replace(/\b(ltd|limited|the|exam|examination|recruitment|synthetic|practice|fixture)\b/g, ' ')
  .replace(/[^a-z0-9]+/g, ' ').trim().replace(/\s+/g, ' ');

function examNameScore(parsedName, configuredName) {
  const parsed = normalize(parsedName).split(' ').filter(Boolean);
  const configured = normalize(configuredName).split(' ').filter(Boolean);
  if (!parsed.length || !configured.length) return 0;
  const overlap = configured.filter((token) => parsed.includes(token)).length;
  return overlap / Math.max(parsed.length, configured.length);
}

function sameOrigin(request) {
  const origin = request.headers.get('Origin');
  if (!origin) return true;
  try { return new URL(origin).host === new URL(request.url).host; } catch { return false; }
}

function resolveInstance(parsed, candidates) {
  let ranked = candidates.map((candidate) => ({ candidate, score: examNameScore(parsed.exam_name, candidate.exam_name) }));
  const bestScore = Math.max(0, ...ranked.map((row) => row.score));
  if (parsed.exam_name && bestScore > 0) ranked = ranked.filter((row) => row.score === bestScore);
  let instances = Array.from(new Map(ranked.map(({ candidate }) => [candidate.exam_instance_id, candidate])).values());
  if (parsed.exam_date) {
    const year = String(parsed.exam_date).match(/\b(19|20|21)\d{2}\b/)?.[0];
    if (year) {
      const dated = instances.filter((item) => String(item.recruitment_year) === year);
      if (dated.length) instances = dated;
    }
  }
  if (instances.length !== 1) return null;
  return instances[0];
}

async function resolveDiscipline(env, parsed, examInstanceId) {
  const result = await neonQuery(env,
    `SELECT discipline_id,discipline_name,branch_name,paper_name
     FROM exam_disciplines WHERE exam_instance_id=$1 AND status='ACTIVE' ORDER BY discipline_name`,
    [examInstanceId]);
  const disciplines = result.rows || [];
  if (!disciplines.length) return null;
  if (parsed.discipline_name) {
    const target = normalize(parsed.discipline_name);
    const matches = disciplines.filter((item) => [item.discipline_name,item.branch_name,item.paper_name]
      .some((name) => {
        const value = normalize(name);
        return value && (value === target || value.includes(target) || target.includes(value));
      }));
    if (matches.length === 1) return matches[0].discipline_id;
  }
  return disciplines.length === 1 ? disciplines[0].discipline_id : undefined;
}

async function resolveShift(env, parsed, examInstanceId) {
  const result = await neonQuery(env,
    `SELECT shift_id,shift_name,exam_date,start_time FROM exam_shifts WHERE exam_instance_id=$1 AND status='ACTIVE'`,
    [examInstanceId]);
  const shifts = result.rows || [];
  if (!shifts.length) return null;
  let matches = shifts;
  if (parsed.exam_date) {
    const dated = matches.filter((item) => String(item.exam_date || '').slice(0, 10) === parsed.exam_date);
    if (dated.length) matches = dated;
  }
  if (parsed.shift_name || parsed.exam_time) {
    const target = normalize(parsed.shift_name || parsed.exam_time);
    const named = matches.filter((item) => normalize(item.shift_name) === target || normalize(item.start_time) === target || (target && `${normalize(item.shift_name)} ${normalize(item.start_time)}`.includes(target)));
    if (named.length) matches = named;
  }
  return matches.length === 1 ? matches[0].shift_id : null;
}

export async function onRequestPost({ request, env }) {
  if (!sameOrigin(request)) return jsonResponse({ error: 'CROSS_ORIGIN', message: 'This request is not allowed.' }, 403);
  if (!String(request.headers.get('Content-Type') || '').toLowerCase().includes('application/json')) return jsonResponse({ error: 'CONTENT_TYPE', message: 'Send the analysis request as JSON.' }, 415);
  const ip = request.headers.get('CF-Connecting-IP') || 'local';
  if (!await allowExamRequest(env, 'analysis-auto', ip, 6, 60000)) return jsonResponse({ error: 'RATE_LIMITED', message: 'Too many analyses. Please wait a minute and try again.' }, 429);
  let body;
  try { body = await request.clone().json(); } catch { return jsonResponse({ error: 'BAD_REQUEST', message: 'Send valid JSON.' }, 400); }
  const responseUrl = String(body.response_sheet_url || '').trim();
  if (!responseUrl) return jsonResponse({ error: 'BAD_REQUEST', message: 'Paste a response sheet link.' }, 400);

  // Public DigiAlm sheets can provide answer counts directly from their embedded key.
  // Keep this path independent of database configuration and never persist candidate data.
  try {
    const url = new URL(responseUrl);
    if (url.hostname === 'cdn.digialm.com' && /^\/+per\/g\d+\/pub\/\d+\/touchstone\/AssessmentQPHTMLMode1\//i.test(url.pathname)) {
      const html = await fetchApprovedResponseSheet(responseUrl, {
        allowedHostnames: ['cdn.digialm.com'],
        allowedUrlPrefixes: ['/per/', '//per/'],
      });
      const parsed = parseDigialmResponseSheet(html);
      if (!parsed.questions.some((question) => question.correct_option_id)) {
        return jsonResponse({ error: 'ANSWER_KEY_MISSING', message: 'This sheet does not show correct answers.' }, 422);
      }
      return jsonResponse({ data: publicSheetSummary(parsed) }, 200, { 'Cache-Control': 'private, no-store', 'X-Robots-Tag': 'noindex, nofollow' });
    }
  } catch (err) {
    if (err.code) return jsonResponse({ error: err.code, message: err.message }, err.status || 422, { 'Cache-Control': 'no-store' });
  }

  let candidates;
  try {
    const result = await neonQuery(env,
      `SELECT e.exam_id,e.slug,e.exam_name,e.parser_key,i.exam_instance_id,i.recruitment_year,i.stage,i.expected_question_count,
         p.allowed_hostnames_json,p.allowed_url_prefixes_json
       FROM exams e JOIN exam_instances i ON i.exam_id=e.exam_id
       JOIN exam_parser_configs p ON p.exam_id=e.exam_id AND p.parser_key=e.parser_key
       WHERE e.publication_status='PUBLISHED' AND i.status='ACTIVE' AND p.enabled=TRUE AND p.usage_review_status='APPROVED'
       ORDER BY i.recruitment_year DESC,i.created_at DESC LIMIT 300`);
    candidates = result.rows || [];
  } catch {
    return jsonResponse({ error: 'DATABASE_UNAVAILABLE', message: 'The exam database is unavailable. Choose a downloaded HTML response sheet for on-device answer counts.' }, 503, { 'Cache-Control': 'no-store' });
  }

  const validCandidates = [];
  for (const candidate of candidates) {
    try {
      validateResponseSheetUrl(responseUrl, {
        allowedHostnames: asArray(candidate.allowed_hostnames_json),
        allowedUrlPrefixes: asArray(candidate.allowed_url_prefixes_json),
      });
      validCandidates.push(candidate);
    } catch {}
  }
  if (!validCandidates.length) return jsonResponse({ error: 'NO_APPROVED_EXAM_MATCH', message: 'This link is not configured for automatic analysis. Choose its downloaded HTML response sheet to analyze answer counts on this device.' }, 403);

  const parserKeys = Array.from(new Set(validCandidates.map((item) => item.parser_key))).filter(Boolean);
  const selectedParser = parserKeys.map((key) => ({ key, parser: getResponseSheetParser(key) })).find((item) => item.parser);
  if (!selectedParser) return jsonResponse({ error: 'UNSUPPORTED_FORMAT', message: 'This response-sheet format is not supported yet.' }, 415);
  const parserCandidate = validCandidates.find((item) => item.parser_key === selectedParser.key);
  let parsed;
  try {
    const html = await fetchApprovedResponseSheet(responseUrl, {
      allowedHostnames: asArray(parserCandidate.allowed_hostnames_json),
      allowedUrlPrefixes: asArray(parserCandidate.allowed_url_prefixes_json),
    });
    parsed = selectedParser.parser(html);
  } catch (err) {
    return jsonResponse({ error: err.code || 'PARSER_FAILURE', message: err.message || 'The response sheet could not be parsed.' }, err.status || 422, { 'Cache-Control': 'no-store' });
  }

  const matching = validCandidates.filter((item) => item.parser_key === selectedParser.key);
  const resolved = resolveInstance(parsed, matching);
  if (!resolved) return jsonResponse({ error: 'EXAM_MATCH_AMBIGUOUS', message: 'This link matches more than one configured exam cycle. Ask the administrator to map its response-sheet URL to one exam cycle.' }, 409);
  let disciplineId;
  try { disciplineId = await resolveDiscipline(env, parsed, resolved.exam_instance_id); }
  catch { return jsonResponse({ error: 'DATABASE_UNAVAILABLE', message: 'The exam database is unavailable. Choose a downloaded HTML response sheet for on-device answer counts.' }, 503, { 'Cache-Control': 'no-store' }); }
  if (disciplineId === undefined) return jsonResponse({ error: 'DISCIPLINE_MATCH_AMBIGUOUS', message: 'The response sheet does not identify one configured post. Ask the administrator to map its discipline.' }, 409);
  let shiftId = null;
  try { shiftId = await resolveShift(env, parsed, resolved.exam_instance_id); }
  catch { return jsonResponse({ error: 'DATABASE_UNAVAILABLE', message: 'The exam database is unavailable. Choose a downloaded HTML response sheet for on-device answer counts.' }, 503, { 'Cache-Control': 'no-store' }); }

  return analyzeRequest({
    request,
    env,
    preParsed: parsed,
    resolvedExam: { exam_instance_id: resolved.exam_instance_id, discipline_id: disciplineId, shift_id: shiftId },
    rateLimitChecked: true,
  });
}
