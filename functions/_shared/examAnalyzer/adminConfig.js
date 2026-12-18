import { neonQuery } from '../neonClient.js';
import { rational } from './scoringEngine.js';
import { listBuiltInParsers } from './parserRegistry.js';

export function createExamId(prefix) {
  return `${prefix}_${crypto.randomUUID().replace(/-/g, '').slice(0, 18)}`;
}

function canonicalJson(value) {
  if (Array.isArray(value)) return value.map(canonicalJson);
  if (value && typeof value === 'object') {
    return Object.fromEntries(Object.keys(value).sort().map((key) => [key, canonicalJson(value[key])]));
  }
  return value;
}

function optionalCount(value, label, maximum = 10000) {
  if (value === undefined || value === null || value === '') return null;
  const count = Number(value);
  if (!Number.isSafeInteger(count) || count < 1 || count > maximum) {
    throw Object.assign(new Error(`${label} must be a whole number between 1 and ${maximum}.`), { status: 400, code: 'INVALID_EXAM_COUNT' });
  }
  return count;
}

function isIsoDate(value) {
  const text = String(value || '').trim();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(text)) return false;
  const date = new Date(`${text}T00:00:00Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === text;
}

export function validateExamConfig(input = {}) {
  const examName = String(input.exam_name || '').trim().slice(0, 180);
  const slug = String(input.slug || '').trim().toLowerCase();
  const year = Number(input.recruitment_year);
  if (!examName || !/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(slug)) throw Object.assign(new Error('Enter an exam name and a lowercase URL slug.'), { status: 400, code: 'INVALID_EXAM' });
  if (!Number.isInteger(year) || year < 2000 || year > 2200) throw Object.assign(new Error('Enter a valid recruitment year.'), { status: 400, code: 'INVALID_YEAR' });
  const officialPageUrl = String(input.official_page_url || '').trim();
  if (officialPageUrl) {
    let url;
    try { url = new URL(officialPageUrl); } catch { throw Object.assign(new Error('Official exam links must be valid HTTPS URLs.'), { status: 400, code: 'INVALID_OFFICIAL_URL' }); }
    if (url.protocol !== 'https:' || url.username || url.password) throw Object.assign(new Error('Official exam links must be valid HTTPS URLs.'), { status: 400, code: 'INVALID_OFFICIAL_URL' });
  }
  const allowedHostnames = Array.isArray(input.allowed_hostnames) ? input.allowed_hostnames.map((host) => String(host).trim().toLowerCase().replace(/\.$/, '')) : [];
  if (allowedHostnames.some((host) => !/^(?=.{1,253}$)[a-z0-9](?:[a-z0-9-]*[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]*[a-z0-9])?)+$/.test(host))) {
    throw Object.assign(new Error('Use plain public hostnames in the provider allowlist.'), { status: 400, code: 'INVALID_PROVIDER_HOST' });
  }
  const prefixes = Array.isArray(input.allowed_url_prefixes) ? input.allowed_url_prefixes.map((value) => String(value).trim()) : [];
  if (prefixes.some((prefix) => !prefix.startsWith('/') || prefix.includes('..') || prefix.includes('\\'))) {
    throw Object.assign(new Error('Provider URL paths must be safe absolute path prefixes.'), { status: 400, code: 'INVALID_PROVIDER_PATH' });
  }
  const disciplines = Array.isArray(input.disciplines) ? input.disciplines.slice(0, 40) : [];
  const disciplineOptions = disciplines.length ? disciplines : [{ discipline_name: 'General' }];
  const validateDisciplineReference = (item, label) => {
    const requestedId = String(item.discipline_id || '').trim();
    const requestedName = String(item.discipline_name || '').trim();
    const requestedBranch = String(item.branch_name || '').trim();
    const requestedPaper = String(item.paper_name || '').trim();
    if (!requestedId && !requestedName && !requestedBranch && !requestedPaper) return;
    const matches = disciplineOptions.filter((discipline) =>
      (!requestedId || String(discipline.discipline_id || '').trim() === requestedId)
      && (!requestedName || String(discipline.discipline_name || discipline.name || '').trim() === requestedName)
      && (!requestedBranch || String(discipline.branch_name || '').trim() === requestedBranch)
      && (!requestedPaper || String(discipline.paper_name || '').trim() === requestedPaper));
    if (!matches.length) throw Object.assign(new Error(`${label} refers to a discipline that is not configured for this exam.`), { status: 400, code: 'UNKNOWN_EXAM_DISCIPLINE' });
    if (matches.length > 1) throw Object.assign(new Error(`${label} must include a discipline ID or enough branch and paper details to identify one discipline.`), { status: 400, code: 'AMBIGUOUS_EXAM_DISCIPLINE' });
  };
  const scheme = input.marking_scheme && typeof input.marking_scheme === 'object' ? input.marking_scheme : null;
  if (scheme) {
    validateMarkingScheme(scheme);
    validateDisciplineReference({ discipline_name: input.discipline_name, branch_name: input.branch_name, paper_name: input.paper_name }, 'The marking scheme');
  }
  const markingSchemes = Array.isArray(input.marking_schemes) ? input.marking_schemes.slice(0, 40) : [];
  for (const item of markingSchemes) {
    validateDisciplineReference(item, 'A marking scheme');
    const config = item?.scheme || item?.scheme_json || item?.marking_scheme;
    if (!config || typeof config !== 'object') throw Object.assign(new Error('Each discipline marking scheme needs a scheme object.'), { status: 400, code: 'INVALID_MARKING_SCHEME' });
    validateMarkingScheme(config);
  }
  const answerKeys = Array.isArray(input.answer_keys) ? input.answer_keys.slice(0, 40) : [];
  for (const item of answerKeys) {
    validateDisciplineReference(item, 'An answer key');
    const config = item?.answers || item?.answer_key || item?.answers_json;
    if (!config || typeof config !== 'object' || Array.isArray(config)) throw Object.assign(new Error('Each answer key needs an answers object.'), { status: 400, code: 'INVALID_ANSWER_KEY' });
    if (Object.keys(config.answers || config.sections || config).length > 10000) throw Object.assign(new Error('An answer key contains too many entries.'), { status: 400, code: 'ANSWER_KEY_TOO_LARGE' });
    if (item.release_date && !isIsoDate(item.release_date)) throw Object.assign(new Error('Answer-key release dates must use a valid YYYY-MM-DD date.'), { status: 400, code: 'INVALID_KEY_RELEASE_DATE' });
  }
  if (input.answer_key_release_date && !isIsoDate(input.answer_key_release_date)) throw Object.assign(new Error('Answer-key release dates must use a valid YYYY-MM-DD date.'), { status: 400, code: 'INVALID_KEY_RELEASE_DATE' });
  const parserKey = String(input.parser_key || '').trim();
  if (parserKey && !listBuiltInParsers().includes(parserKey)) throw Object.assign(new Error('This parser is not installed and validated. Choose a supported built-in parser.'), { status: 400, code: 'UNSUPPORTED_PARSER' });
  if (parserKey && input.parser_enabled === true && String(input.parser_usage_review_status || '').toUpperCase() === 'APPROVED' && (!allowedHostnames.length || !prefixes.length)) {
    throw Object.assign(new Error('Automated access needs at least one exact approved hostname and one approved response-sheet path prefix.'), { status: 400, code: 'INCOMPLETE_PROVIDER_ALLOWLIST' });
  }
  const normalisationMethod = input.normalisation_method && typeof input.normalisation_method === 'object' ? input.normalisation_method : {};
  const expectedQuestionCount = optionalCount(input.expected_question_count, 'Expected question count');
  const maximumMarks = input.maximum_marks === undefined || input.maximum_marks === null || input.maximum_marks === '' ? null : Number(input.maximum_marks);
  if (maximumMarks !== null && (!Number.isFinite(maximumMarks) || maximumMarks < 0 || maximumMarks > 1000000)) {
    throw Object.assign(new Error('Maximum marks must be between 0 and 1,000,000.'), { status: 400, code: 'INVALID_MAXIMUM_MARKS' });
  }
  for (const discipline of disciplines) optionalCount(discipline.expected_question_count, 'Discipline question count');
  const sections = Array.isArray(input.sections) ? input.sections.slice(0, 80) : [];
  for (const section of sections) {
    validateDisciplineReference(section, 'A section');
    if (String(section.section_name || section.name || '').trim().length > 120) {
      throw Object.assign(new Error('Section names are limited to 120 characters.'), { status: 400, code: 'INVALID_SECTION' });
    }
    optionalCount(section.question_count, 'Section question count');
  }
  const shifts = Array.isArray(input.shifts) ? input.shifts.slice(0, 80) : [];
  for (const shift of shifts) {
    const shiftDate = String(shift.exam_date || '').trim();
    if (shiftDate && !isIsoDate(shiftDate)) {
      throw Object.assign(new Error('Shift dates must use a valid YYYY-MM-DD date.'), { status: 400, code: 'INVALID_SHIFT_DATE' });
    }
  }
  const answerKey = input.answer_key && typeof input.answer_key === 'object' ? input.answer_key : null;
  if (answerKey && Object.keys(answerKey.answers || answerKey.sections || answerKey).length > 10000) {
    throw Object.assign(new Error('The answer key contains too many entries.'), { status: 400, code: 'ANSWER_KEY_TOO_LARGE' });
  }
  if (answerKey) validateDisciplineReference({ discipline_name: input.discipline_name, branch_name: input.branch_name, paper_name: input.paper_name }, 'The answer key');
  return {
    ...input,
    exam_name: examName,
    slug,
    recruitment_year: year,
    official_page_url: officialPageUrl,
    parser_key: parserKey,
    marking_schemes: markingSchemes,
    answer_keys: answerKeys,
    expected_question_count: expectedQuestionCount,
    maximum_marks: maximumMarks,
    normalisation_method: normalisationMethod,
    allowed_hostnames: Array.from(new Set(allowedHostnames)),
    allowed_url_prefixes: Array.from(new Set(prefixes)),
    marking_scheme: scheme,
    answer_key: answerKey,
  };
}

function validateMarkingScheme(scheme) {
  const validateMarks = (value, label) => {
    const parsed = rational(value ?? 0);
    if (parsed.n < 0n || parsed.n > 10000n * parsed.d) throw Object.assign(new Error(`${label} must be between 0 and 10,000.`), { status: 400, code: 'INVALID_MARKING_SCHEME' });
  };
  validateMarks(scheme.marks_per_correct ?? scheme.default?.marks_per_correct ?? 1, 'Marks per correct answer');
  validateMarks(scheme.negative_marking ?? scheme.default?.negative_marking ?? 0, 'Negative marks');
  for (const [section, config] of Object.entries(scheme.sections || {})) {
    if (section.length > 120) throw Object.assign(new Error('Section names are limited to 120 characters.'), { status: 400, code: 'INVALID_MARKING_SCHEME' });
    validateMarks(config.marks_per_correct ?? scheme.marks_per_correct ?? 1, 'Section marks');
    validateMarks(config.negative_marking ?? scheme.negative_marking ?? 0, 'Section negative marks');
  }
}

export async function saveExamConfig(env, body, actor, examId = createExamId('exam')) {
  const config = validateExamConfig(body);
  const now = new Date().toISOString();
  const instanceId = String(config.exam_instance_id || createExamId('instance'));
  await neonQuery(env,
    `INSERT INTO exams (exam_id,slug,exam_name,organisation_name,recruitment_year,official_page_url,stage,normalisation_method_json,description,seo_title,meta_description,parser_key,allowed_hostnames_json,allowed_url_prefixes_json,ranking_enabled,minimum_sample_size,publication_status,created_by,created_at,updated_at)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8::jsonb,$9,$10,$11,$12,$13::jsonb,$14::jsonb,$15,$16,$17,$18,$19,$19)
     ON CONFLICT (exam_id) DO UPDATE SET slug=EXCLUDED.slug,exam_name=EXCLUDED.exam_name,organisation_name=EXCLUDED.organisation_name,
       recruitment_year=EXCLUDED.recruitment_year,official_page_url=EXCLUDED.official_page_url,stage=EXCLUDED.stage,description=EXCLUDED.description,
       normalisation_method_json=EXCLUDED.normalisation_method_json,
       seo_title=EXCLUDED.seo_title,meta_description=EXCLUDED.meta_description,parser_key=EXCLUDED.parser_key,
       allowed_hostnames_json=EXCLUDED.allowed_hostnames_json,allowed_url_prefixes_json=EXCLUDED.allowed_url_prefixes_json,
       ranking_enabled=EXCLUDED.ranking_enabled,minimum_sample_size=EXCLUDED.minimum_sample_size,
       publication_status=EXCLUDED.publication_status,updated_at=EXCLUDED.updated_at`,
    [examId, config.slug, config.exam_name, String(config.organisation_name || '').slice(0, 180), config.recruitment_year,
      config.official_page_url, String(config.stage || '').slice(0, 80), JSON.stringify(config.normalisation_method), String(config.description || '').slice(0, 1200),
      String(config.seo_title || '').slice(0, 180), String(config.meta_description || '').slice(0, 320),
      String(config.parser_key || '').slice(0, 80), JSON.stringify(config.allowed_hostnames), JSON.stringify(config.allowed_url_prefixes),
      Boolean(config.ranking_enabled), Math.max(10, Math.min(100000, Number(config.minimum_sample_size) || 10)),
      String(config.publication_status || 'DRAFT').toUpperCase() === 'PUBLISHED' ? 'PUBLISHED' : 'DRAFT', actor.user_id, now]);

  const instanceRes = await neonQuery(env,
    `INSERT INTO exam_instances (exam_instance_id,exam_id,recruitment_year,stage,status,expected_question_count,maximum_marks)
     VALUES ($1,$2,$3,$4,'ACTIVE',$5,$6)
     ON CONFLICT (exam_id,recruitment_year,stage) DO UPDATE SET expected_question_count=EXCLUDED.expected_question_count,maximum_marks=EXCLUDED.maximum_marks,status='ACTIVE',updated_at=now()
     RETURNING exam_instance_id`,
    [instanceId, examId, config.recruitment_year, String(config.stage || ''), Number(config.expected_question_count) || null, Number(config.maximum_marks) || null]);
  const savedInstanceId = instanceRes.rows?.[0]?.exam_instance_id || instanceId;

  const savedDisciplines = [];
  const configuredDisciplines = Array.isArray(config.disciplines) && config.disciplines.length
    ? config.disciplines : [{ discipline_name: 'General' }];
  for (const item of configuredDisciplines.slice(0, 40)) {
    const name = String(item.discipline_name || item.name || '').trim().slice(0, 120);
    if (!name) continue;
    const id = String(item.discipline_id || createExamId('discipline'));
    const res = await neonQuery(env,
      `INSERT INTO exam_disciplines (discipline_id,exam_instance_id,discipline_name,branch_name,paper_name,expected_question_count,status)
       VALUES ($1,$2,$3,$4,$5,$6,'ACTIVE')
       ON CONFLICT (exam_instance_id,discipline_name,branch_name,paper_name) DO UPDATE SET expected_question_count=EXCLUDED.expected_question_count,status='ACTIVE'
       RETURNING discipline_id,discipline_name,branch_name,paper_name`,
      [id, savedInstanceId, name, String(item.branch_name || '').slice(0, 120), String(item.paper_name || '').slice(0, 120), Number(item.expected_question_count) || null]);
    savedDisciplines.push(res.rows?.[0]);
  }
  const activeDisciplineIds=savedDisciplines.map((item)=>item?.discipline_id).filter(Boolean);
  await neonQuery(env,
    `UPDATE exam_disciplines SET status='INACTIVE' WHERE exam_instance_id=$1 AND NOT (discipline_id=ANY($2::text[]))`,
    [savedInstanceId,activeDisciplineIds]);

  const disciplineId = savedDisciplines.find((item) => item?.discipline_name === String(config.discipline_name || ''))?.discipline_id
    || savedDisciplines[0]?.discipline_id || null;
  const findSavedDiscipline = (item) => {
    const requestedId = String(item.discipline_id || '').trim();
    const requestedName = String(item.discipline_name || '').trim();
    const requestedBranch = String(item.branch_name || '').trim();
    const requestedPaper = String(item.paper_name || '').trim();
    if (!requestedId && !requestedName && !requestedBranch && !requestedPaper) return null;
    const matches = savedDisciplines.filter((discipline) =>
      (!requestedId || String(discipline?.discipline_id || '').trim() === requestedId)
      && (!requestedName || String(discipline?.discipline_name || '').trim() === requestedName)
      && (!requestedBranch || String(discipline?.branch_name || '').trim() === requestedBranch)
      && (!requestedPaper || String(discipline?.paper_name || '').trim() === requestedPaper));
    if (matches.length !== 1) throw Object.assign(new Error('Choose a unique, configured discipline for each section, marking scheme, and answer key.'), { status: 400, code: matches.length ? 'AMBIGUOUS_EXAM_DISCIPLINE' : 'UNKNOWN_EXAM_DISCIPLINE' });
    return matches[0];
  };
  const sectionConfigs=(Array.isArray(config.sections) ? config.sections : []).slice(0, 80);
  const existingSectionScopes = await neonQuery(env,
    'SELECT DISTINCT discipline_id FROM exam_sections WHERE exam_instance_id=$1', [savedInstanceId]);
  const sectionGroups = new Map();
  for (const item of sectionConfigs) {
    const matchingDiscipline = findSavedDiscipline(item);
    const sectionDisciplineId = matchingDiscipline?.discipline_id || disciplineId;
    const names = sectionGroups.get(sectionDisciplineId || '') || [];
    const name = String(item.section_name || item.name || '').trim().slice(0, 120);
    if (name) names.push(name);
    sectionGroups.set(sectionDisciplineId || '', names);
  }
  const scopeIds = new Set([...(existingSectionScopes.rows || []).map((item) => item.discipline_id || ''), ...sectionGroups.keys()]);
  for (const scopeId of scopeIds) {
    await neonQuery(env,
      'DELETE FROM exam_sections WHERE exam_instance_id=$1 AND discipline_id IS NOT DISTINCT FROM $2 AND NOT (section_name=ANY($3::text[]))',
      [savedInstanceId, scopeId || null, sectionGroups.get(scopeId) || []]);
  }
  for (const item of sectionConfigs) {
    const name = String(item.section_name || item.name || '').trim().slice(0, 120);
    if (!name) continue;
    const sectionDisciplineId = findSavedDiscipline(item)?.discipline_id || disciplineId;
    await neonQuery(env,
      `INSERT INTO exam_sections (section_id,exam_instance_id,discipline_id,section_name,section_order,question_count)
       VALUES ($1,$2,$3,$4,$5,$6)
       ON CONFLICT (exam_instance_id,discipline_id,section_name) DO UPDATE SET section_order=EXCLUDED.section_order,question_count=EXCLUDED.question_count`,
      [String(item.section_id || createExamId('section')), savedInstanceId, sectionDisciplineId || null, name,
        Number(item.section_order) || 0, Number(item.question_count) || null]);
  }
  const shiftConfigs=(Array.isArray(config.shifts) ? config.shifts : []).slice(0, 80);
  const savedShiftIds=[];
  for (const item of shiftConfigs) {
    const name = String(item.shift_name || item.name || '').trim().slice(0, 100);
    if (!name) continue;
    const res = await neonQuery(env,
      `INSERT INTO exam_shifts (shift_id,exam_instance_id,shift_name,exam_date,start_time,end_time,status)
       VALUES ($1,$2,$3,$4,$5,$6,'ACTIVE')
       ON CONFLICT (exam_instance_id,shift_name,exam_date) DO UPDATE SET start_time=EXCLUDED.start_time,end_time=EXCLUDED.end_time,status='ACTIVE' RETURNING shift_id`,
      [String(item.shift_id || createExamId('shift')), savedInstanceId, name, item.exam_date || null,
        String(item.start_time || ''), String(item.end_time || '')]);
    if (res.rows?.[0]?.shift_id) savedShiftIds.push(res.rows[0].shift_id);
  }
  await neonQuery(env,
    'UPDATE exam_shifts SET status=\'INACTIVE\' WHERE exam_instance_id=$1 AND NOT (shift_id=ANY($2::text[]))',
    [savedInstanceId,savedShiftIds]);
  const schemeConfigs = config.marking_schemes.length ? config.marking_schemes.map((item) => ({
    discipline_id: String(item.discipline_id || ''),
    discipline_name: String(item.discipline_name || ''),
    branch_name: String(item.branch_name || ''),
    paper_name: String(item.paper_name || ''),
    version_label: String(item.version_label || 'v1'),
    scheme: item.scheme || item.scheme_json || item.marking_scheme,
  })) : config.marking_scheme ? [{ discipline_name: String(config.discipline_name || ''), branch_name: String(config.branch_name || ''), paper_name: String(config.paper_name || ''), version_label: String(config.marking_scheme_version || 'v1'), scheme: config.marking_scheme }] : [];
  const markingSchemeIds = [];
  for (const item of schemeConfigs) {
    const itemDisciplineId = findSavedDiscipline(item)?.discipline_id || disciplineId;
    const id = createExamId('scheme');
    const res = await neonQuery(env,
      `INSERT INTO exam_marking_schemes (marking_scheme_id,exam_instance_id,discipline_id,version_label,scheme_json,status,created_by)
       VALUES ($1,$2,$3,$4,$5::jsonb,'ACTIVE',$6)
       ON CONFLICT (exam_instance_id,discipline_id,version_label) DO NOTHING
       RETURNING marking_scheme_id`,
      [id,savedInstanceId,itemDisciplineId,item.version_label,JSON.stringify(item.scheme),actor.user_id]);
    const found = res.rows?.[0]?.marking_scheme_id || (await neonQuery(env,
      'SELECT marking_scheme_id FROM exam_marking_schemes WHERE exam_instance_id=$1 AND discipline_id IS NOT DISTINCT FROM $2 AND version_label=$3',
      [savedInstanceId,itemDisciplineId,item.version_label])).rows?.[0]?.marking_scheme_id || id;
    markingSchemeIds.push(found);
  }
  const keyConfigs = config.answer_keys.length ? config.answer_keys.map((item) => ({
    discipline_id: String(item.discipline_id || ''),
    discipline_name: String(item.discipline_name || ''),
    branch_name: String(item.branch_name || ''),
    paper_name: String(item.paper_name || ''),
    version_label: String(item.version_label || 'v1'),
    answers: item.answers || item.answer_key || item.answers_json,
    source_url: item.source_url || '',
    status: String(item.status || 'PROVISIONAL').toUpperCase(),
    release_date: item.release_date || '',
  })) : config.answer_key ? [{
    discipline_name: String(config.discipline_name || ''),
    branch_name: String(config.branch_name || ''),
    paper_name: String(config.paper_name || ''),
    version_label: String(config.answer_key_version || 'v1'),
    answers: config.answer_key,
    source_url: config.answer_key_source_url || '',
    status: String(config.answer_key_status || 'PROVISIONAL').toUpperCase(),
    release_date: config.answer_key_release_date || '',
  }] : [];
  const answerKeyVersionIds = [];
  for (const item of keyConfigs) {
    const itemDisciplineId = findSavedDiscipline(item)?.discipline_id || disciplineId;
    const id = createExamId('answerkey');
    const keyStatus = item.status === 'FINAL' ? 'FINAL' : 'PROVISIONAL';
    const releaseDate = /^\d{4}-\d{2}-\d{2}$/.test(String(item.release_date)) ? item.release_date : null;
    const versionLabel = String(item.version_label || 'v1').trim().slice(0, 80) || 'v1';
    const existingKeyRes = await neonQuery(env,
      'SELECT answer_key_version_id,answers_json,status FROM exam_answer_key_versions WHERE exam_instance_id=$1 AND discipline_id IS NOT DISTINCT FROM $2 AND version_label=$3 LIMIT 1',
      [savedInstanceId,itemDisciplineId,versionLabel]);
    const existingKey = existingKeyRes.rows?.[0];
    let isNew = false;
    let keyId = id;
    if (existingKey) {
      const existingAnswers = typeof existingKey.answers_json === 'string' ? JSON.parse(existingKey.answers_json) : existingKey.answers_json;
      if (JSON.stringify(canonicalJson(existingAnswers)) !== JSON.stringify(canonicalJson(item.answers))) {
        throw Object.assign(new Error(`Answer-key version ${versionLabel} is already saved. Use a new version label for corrected answers.`), { status: 409, code: 'ANSWER_KEY_VERSION_IMMUTABLE' });
      }
      keyId = existingKey.answer_key_version_id;
      if (existingKey.status !== 'FINAL' && keyStatus === 'FINAL') {
        await neonQuery(env,
          `UPDATE exam_answer_key_versions SET status='FINAL',release_date=COALESCE($2::date,release_date),
             published_at=COALESCE(published_at,now()),source_url=CASE WHEN $3<>'' THEN $3 ELSE source_url END
           WHERE answer_key_version_id=$1`,
          [keyId,releaseDate,String(item.source_url||'').slice(0,1000)]);
        isNew = true;
      }
    } else {
      const res = await neonQuery(env,
        `INSERT INTO exam_answer_key_versions (answer_key_version_id,exam_instance_id,discipline_id,version_label,answers_json,source_url,status,release_date,published_at,created_by)
         VALUES ($1,$2,$3,$4,$5::jsonb,$6,$7,$8::date,CASE WHEN $7='FINAL' THEN now() ELSE NULL END,$9)
         ON CONFLICT (exam_instance_id,discipline_id,version_label) DO NOTHING RETURNING answer_key_version_id`,
        [id,savedInstanceId,itemDisciplineId,versionLabel,JSON.stringify(item.answers),String(item.source_url||'').slice(0,1000),keyStatus,releaseDate,actor.user_id]);
      isNew = Boolean(res.rows?.length);
      keyId = res.rows?.[0]?.answer_key_version_id || (await neonQuery(env,
        'SELECT answer_key_version_id FROM exam_answer_key_versions WHERE exam_instance_id=$1 AND discipline_id IS NOT DISTINCT FROM $2 AND version_label=$3',
        [savedInstanceId,itemDisciplineId,versionLabel])).rows?.[0]?.answer_key_version_id || id;
    }
    answerKeyVersionIds.push(keyId);
    if (isNew && String(config.publication_status || '').toUpperCase() === 'PUBLISHED') {
      const examUrl = `/marks-calculator/${config.slug}/`;
      await neonQuery(env,
        `INSERT INTO email_queue (queue_id,user_id,email_type,job_ids_json,deduplication_key,scheduled_at,priority,processing_status,retry_count,created_at)
         SELECT 'EXAMKEY_' || SUBSTRING(MD5(s.user_id || $1),1,24),s.user_id,'EXAM_ANSWER_KEY_UPDATE',
           JSONB_BUILD_ARRAY(JSONB_BUILD_OBJECT('exam_name',$2,'recruitment_year',$3,'stage',$4,'version_label',$5,'key_status',$6,'exam_url',$7,'exam_instance_id',$8))::text,
           'EXAM_KEY_UPDATE:' || $1 || ':' || s.user_id,GREATEST(NOW(),COALESCE($9::date,NOW()::date)::timestamp)::text,2,'PENDING',0,NOW()::text
         FROM exam_update_subscriptions s JOIN users u ON u.user_id=s.user_id
         WHERE s.exam_instance_id=$8 AND s.active=TRUE AND u.account_status='ACTIVE'
         ON CONFLICT (deduplication_key) DO NOTHING`,
        [keyId,config.exam_name,config.recruitment_year,String(config.stage||''),item.version_label,keyStatus,examUrl,savedInstanceId,releaseDate]);
    }
  }
  if (config.parser_key) {
    const approved = String(config.parser_usage_review_status || '').toUpperCase() === 'APPROVED';
    await neonQuery(env,
      'UPDATE exam_parser_configs SET enabled=FALSE,usage_review_status=\'PENDING\',updated_at=now() WHERE exam_id=$1 AND parser_key<>$2',
      [examId,config.parser_key]);
    const parserConfigId = createExamId('parsercfg');
    await neonQuery(env,
      `INSERT INTO exam_parser_configs (parser_config_id,exam_id,parser_key,parser_version,enabled,allowed_hostnames_json,allowed_url_prefixes_json,usage_review_status,updated_by,updated_at)
       VALUES ($1,$2,$3,'1',$4,$5::jsonb,$6::jsonb,$7,$8,now())
       ON CONFLICT (exam_id,parser_key,parser_version) DO UPDATE SET enabled=EXCLUDED.enabled,allowed_hostnames_json=EXCLUDED.allowed_hostnames_json,
       allowed_url_prefixes_json=EXCLUDED.allowed_url_prefixes_json,usage_review_status=EXCLUDED.usage_review_status,updated_by=EXCLUDED.updated_by,updated_at=now()`,
      [parserConfigId, examId, config.parser_key, Boolean(config.parser_enabled && approved), JSON.stringify(config.allowed_hostnames),
        JSON.stringify(config.allowed_url_prefixes), approved ? 'APPROVED' : 'PENDING', actor.user_id]);
  } else {
    await neonQuery(env,
      'UPDATE exam_parser_configs SET enabled=FALSE,usage_review_status=\'PENDING\',updated_at=now() WHERE exam_id=$1',
      [examId]);
  }
  return { exam_id: examId, exam_instance_id: savedInstanceId, marking_scheme_ids: markingSchemeIds, answer_key_version_ids: answerKeyVersionIds, disciplines: savedDisciplines };
}
