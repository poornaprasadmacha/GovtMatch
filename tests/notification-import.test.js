import test from 'node:test';
import assert from 'node:assert/strict';
import { deflateRawSync } from 'node:zlib';
import { readFile } from 'node:fs/promises';
import { IMPORT_FIELD_NAMES, csvTemplate, parseCsv, tableToRecords } from '../public/assets/js/notification-import-fields.js';
import { excelTemplate, makeZip, readZip, readExcel } from '../public/assets/js/notification-import-files.js';
import { validateNotificationImport } from '../functions/_shared/notificationImport.js';
import { importNotificationDrafts } from '../functions/_shared/notificationImportStore.js';
import { onRequestPost } from '../functions/api/admin/notification-import.js';
import { signSessionToken } from '../functions/_shared/security.js';
import { installMockNeonTransport } from './helpers/mockNeonTransport.js';

test.after(installMockNeonTransport());

const orgs = [{ organisation_id: 'ORG1', organisation_name: 'Test Commission', organisation_status: 'ACTIVE' }];
const row = (extra = {}) => ({
  row_number: 2, organisation_name: 'Test Commission', advertisement_number: 'TEST/01',
  notification_title: 'Test recruitment', recruitment_year: '2026',
  official_source_url: 'https://example.gov.in/notice', job_title: 'MT Civil',
  recruitment_category: 'PSU', recruitment_scope: 'PSU', employment_type: 'Permanent',
  locations: 'All India', total_vacancies: '48', minimum_age: '18', maximum_age: '30',
  age_cutoff_date: '2026-07-01', degrees: 'B.Tech', specialisations: 'Civil Engineering',
  experience_months: '0', ...extra,
});
const breakdown = Object.fromEntries(['UR', 'EWS', 'OBC_NCL', 'SC', 'ST'].map((c, i) =>
  ['fresh_' + c, String([19, 5, 13, 7, 4][i])]));

test('CSV supports BOM, quoted commas, newlines and escaped quotes', () => {
  assert.equal(parseCsv(csvTemplate())[0].length, IMPORT_FIELD_NAMES.length);
  const records = tableToRecords(parseCsv('\uFEFFjob_title,department\r\n"MT, Civil","Line 1\nLine ""2"""\r\n'));
  assert.deepEqual(records, [{ row_number: 2, job_title: 'MT, Civil', department: 'Line 1\nLine "2"' }]);
  assert.throws(() => parseCsv('a\n"unterminated'), /closing quote/);
  assert.throws(() => tableToRecords([['job_title', 'job_title'], ['A', 'B']]), /unique/);
  assert.throws(() => tableToRecords([['job_titel'], ['A']]), /Unknown columns/);
});

test('downloadable templates match the current field definitions', async () => {
  const csv = await readFile(new URL('../public/templates/GovtMatch-notifications-template.csv', import.meta.url), 'utf8');
  const xlsx = await readFile(new URL('../public/templates/GovtMatch-notifications-template.xlsx', import.meta.url));
  assert.equal(csv, csvTemplate());
  assert.deepEqual(xlsx, Buffer.from(excelTemplate()));
  assert.ok((await readZip(xlsx)).has('xl/worksheets/sheet3.xml'));
  await assert.rejects(readExcel(xlsx), /at least one post/);
});

test('the import endpoint rejects unauthenticated or unprotected writes', async () => {
  const response = await onRequestPost({
    request: new Request('https://govtmatch.example/api/admin/notification-import', {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{"mode":"commit","rows":[]}',
    }),
    env: {},
  });
  assert.ok([401, 403].includes(response.status));
});

test('authenticated preview and commit validate again and skip existing notices', async () => {
  const secret = 'test-import-secret';
  const token = await signSessionToken({ user_id: 'ADM1', email: 'admin@example.in', sid_hash: 'sid', exp: Date.now() + 60000 }, secret);
  const env = { DATABASE_URL: 'postgres://test:pass@localhost/test', SESSION_SIGNING_SECRET: secret, SUPER_ADMIN_EMAIL: 'admin@example.in' };
  const original = globalThis.fetch;
  let writes = 0;
  globalThis.fetch = async (_url, options) => {
    const { query, params } = JSON.parse(options.body);
    let rows = [];
    if (query.includes('FROM sessions s')) rows = [{ user_id: 'ADM1', email: 'admin@example.in' }];
    else if (query.includes('FROM users WHERE') || query.includes('FROM users u LEFT JOIN user_profiles p')) rows = [{ user_id: 'ADM1', email: 'admin@example.in', account_status: 'ACTIVE' }];
    else if (query.includes('WITH incoming_notifications')) {
      writes++;
      const batch = JSON.parse(params[0]);
      const fresh = batch.notifications.find(n => n.advertisement_number === 'TEST/02');
      rows = [{ notification_ids: [fresh.notification_id], posts_created: 1 }];
    } else if (query.includes('FROM organisations')) rows = orgs;
    else if (query.includes('FROM notifications n JOIN jsonb_to_recordset')) {
      rows = [{ organisation_id: 'ORG1', advertisement_number: 'TEST/01', recruitment_year: '2026' }];
    }
    return new Response(JSON.stringify({ rows }), { status: 200 });
  };
  const call = (mode, rows) => onRequestPost({ env, request: new Request('https://govtmatch.example/api/admin/notification-import', {
    method: 'POST', headers: { 'Content-Type': 'application/json', Cookie: 'gm_session=' + token + '; gm_csrf=token', 'X-CSRF-Token': 'token' },
    body: JSON.stringify({ mode, rows }),
  }) });
  try {
    const rows = [row(), row({ row_number: 3, advertisement_number: 'TEST/02' })];
    const preview = await call('preview', rows);
    assert.equal(preview.status, 200);
    const data = (await preview.json()).data;
    assert.deepEqual(data.groups.map(g => g.existing), [true, false]);
    assert.equal(writes, 0);
    const invalid = await call('commit', [row({ total_vacancies: '-1' })]);
    assert.equal(invalid.status, 422);
    assert.equal(writes, 0);
    const commit = await call('commit', rows);
    assert.equal(commit.status, 200);
    const saved = (await commit.json()).data;
    assert.equal(saved.notifications_created, 1);
    assert.equal(saved.posts_created, 1);
    assert.equal(saved.skipped[0].advertisement_number, 'TEST/01');
    assert.equal(writes, 1);
  } finally { globalThis.fetch = original; }
});

test('category totals, horizontal counts, fees and relaxations stay separate', () => {
  const result = validateNotificationImport([row({ ...breakdown, post_reference: 'P01', pwbd_visual: '2', fee_UR: '500',
    fee_SC: '0', age_relaxation_obc: '3', age_relaxation_pwbd: '10' })], orgs);
  assert.deepEqual(result.errors, []);
  const post = result.groups[0].posts[0];
  assert.equal(post.job.total_vacancies, 48);
  assert.equal(post.job.category_vacancies.total.UR, 19);
  assert.deepEqual(post.job.category_vacancies.pwbd_suitability, [{ category: 'visual', count: 2 }]);
  assert.deepEqual(post.job.application_fee, { UR: 500, SC: 0 });
  assert.equal(post.age_relaxations[0].applicable_category, 'OBC');
  assert.deepEqual(post.age_relaxations[1].applicable_conditions, { pwbd: true });
  assert.equal(post.rule_group.experience.min_experience_months, 0);
  assert.equal(post.rule_group.meta.import_post_reference, 'P01');
  assert.equal(post.job.additional_conditions, '');
});

test('groups multiple posts and rejects conflicts, invalid dates and incomplete category counts', () => {
  const grouped = validateNotificationImport([row(), row({ row_number: 3, job_title: 'MT ECE' })], orgs);
  assert.equal(grouped.groups.length, 1);
  assert.equal(grouped.groups[0].posts.length, 2);
  assert.match(validateNotificationImport([row(), row({ row_number: 3 })], orgs).errors.join(), /Duplicate post/);
  assert.match(validateNotificationImport([row(), row({ row_number: 3, job_title: 'MT ECE',
    notification_title: 'Different title' })], orgs).errors.join(), /Conflicting/);
  assert.match(validateNotificationImport([row({ fresh_UR: '19' })], orgs).errors.join(), /all five/);
  assert.match(validateNotificationImport([row({ ...breakdown, total_vacancies: '49' })], orgs).errors.join(), /do not match/);
  assert.match(validateNotificationImport([row({ age_cutoff_date: '2026-02-30' })], orgs).errors.join(), /real YYYY/);
});

test('rejects unknown organisations, unsafe links, formula values and invalid JSON', () => {
  for (const extra of [{ organisation_name: 'Unknown' }, { official_source_url: 'http://example.gov.in' },
    { official_source_url: 'https://127.0.0.1/' }, { job_title: '=HYPERLINK("x")' },
    { age_relaxations_json: '{oops' }, { minimum_age: '31' }, { no_upper_age_limit: 'YES' }]) {
    assert.ok(validateNotificationImport([row(extra)], orgs).errors.length, JSON.stringify(extra));
  }
  const incomplete = validateNotificationImport([row({ degrees: '', experience_months: '', maximum_age: '' })], orgs);
  assert.equal(incomplete.errors.length, 0);
  assert.ok(incomplete.warnings.length >= 2);
  assert.equal(incomplete.groups[0].posts[0].rule_group.education.type, 'MANUAL_VERIFICATION');
  assert.match(incomplete.groups[0].posts[0].job.additional_conditions, /Age requirements/);
});

// Repack a stored ZIP using standard DEFLATE to exercise real Excel compression.
function deflateZip(stored) {
  const b = Buffer.from(stored), end = b.length - 22, start = b.readUInt32LE(end + 16);
  const count = b.readUInt16LE(end + 10), locals = [], centrals = [];
  let p = start, offset = 0;
  for (let i = 0; i < count; i++) {
    const nameLen = b.readUInt16LE(p + 28), extra = b.readUInt16LE(p + 30), comment = b.readUInt16LE(p + 32);
    const localOffset = b.readUInt32LE(p + 42), packedSize = b.readUInt32LE(p + 20);
    const localHeader = Buffer.from(b.subarray(localOffset, localOffset + 30 + nameLen));
    const data = b.subarray(localOffset + 30 + nameLen, localOffset + 30 + nameLen + packedSize);
    const compressed = deflateRawSync(data);
    localHeader.writeUInt16LE(8, 8); localHeader.writeUInt32LE(compressed.length, 18);
    const central = Buffer.from(b.subarray(p, p + 46 + nameLen + extra + comment));
    central.writeUInt16LE(8, 10); central.writeUInt32LE(compressed.length, 20); central.writeUInt32LE(offset, 42);
    locals.push(localHeader, compressed); centrals.push(central);
    offset += localHeader.length + compressed.length; p += central.length;
  }
  const directory = Buffer.concat(centrals), tail = Buffer.from(b.subarray(end));
  tail.writeUInt32LE(directory.length, 12); tail.writeUInt32LE(offset, 16);
  return Buffer.concat([...locals, directory, tail]);
}
async function workbookWithRows(formula = false) {
  const files = Object.fromEntries(await readZip(excelTemplate()));
  const sheet = new TextDecoder().decode(files['xl/worksheets/sheet1.xml']);
  const cells = '<row r="2"><c r="A2" t="inlineStr"><is><t>ORG1</t></is></c>' +
    '<c r="B2" t="inlineStr"><is><t>Test Commission</t></is></c>' +
    (formula ? '<c r="C2"><f>1+1</f><v>2</v></c>' : '<c r="C2" t="inlineStr"><is><t>TEST/01</t></is></c>') +
    '<c r="I2"><v>46000</v></c></row>';
  files['xl/worksheets/sheet1.xml'] = sheet.replace('</sheetData>', cells + '</sheetData>');
  return makeZip(files);
}
test('Excel template and compressed workbooks round trip with date serials', async () => {
  await assert.rejects(readExcel(excelTemplate()), /at least one post/);
  const stored = await workbookWithRows();
  const [record] = await readExcel(deflateZip(stored));
  assert.equal(record.organisation_id, 'ORG1');
  assert.equal(record.advertisement_number, 'TEST/01');
  assert.equal(record.notification_date, '2025-12-09');
  await assert.rejects(readExcel(await workbookWithRows(true)), /Formulas/);
  const damaged = stored.slice(); damaged[50] ^= 1;
  await assert.rejects(readExcel(damaged));
});

test('database import uses one atomic statement and reports skipped notifications', async () => {
  const groups = validateNotificationImport([row()], orgs).groups;
  const original = globalThis.fetch;
  let calls = 0, payload;
  globalThis.fetch = async (_url, options) => {
    calls++; payload = JSON.parse(options.body);
    return new Response(JSON.stringify({ rows: [{ notification_ids: [], posts_created: 0 }] }), { status: 200 });
  };
  try {
    const result = await importNotificationDrafts({ DATABASE_URL: 'postgres://test:pass@localhost/test' }, groups, { email: 'admin@example.com' });
    assert.equal(calls, 1);
    assert.match(payload.query, /ON CONFLICT \(notification_id\) DO NOTHING/);
    assert.match(payload.query, /'DRAFT'/);
    const data = JSON.parse(payload.params[0]);
    assert.equal(data.jobs[0].job_title, 'MT Civil');
    assert.equal(data.jobs[0].rule_group.experience.min_experience_months, 0);
    assert.equal(result.skipped.length, 1);
  } finally { globalThis.fetch = original; }
});
