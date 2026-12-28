import test from 'node:test';
import assert from 'node:assert/strict';
import { computeProfileStrength, renderProfileWorkspace } from '../public/assets/js/profile.js';

const completeData = {
  user: { full_name: 'Asha Devi', email: 'asha@example.org', is_premium: true },
  profile: {
    date_of_birth: '2000-05-10',
    domicile_state: 'Telangana',
    central_category: 'OBC',
    gender: 'Female',
    pwbd_status: 'YES',
    disability_category: 'LD',
    ex_serviceman: 'NO',
    government_employee: 'NO',
    departmental_candidate: 'NO',
  },
  qualifications: [
    { degree_name: 'B.Tech', specialisation: 'Computer Science and Engineering' },
    { degree_name: '12th', specialisation: 'PCM' },
  ],
  experience: [
    { designation: 'Junior Engineer', organisation: 'State Grid' },
  ],
  certifications: [
    { certification_name: 'GATE CS' },
  ],
  preferences: {
    recruitment_categories_json: JSON.stringify(['PSU', 'Central', 'Banking', 'Railways', 'State']),
    preferred_states_json: JSON.stringify(['Telangana', 'Delhi']),
  },
  subscription: { is_active: true, expiry_date: '2027-06-30' },
};

test('profile strength reflects real fields and highlights actionable gaps', () => {
  const full = computeProfileStrength(completeData);
  assert.equal(full.percentage, 100);
  assert.deepEqual(full.missing, []);

  const partial = computeProfileStrength({
    user: { full_name: 'Ravi' },
    profile: { central_category: 'UR' },
    qualifications: [],
    preferences: { recruitment_categories_json: '[]' },
  });
  assert.equal(partial.percentage, 25);
  assert.deepEqual(
    partial.missing.map((m) => m.label),
    ['Add date of birth', 'Set domicile state', 'Add qualification', 'Choose sectors']
  );
  assert.equal(partial.missing[2].href, '/onboarding?step=1');
});

test('profile workspace renders hierarchy, real summaries and accessible privacy controls', () => {
  const { html, member } = renderProfileWorkspace(completeData, {
    sessionUser: completeData.user,
    showInstall: false,
  });

  assert.equal(member.avatar, 'female');
  assert.doesNotMatch(html, /Eligibility profile 100% complete/);
  assert.doesNotMatch(html, /href="\/eligible-jobs"[^>]*>View eligible jobs</);
  assert.match(html, /Eligibility Profile/);
  assert.match(html, /Tools &amp; Alerts/);
  assert.match(html, /Account &amp; Privacy/);
  assert.match(html, /DOB 10 May 2000 · OBC · Telangana/);
  assert.match(html, /PwBD \(LD\)/);
  assert.doesNotMatch(html, /Ex-Serviceman|Govt Employee/);
  assert.match(html, /B\.Tech · Computer Science and Engineering \(\+1 more\)/);
  assert.match(html, /1 exam score/);
  assert.match(html, /Junior Engineer at State Grid/);
  assert.match(html, /\+1 more/);
  assert.match(html, /plan-label--active/);
  assert.match(html, /id="toggle-privacy-panel"[^>]*aria-expanded="false"/);
  assert.match(html, /id="privacy-panel"[^>]*hidden/);
});
