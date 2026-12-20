import test from 'node:test';
import assert from 'node:assert/strict';
import net from 'node:net';
import { once } from 'node:events';
import pg from 'pg';
import { PGlite } from '@electric-sql/pglite';
import { PGLiteSocketServer } from '@electric-sql/pglite-socket';
import { WebSocketServer } from 'ws';
import { neonConfig } from '@neondatabase/serverless';
import { initializeEmptyDatabase } from '../functions/_shared/neonSchemaInit.js';
import { sqlQuery, sqlOne, sqlTransaction } from '../functions/_shared/databaseClient.js';
import { executeRelationalAction } from '../functions/_shared/relationalStore.js';
import { applyClerkEvent } from '../functions/_shared/clerkWebhook.js';
import { getSettings, discoverEvents, fanoutPage, digestPage, digestPreview } from '../functions/_shared/notificationEngine.js';
import { digestBoundary } from '../functions/_shared/notificationPolicy.js';
import { validateNotificationImport } from '../functions/_shared/notificationImport.js';
import { importNotificationDrafts } from '../functions/_shared/notificationImportStore.js';
import { saveExamConfig } from '../functions/_shared/examAnalyzer/adminConfig.js';

test('Neon HTTP queries and WebSocket transactions against disposable PostgreSQL', { timeout: 120000 }, async () => {
  const db = await PGlite.create();
  let server, sockets;
  const previous = {
    fetchFunction: neonConfig.fetchFunction, wsProxy: neonConfig.wsProxy,
    useSecureWebSocket: neonConfig.useSecureWebSocket, pipelineConnect: neonConfig.pipelineConnect,
  };
  try {
    await initializeEmptyDatabase(db);
    await assert.rejects(() => initializeEmptyDatabase(db), /must be empty/);
    server = new PGLiteSocketServer({ db, host: '127.0.0.1', port: 0, maxConnections: 12 });
    await server.start();
    const address = new URL('postgresql://postgres:postgres@' + server.getServerConn() + '/postgres');
    const connectionString = address.toString();
    sockets = new WebSocketServer({ host: '127.0.0.1', port: 0 });
    await once(sockets, 'listening');
    sockets.on('connection', ws => {
      const tcp = net.connect({ host: '127.0.0.1', port: Number(address.port) });
      ws.on('message', data => {
        tcp.write(data);
        // PGlite's socket server does not close on PostgreSQL's Terminate message.
        if (data.length === 5 && data[0] === 0x58) { tcp.end(); ws.close(); }
      });
      ws.on('close', () => tcp.end());
      ws.on('error', () => tcp.destroy());
      tcp.on('data', data => { if (ws.readyState === 1) ws.send(data); });
      tcp.on('error', () => ws.close());
      tcp.on('end', () => ws.close());
    });
    neonConfig.wsProxy = () => `127.0.0.1:${sockets.address().port}/v2`;
    neonConfig.useSecureWebSocket = false; // Loopback test proxy only.
    neonConfig.pipelineConnect = false;
    neonConfig.fetchFunction = async (_url, options) => {
      const { query, params } = JSON.parse(options.body);
      const client = new pg.Client({ connectionString, ssl: false, types: { getTypeParser: () => value => value } });
      try {
        await client.connect();
        const result = await client.query({ text: query, values: params, rowMode: 'array' });
        return Response.json({ command: result.command, rowCount: result.rowCount,
          fields: result.fields.map(f => ({ name: f.name, dataTypeID: f.dataTypeID })),
          rows: result.rows, rowAsArray: true });
      } catch (error) {
        return Response.json({ message: error.message, code: error.code }, { status: 400 });
      } finally { await client.end().catch(() => {}); }
    };
    const env = { DATABASE_PROVIDER: 'neon', DATABASE_URL: connectionString,
      APP_URL: 'https://example.in', NOTIFICATION_LINK_SECRET: 'x'.repeat(40) };
    assert.equal((await executeRelationalAction(env, 'health')).database, 'neon');
    assert.equal((await sqlOne(env, 'SELECT 1::int AS n, true AS enabled')).n, 1);
    assert.equal((await sqlOne(env, 'SELECT 1::int AS n, true AS enabled')).enabled, true);
    await assert.rejects(() => sqlTransaction(env, async c => {
      await c.query("INSERT INTO users (user_id,email,created_at,updated_at,last_login_at) VALUES ('rollback','rollback@example.invalid','1','1','1')");
      throw new Error('rollback test');
    }), /rollback test/);
    assert.equal(await sqlOne(env, "SELECT user_id FROM users WHERE user_id='rollback'"), null);

    const now = new Date(), boundary = digestBoundary(now);
    const activated = new Date(boundary.getTime() - 2 * 86400000).toISOString();
    const published = new Date(boundary.getTime() - 3600000).toISOString();
    await sqlQuery(env, "INSERT INTO users (user_id,email,full_name,clerk_user_id,created_at,updated_at,last_login_at) VALUES ('u1','u1@example.invalid','Test Candidate','user_abc',$1,$1,$1)", [activated]);
    await sqlQuery(env, "INSERT INTO notification_preferences (user_id,push_enabled,email_enabled,all_notifications,categories_json,consent_at,push_consent_at,email_consent_at) VALUES ('u1',TRUE,TRUE,TRUE,$1,$2,$2,$2)", ['["NEW_JOB"]', activated]);
    await sqlQuery(env, "INSERT INTO push_devices (token_hash,user_id,token_ciphertext) VALUES ('token1','u1','test')");
    await sqlQuery(env, "INSERT INTO notifications (notification_id,notification_title,publication_status,created_at,updated_at) VALUES ('n1','Test notice','PUBLISHED',$1,$1)", [published]);
    await sqlQuery(env, "INSERT INTO job_posts (job_id,notification_id,job_title,slug,publication_status,published_at,application_end_date,created_at,updated_at) VALUES ('j1','n1','Test job','test-job','PUBLISHED',$1,$2,$1,$1)", [published, new Date(now.getTime()+7*86400000).toISOString().slice(0,10)]);
    await sqlQuery(env, "UPDATE notification_settings SET paused=FALSE,activated_at=$1,enabled_categories_json=$2 WHERE id='main'", [activated, '["NEW_JOB"]']);
    const settings = await getSettings(env);
    assert.equal(await discoverEvents(env, settings), 1);
    assert.equal(await discoverEvents(env, settings), 0);
    assert.equal(await fanoutPage(env, settings), true);
    assert.equal(Number((await sqlOne(env, "SELECT count(*) AS n FROM notification_jobs WHERE user_id='u1'")).n), 1);
    assert.equal(await digestPage(env, settings, now), true);
    const digest = await sqlOne(env, "SELECT digest_id FROM notification_digests WHERE user_id='u1'");
    assert.ok((await digestPreview(env, digest.digest_id)).html.includes('Test job'));
    await executeRelationalAction(env, 'createSession', { user_id:'u1', session_id_hash:'hash1',
      clerk_session_id:'sess_abc', expires_at:new Date(now.getTime()+86400000).toISOString() });
    const validate = () => executeRelationalAction(env, 'validateSession', { session_id_hash:'hash1' });
    const account = { user_id:'u1' };
    const subscription = () => executeRelationalAction(env, 'getSubscriptionStatus', {}, account);
    assert.equal((await validate()).is_premium, false);
    assert.equal(await subscription(), null);
    await executeRelationalAction(env, 'updateUserProfile', { full_name:'Test Candidate', gender:'Male' }, account);
    assert.equal((await validate()).user.gender, 'Male');
    const order = { ...account, plan_id:'PLAN_ANNUAL_49', razorpay_order_id:'order_test', amount_paise:4900 };
    await executeRelationalAction(env, 'createPendingPayment', order, account);
    const payment = { ...order, razorpay_payment_id:'pay_test' };
    await executeRelationalAction(env, 'activatePaymentAndSubscription', payment, account);
    const active = await subscription();
    assert.equal(active.is_active, true);
    assert.equal((await validate()).is_premium, true);
    await executeRelationalAction(env, 'activatePaymentAndSubscription', payment, account);
    assert.equal((await subscription()).expiry_date, active.expiry_date);
    await sqlQuery(env, "UPDATE subscriptions SET expiry_date='2001-05-01' WHERE user_id='u1'");
    assert.equal((await subscription()).is_active, false);
    assert.equal((await validate()).is_premium, false);

    await applyClerkEvent(env, { type:'session.revoked', data:{ id:'sess_abc', user_id:'user_abc' } });
    assert.equal((await validate()).valid, false);
    assert.ok((await sqlOne(env, "SELECT revoked_at FROM sessions WHERE session_id_hash='hash1'")).revoked_at);
    await assert.rejects(() => executeRelationalAction(env, 'createSession', { user_id:'u1',
      session_id_hash:'hash2', clerk_session_id:'sess_abc', expires_at:now.toISOString() }), /revoked/);

    await sqlQuery(env, "INSERT INTO organisations (organisation_id,organisation_name,created_at,updated_at) VALUES ('org1','Test Commission',$1,$1)", [activated]);
    const parsed = validateNotificationImport([{ row_number:2, organisation_name:'Test Commission',
      advertisement_number:'TEST/01', notification_title:'Test recruitment', recruitment_year:'2026',
      official_source_url:'https://example.gov.in/notice', job_title:'MT Civil', recruitment_category:'PSU',
      recruitment_scope:'PSU', employment_type:'Permanent', locations:'All India', total_vacancies:'48',
      minimum_age:'18', maximum_age:'30', age_cutoff_date:'2026-07-01', degrees:'B.Tech',
      specialisations:'Civil Engineering', experience_months:'0',
      fresh_UR:'19', fresh_EWS:'5', fresh_OBC_NCL:'13', fresh_SC:'7', fresh_ST:'4'
    }], [{ organisation_id:'org1', organisation_name:'Test Commission', organisation_status:'ACTIVE' }]);
    assert.deepEqual(parsed.errors, []);
    const imported = await importNotificationDrafts(env, parsed.groups, { email:'admin@example.invalid' });
    assert.equal(imported.posts_created, 1);
    assert.equal((await importNotificationDrafts(env, parsed.groups, { email:'admin@example.invalid' })).skipped.length, 1);
    assert.equal((await sqlOne(env, "SELECT publication_status FROM job_posts WHERE job_title='MT Civil'")).publication_status, 'DRAFT');

    const exam = { exam_name:'Test Exam', slug:'test-exam', recruitment_year:2026,
      answer_keys:[{ version_label:'v1', status:'PROVISIONAL', answers:{ q1:'A' } }] };
    await saveExamConfig(env, { ...exam, publication_status:'DRAFT' }, { user_id:'u1' }, 'exam1');
    assert.equal((await sqlOne(env, 'SELECT published_at FROM exam_answer_key_versions')).published_at, null);
    await saveExamConfig(env, { ...exam, publication_status:'PUBLISHED' }, { user_id:'u1' }, 'exam1');
    assert.equal(await discoverEvents(env, settings), 1);
    await saveExamConfig(env, { ...exam, publication_status:'PUBLISHED',
      answer_keys:[{ ...exam.answer_keys[0], status:'FINAL' }] }, { user_id:'u1' }, 'exam1');
    assert.equal(await discoverEvents(env, settings), 1);
    assert.equal(Number((await sqlOne(env, "SELECT count(*) AS n FROM notification_events WHERE category='ANSWER_KEY'")).n), 2);
  } finally {
    Object.assign(neonConfig, previous);
    if (sockets) {
      for (const ws of sockets.clients) ws.terminate();
      await new Promise(resolve => sockets.close(resolve));
    }
    if (server) await server.stop();
    await db.close();
  }
});
