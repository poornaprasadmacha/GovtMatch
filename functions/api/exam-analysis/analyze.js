import { getAuthenticatedActor } from '../../_shared/authMiddleware.js';
import { hmacSha256Hex, jsonResponse, sha256Hex, timingSafeEqual } from '../../_shared/security.js';
import { neonQuery } from '../../_shared/neonClient.js';
import { fetchApprovedResponseSheet } from '../../_shared/examAnalyzer/secureFetch.js';
import { getResponseSheetParser } from '../../_shared/examAnalyzer/parserRegistry.js';
import { validateParsedResponse } from '../../_shared/examAnalyzer/responseValidator.js';
import { scoreParsedResponse } from '../../_shared/examAnalyzer/scoringEngine.js';
import { validateExamConfig, createExamId } from '../../_shared/examAnalyzer/adminConfig.js';
import { resultFromSubmission } from '../../_shared/examAnalyzer/ownership.js';
import { allowExamRequest } from '../../_shared/examAnalyzer/rateLimit.js';

function noKeySummary(parsed) {
  const sections = new Map();
  let unattempted = 0;
  let unresolved = 0;
  for (const question of parsed.questions) {
    const section = sections.get(question.section_name) || { section_name: question.section_name, total_questions: 0, correct_count: 0, incorrect_count: 0, unattempted_count: 0, unresolved_count: 0, attempted_count: 0, accuracy: 0 };
    section.total_questions++;
    if (String(question.response_status).startsWith('UNANSWERED')) { section.unattempted_count++; unattempted++; }
    else { section.unresolved_count++; unresolved++; }
    sections.set(question.section_name, section);
  }
  return {
    total_questions: parsed.questions.length, correct_count: 0, incorrect_count: 0,
    unattempted_count: unattempted, unresolved_count: unresolved,
    attempted_count: 0, positive_marks: null, negative_marks: null, bonus_marks: null,
    raw_score: null, maximum_score: null, accuracy: null, attempt_percentage: 0,
    verification_status: 'NEEDS_ANSWER_KEY', answer_key_status: 'MISSING', sections: Array.from(sections.values()),
  };
}

function sameOrigin(request) {
  const origin = request.headers.get('Origin');
  if (!origin) return true;
  try { return new URL(origin).host === new URL(request.url).host; } catch { return false; }
}

export async function onRequestPost(context) {
  return analyzeRequest(context);
}

export async function analyzeRequest({ request, env, preParsed = null, resolvedExam = null, rateLimitChecked = false }) {
  const ip = request.headers.get('CF-Connecting-IP') || 'local';
  if (!rateLimitChecked && !await allowExamRequest(env,'analysis',ip,6,60000)) return jsonResponse({ error: 'RATE_LIMITED', message: 'Too many analyses. Please wait a minute and try again.' }, 429);
  if (!sameOrigin(request)) return jsonResponse({ error: 'CROSS_ORIGIN', message: 'This request is not allowed.' }, 403);
  if (!String(request.headers.get('Content-Type') || '').toLowerCase().includes('application/json')) return jsonResponse({ error: 'CONTENT_TYPE', message: 'Send the analysis request as JSON.' }, 415);
  let body;
  try { body = await request.json(); } catch { return jsonResponse({ error: 'BAD_REQUEST', message: 'Send valid JSON.' }, 400); }
  const actor = await getAuthenticatedActor(request, env);
  const examInstanceId = String(resolvedExam?.exam_instance_id || body.exam_instance_id || '').slice(0, 100);
  if (!examInstanceId || !body.response_sheet_url) return jsonResponse({ error: 'BAD_REQUEST', message: 'Choose an exam cycle and paste its response sheet URL.' }, 400);

  const selected = await neonQuery(env,
    `SELECT e.exam_id,e.slug,e.exam_name,e.parser_key,e.ranking_enabled,e.minimum_sample_size,
       i.exam_instance_id,i.recruitment_year,i.stage,i.expected_question_count,i.status AS instance_status
     FROM exam_instances i JOIN exams e ON e.exam_id=i.exam_id
     WHERE i.exam_instance_id=$1 AND i.status='ACTIVE' AND e.publication_status='PUBLISHED' LIMIT 1`, [examInstanceId]);
  const exam = selected.rows?.[0];
  if (!exam) return jsonResponse({ error: 'EXAM_NOT_FOUND', message: 'This exam cycle is not currently available.' }, 404);
  const disciplineId = String(resolvedExam?.discipline_id || body.discipline_id || '').slice(0, 100) || null;
  let disciplineInfo = null;
  if (disciplineId) {
    const validDiscipline = await neonQuery(env, 'SELECT discipline_id,discipline_name,branch_name,expected_question_count FROM exam_disciplines WHERE discipline_id=$1 AND exam_instance_id=$2 AND status=\'ACTIVE\' LIMIT 1', [disciplineId, examInstanceId]);
    if (!validDiscipline.rows?.length) return jsonResponse({ error: 'INVALID_DISCIPLINE', message: 'Choose a discipline for this exam cycle.' }, 400);
    disciplineInfo = validDiscipline.rows[0];
    if (validDiscipline.rows[0].expected_question_count) exam.expected_question_count = validDiscipline.rows[0].expected_question_count;
  }
  const shiftId = String(resolvedExam?.shift_id || body.shift_id || '').slice(0, 100) || null;
  let shiftInfo = null;
  if (shiftId) {
    const validShift = await neonQuery(env, 'SELECT shift_id,shift_name,exam_date,start_time FROM exam_shifts WHERE shift_id=$1 AND exam_instance_id=$2 AND status=\'ACTIVE\' LIMIT 1', [shiftId, examInstanceId]);
    if (!validShift.rows?.length) return jsonResponse({ error: 'INVALID_SHIFT', message: 'Choose an exam shift for this exam cycle.' }, 400);
    shiftInfo = validShift.rows[0];
  }

  const parserConfigResult = await neonQuery(env,
    `SELECT parser_key,enabled,usage_review_status,allowed_hostnames_json,allowed_url_prefixes_json
     FROM exam_parser_configs WHERE exam_id=$1 AND parser_key=$2 ORDER BY updated_at DESC LIMIT 1`, [exam.exam_id, exam.parser_key]);
  const parserConfig = parserConfigResult.rows?.[0];
  if (!parserConfig || !parserConfig.enabled || parserConfig.usage_review_status !== 'APPROVED') {
    return jsonResponse({ error: 'PARSER_UNAVAILABLE', message: 'Automated response sheet access is not approved for this exam. Use manual score entry instead.' }, 403);
  }
  const parser = getResponseSheetParser(parserConfig.parser_key);
  if (!parser) return jsonResponse({ error: 'UNSUPPORTED_FORMAT', message: 'This response sheet format is not supported yet.' }, 415);
  const asArray = (value) => Array.isArray(value) ? value : typeof value === 'string' ? JSON.parse(value || '[]') : [];
  let parsed = preParsed;
  try {
    if (!parsed) {
      const html = await fetchApprovedResponseSheet(body.response_sheet_url, {
        allowedHostnames: asArray(parserConfig.allowed_hostnames_json),
        allowedUrlPrefixes: asArray(parserConfig.allowed_url_prefixes_json),
      });
      parsed = parser(html);
    } else if (parsed.parser_key !== parserConfig.parser_key) {
      return jsonResponse({ error: 'PARSER_MISMATCH', message: 'The response sheet parser changed while this request was being checked. Please retry.' }, 409);
    }
  } catch (err) {
    await neonQuery(env,
      `INSERT INTO exam_analysis_events (event_id,event_type,metadata_json)
       VALUES ($1,'PARSER_FAILURE',$2::jsonb)`,
      [createExamId('event'), JSON.stringify({ exam_instance_id: examInstanceId, parser_key: parserConfig.parser_key, error_code: err.code || 'PARSER_FAILURE' })]
    ).catch(() => {});
    return jsonResponse({ error: err.code || 'PARSER_FAILURE', message: err.message || 'The response sheet could not be parsed.' }, err.status || 422, { 'Cache-Control': 'no-store' });
  }
  const validation = validateParsedResponse(parsed, exam.expected_question_count || null);
  if (!validation.ok) {
    await neonQuery(env,
      `INSERT INTO exam_analysis_events (event_id,event_type,metadata_json)
       VALUES ($1,'RESPONSE_VALIDATION_FAILURE',$2::jsonb)`,
      [createExamId('event'), JSON.stringify({ exam_instance_id: examInstanceId, parser_key: parserConfig.parser_key,
        parsed_question_count: parsed.questions.length, expected_question_count: exam.expected_question_count || null,
        error_count: validation.errors.length, unresolved_question_count: parsed.unresolved_questions || 0 })]
    ).catch(() => {});
  }
  const analysisMetadata = {
    exam_date: parsed.exam_date || body.exam_date || shiftInfo?.exam_date || '',
    exam_time: parsed.exam_time || shiftInfo?.start_time || '',
    shift_name: shiftInfo?.shift_name || parsed.shift_name || '',
    discipline_name: disciplineInfo
      ? [disciplineInfo.discipline_name, disciplineInfo.branch_name].filter(Boolean).join(' · ')
      : parsed.discipline_name || '',
    paper_language: String(body.paper_language || '').slice(0, 40),
    category: String(body.category || '').slice(0, 30),
  };

  const schemeRes = await neonQuery(env,
    `SELECT marking_scheme_id,scheme_json FROM exam_marking_schemes
     WHERE exam_instance_id=$1 AND (discipline_id IS NOT DISTINCT FROM $2 OR discipline_id IS NULL) AND status='ACTIVE'
     ORDER BY CASE WHEN discipline_id IS NOT DISTINCT FROM $2 THEN 0 ELSE 1 END,created_at DESC LIMIT 1`, [examInstanceId, disciplineId]);
  const keyRes = await neonQuery(env,
    `SELECT answer_key_version_id,version_label,answers_json,status FROM exam_answer_key_versions
     WHERE exam_instance_id=$1 AND (discipline_id IS NOT DISTINCT FROM $2 OR discipline_id IS NULL)
       AND (release_date IS NULL OR release_date<=CURRENT_DATE)
     ORDER BY CASE WHEN discipline_id IS NOT DISTINCT FROM $2 THEN 0 ELSE 1 END,created_at DESC LIMIT 1`, [examInstanceId, disciplineId]);
  const schemeRow = schemeRes.rows?.[0];
  const keyRow = keyRes.rows?.[0];
  if (!schemeRow) return jsonResponse({ error: 'MARKING_SCHEME_MISSING', message: 'The administrator has not configured a marking scheme for this exam.' }, 409);
  let scheme = typeof schemeRow.scheme_json === 'string' ? JSON.parse(schemeRow.scheme_json) : schemeRow.scheme_json;
  const customScheme = Boolean(body.custom_marking_scheme);
  if (customScheme) {
    try { scheme = validateExamConfig({ exam_name: 'Personal Calculation', slug: 'personal-calculation', recruitment_year: exam.recruitment_year, marking_scheme: body.custom_marking_scheme }).marking_scheme; }
    catch (err) { return jsonResponse({ error: err.code || 'INVALID_MARKING_SCHEME', message: err.message }, err.status || 400); }
  }
  const answerKey = keyRow ? {
    ...(typeof keyRow.answers_json === 'string' ? JSON.parse(keyRow.answers_json) : keyRow.answers_json),
    status: keyRow.status,
  } : null;
  let score;
  if (answerKey) score = scoreParsedResponse(parsed, answerKey, scheme);
  else score = noKeySummary(parsed);
  if (!validation.ok) {
    score.verification_status = 'NEEDS_VERIFICATION';
    score.raw_score = null;
  }
  if (customScheme && score.verification_status === 'VERIFIED') score.verification_status = 'CUSTOM_SCHEME';

  const precise = (value, field) => value?.[`${field}_unrounded`] ?? value?.[field] ?? null;
  const publicScore = { ...score };
  for (const field of ['raw_score', 'maximum_score', 'positive_marks', 'negative_marks', 'bonus_marks']) delete publicScore[`${field}_unrounded`];
  publicScore.sections = (score.sections || []).map((section) => {
    const clean = { ...section };
    for (const field of ['raw_score', 'maximum_score', 'positive_marks', 'negative_marks', 'bonus_marks']) delete clean[`${field}_unrounded`];
    return clean;
  });

  const wantsRank = body.ranking_consent === true;
  const wantsSave = body.save_consent === true && Boolean(actor);
  const hmacSecret = String(env.EXAM_ANALYSIS_HMAC_SECRET || '').trim();
  const hmacReady = hmacSecret.length >= 32;
  const fingerprint = wantsRank && parsed.candidate_id && hmacSecret
    ? (hmacReady ? await hmacSha256Hex(hmacSecret, `${examInstanceId}|${parsed.candidate_id.trim().toUpperCase()}`) : null)
    : null;
  const rankEligible = wantsRank && Boolean(exam.ranking_enabled && fingerprint && !customScheme && score.verification_status === 'VERIFIED' && keyRow);
  const persisted = Boolean(wantsSave || rankEligible);
  let submissionId = '';
  let accessToken = '';
  if (persisted) {
    submissionId = createExamId('submission');
    accessToken = crypto.randomUUID() + crypto.randomUUID().replace(/-/g, '');
    const accessHash = await sha256Hex(accessToken);
    const sectionRows = score.sections.map((section) => ({
      section_score_id: createExamId('section-score'), section_name: section.section_name,
      total_questions: section.total_questions, correct_count: section.correct_count,
      incorrect_count: section.incorrect_count, unattempted_count: section.unattempted_count,
      unresolved_count: section.unresolved_count, attempted_count: section.attempted_count,
      accuracy: section.accuracy || 0, positive_marks: precise(section, 'positive_marks') ?? 0,
      negative_marks: precise(section, 'negative_marks') ?? 0, bonus_marks: precise(section, 'bonus_marks') ?? 0,
      raw_score: precise(section, 'raw_score') ?? 0, maximum_score: precise(section, 'maximum_score') ?? 0,
      analysis_json: { wrong_question_numbers: section.wrong_question_numbers || [], unattempted_question_numbers: section.unattempted_question_numbers || [] },
    }));
    const inserted = await neonQuery(env,
      `WITH inserted AS (
         INSERT INTO exam_submissions (submission_id,user_id,access_token_hash,exam_id,exam_instance_id,shift_id,discipline_id,answer_key_version_id,marking_scheme_id,candidate_fingerprint,total_questions,correct_count,incorrect_count,unattempted_count,unresolved_count,attempted_count,positive_marks,negative_marks,bonus_marks,raw_score,maximum_score,accuracy,optional_category,horizontal_category,verification_status,ranking_consent,save_consent,analysis_json)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20,$21,$22,$23,$24,$25,$26,$27,$28::jsonb)
         ON CONFLICT DO NOTHING RETURNING submission_id
       ), section_rows AS (
         INSERT INTO exam_section_scores (section_score_id,submission_id,section_name,total_questions,correct_count,incorrect_count,unattempted_count,unresolved_count,attempted_count,accuracy,positive_marks,negative_marks,bonus_marks,raw_score,maximum_score,analysis_json)
         SELECT s.section_score_id,i.submission_id,s.section_name,s.total_questions,s.correct_count,s.incorrect_count,s.unattempted_count,s.unresolved_count,s.attempted_count,s.accuracy,s.positive_marks,s.negative_marks,s.bonus_marks,s.raw_score,s.maximum_score,s.analysis_json
         FROM inserted i CROSS JOIN jsonb_to_recordset($29::jsonb) AS s(
           section_score_id text,section_name text,total_questions integer,correct_count integer,incorrect_count integer,
           unattempted_count integer,unresolved_count integer,attempted_count integer,accuracy numeric,positive_marks numeric,
           negative_marks numeric,bonus_marks numeric,raw_score numeric,maximum_score numeric,analysis_json jsonb)
         RETURNING section_score_id
       ) SELECT submission_id FROM inserted`,
      [submissionId, wantsSave ? actor?.user_id || null : null, accessHash, exam.exam_id, examInstanceId, shiftId, disciplineId,
        keyRow?.answer_key_version_id || null, schemeRow.marking_scheme_id,
        rankEligible ? fingerprint : null, score.total_questions, score.correct_count, score.incorrect_count,
        score.unattempted_count, score.unresolved_count, score.attempted_count, precise(score, 'positive_marks'),
        precise(score, 'negative_marks'), precise(score, 'bonus_marks'), validation.ok ? precise(score, 'raw_score') : null,
        precise(score, 'maximum_score'), score.accuracy,
        body.category === 'Prefer not to disclose' ? '' : String(body.category || '').slice(0, 30),
        String(body.horizontal_category || '').slice(0, 30), score.verification_status,
        rankEligible, wantsSave, JSON.stringify({ sections: publicScore.sections, question_results: score.question_results || [], score_decimals: score.score_decimals || 2, scheme, key_status: keyRow?.status || 'MISSING', key_version_label: keyRow?.version_label || '', parser_key: parsed.parser_key, metadata: analysisMetadata }), JSON.stringify(sectionRows)]);
    if (!inserted.rows?.length) {
      if (rankEligible) {
        const previous = await neonQuery(env,
          `SELECT s.*,e.exam_name,e.slug,e.minimum_sample_size,e.ranking_enabled,i.recruitment_year,i.stage
           FROM exam_submissions s JOIN exams e ON e.exam_id=s.exam_id
           JOIN exam_instances i ON i.exam_instance_id=s.exam_instance_id
           WHERE s.exam_instance_id=$1 AND s.discipline_id IS NOT DISTINCT FROM $2
             AND s.answer_key_version_id=$3 AND s.candidate_fingerprint=$4 LIMIT 1`,
          [examInstanceId,disciplineId,keyRow.answer_key_version_id,fingerprint]);
        const previousRow=previous.rows?.[0];
        const guestToken=String(body.previous_access_token||'');
        const tokenMatches=previousRow?.access_token_hash&&guestToken&&timingSafeEqual(await sha256Hex(guestToken),previousRow.access_token_hash);
        const sameOwner=actor?.user_id&&previousRow?.user_id===actor.user_id;
        if (previousRow && (sameOwner||tokenMatches)) {
          const data=resultFromSubmission(previousRow);
          return jsonResponse({ data: { ...data, exam_instance_id:examInstanceId, persisted: true, privacy: { ranking_consent: data.ranking_consent, saved_to_account: data.saved_to_account } }, message: 'This response sheet was already counted. Your existing result is open.' }, 200, { 'Cache-Control': 'private, no-store', 'X-Robots-Tag': 'noindex, nofollow' });
        }
      }
      return jsonResponse({ error: 'DUPLICATE_SUBMISSION', message: 'This response sheet has already been counted. This repeat analysis did not change the participant count.' }, 409);
    }
  }

  return jsonResponse({ data: {
    exam: { exam_name: exam.exam_name, recruitment_year: exam.recruitment_year, stage: exam.stage, slug: exam.slug },
    exam_instance_id: examInstanceId,
    metadata: analysisMetadata,
    score: publicScore,
    answer_key_version: keyRow ? { version_label: keyRow.version_label, status: keyRow.status } : { status: 'MISSING' },
    verification: { status: score.verification_status, parser_status: validation.verification_status, errors: validation.errors, rank_eligible: rankEligible,
      rank_unavailable_reason: wantsRank && !rankEligible ? (!hmacReady ? 'Ranking is not configured for this exam yet.' : !parsed.candidate_id ? 'The response sheet did not contain a usable candidate identifier for duplicate prevention.' : 'This score is not eligible for verified rankings.') : '' },
    persisted, submission_id: submissionId || null, access_token: accessToken || null,
    privacy: { ranking_consent: rankEligible, saved_to_account: wantsSave },
  } }, 200, { 'Cache-Control': 'private, no-store', 'X-Robots-Tag': 'noindex, nofollow' });
}
