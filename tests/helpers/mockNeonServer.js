/**
 * Explicit development/test HTTP mock server implementing Neon's stateless POST /sql API.
 * Used strictly in automated tests when live Neon credentials are unavailable.
 */

import http from 'node:http';

export function createMockNeonServer({ jobs = [], organisations = [], updates = [], redirects = [], adminSidHashes = [], failNext = false } = {}) {
  const savedSet = new Set();
  const indexingEvents = [];
  const analyticsEvents = [];
  let shouldFail = failNext;

  const state = {
    savedSet,
    gender: 'Female',
    subscribed: true,
    indexingEvents,
    analyticsEvents,
    setShouldFail(v) {
      shouldFail = Boolean(v);
    },
  };

  const server = http.createServer(async (req, res) => {
    const chunks = [];
    for await (const c of req) chunks.push(c);
    if (shouldFail) {
      res.writeHead(500, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ message: 'Simulated database outage', code: '57P01' }));
      return;
    }

    const body = JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}');
    const q = String(body.query || '');
    const p = body.params || [];
    let rows = [];
    let rowCount = 0;

    if (/SELECT 1 AS ok/i.test(q)) {
      rows = [{ ok: 1 }];
    } else if (/FROM sessions s\s+JOIN users u/i.test(q)) {
      const isAdm = adminSidHashes.includes(String(p[0] || ''));
      rows = [{
        user_id: isAdm ? 'ADM_1' : 'USR_1', email: isAdm ? 'admin@ceeras.in' : 'aspirant@example.in',
        full_name: isAdm ? 'Admin User' : 'Test User', role: isAdm ? 'SUPER_ADMIN' : 'PREMIUM',
        admin_role: isAdm ? 'SUPER_ADMIN' : null, is_premium: state.subscribed, gender: state.gender,
        onboarding_completed: true,
      }];
    } else if (/FROM admins WHERE LOWER\(email\)/i.test(q)) {
      rows = p[0] === 'admin@ceeras.in' ? [{ admin_role: 'SUPER_ADMIN' }] : [];
    } else if (/FROM subscriptions/i.test(q) && /SELECT subscription_id/i.test(q)) {
      rows = state.subscribed ? [{ subscription_id: 'SUB_1' }] : [];
    } else if (/FROM subscriptions/i.test(q)) {
      rows = [{ subscription_id: 'SUB_1', status: 'ACTIVE', expiry_date: state.subscribed ? '2099-01-01' : '2000-01-01' }];
    } else if (/FROM users WHERE user_id = \$1|FROM users u LEFT JOIN user_profiles p ON p.user_id = u.user_id/i.test(q)) {
      const isAdm = p[0] === 'ADM_1';
      rows = [{
        user_id: isAdm ? 'ADM_1' : 'USR_1',
        email: isAdm ? 'admin@ceeras.in' : 'aspirant@example.in',
        full_name: isAdm ? 'Admin User' : 'Test User',
        role: isAdm ? 'SUPER_ADMIN' : 'PREMIUM',
        gender: state.gender,
        account_status: 'ACTIVE',
        onboarding_completed: true,
      }];
    } else if (/FROM user_profiles/i.test(q)) {
      rows = [{ user_id: 'USR_1', date_of_birth: '2000-01-01', central_category: 'UR', nationality: 'Indian', domicile_state: 'Telangana' }];
    } else if (/FROM user_qualifications/i.test(q)) {
      rows = [{ degree_name: 'B.Tech', specialisation: 'Computer Science and Engineering', completion_status: 'Completed' }];
    } else if (/FROM user_experience/i.test(q) || /FROM user_certifications/i.test(q) || /FROM user_preferences/i.test(q)) {
      rows = [];
    } else if (/AS published_jobs/i.test(q)) {
      rows = [{
        published_jobs: jobs.filter((j) => j.publication_status === 'PUBLISHED').length,
        closing_soon: jobs.filter((j) => j.publication_status === 'PUBLISHED' && j.is_closing_soon).length,
        central_jobs: jobs.filter((j) => j.recruitment_scope === 'CENTRAL').length,
        state_jobs: jobs.filter((j) => j.recruitment_scope === 'STATE').length,
        psu_jobs: jobs.filter((j) => j.recruitment_scope === 'PSU').length,
        organisations_count: organisations.length,
        updates_count: updates.length,
      }];
    } else if (/AS parent_updated/i.test(q)) {
      rows=jobs.filter(j=>j.publication_status==='PUBLISHED' && (!p.length || j.slug===p[0]))
        .map(j=>({...j,updates_count:updates.filter(u=>u.job_id===j.job_id).length}));
    } else if (/FROM url_redirects WHERE source_path = \$1/i.test(q)) {
      const r = redirects.find((x) => x.source_path === p[0]);
      rows = r ? [r] : [];
    } else if (/FROM job_posts j[\s\S]*WHERE j\.job_id = \$1 OR j\.slug = \$1/i.test(q)) {
      const lookup = String(p[0] || '');
      const found = jobs.find((j) => j.job_id === lookup || j.slug === lookup);
      rows = found ? [found] : [];
    } else if (/FROM job_posts j[\s\S]*WHERE j\.publication_status = 'PUBLISHED'/i.test(q)) {
      rows = jobs.filter((j) => j.publication_status === 'PUBLISHED');
    } else if (/FROM job_posts j/i.test(q) && /SELECT j\.job_id, j\.job_title, j\.slug/i.test(q)) {
      rows = jobs;
    } else if (/FROM eligibility_rules WHERE job_id = \$1/i.test(q)) {
      const found = jobs.find((j) => j.job_id === p[0]);
      rows = found?.eligibility_rules || [];
    } else if (/FROM eligibility_rules r/i.test(q)) {
      rows = jobs.flatMap((j) => (j.eligibility_rules || []).map((r) => ({ ...r, job_id: j.job_id })));
    } else if (/FROM age_relaxations WHERE job_id = \$1/i.test(q)) {
      const found = jobs.find((j) => j.job_id === p[0]);
      rows = found?.age_relaxations || [];
    } else if (/FROM age_relaxations a/i.test(q)) {
      rows = jobs.flatMap((j) => (j.age_relaxations || []).map((a) => ({ ...a, job_id: j.job_id })));
    } else if (/FROM organisations/i.test(q)) {
      rows = organisations;
    } else if (/FROM job_updates/i.test(q)) {
      rows = updates.filter(u=> {
        if (/AND u\.slug=\$1/i.test(q)) return u.slug===p[0];
        if (/AND lower\(u\.update_id\)=\$1/i.test(q)) return u.update_id.toLowerCase()===p[0];
        if (/AND u\.job_id=\$1/i.test(q)) return u.job_id===p[0];
        return true;
      });
    } else if (/FROM seo_guides/i.test(q) || /FROM seo_landing_pages/i.test(q)) {
      rows = [];
    } else if (/FROM official_sources/i.test(q) || /FROM analytics_events/i.test(q)) {
      rows = [{ cnt: 0 }];
    } else if (/FROM indexing_events/i.test(q)) {
      rows = indexingEvents;
    } else if (/INSERT INTO indexing_events/i.test(q)) {
      const rec = { event_id: p[0], url: p[1], entity_type: p[2], entity_id: p[3], action_type: p[4], provider: p[5], status: 'PENDING' };
      indexingEvents.push(rec);
      rows = [rec];
      rowCount = 1;
    } else if (/INSERT INTO analytics_events/i.test(q)) {
      analyticsEvents.push({ event_type: p[1], path: p[2] });
      rowCount = 1;
    } else if (/INSERT INTO saved_jobs/i.test(q)) {
      savedSet.add(p[2]);
      rows = [{ saved_id: p[0], user_id: p[1], job_id: p[2], saved_at: p[3] }];
      rowCount = 1;
    } else if (/DELETE FROM saved_jobs/i.test(q)) {
      savedSet.delete(p[1]);
      rowCount = 1;
    } else if (/FROM saved_jobs/i.test(q)) {
      rows = Array.from(savedSet).map((id) => ({ saved_id: 'SAV_1', user_id: 'USR_1', job_id: id }));
    } else if (/FROM applications/i.test(q)) {
      rows = [];
    } else if (/UPDATE job_posts[\s\S]*SET slug/i.test(q)) {
      const found = jobs.find((j) => j.job_id === p[7]);
      if (found) {
        found.slug = p[0];
        found.seo_title = p[1];
        found.meta_description = p[2];
        found.indexable = p[5];
        rows = [found];
      }
    } else if (/AS broken_count/i.test(q)) {
      rows = [{ broken_count: 0 }];
    }

    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ rows, rowCount: rowCount || rows.length }));
  });

  return { server, state };
}
