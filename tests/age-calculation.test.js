import test from 'node:test';
import assert from 'node:assert/strict';
import {
  calculateAgeOnDate,
  evaluateAgeEligibility,
  COND_STATUS,
} from '../functions/_shared/eligibility.js';

test('exact birthday boundary on cut-off date', () => {
  // Born 2000-01-15, cutoff 2026-01-15 -> exactly 26y 0m 0d
  const exact = calculateAgeOnDate('2000-01-15', '2026-01-15');
  assert.deepEqual({ y: exact.years, m: exact.months, d: exact.days }, { y: 26, m: 0, d: 0 });

  // Day before 26th birthday: 2026-01-14 -> 25y 11m 30d
  const before = calculateAgeOnDate('2000-01-15', '2026-01-14');
  assert.equal(before.years, 25);

  // Max age 30 inclusive: 30y 0m 0d passes, 30y 0m 1d fails
  const job = { minimum_age: 18, maximum_age: 30, age_cutoff_date: '2026-01-15' };
  const passExact = evaluateAgeEligibility({ date_of_birth: '1996-01-15', central_category: 'UR' }, job, []);
  assert.equal(passExact.status, COND_STATUS.PASSED);

  const failOneDayOver = evaluateAgeEligibility({ date_of_birth: '1996-01-14', central_category: 'UR' }, job, []);
  assert.equal(failOneDayOver.status, COND_STATUS.FAILED);
});

test('leap-year Feb 29 birthdate calculations', () => {
  const nonLeapBefore = calculateAgeOnDate('2004-02-29', '2025-02-28');
  assert.equal(nonLeapBefore.years, 20);

  const nonLeapMar1 = calculateAgeOnDate('2004-02-29', '2025-03-01');
  assert.equal(nonLeapMar1.years, 21);

  const leapExact = calculateAgeOnDate('2004-02-29', '2024-02-29');
  assert.deepEqual({ y: leapExact.years, m: leapExact.months, d: leapExact.days }, { y: 20, m: 0, d: 0 });
});

test('minimum age boundary and exact DOB range', () => {
  const job = {
    minimum_age: 21,
    maximum_age: 30,
    age_cutoff_date: '2026-08-01',
    dob_min: '1996-08-02',
    dob_max: '2005-08-01',
  };
  const tooYoung = evaluateAgeEligibility({ date_of_birth: '2005-08-02', central_category: 'UR' }, job, []);
  assert.equal(tooYoung.status, COND_STATUS.FAILED);

  const valid = evaluateAgeEligibility({ date_of_birth: '2000-01-01', central_category: 'UR' }, job, []);
  assert.equal(valid.status, COND_STATUS.PASSED);
});

test('category age relaxation is configured per job (never hardcoded universally)', () => {
  const job = { minimum_age: 18, maximum_age: 30, age_cutoff_date: '2026-01-01', recruitment_scope: 'CENTRAL' };
  // Without any configured relaxation for OBC, 32-year-old OBC fails
  const noRel = evaluateAgeEligibility({ date_of_birth: '1994-01-01', central_category: 'OBC', obc_ncl_status: 'YES' }, job, []);
  assert.equal(noRel.status, COND_STATUS.FAILED);

  // With configured OBC 3-year relaxation, 32-year-old OBC passes
  const relaxations = [{ applicable_category: 'OBC', relaxation_years: 3, maximum_relaxed_age: 33 }];
  const withRel = evaluateAgeEligibility({ date_of_birth: '1994-01-01', central_category: 'OBC', obc_ncl_status: 'YES' }, job, relaxations);
  assert.equal(withRel.status, COND_STATUS.PASSED);

  // OBC without NCL certificate requires manual verification
  const missingNcl = evaluateAgeEligibility({ date_of_birth: '1994-01-01', central_category: 'OBC', obc_ncl_status: '' }, job, relaxations);
  assert.equal(missingNcl.status, COND_STATUS.NEEDS_VERIFICATION);
});

test('state versus central category separation and stackable cap', () => {
  const stateJob = { minimum_age: 18, maximum_age: 30, age_cutoff_date: '2026-01-01', recruitment_scope: 'STATE' };
  const rel = [{ applicable_category: 'OBC', relaxation_years: 3, maximum_relaxed_age: 33 }];
  const stateMissing = evaluateAgeEligibility({ date_of_birth: '1994-01-01', central_category: 'OBC', state_category: '' }, stateJob, rel);
  assert.equal(stateMissing.status, COND_STATUS.NEEDS_VERIFICATION);

  // Combined stackable relaxation capped at maximum_relaxed_age
  const centralJob = { minimum_age: 18, maximum_age: 30, age_cutoff_date: '2026-01-01', recruitment_scope: 'CENTRAL' };
  const stackRel = [
    { applicable_category: 'SC', relaxation_years: 5, maximum_relaxed_age: 40, combination_rules_json: { stackable: true } },
    { applicable_category: 'PWBD', applicable_conditions_json: { pwbd: true }, relaxation_years: 10, maximum_relaxed_age: 42, combination_rules_json: { stackable: true } },
  ];
  const stackedPass = evaluateAgeEligibility(
    { date_of_birth: '1985-01-01', central_category: 'SC', pwbd_status: 'YES' },
    centralJob,
    stackRel
  );
  assert.equal(stackedPass.status, COND_STATUS.PASSED);
});
