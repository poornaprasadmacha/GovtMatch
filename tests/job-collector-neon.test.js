import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import pg from 'pg';
import { PGlite } from '@electric-sql/pglite';
import { PGLiteSocketServer } from '@electric-sql/pglite-socket';
import { neonConfig } from '@neondatabase/serverless';
import { collectJobs } from '../scripts/job-collector/collector.mjs';
import { validateDraft } from '../scripts/job-collector/validate.mjs';
import { initializeEmptyDatabase } from '../functions/_shared/neonSchemaInit.js';
import { executeRelationalAction } from '../functions/_shared/relationalStore.js';
import { sqlQuery } from '../functions/_shared/databaseClient.js';

function pdf(lines) {
  const escaped = s => s.replace(/([\\()])/g, '\\$1');
  const stream = 'BT /F1 12 Tf ' + lines.map((s, i) =>
    '1 0 0 1 40 ' + (760 - i * 20) + ' Tm (' + escaped(s) + ') Tj').join(' ') + ' ET';
  const objects = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 4 0 R >> >> /Contents 5 0 R >>',
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',
    '<< /Length ' + Buffer.byteLength(stream) + ' >>\nstream\n' + stream + '\nendstream'
  ];
  let out = '%PDF-1.4\n', offsets = [0];
  for (const [i, obj] of objects.entries()) {
    offsets.push(Buffer.byteLength(out));
    out += (i + 1) + ' 0 obj\n' + obj + '\nendobj\n';
  }
  const xref = Buffer.byteLength(out);
  out += 'xref\n0 ' + offsets.length + '\n0000000000 65535 f \n';
  out += offsets.slice(1).map(n => String(n).padStart(10, '0') + ' 00000 n \n').join('');
  out += 'trailer\n<< /Size ' + offsets.length + ' /Root 1 0 R >>\nstartxref\n' + xref + '\n%%EOF';
  return Buffer.from(out);
}

test('collectJobs automatically publishes notifications, jobs, organisations and standalone updates to Neon', { timeout: 120000 }, async () => {
  const root = await mkdtemp(join(tmpdir(), 'govtmatch-neon-collect-'));
  const db = await PGlite.create();
  let server;
  const previous = { fetchFunction: neonConfig.fetchFunction };

  const sscListing = 'https://ssc.gov.in/home/notice-board';
  const sscNoticePdf = 'https://ssc.gov.in/files/cgl-01-2026.pdf';
  const sscExamPdf = 'https://ssc.gov.in/files/cgl-exam-date-2026.pdf';
  const boardListing = 'https://www.freejobalert.com/latest-notifications/';
  const localArticle = 'https://www.freejobalert.com/articles/jila-hospital-patna-admit-card-987654';
  const localAdmitPage = 'https://patna.bihar.gov.in/admit-card';

  const client = {
    async get(url) {
      if (url === sscListing) {
        return {
          url, status: 200, headers: {},
          bytes: Buffer.from(
            `<a href="${sscNoticePdf}">Recruitment Notification for CGL 2026 Advt No. 01/2026</a>` +
            `<a href="${sscExamPdf}">Examination Schedule for CGL 2026 Advt No. 01/2026</a>`
          )
        };
      }
      if (url === sscNoticePdf) {
        return {
          url, status: 200, headers: {},
          bytes: pdf([
            'Advertisement No. 01/2026',
            'Online applications start: 01/01/2027',
            'Closing date: 31/01/2027',
            'Age limit: 18 to 30',
            'Total vacancies: 250'
          ])
        };
      }
      if (url === sscExamPdf) {
        return {
          url, status: 200, headers: {},
          bytes: pdf([
            'Advertisement No. 01/2026',
            'Examination Date: 15/03/2027'
          ])
        };
      }
      if (url === boardListing) {
        return {
          url, status: 200, headers: {},
          bytes: Buffer.from(`<a href="${localArticle}">Jila Hospital Patna Admit Card 2026</a>`)
        };
      }
      if (url === localArticle) {
        return {
          url, status: 200, headers: {},
          bytes: Buffer.from(`<a href="${localAdmitPage}">Download Admit Card</a>`)
        };
      }
      if (url === localAdmitPage) {
        return {
          url, status: 200, headers: {},
          bytes: Buffer.from('<html><body><h1>Patna District Admit Card Portal</h1></body></html>')
        };
      }
      throw new Error('Unexpected URL: ' + url);
    }
  };

  try {
    await initializeEmptyDatabase(db);
    server = new PGLiteSocketServer({ db, host: '127.0.0.1', port: 0, maxConnections: 12 });
    await server.start();
    const connectionString = new URL('postgresql://postgres:postgres@' + server.getServerConn() + '/postgres').toString();
    neonConfig.fetchFunction = async (_url, options) => {
      const { query, params } = JSON.parse(options.body);
      const pgClient = new pg.Client({ connectionString, ssl: false, types: { getTypeParser: () => value => value } });
      try {
        await pgClient.connect();
        const result = await pgClient.query({ text: query, values: params, rowMode: 'array' });
        return Response.json({
          command: result.command, rowCount: result.rowCount,
          fields: result.fields.map(f => ({ name: f.name, dataTypeID: f.dataTypeID })),
          rows: result.rows, rowAsArray: true,
        });
      } catch (error) {
        return Response.json({ message: error.message, code: error.code }, { status: 400 });
      } finally { await pgClient.end().catch(() => {}); }
    };

    const env = { DATABASE_PROVIDER: 'neon', DATABASE_URL: connectionString, APP_URL: 'https://example.in' };
    await sqlQuery(
      env,
      `INSERT INTO notifications (notification_id, organisation_id, advertisement_number, notification_title, recruitment_year, official_source_url, publication_status, created_by, created_at, updated_at)
       VALUES ('NTF_ADMIN_1','ORG_ADMIN','ADMIN/2026','Admin Notice','2026','https://example.gov.in/admin','PUBLISHED','admin@example.in','2026-12-01T00:00:00Z','2026-12-01T00:00:00Z')`
    );

    const first = await collectJobs({
      root,
      sourceIds: ['ssc', 'freejobalert'],
      client,
      env,
      enrich: 10,
      now: new Date('2026-12-20T04:00:00Z'),
    });

    assert.equal(first.neon_upload.status, 'ok');
    assert.equal(first.neon_upload.organisations_created, 2);
    assert.equal(first.neon_upload.notifications_published, 1);
    assert.equal(first.neon_upload.jobs_published, 1);
    assert.equal(first.neon_upload.updates_published, 2);
    assert.equal(first.neon_upload.standalone_updates, 1);

    const orgs = await executeRelationalAction(env, 'listPublicOrganisations', {});
    assert.equal(orgs.length, 2);
    assert.ok(orgs.some(o => o.abbreviation === 'SSC'));
    const localOrg = orgs.find(o => o.abbreviation !== 'SSC');
    assert.equal(localOrg.state, 'Bihar');

    const jobs = await executeRelationalAction(env, 'listPublicJobs', {});
    assert.equal(jobs.length, 1);
    assert.equal(jobs[0].publication_status, 'PUBLISHED');
    assert.equal(jobs[0].total_vacancies, 250);
    assert.equal(jobs[0].experience_summary, '');
    assert.equal(jobs[0].eligibility_rules.length, 1);
    assert.equal(JSON.parse(jobs[0].eligibility_rules[0].rule_group_json).education.type, 'MANUAL_VERIFICATION');

    const updates = await executeRelationalAction(env, 'listUpdates', {});
    assert.equal(updates.length, 2);
    const linkedExam = updates.find(u => u.update_type === 'Examination Schedule');
    const standaloneAdmit = updates.find(u => u.update_type === 'Admit Card');
    assert.equal(linkedExam.notification_id, jobs[0].notification_id);
    assert.equal(linkedExam.job_id, jobs[0].job_id);
    assert.equal(linkedExam.effective_date, '2027-03-15');
    assert.equal(standaloneAdmit.notification_id, '');
    assert.equal(standaloneAdmit.job_id, '');
    assert.equal(standaloneAdmit.official_url, localAdmitPage);

    const state = JSON.parse(await readFile(join(root, 'state.json'), 'utf8'));
    const admitItem = Object.values(state.items).find(it => it.update_type === 'Admit Card');
    const admitDraft = JSON.parse(await readFile(join(root, 'drafts', admitItem.id + '.json'), 'utf8'));
    assert.equal(validateDraft(admitDraft).errors.length, 0);

    const second = await collectJobs({
      root,
      sourceIds: ['ssc', 'freejobalert'],
      client,
      env,
      enrich: 10,
      now: new Date('2026-12-20T05:00:00Z'),
    });
    assert.equal(second.neon_upload.notifications_published, 0);
    assert.equal(second.neon_upload.updates_published, 0);
    assert.equal(second.neon_upload.already_synced, 3);
    assert.equal((await executeRelationalAction(env, 'listPublicJobs', {})).length, 1);
    assert.equal((await executeRelationalAction(env, 'listUpdates', {})).length, 2);

    admitDraft.update.description = 'Updated local admit card instructions from official district portal.';
    await writeFile(join(root, 'drafts', admitItem.id + '.json'), JSON.stringify(admitDraft, null, 2));
    const uploadOnlyReport = await collectJobs({
      root,
      uploadOnly: true,
      env,
      now: new Date('2026-12-20T06:00:00Z'),
    });
    assert.equal(uploadOnlyReport.neon_upload.status, 'ok');
    assert.equal(uploadOnlyReport.neon_upload.updates_published, 1);
    const updatedList = await executeRelationalAction(env, 'listUpdates', {});
    assert.equal(updatedList.find(u => u.update_id === standaloneAdmit.update_id).description,
      'Updated local admit card instructions from official district portal.');

    await sqlQuery(
      env,
      `INSERT INTO notifications (notification_id, organisation_id, advertisement_number, notification_title, recruitment_year, official_source_url, publication_status, created_by, created_at, updated_at)
       VALUES ('NTF_ADMIN_DUP','ORG_ADMIN','ADMIN/DUP/2026','Admin Protected Notice','2026','https://example.gov.in/protected.pdf','DRAFT','admin@example.in','2026-12-01T00:00:00Z','2026-12-01T00:00:00Z')`
    );
    await collectJobs({
      root,
      manualEntries: [{ url: 'https://example.gov.in/protected.pdf', title: 'Duplicate Protected Recruitment 2026' }],
      client: { async get(url) { return { url, status: 200, headers: {}, bytes: pdf(['Advertisement No. ADMIN/DUP/2026']) }; } },
      env,
      enrich: 5,
      now: new Date('2026-12-20T07:00:00Z'),
    });
    const protectedRow = (await sqlQuery(env, `SELECT publication_status, notification_title FROM notifications WHERE notification_id = 'NTF_ADMIN_DUP'`)).rows[0];
    assert.equal(protectedRow.publication_status, 'DRAFT');
    assert.equal(protectedRow.notification_title, 'Admin Protected Notice');
  } finally {
    Object.assign(neonConfig, previous);
    await server?.stop().catch(() => {});
    await db.close().catch(() => {});
    await rm(root, { recursive: true, force: true });
  }
});
