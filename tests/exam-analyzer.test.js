import test from 'node:test';
import assert from 'node:assert/strict';
import { parseDigialmResponseSheet } from '../functions/_shared/examAnalyzer/parsers/digialm.js';
import { validateParsedResponse } from '../functions/_shared/examAnalyzer/responseValidator.js';
import { scoreParsedResponse } from '../functions/_shared/examAnalyzer/scoringEngine.js';
import { competitionRanks, percentileCume } from '../functions/_shared/examAnalyzer/ranking.js';
import { fetchApprovedResponseSheet, validateResponseSheetUrl } from '../functions/_shared/examAnalyzer/secureFetch.js';
import { validateExamConfig } from '../functions/_shared/examAnalyzer/adminConfig.js';
import { CIL_MT_COUNTS, makeCilMtResponseSheet, makeSmallResponseSheet } from './fixtures/cil-mt-response.fixture.js';

test('synthetic CIL MT response sheet parses all 200 sectioned questions and scores 130/200', () => {
  const parsed = parseDigialmResponseSheet(makeCilMtResponseSheet());
  const validation = validateParsedResponse(parsed, CIL_MT_COUNTS.total);
  assert.equal(validation.ok, true);
  assert.equal(parsed.questions.length, CIL_MT_COUNTS.total);
  assert.equal(parsed.questions[0].correct_option_id, 'A');
  assert.equal(parsed.exam_name, 'Synthetic CIL MT practice fixture');
  assert.equal(parsed.exam_date, '2026-05-05');
  assert.equal(parsed.exam_time, '10:00 AM');
  assert.equal(parsed.shift_name, 'Shift 1');
  assert.equal(parsed.discipline_name, 'Systems');

  const answerKey = { status: 'FINAL', answers: Object.fromEntries(parsed.questions.map((question) => [question.question_id, 'A'])) };
  const score = scoreParsedResponse(parsed, answerKey, { marks_per_correct: 1, negative_marking: 0, display_decimals: 2 });
  assert.equal(score.correct_count, CIL_MT_COUNTS.correct);
  assert.equal(score.incorrect_count, CIL_MT_COUNTS.incorrect);
  assert.equal(score.unattempted_count, CIL_MT_COUNTS.unanswered);
  assert.equal(score.raw_score, 130);
  assert.equal(score.maximum_score, 200);
  assert.equal(score.accuracy, 65);
  assert.deepEqual(score.sections.map(({ section_name, total_questions, correct_count, incorrect_count }) => ({ section_name, total_questions, correct_count, incorrect_count })), [
    { section_name: 'General Knowledge Awareness', total_questions: 25, correct_count: 13, incorrect_count: 12 },
    { section_name: 'Numerical Ability', total_questions: 25, correct_count: 12, incorrect_count: 13 },
    { section_name: 'Reasoning', total_questions: 25, correct_count: 19, incorrect_count: 6 },
    { section_name: 'General English', total_questions: 25, correct_count: 19, incorrect_count: 6 },
    { section_name: 'Domain Knowledge', total_questions: 100, correct_count: 67, incorrect_count: 33 },
  ]);
});

test('fractional negative marks retain ten decimal places for database storage', () => {
  const parsed = parseDigialmResponseSheet(makeSmallResponseSheet());
  const score = scoreParsedResponse(parsed, { answers: { 'q-1': 'A', 'q-2': 'A' } }, {
    marks_per_correct: 1, negative_marking: '1/3', display_decimals: 2,
  });
  assert.equal(score.raw_score, 0.67);
  assert.equal(score.raw_score_unrounded, '0.6666666667');
  assert.equal(score.negative_marks_unrounded, '0.3333333333');
});

test('all unanswered questions produce zero accuracy without dividing by zero', () => {
  const parsed = parseDigialmResponseSheet(makeSmallResponseSheet({ statuses: ['Not Answered', 'Not Answered'] }));
  const score = scoreParsedResponse(parsed, { answers: { 'q-1': 'A', 'q-2': 'A' } }, { marks_per_correct: 1, negative_marking: 0 });
  assert.equal(score.attempted_count, 0);
  assert.equal(score.accuracy, 0);
  assert.equal(score.unattempted_count, 2);
  assert.equal(score.incorrect_count, 0);
});

test('unresolved answers are not counted as incorrect', () => {
  const parsed = parseDigialmResponseSheet(makeSmallResponseSheet({ chosen: ['1', '9'] }));
  const score = scoreParsedResponse(parsed, { answers: { 'q-1': 'A', 'q-2': 'A' } }, { marks_per_correct: 1, negative_marking: '1/4' });
  assert.equal(score.correct_count, 1);
  assert.equal(score.incorrect_count, 0);
  assert.equal(score.unresolved_count, 1);
  assert.equal(score.raw_score, 1);
});

test('multiple accepted answers and marked-for-review responses are scored deterministically', () => {
  const parsed = parseDigialmResponseSheet(makeSmallResponseSheet({ statuses: ['Answered and Marked for Review', 'Answered'], chosen: ['2', '1'] }));
  assert.equal(parsed.questions[0].response_status, 'ANSWERED_REVIEW');
  const score = scoreParsedResponse(parsed, { answers: { 'q-1': ['A', 'B'], 'q-2': 'A' } }, { marks_per_correct: 1, negative_marking: '1/4' });
  assert.equal(score.correct_count, 2);
  assert.equal(score.incorrect_count, 0);
  assert.equal(score.raw_score, 2);
});

test('an unavailable answer key does not produce a confident score', () => {
  const parsed = parseDigialmResponseSheet(makeSmallResponseSheet());
  assert.throws(() => scoreParsedResponse(parsed, null, { marks_per_correct: 1 }), { code: 'ANSWER_KEY_MISSING' });
});

test('expected-question mismatch marks the whole response for verification', () => {
  const parsed = parseDigialmResponseSheet(makeSmallResponseSheet());
  const validation = validateParsedResponse(parsed, 3);
  assert.equal(validation.ok, false);
  assert.match(validation.errors[0], /Expected 3 questions/);
});

test('missing selected options are marked unresolved instead of silently counted wrong', () => {
  const parsed = parseDigialmResponseSheet(makeSmallResponseSheet({ chosen: ['', '1'] }));
  assert.equal(parsed.questions[0].response_status, 'UNKNOWN');
  assert.equal(parsed.questions[0].parse_status, 'NEEDS_VERIFICATION');
  assert.equal(validateParsedResponse(parsed, 2).ok, false);
});

test('unsupported response HTML is rejected instead of treated as an empty score', () => {
  assert.throws(() => parseDigialmResponseSheet('<html><body>Login required</body></html>'), { code: 'UNSUPPORTED_FORMAT' });
});

test('dropped questions award configured bonus and section-specific schemes apply', () => {
  const parsed = parseDigialmResponseSheet(makeSmallResponseSheet());
  parsed.questions[0].section_name = 'Core';
  parsed.questions[1].section_name = 'Special';
  const score = scoreParsedResponse(parsed, { answers: { 'q-1': 'A', 'q-2': { dropped: true, bonus_marks: 2 } } }, {
    default: { marks_per_correct: 1, negative_marking: 0 },
    sections: { Special: { marks_per_correct: 3, negative_marking: 0 } },
  });
  assert.equal(score.correct_count, 1);
  assert.equal(score.bonus_marks, 2);
  assert.equal(score.raw_score, 3);
  assert.equal(score.maximum_score, 3);
  assert.equal(score.sections.find((section) => section.section_name === 'Special').raw_score, 2);
});

test('competition rank ties share rank and cumulative percentile includes equal scores', () => {
  assert.deepEqual(competitionRanks([100, 90, 90, 80]), [1, 2, 2, 4]);
  assert.equal(percentileCume([50, 70, 70, 90], 70), 75);
  assert.equal(percentileCume([], 70), null);
});

test('admin exam configuration validates question counts, shift dates and release dates', () => {
  const config = validateExamConfig({
    exam_name: 'CIL Management Trainee', slug: 'coal-india-mt', recruitment_year: 2026,
    expected_question_count: 200, maximum_marks: 200,
    disciplines: [{ discipline_name: 'Systems', expected_question_count: 200 }],
    shifts: [{ shift_name: 'Shift 1', exam_date: '2026-05-05' }],
    sections: [{ discipline_name: 'Systems', section_name: 'Domain Knowledge', question_count: 100 }],
    parser_key: 'digialm-html-v1', parser_enabled: true, parser_usage_review_status: 'APPROVED',
    allowed_hostnames: ['results.example.org'], allowed_url_prefixes: ['/responses/'],
    marking_schemes: [{ discipline_name: 'Systems', version_label: 'v1', scheme: { marks_per_correct: 1, negative_marking: '1/3' } }],
    answer_keys: [{ discipline_name: 'Systems', version_label: 'v1', status: 'PROVISIONAL', release_date: '2026-05-10', answers: { answers: { q1: 'A' } } }],
  });
  assert.equal(config.expected_question_count, 200);
  assert.equal(config.maximum_marks, 200);
  assert.equal(config.allowed_hostnames[0], 'results.example.org');
  const branched = validateExamConfig({
    exam_name: 'Sample MT', slug: 'sample-mt', recruitment_year: 2026,
    disciplines: [{ discipline_name: 'MT', branch_name: 'Systems' }, { discipline_name: 'MT', branch_name: 'Civil' }],
    marking_schemes: [{ discipline_name: 'MT', branch_name: 'Systems', version_label: 'v1', scheme: { marks_per_correct: 1 } }],
  });
  assert.equal(branched.marking_schemes[0].branch_name, 'Systems');
  assert.throws(() => validateExamConfig({ exam_name: 'CIL MT', slug: 'cil-mt', recruitment_year: 2026, expected_question_count: -1 }), { code: 'INVALID_EXAM_COUNT' });
  assert.throws(() => validateExamConfig({ exam_name: 'CIL MT', slug: 'cil-mt', recruitment_year: 2026, shifts: [{ shift_name: 'Bad date', exam_date: '2026-02-31' }] }), { code: 'INVALID_SHIFT_DATE' });
  assert.throws(() => validateExamConfig({ exam_name: 'CIL MT', slug: 'cil-mt', recruitment_year: 2026, answer_keys: [{ version_label: 'v1', answers: { q1: 'A' }, release_date: '2026-13-45' }] }), { code: 'INVALID_KEY_RELEASE_DATE' });
  assert.throws(() => validateExamConfig({ exam_name: 'CIL MT', slug: 'cil-mt', recruitment_year: 2026, disciplines: [{ discipline_name: 'Systems' }], marking_schemes: [{ discipline_name: 'Civil', scheme: { marks_per_correct: 1 } }] }), { code: 'UNKNOWN_EXAM_DISCIPLINE' });
  assert.throws(() => validateExamConfig({ exam_name: 'CIL MT', slug: 'cil-mt', recruitment_year: 2026, disciplines: [{ discipline_name: 'MT', branch_name: 'Systems' }, { discipline_name: 'MT', branch_name: 'Civil' }], answer_keys: [{ discipline_name: 'MT', version_label: 'v1', answers: { q1: 'A' } }] }), { code: 'AMBIGUOUS_EXAM_DISCIPLINE' });
});

test('response sheet URL validation requires approved HTTPS host and path', () => {
  const allowlist = { allowedHostnames: ['results.example.org'], allowedUrlPrefixes: ['/responses/'] };
  assert.equal(validateResponseSheetUrl('https://results.example.org/responses/abc', allowlist).hostname, 'results.example.org');
  assert.throws(() => validateResponseSheetUrl('http://results.example.org/responses/abc', allowlist), { code: 'URL_NOT_ALLOWED' });
  assert.throws(() => validateResponseSheetUrl('https://results.example.org.evil.test/responses/abc', allowlist), { code: 'HOST_NOT_ALLOWED' });
  assert.throws(() => validateResponseSheetUrl('https://results.example.org/private/abc', allowlist), { code: 'PATH_NOT_ALLOWED' });
  assert.throws(() => validateResponseSheetUrl('https://results.example.org/responses-evil/abc', allowlist), { code: 'PATH_NOT_ALLOWED' });
  assert.throws(() => validateResponseSheetUrl('https://127.0.0.1/responses/abc', { allowedHostnames: ['127.0.0.1'], allowedUrlPrefixes: ['/responses/'] }), { code: 'HOST_NOT_ALLOWED' });
});

test('redirects are revalidated against the allowlist without making a second request', async () => {
  let calls = 0;
  const fetchMock = async () => { calls++; return new Response(null, { status: 302, headers: { location: 'https://outside.example/private' } }); };
  await assert.rejects(fetchApprovedResponseSheet('https://results.example.org/responses/abc', {
    allowedHostnames: ['results.example.org'], allowedUrlPrefixes: ['/responses/'],
  }, fetchMock), { code: 'HOST_NOT_ALLOWED' });
  assert.equal(calls, 1);
});

test('response size limit is enforced before parsing the response body', async () => {
  const fetchMock = async () => ({
    status: 200, ok: true,
    headers: new Headers({ 'content-type': 'text/html', 'content-length': '3200000' }),
    body: null,
  });
  await assert.rejects(fetchApprovedResponseSheet('https://results.example.org/responses/abc', {
    allowedHostnames: ['results.example.org'], allowedUrlPrefixes: ['/responses/'],
  }, fetchMock), { code: 'SHEET_TOO_LARGE' });
});

test('non-HTML and expired response sheets are rejected', async () => {
  const allowlist = { allowedHostnames: ['results.example.org'], allowedUrlPrefixes: ['/responses/'] };
  await assert.rejects(fetchApprovedResponseSheet('https://results.example.org/responses/abc', allowlist,
    async () => ({ status: 200, ok: true, headers: new Headers({ 'content-type': 'application/pdf' }), body: null })),
  { code: 'INVALID_CONTENT_TYPE' });
  await assert.rejects(fetchApprovedResponseSheet('https://results.example.org/responses/expired', allowlist,
    async () => ({ status: 403, ok: false, headers: new Headers(), body: null })),
  { code: 'SHEET_UNAVAILABLE' });
});
