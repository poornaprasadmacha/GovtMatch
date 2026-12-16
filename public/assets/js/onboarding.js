/**
 * GovtMatch by CEERAS - 7-Step Candidate Eligibility Onboarding Wizard
 */

import { apiRequest, getConfig } from './api.js';
import { requireUserSession, logoutUser } from './auth.js';
import { mountUserShell } from './components.js';
import { esc, safeJson, showToast } from './utils.js';

const STEPS = [
  '1. Personal Info',
  '2. Category',
  '3. Education',
  '4. Experience',
  '5. Certifications',
  '6. Preferences',
  '7. Email Consent',
];

export async function initOnboarding() {
  const session = await requireUserSession();
  if (!session) return;
  const config = await getConfig();
  mountUserShell({ activePage: 'profile', user: session.user, onLogout: () => logoutUser(), demoMode: config.demo_mode });

  const masters = config.masters || {};
  const profileRes = await apiRequest('/api/user/profile');
  const bundle = profileRes.data;

  let currentStep = 0;
  const state = {
    personal: {
      full_name: bundle.user?.full_name || '',
      email: bundle.user?.email || '',
      date_of_birth: bundle.profile?.date_of_birth || '',
      gender: bundle.profile?.gender || '',
      nationality: bundle.profile?.nationality || 'Indian',
      domicile_state: bundle.profile?.domicile_state || '',
      language: 'English',
    },
    category: {
      central_category: bundle.profile?.central_category || 'UR',
      state_category: bundle.profile?.state_category || '',
      obc_ncl_status: bundle.profile?.obc_ncl_status || '',
      pwbd_status: bundle.profile?.pwbd_status || 'NO',
      disability_category: bundle.profile?.disability_category || '',
      ex_serviceman: bundle.profile?.ex_serviceman || 'NO',
      government_employee: bundle.profile?.government_employee || 'NO',
      departmental_candidate: bundle.profile?.departmental_candidate || 'NO',
    },
    qualifications: bundle.qualifications || [],
    experience: bundle.experience || [],
    certifications: bundle.certifications || [],
    preferences: {
      preferred_states: safeJson(bundle.preferences?.preferred_states_json, []),
      recruitment_categories: safeJson(bundle.preferences?.recruitment_categories_json, []),
      selection_process: safeJson(bundle.preferences?.selection_process_json, []),
      employment_types: safeJson(bundle.preferences?.employment_types_json, []),
      email_enabled: Boolean(bundle.preferences?.email_enabled),
      email_frequency: bundle.preferences?.email_frequency || 'DAILY',
      deadline_alerts: bundle.preferences?.deadline_alerts !== false,
      saved_job_alerts: bundle.preferences?.saved_job_alerts !== false,
      applied_job_alerts: bundle.preferences?.applied_job_alerts !== false,
    },
  };

  const stepperEl = document.getElementById('onboarding-stepper');
  const bodyEl = document.getElementById('onboarding-body');
  const progressFill = document.getElementById('onboarding-progress-fill');

  function render() {
    const pct = Math.round(((currentStep + 1) / STEPS.length) * 100);
    if (progressFill) progressFill.style.width = `${pct}%`;

    stepperEl.innerHTML = STEPS.map((label, idx) => `
      <button type="button" class="stepper__item ${idx === currentStep ? 'is-active' : idx < currentStep ? 'is-done' : ''}" data-step="${idx}">
        ${esc(label)}
      </button>
    `).join('');
    stepperEl.querySelectorAll('button').forEach((btn) => {
      btn.addEventListener('click', () => {
        saveCurrentInputsToState();
        currentStep = Number(btn.dataset.step);
        render();
      });
    });

    if (currentStep === 0) renderStep1();
    else if (currentStep === 1) renderStep2();
    else if (currentStep === 2) renderStep3();
    else if (currentStep === 3) renderStep4();
    else if (currentStep === 4) renderStep5();
    else if (currentStep === 5) renderStep6();
    else renderStep7();
  }

  function saveCurrentInputsToState() {
    if (currentStep === 0) {
      state.personal.full_name = val('ob-fullname');
      state.personal.date_of_birth = val('ob-dob');
      state.personal.gender = val('ob-gender');
      state.personal.nationality = val('ob-nationality');
      state.personal.domicile_state = val('ob-domicile');
    } else if (currentStep === 1) {
      state.category.central_category = val('ob-central-cat');
      state.category.state_category = val('ob-state-cat');
      state.category.obc_ncl_status = val('ob-obc-ncl');
      state.category.pwbd_status = val('ob-pwbd');
      state.category.disability_category = val('ob-disability');
      state.category.ex_serviceman = val('ob-esm');
      state.category.government_employee = val('ob-gov-emp');
      state.category.departmental_candidate = val('ob-dept');
    } else if (currentStep === 5) {
      state.preferences.preferred_states = checkedVals('pref-states');
      state.preferences.recruitment_categories = checkedVals('pref-cats');
      state.preferences.selection_process = checkedVals('pref-sel');
      state.preferences.employment_types = checkedVals('pref-emp');
    } else if (currentStep === 6) {
      state.preferences.email_enabled = document.getElementById('ob-email-enabled')?.checked || false;
      state.preferences.email_frequency = val('ob-email-freq') || 'DAILY';
      state.preferences.deadline_alerts = document.getElementById('ob-deadline-alerts')?.checked || false;
      state.preferences.saved_job_alerts = document.getElementById('ob-saved-alerts')?.checked || false;
      state.preferences.applied_job_alerts = document.getElementById('ob-applied-alerts')?.checked || false;
    }
  }

  function renderNavButtons(isFinal = false) {
    return `
      <div style="display:flex;justify-content:space-between;gap:12px;margin-top:20px;padding-top:16px;border-top:1px solid var(--border);">
        <button type="button" id="ob-prev" class="btn btn--secondary" ${currentStep === 0 ? 'disabled' : ''}>Back</button>
        <div style="display:flex;gap:8px;">
          <button type="button" id="ob-next" class="btn btn--primary">${isFinal ? 'Save & Complete Profile' : 'Save & Continue'}</button>
        </div>
      </div>
    `;
  }

  function bindNav(isFinal = false) {
    document.getElementById('ob-prev')?.addEventListener('click', () => {
      saveCurrentInputsToState();
      if (currentStep > 0) {
        currentStep--;
        render();
      }
    });
    document.getElementById('ob-next')?.addEventListener('click', async () => {
      saveCurrentInputsToState();
      if (currentStep === 0 && !state.personal.date_of_birth) {
        showToast('Please enter your date of birth for accurate age calculation.', 'error');
        return;
      }
      if (isFinal) {
        try {
          await apiRequest('/api/user/profile', {
            method: 'PUT',
            body: JSON.stringify({
              ...state.personal,
              ...state.category,
              onboarding_completed: true,
            }),
          });
          await apiRequest('/api/user/preferences', {
            method: 'PUT',
            body: JSON.stringify(state.preferences),
          });
          showToast('Eligibility profile completed!', 'success');
          window.location.href = '/dashboard.html';
        } catch (err) {
          showToast(err.message, 'error');
        }
      } else {
        // Persist profile on steps 1 & 2
        if (currentStep <= 1) {
          try {
            await apiRequest('/api/user/profile', {
              method: 'PUT',
              body: JSON.stringify({ ...state.personal, ...state.category }),
            });
          } catch (err) {
            showToast(err.message, 'error');
            return;
          }
        }
        currentStep++;
        render();
      }
    });
  }

  function renderStep1() {
    const locs = masters.locations || [];
    bodyEl.innerHTML = `
      <h2 class="card__title" style="margin-bottom:12px;">Step 1: Personal Information</h2>
      <p class="card__subtitle" style="margin-bottom:16px;">We never ask for Aadhaar, PAN, or sensitive identity documents.</p>
      <div class="form-row">
        <div class="form-group"><label class="form-label" for="ob-fullname">Full Name</label><input id="ob-fullname" class="form-control" value="${esc(state.personal.full_name)}" required></div>
        <div class="form-group"><label class="form-label" for="ob-email">Verified Email</label><input id="ob-email" class="form-control" value="${esc(state.personal.email)}" disabled></div>
      </div>
      <div class="form-row">
        <div class="form-group"><label class="form-label" for="ob-dob">Date of Birth <span class="form-label__req">*</span></label><input id="ob-dob" type="date" class="form-control" value="${esc(state.personal.date_of_birth)}" required></div>
        <div class="form-group"><label class="form-label" for="ob-gender">Gender</label>
          <select id="ob-gender" class="form-control">
            <option value="">Select</option>
            ${['Female', 'Male', 'Other', 'Prefer not to say'].map((g) => `<option value="${g}" ${state.personal.gender === g ? 'selected' : ''}>${g}</option>`).join('')}
          </select>
        </div>
      </div>
      <div class="form-row">
        <div class="form-group"><label class="form-label" for="ob-nationality">Nationality / Citizenship</label>
          <select id="ob-nationality" class="form-control">
            <option value="Indian" ${state.personal.nationality === 'Indian' ? 'selected' : ''}>Indian</option>
            <option value="Other" ${state.personal.nationality === 'Other' ? 'selected' : ''}>Other Eligible Subject</option>
          </select>
        </div>
        <div class="form-group"><label class="form-label" for="ob-domicile">Domicile State / Union Territory</label>
          <select id="ob-domicile" class="form-control">
            <option value="">Select State / UT</option>
            ${locs.map((l) => `<option value="${esc(l.name)}" ${state.personal.domicile_state === l.name ? 'selected' : ''}>${esc(l.name)} (${l.type})</option>`).join('')}
          </select>
        </div>
      </div>
      ${renderNavButtons()}
    `;
    bindNav();
  }

  function renderStep2() {
    const cats = masters.reservation_categories || [];
    bodyEl.innerHTML = `
      <h2 class="card__title" style="margin-bottom:12px;">Step 2: Reservation & Special Categories</h2>
      <p class="card__subtitle" style="margin-bottom:16px;">Central and state reservation categories are evaluated independently. State OBC recognition does not automatically confer Central OBC-NCL status.</p>
      <div class="form-row">
        <div class="form-group"><label class="form-label" for="ob-central-cat">Central Reservation Category</label>
          <select id="ob-central-cat" class="form-control">${cats.map((c) => `<option value="${esc(c.code)}" ${state.category.central_category === c.code ? 'selected' : ''}>${esc(c.label)}</option>`).join('')}</select>
        </div>
        <div class="form-group"><label class="form-label" for="ob-state-cat">State Reservation Category (if different)</label>
          <select id="ob-state-cat" class="form-control"><option value="">Same / Not Configured</option>${cats.map((c) => `<option value="${esc(c.code)}" ${state.category.state_category === c.code ? 'selected' : ''}>${esc(c.label)}</option>`).join('')}</select>
        </div>
      </div>
      <div class="form-row">
        <div class="form-group"><label class="form-label" for="ob-obc-ncl">Central OBC-NCL Certificate Status</label>
          <select id="ob-obc-ncl" class="form-control">
            <option value="">Not Applicable / Unknown</option>
            <option value="YES" ${state.category.obc_ncl_status === 'YES' ? 'selected' : ''}>Valid Non-Creamy Layer (OBC-NCL)</option>
            <option value="NO" ${state.category.obc_ncl_status === 'NO' ? 'selected' : ''}>Creamy Layer</option>
          </select>
        </div>
        <div class="form-group"><label class="form-label" for="ob-pwbd">PwBD Status</label>
          <select id="ob-pwbd" class="form-control">
            <option value="NO" ${state.category.pwbd_status === 'NO' ? 'selected' : ''}>No</option>
            <option value="YES" ${state.category.pwbd_status === 'YES' ? 'selected' : ''}>Yes (Benchmark Disability)</option>
          </select>
        </div>
      </div>
      <div class="form-row">
        <div class="form-group"><label class="form-label" for="ob-disability">Disability Category (if PwBD)</label><input id="ob-disability" class="form-control" value="${esc(state.category.disability_category)}" placeholder="e.g., VI, HI, LD, MD"></div>
        <div class="form-group"><label class="form-label" for="ob-esm">Ex-Serviceman</label>
          <select id="ob-esm" class="form-control"><option value="NO" ${state.category.ex_serviceman === 'NO' ? 'selected' : ''}>No</option><option value="YES" ${state.category.ex_serviceman === 'YES' ? 'selected' : ''}>Yes</option></select>
        </div>
      </div>
      <div class="form-row">
        <div class="form-group"><label class="form-label" for="ob-gov-emp">Serving Government Employee</label>
          <select id="ob-gov-emp" class="form-control"><option value="NO" ${state.category.government_employee === 'NO' ? 'selected' : ''}>No</option><option value="YES" ${state.category.government_employee === 'YES' ? 'selected' : ''}>Yes</option></select>
        </div>
        <div class="form-group"><label class="form-label" for="ob-dept">Departmental Candidate</label>
          <select id="ob-dept" class="form-control"><option value="NO" ${state.category.departmental_candidate === 'NO' ? 'selected' : ''}>No</option><option value="YES" ${state.category.departmental_candidate === 'YES' ? 'selected' : ''}>Yes</option></select>
        </div>
      </div>
      ${renderNavButtons()}
    `;
    bindNav();
  }

  function renderStep3() {
    const qTypes = masters.qualification_types || [];
    const degrees = masters.degree_names || [];
    const specs = masters.specialisations || [];
    bodyEl.innerHTML = `
      <h2 class="card__title" style="margin-bottom:8px;">Step 3: Educational Qualifications</h2>
      <p class="card__subtitle" style="margin-bottom:14px;">Add all qualifications (10th, 12th, ITI, Diploma, Bachelor's, Master's). GovtMatch does not automatically convert CGPA into percentage.</p>
      <div id="ob-qual-list" style="margin-bottom:16px;">
        ${state.qualifications.length === 0 ? '<div class="alert alert--info">No qualifications added yet. Add at least one below.</div>' : state.qualifications.map((q) => `
          <div class="card card--compact" style="margin-bottom:8px;display:flex;justify-content:space-between;align-items:center;gap:10px;">
            <div>
              <strong>${esc(q.degree_name || q.qualification_type)}</strong> — ${esc(q.specialisation || 'General')}
              <div style="font-size:0.75rem;color:var(--text-secondary);">${esc(q.institution)} | ${esc(q.completion_status)} (${esc(q.passing_year || '')}) ${q.percentage ? '| ' + esc(q.percentage) + '%' : ''} ${q.cgpa ? '| CGPA ' + esc(q.cgpa) : ''}</div>
            </div>
            <button type="button" class="btn btn--danger btn--sm del-qual-btn" data-id="${esc(q.qualification_id)}">Remove</button>
          </div>
        `).join('')}
      </div>
      <form id="ob-add-qual-form" class="card card--compact" style="background:var(--bg-page);">
        <h3 style="font-size:0.9375rem;font-weight:600;color:var(--navy);margin-bottom:10px;">Add Qualification</h3>
        <div class="form-row">
          <div class="form-group"><label class="form-label">Qualification Type</label><select id="q-type" class="form-control">${qTypes.map((t) => `<option value="${esc(t)}">${esc(t)}</option>`).join('')}</select></div>
          <div class="form-group"><label class="form-label">Degree / Course</label><select id="q-degree" class="form-control">${degrees.map((d) => `<option value="${esc(d)}">${esc(d)}</option>`).join('')}</select></div>
          <div class="form-group"><label class="form-label">Branch / Specialisation</label><select id="q-spec" class="form-control">${specs.map((s) => `<option value="${esc(s)}">${esc(s)}</option>`).join('')}</select></div>
        </div>
        <div class="form-row">
          <div class="form-group"><label class="form-label">University / Board</label><input id="q-inst" class="form-control" required></div>
          <div class="form-group"><label class="form-label">Completion Status</label><select id="q-status" class="form-control"><option>Completed</option><option>Final Year</option><option>Pursuing</option></select></div>
          <div class="form-group"><label class="form-label">Passing Year</label><input id="q-year" type="number" class="form-control" min="1970" max="2035"></div>
        </div>
        <div class="form-row">
          <div class="form-group"><label class="form-label">Completion / Result Date</label><input id="q-date" type="date" class="form-control"></div>
          <div class="form-group"><label class="form-label">Official Percentage (%)</label><input id="q-pct" type="number" step="0.01" min="0" max="100" class="form-control"></div>
          <div class="form-group"><label class="form-label">CGPA (if applicable)</label><input id="q-cgpa" type="number" step="0.01" min="0" max="10" class="form-control"></div>
          <div class="form-group"><label class="form-label">Study Mode</label><select id="q-mode" class="form-control"><option>Full-Time Regular</option><option>Part-Time</option><option>Distance / Open</option></select></div>
        </div>
        <button type="submit" class="btn btn--secondary btn--sm">Add Qualification</button>
      </form>
      ${renderNavButtons()}
    `;
    document.getElementById('ob-add-qual-form').onsubmit = async (e) => {
      e.preventDefault();
      try {
        const res = await apiRequest('/api/user/qualifications', {
          method: 'POST',
          body: JSON.stringify({
            qualification_type: val('q-type'),
            degree_name: val('q-degree'),
            specialisation: val('q-spec'),
            institution: val('q-inst'),
            completion_status: val('q-status'),
            passing_year: val('q-year'),
            completion_date: val('q-date'),
            percentage: val('q-pct'),
            cgpa: val('q-cgpa'),
            study_mode: val('q-mode'),
            recognition_status: 'Recognised',
          }),
        });
        state.qualifications.push(res.data);
        renderStep3();
      } catch (err) {
        showToast(err.message, 'error');
      }
    };
    bodyEl.querySelectorAll('.del-qual-btn').forEach((b) => {
      b.onclick = async () => {
        await apiRequest(`/api/user/qualifications/${encodeURIComponent(b.dataset.id)}`, { method: 'DELETE' });
        state.qualifications = state.qualifications.filter((q) => q.qualification_id !== b.dataset.id);
        renderStep3();
      };
    });
    bindNav();
  }

  function renderStep4() {
    bodyEl.innerHTML = `
      <h2 class="card__title" style="margin-bottom:8px;">Step 4: Work Experience</h2>
      <p class="card__subtitle" style="margin-bottom:14px;">Leave empty if you are a fresher. Overlapping employment dates are automatically merged during eligibility evaluation.</p>
      <div style="margin-bottom:16px;">
        ${state.experience.length === 0 ? '<div class="alert alert--info">Fresher status (0 experience records).</div>' : state.experience.map((ex) => `
          <div class="card card--compact" style="margin-bottom:8px;display:flex;justify-content:space-between;align-items:center;">
            <div><strong>${esc(ex.designation)}</strong> at ${esc(ex.organisation)} <div style="font-size:0.75rem;color:var(--text-secondary);">${esc(ex.employment_sector)} | ${esc(ex.employment_type)} | ${esc(ex.start_date)} to ${ex.currently_working ? 'Present' : esc(ex.end_date)}</div></div>
            <button type="button" class="btn btn--danger btn--sm del-exp-btn" data-id="${esc(ex.experience_id)}">Remove</button>
          </div>
        `).join('')}
      </div>
      <form id="ob-add-exp-form" class="card card--compact" style="background:var(--bg-page);">
        <div class="form-row">
          <div class="form-group"><label class="form-label">Organisation</label><input id="ex-org" class="form-control" required></div>
          <div class="form-group"><label class="form-label">Job Title / Designation</label><input id="ex-des" class="form-control" required></div>
        </div>
        <div class="form-row">
          <div class="form-group"><label class="form-label">Sector</label><select id="ex-sec" class="form-control"><option>Private</option><option>Central Government</option><option>State Government</option><option>PSU</option><option>Autonomous</option></select></div>
          <div class="form-group"><label class="form-label">Employment Type</label><select id="ex-type" class="form-control"><option>Regular</option><option>Contractual</option><option>Apprenticeship</option><option>Internship</option></select></div>
          <div class="form-group"><label class="form-label">Domain</label><input id="ex-dom" class="form-control" placeholder="e.g., Software Development, Civil Site"></div>
        </div>
        <div class="form-row">
          <div class="form-group"><label class="form-label">Start Date</label><input id="ex-start" type="date" class="form-control" required></div>
          <div class="form-group"><label class="form-label">End Date</label><input id="ex-end" type="date" class="form-control"></div>
          <div class="form-group" style="justify-content:center;"><label class="checkbox-label"><input type="checkbox" id="ex-curr"> Currently working here</label></div>
        </div>
        <button type="submit" class="btn btn--secondary btn--sm">Add Experience</button>
      </form>
      ${renderNavButtons()}
    `;
    document.getElementById('ob-add-exp-form').onsubmit = async (e) => {
      e.preventDefault();
      try {
        const res = await apiRequest('/api/user/experience', {
          method: 'POST',
          body: JSON.stringify({
            organisation: val('ex-org'),
            designation: val('ex-des'),
            employment_sector: val('ex-sec'),
            employment_type: val('ex-type'),
            experience_domain: val('ex-dom'),
            start_date: val('ex-start'),
            end_date: val('ex-end'),
            currently_working: document.getElementById('ex-curr').checked,
          }),
        });
        state.experience.push(res.data);
        renderStep4();
      } catch (err) {
        showToast(err.message, 'error');
      }
    };
    bodyEl.querySelectorAll('.del-exp-btn').forEach((b) => {
      b.onclick = async () => {
        await apiRequest(`/api/user/experience/${encodeURIComponent(b.dataset.id)}`, { method: 'DELETE' });
        state.experience = state.experience.filter((x) => x.experience_id !== b.dataset.id);
        renderStep4();
      };
    });
    bindNav();
  }

  function renderStep5() {
    bodyEl.innerHTML = `
      <h2 class="card__title" style="margin-bottom:8px;">Step 5: Additional Qualifications & Exam Scores (Optional)</h2>
      <p class="card__subtitle" style="margin-bottom:14px;">Add GATE, NET, SET, CTET, TET, typing/stenography speed, or driving licence details if applicable.</p>
      <div style="margin-bottom:14px;">
        ${state.certifications.map((c) => `
          <div class="card card--compact" style="margin-bottom:8px;display:flex;justify-content:space-between;">
            <span><strong>${esc(c.certification_type)}</strong>: ${esc(c.certification_name)} ${c.paper ? '(' + esc(c.paper) + ')' : ''} ${c.score ? '— Score: ' + esc(c.score) : ''} (${esc(c.examination_year || '')})</span>
          </div>
        `).join('')}
      </div>
      <form id="ob-add-cert-form" class="card card--compact" style="background:var(--bg-page);">
        <div class="form-row">
          <div class="form-group"><label class="form-label">Type</label><select id="c-type" class="form-control"><option>GATE</option><option>UGC-NET</option><option>CSIR-NET</option><option>SET</option><option>CTET</option><option>TET</option><option>Typing Speed</option><option>Stenography</option><option>Driving Licence</option><option>Other</option></select></div>
          <div class="form-group"><label class="form-label">Name / Trade</label><input id="c-name" class="form-control" required placeholder="e.g., GATE CS / English Typing 40 WPM"></div>
          <div class="form-group"><label class="form-label">Paper Code</label><input id="c-paper" class="form-control" placeholder="e.g., CS, EC"></div>
        </div>
        <div class="form-row">
          <div class="form-group"><label class="form-label">Score / Speed</label><input id="c-score" class="form-control"></div>
          <div class="form-group"><label class="form-label">Year</label><input id="c-year" class="form-control"></div>
        </div>
        <button type="submit" class="btn btn--secondary btn--sm">Add Qualification</button>
      </form>
      ${renderNavButtons()}
    `;
    document.getElementById('ob-add-cert-form').onsubmit = async (e) => {
      e.preventDefault();
      try {
        const res = await apiRequest('/api/user/certifications', {
          method: 'POST',
          body: JSON.stringify({
            certification_type: val('c-type'),
            certification_name: val('c-name'),
            paper: val('c-paper'),
            score: val('c-score'),
            examination_year: val('c-year'),
          }),
        });
        state.certifications.push(res.data);
        renderStep5();
      } catch (err) {
        showToast(err.message, 'error');
      }
    };
    bindNav();
  }

  function renderStep6() {
    const cats = masters.recruitment_categories || [];
    const locs = masters.locations || [];
    const sels = masters.selection_process || [];
    const emps = masters.employment_types || [];
    bodyEl.innerHTML = `
      <h2 class="card__title" style="margin-bottom:8px;">Step 6: Job Preferences</h2>
      <p class="card__subtitle" style="margin-bottom:14px;">Preferences shape recommendations and email digests; mandatory eligibility is always calculated separately.</p>
      <div class="form-group"><label class="form-label">Preferred Recruitment Sectors</label>
        <div style="display:grid;grid-template-columns:repeat(auto-fill,minmax(200px,1fr));gap:6px;">
          ${cats.map((c) => `<label class="checkbox-label"><input type="checkbox" name="pref-cats" value="${esc(c)}" ${state.preferences.recruitment_categories.includes(c) ? 'checked' : ''}> ${esc(c)}</label>`).join('')}
        </div>
      </div>
      <div class="form-group"><label class="form-label">Preferred Posting Locations (All India + States/UTs)</label>
        <div style="max-height:160px;overflow-y:auto;border:1px solid var(--border);padding:8px;border-radius:6px;display:grid;grid-template-columns:repeat(auto-fill,minmax(190px,1fr));gap:6px;">
          <label class="checkbox-label"><input type="checkbox" name="pref-states" value="All India" ${state.preferences.preferred_states.includes('All India') ? 'checked' : ''}> All India</label>
          ${locs.map((l) => `<label class="checkbox-label"><input type="checkbox" name="pref-states" value="${esc(l.name)}" ${state.preferences.preferred_states.includes(l.name) ? 'checked' : ''}> ${esc(l.name)}</label>`).join('')}
        </div>
      </div>
      <div class="form-row">
        <div class="form-group"><label class="form-label">Selection Process Preference</label>
          ${sels.map((s) => `<label class="checkbox-label"><input type="checkbox" name="pref-sel" value="${esc(s)}" ${state.preferences.selection_process.includes(s) ? 'checked' : ''}> ${esc(s)}</label>`).join('')}
        </div>
        <div class="form-group"><label class="form-label">Employment Type Preference</label>
          ${emps.map((em) => `<label class="checkbox-label"><input type="checkbox" name="pref-emp" value="${esc(em)}" ${state.preferences.employment_types.includes(em) ? 'checked' : ''}> ${esc(em)}</label>`).join('')}
        </div>
      </div>
      ${renderNavButtons()}
    `;
    bindNav();
  }

  function renderStep7() {
    bodyEl.innerHTML = `
      <h2 class="card__title" style="margin-bottom:8px;">Step 7: Email Notification Consent</h2>
      <p class="card__subtitle" style="margin-bottom:14px;">Control optional recruitment alerts. You can change or unsubscribe anytime.</p>
      <div class="card card--compact" style="background:var(--bg-page);">
        <div class="form-group">
          <label class="checkbox-label">
            <input type="checkbox" id="ob-email-enabled" ${state.preferences.email_enabled ? 'checked' : ''}>
            <span>I consent to receive personalised eligible government job digests and recruitment update emails from GovtMatch by CEERAS.</span>
          </label>
        </div>
        <div class="form-group">
          <label class="form-label" for="ob-email-freq">Digest Frequency</label>
          <select id="ob-email-freq" class="form-control">
            <option value="DAILY" ${state.preferences.email_frequency === 'DAILY' ? 'selected' : ''}>Daily Digest</option>
            <option value="WEEKLY" ${state.preferences.email_frequency === 'WEEKLY' ? 'selected' : ''}>Weekly Digest (Mondays)</option>
            <option value="IMPORTANT_ONLY" ${state.preferences.email_frequency === 'IMPORTANT_ONLY' ? 'selected' : ''}>Important Updates Only</option>
          </select>
        </div>
        <div class="form-group">
          <label class="checkbox-label"><input type="checkbox" id="ob-deadline-alerts" ${state.preferences.deadline_alerts ? 'checked' : ''}> Deadline reminders (7, 3, and 1 day before closing)</label>
          <label class="checkbox-label"><input type="checkbox" id="ob-saved-alerts" ${state.preferences.saved_job_alerts ? 'checked' : ''}> Updates for saved jobs</label>
          <label class="checkbox-label"><input type="checkbox" id="ob-applied-alerts" ${state.preferences.applied_job_alerts ? 'checked' : ''}> Exam, admit card, and result alerts for applied jobs</label>
        </div>
      </div>
      ${renderNavButtons(true)}
    `;
    bindNav(true);
  }

  function val(id) {
    return document.getElementById(id)?.value?.trim() || '';
  }
  function checkedVals(name) {
    return Array.from(document.querySelectorAll(`input[name="${name}"]:checked`)).map((el) => el.value);
  }

  render();
}
