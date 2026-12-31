import { enableCustomChoices } from './search-choices.js?v=1';
/**
 * GovtMatch - Simplified 5-Step Mobile-First Eligibility Setup
 */

import { apiRequest, getConfig } from './api.js?v=20261231a';
import { requireUserSession, logoutUser, setCachedUserHint } from './auth.js?v=20261231a';
import { mountUserShell } from './components.js?v=20261231a';
import { esc, safeJson, showToast } from './utils.js?v=20261231a';
import { renderSpinner } from './loading.js?v=20261231c';

const STEPS = [
  '1. Personal',
  '2. Education',
  '3. Experience',
  '4. Preferences',
  '5. Alerts',
];

export async function initOnboarding({ session, read = apiRequest } = {}) {
  session ||= await requireUserSession();
  if (!session) return;
  const config = await getConfig();
  mountUserShell({ activePage: 'profile', user: session.user, onLogout: () => logoutUser(), demoMode: session.demo_mode });

  const masters = config.masters || {};
  const profileRes = await read('/api/user/profile');
  const bundle = profileRes.data;

  const urlStep = Number(new URLSearchParams(window.location.search).get('step'));
  let currentStep = Number.isInteger(urlStep) && urlStep >= 0 && urlStep < STEPS.length ? urlStep : 0;

  const state = {
    personal: {
      full_name: bundle.user?.full_name || '',
      email: bundle.user?.email || '',
      date_of_birth: bundle.profile?.date_of_birth || '',
      gender: bundle.profile?.gender || '',
      nationality: bundle.profile?.nationality || 'Indian',
      domicile_state: bundle.profile?.domicile_state || '',
      languages: Array.isArray(bundle.profile?.languages_json) ? bundle.profile.languages_json.join(', ') : '',
    },
    category: {
      central_category: bundle.profile?.central_category || 'UR',
      state_category: bundle.profile?.state_category || '',
      obc_ncl_status: bundle.profile?.obc_ncl_status || '',
      ews_status: bundle.profile?.ews_status || '',
      pwbd_status: bundle.profile?.pwbd_status || 'NO',
      disability_category: bundle.profile?.disability_category || '',
      ex_serviceman: bundle.profile?.ex_serviceman || 'NO',
      government_employee: bundle.profile?.government_employee || 'NO',
      departmental_candidate: bundle.profile?.departmental_candidate || 'NO',
      department: bundle.profile?.other_conditions?.department || '',
    },
    other_conditions: bundle.profile?.other_conditions || {},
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
  const progressEl = document.getElementById('onboarding-progress');
  let saving = false;

  function render() {
    const pct = Math.round(((currentStep + 1) / STEPS.length) * 100);
    if (progressFill) progressFill.style.width = `${pct}%`;
    progressEl?.setAttribute('aria-valuenow', String(pct));

    stepperEl.innerHTML = `<div class="onboarding-step-caption">Step ${currentStep + 1} of ${STEPS.length}</div>` +
      STEPS.map((label, idx) => `
      <button type="button" class="stepper__item ${idx === currentStep ? 'is-active' : idx < currentStep ? 'is-done' : ''}" data-step="${idx}" ${idx === currentStep ? 'aria-current="step"' : ''}>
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
    else renderStep5();
    const stepTitle = bodyEl.querySelector('h2');
    stepTitle?.setAttribute('tabindex', '-1');
    stepTitle?.focus();
  }

  function saveCurrentInputsToState() {
    if (currentStep === 0) {
      state.personal.full_name = val('ob-fullname');
      const dDay = val('ob-dob-day');
      const dMon = val('ob-dob-month');
      const dYear = val('ob-dob-year');
      if (dDay || dMon || dYear) {
        const dd = Number(dDay), mm = Number(dMon), yyyy = Number(dYear);
        const iso = `${String(yyyy).padStart(4, '0')}-${String(mm).padStart(2, '0')}-${String(dd).padStart(2, '0')}`;
        const dt = new Date(Date.UTC(yyyy, mm - 1, dd));
        state.personal.date_of_birth = (yyyy >= 1940 && yyyy <= 2020 && mm >= 1 && mm <= 12 && dd >= 1 && dd <= 31 &&
          dt.getUTCFullYear() === yyyy && dt.getUTCMonth() === mm - 1 && dt.getUTCDate() === dd) ? iso : '';
      } else {
        state.personal.date_of_birth = val('ob-dob');
      }
      state.personal.domicile_state = val('ob-domicile');
      state.personal.gender = val('ob-gender');
      state.personal.nationality = val('ob-nationality') || 'Indian';
      state.personal.languages = val('ob-languages');
      state.category.central_category = val('ob-central-cat') || 'UR';
      state.category.state_category = val('ob-state-cat');
      state.category.obc_ncl_status = val('ob-obc-ncl');
      state.category.ews_status = val('ob-ews');
      state.category.pwbd_status = val('ob-pwbd') || 'NO';
      state.category.disability_category = val('ob-disability');
      state.category.ex_serviceman = val('ob-esm') || 'NO';
      state.category.government_employee = val('ob-gov-emp') || 'NO';
      state.category.departmental_candidate = val('ob-dept') || 'NO';
      state.category.department = val('ob-dept-name');
    } else if (currentStep === 3) {
      state.preferences.preferred_states = checkedVals('pref-states');
      state.preferences.recruitment_categories = checkedVals('pref-cats');
      state.preferences.selection_process = checkedVals('pref-sel');
      state.preferences.employment_types = checkedVals('pref-emp');
    } else if (currentStep === 4) {
      state.preferences.email_enabled = document.getElementById('ob-email-enabled')?.checked || false;
      state.preferences.email_frequency = val('ob-email-freq') || 'DAILY';
      state.preferences.deadline_alerts = document.getElementById('ob-deadline-alerts')?.checked || false;
      state.preferences.saved_job_alerts = document.getElementById('ob-saved-alerts')?.checked || false;
      state.preferences.applied_job_alerts = document.getElementById('ob-applied-alerts')?.checked || false;
    }
  }

  function renderNavButtons(isFinal = false) {
    return `
      <div style="display:flex;justify-content:space-between;gap:8px;margin-top:16px;padding-top:12px;border-top:1px solid var(--border);">
        <button type="button" id="ob-prev" class="btn btn--secondary" ${currentStep === 0 ? 'disabled' : ''}>Back</button>
        <button type="button" id="ob-next" class="btn btn--primary">${isFinal ? 'Save & Finish' : currentStep === 0 ? 'Save and Continue' : 'Continue'}</button>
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
      if (saving) return;
      saveCurrentInputsToState();
      if (currentStep === 0) {
        if (!state.personal.full_name) {
          showToast('Enter your full name.', 'error');
          document.getElementById('ob-fullname')?.focus();
          return;
        }
        if (!state.personal.date_of_birth) {
          showToast('Enter a real date of birth, such as 14 08 1999.', 'error');
          (document.getElementById('ob-dob-day') || document.getElementById('ob-dob'))?.focus();
          return;
        }
      }
      saving = true;
      const nextButton = document.getElementById('ob-next');
      if (nextButton) {
        nextButton.disabled = true;
        nextButton.innerHTML = `${renderSpinner({ size: 14, ariaLabel: 'Saving' })} Saving...`;
      }
      try {
        if (isFinal) {
          const langList = String(state.personal.languages || '').split(',').map((s) => s.trim()).filter(Boolean);
          await apiRequest('/api/user/profile', {
            method: 'PUT',
            body: JSON.stringify({
              ...state.personal,
              languages: langList,
              ...state.category,
              other_conditions: { ...(state.other_conditions || {}), department: state.category.department || '' },
              onboarding_completed: true,
            }),
          });
          await apiRequest('/api/user/preferences', {
            method: 'PUT',
            body: JSON.stringify(state.preferences),
          });
          const gKey = String(state.personal.gender || '').toLowerCase();
          setCachedUserHint({ ...session.user, avatar: ['male', 'female'].includes(gKey) ? gKey : 'tiger' });
          showToast('Profile saved.', 'success');
          window.location.href = '/dashboard';
        } else {
          if (currentStep === 0) {
            const langList = String(state.personal.languages || '').split(',').map((s) => s.trim()).filter(Boolean);
            await apiRequest('/api/user/profile', {
              method: 'PUT',
              body: JSON.stringify({
                ...state.personal,
                languages: langList,
                ...state.category,
                other_conditions: { ...(state.other_conditions || {}), department: state.category.department || '' },
              }),
            });
            const gKey = String(state.personal.gender || '').toLowerCase();
            setCachedUserHint({ ...session.user, avatar: ['male', 'female'].includes(gKey) ? gKey : 'tiger' });
          }
          currentStep++;
          render();
        }
      } catch (err) {
        showToast(err.message, 'error');
      } finally {
        saving = false;
        if (nextButton?.isConnected) {
          nextButton.disabled = false;
          nextButton.textContent = isFinal ? 'Save & Finish' : currentStep === 0 ? 'Save and Continue' : 'Continue';
        }
      }
    });
  }

  function renderStep1() {
    const locs = masters.locations || [];
    const cats = masters.reservation_categories || [];
    bodyEl.innerHTML = `
      <h2 class="card__title" style="margin-bottom:10px;">Personal Details</h2>
      <div class="form-row">
        <div class="form-group"><label class="form-label" for="ob-fullname">Full name</label><input id="ob-fullname" class="form-control" value="${esc(state.personal.full_name)}" required></div>
        <fieldset class="form-group dob-fieldset">
          <legend class="form-label">Date of birth</legend>
          <p class="form-hint">Enter as printed on your Class 10 certificate, for example 14 08 1999</p>
          <div class="dob-split-grid">
            <div><label class="dob-sublabel" for="ob-dob-day">Day</label><input id="ob-dob-day" type="text" inputmode="numeric" maxlength="2" autocomplete="bday-day" class="form-control" placeholder="DD" value="${esc((state.personal.date_of_birth || '').slice(8, 10))}"></div>
            <div><label class="dob-sublabel" for="ob-dob-month">Month</label><input id="ob-dob-month" type="text" inputmode="numeric" maxlength="2" autocomplete="bday-month" class="form-control" placeholder="MM" value="${esc((state.personal.date_of_birth || '').slice(5, 7))}"></div>
            <div><label class="dob-sublabel" for="ob-dob-year">Year</label><input id="ob-dob-year" type="text" inputmode="numeric" maxlength="4" autocomplete="bday-year" class="form-control" placeholder="YYYY" value="${esc((state.personal.date_of_birth || '').slice(0, 4))}"></div>
          </div>
          <details class="why-ask"><summary>Why we ask</summary><p>We use your exact date of birth to check each notice's age cut-off date against your category relaxation.</p></details>
        </fieldset>
      </div>
      <div class="form-row">
        <div class="form-group">
          <label class="form-label" for="ob-domicile">Domicile State / UT</label>
          <input id="ob-domicile" autocomplete="off" autocorrect="off" spellcheck="false" class="form-control" value="${esc(state.personal.domicile_state)}" placeholder="Search state or UT">
        </div>
        <div class="form-group"><label class="form-label" for="ob-central-cat">Category</label>
          <select id="ob-central-cat" class="form-control">${cats.map((c) => `<option value="${esc(c.code)}" ${state.category.central_category === c.code ? 'selected' : ''}>${esc(c.label)}</option>`).join('')}</select>
          <details class="why-ask"><summary>Why we ask</summary><p>Your category determines age relaxations, fee exemptions and reserved vacancies. It stays private to your account.</p></details>
        </div>
        <div class="form-group"><label class="form-label" for="ob-gender">Gender</label>
          <select id="ob-gender" class="form-control">
            <option value="">Prefer not to say (Tiger avatar)</option>
            ${['Female', 'Male', 'Other'].map((g) => `<option value="${g}" ${state.personal.gender === g ? 'selected' : ''}>${g}</option>`).join('')}
          </select>
        </div>
      </div>
      <details class="accordion">
        <summary>Optional Category &amp; Special Details</summary>
        <div class="accordion__body">
          <div class="form-row">
            <div class="form-group"><label class="form-label" for="ob-nationality">Nationality</label>
              <select id="ob-nationality" class="form-control">
                <option value="Indian" ${state.personal.nationality === 'Indian' ? 'selected' : ''}>Indian</option>
                <option value="Other" ${state.personal.nationality === 'Other' ? 'selected' : ''}>Other Eligible Subject</option>
              </select>
            </div>
            <div class="form-group"><label class="form-label" for="ob-languages">Languages Known (comma-separated)</label>
              <input id="ob-languages" class="form-control" value="${esc(state.personal.languages)}" placeholder="Hindi, English">
            </div>
          </div>
          <div class="form-row">
            <div class="form-group"><label class="form-label" for="ob-state-cat">State Category</label>
              <select id="ob-state-cat" class="form-control"><option value="">Same as Central</option>${cats.map((c) => `<option value="${esc(c.code)}" ${state.category.state_category === c.code ? 'selected' : ''}>${esc(c.label)}</option>`).join('')}</select>
            </div>
            <div class="form-group"><label class="form-label" for="ob-obc-ncl">Central OBC-NCL</label>
              <select id="ob-obc-ncl" class="form-control">
                <option value="">Not Applicable</option>
                <option value="YES" ${state.category.obc_ncl_status === 'YES' ? 'selected' : ''}>OBC-NCL Certificate</option>
                <option value="NO" ${state.category.obc_ncl_status === 'NO' ? 'selected' : ''}>Creamy Layer</option>
              </select>
            </div>
            <div class="form-group"><label class="form-label" for="ob-ews">EWS Certificate</label>
              <select id="ob-ews" class="form-control">
                <option value="">Not Applicable</option>
                <option value="YES" ${state.category.ews_status === 'YES' ? 'selected' : ''}>Valid EWS Certificate</option>
                <option value="NO" ${state.category.ews_status === 'NO' ? 'selected' : ''}>No</option>
              </select>
            </div>
          </div>
          <div class="form-row">
            <div class="form-group"><label class="form-label" for="ob-pwbd">PwBD</label>
              <select id="ob-pwbd" class="form-control"><option value="NO" ${state.category.pwbd_status === 'NO' ? 'selected' : ''}>No</option><option value="YES" ${state.category.pwbd_status === 'YES' ? 'selected' : ''}>Yes</option></select>
            </div>
            <div class="form-group"><label class="form-label" for="ob-disability">Disability Type</label><input id="ob-disability" class="form-control" value="${esc(state.category.disability_category)}" placeholder="VI, HI, LD, MD"></div>
          </div>
          <div class="form-row">
            <div class="form-group"><label class="form-label" for="ob-esm">Ex-Serviceman</label>
              <select id="ob-esm" class="form-control"><option value="NO" ${state.category.ex_serviceman === 'NO' ? 'selected' : ''}>No</option><option value="YES" ${state.category.ex_serviceman === 'YES' ? 'selected' : ''}>Yes</option></select>
            </div>
            <div class="form-group"><label class="form-label" for="ob-gov-emp">Govt Employee</label>
              <select id="ob-gov-emp" class="form-control"><option value="NO" ${state.category.government_employee === 'NO' ? 'selected' : ''}>No</option><option value="YES" ${state.category.government_employee === 'YES' ? 'selected' : ''}>Yes</option></select>
            </div>
            <div class="form-group"><label class="form-label" for="ob-dept">Departmental</label>
              <select id="ob-dept" class="form-control"><option value="NO" ${state.category.departmental_candidate === 'NO' ? 'selected' : ''}>No</option><option value="YES" ${state.category.departmental_candidate === 'YES' ? 'selected' : ''}>Yes</option></select>
            </div>
            <div class="form-group"><label class="form-label" for="ob-dept-name">Department / Organisation</label>
              <input id="ob-dept-name" class="form-control" value="${esc(state.category.department)}" placeholder="e.g. CBI, India Post, Railways">
            </div>
          </div>
        </div>
      </details>
      ${renderNavButtons()}
    `;
    enableCustomChoices(document.getElementById('ob-domicile'), locs.map(l => l.name || l));
    bindNav();
  }

  function renderStep2() {
    const qTypes = masters.qualification_types || [];
    const degrees = masters.degree_names || [];
    const specs = masters.specialisations || [];
    let editingQualId = '';
    const PENCIL_SVG = '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 20h9"/><path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4Z"/></svg>';
    const TRASH_SVG = '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 6h18"/><path d="M8 6V4h8v2"/><path d="M19 6l-1 14H6L5 6"/><path d="M10 11v6"/><path d="M14 11v6"/></svg>';
    bodyEl.innerHTML = `
      <h2 class="card__title" style="margin-bottom:10px;">Education</h2>
      <div id="ob-qual-list" style="margin-bottom:10px;">
        ${state.qualifications.map((q) => `
          <div class="card card--compact" style="margin-bottom:6px;display:flex;justify-content:space-between;align-items:center;gap:8px;">
            <div style="min-width:0;">
              <strong>${esc(q.degree_name || q.qualification_type)}</strong> &middot; ${esc(q.specialisation || 'General')}
              <div style="font-size:0.75rem;color:var(--text-secondary);">${[q.institution ? esc(q.institution) : '', q.completion_status ? esc(q.completion_status) : '', q.percentage ? `${esc(q.percentage)}%` : ''].filter(Boolean).join(' &middot; ')}</div>
            </div>
            <div class="qual-actions">
              <button type="button" class="qual-icon-btn edit-qual-btn" data-id="${esc(q.qualification_id)}" aria-label="Edit ${esc(q.degree_name || q.qualification_type)}" title="Edit">${PENCIL_SVG}</button>
              <button type="button" class="qual-icon-btn qual-icon-btn--danger del-qual-btn" data-id="${esc(q.qualification_id)}" aria-label="Delete ${esc(q.degree_name || q.qualification_type)}" title="Delete">${TRASH_SVG}</button>
            </div>
          </div>
        `).join('')}
      </div>
      <form id="ob-add-qual-form" style="background:var(--bg-subtle);padding:12px;border-radius:6px;border:1px solid var(--border);margin-bottom:10px;">
        <div class="form-row">
          <div class="form-group"><label class="form-label" for="q-type">Level</label><select id="q-type" class="form-control">${qTypes.map((t) => `<option value="${esc(t)}">${esc(t)}</option>`).join('')}</select></div>
          <div class="form-group">
            <label class="form-label" for="q-degree">Degree / Course</label>
            <input id="q-degree" autocomplete="off" autocorrect="off" autocapitalize="none" spellcheck="false" class="form-control" placeholder="Select or type a course">
          </div>
          <div class="form-group">
            <label class="form-label" for="q-spec">Branch / Stream</label>
            <input id="q-spec" autocomplete="off" autocorrect="off" autocapitalize="none" spellcheck="false" class="form-control" placeholder="Select or type a branch">
          </div>
        </div>
        <div class="form-row">
          <div class="form-group"><label class="form-label" for="q-inst">University / Board</label><input id="q-inst" class="form-control" required></div>
          <div class="form-group"><label class="form-label" for="q-status">Status</label><select id="q-status" class="form-control"><option>Completed</option><option>Final Year</option><option>Pursuing</option></select></div>
          <div class="form-group"><label class="form-label" for="q-pct">Marks (%)</label><input id="q-pct" type="number" inputmode="decimal" step="0.01" min="0" max="100" class="form-control"><div id="q-pct-warn" class="truncation-warn" role="status" aria-live="polite" hidden></div><details class="why-ask"><summary>Why we ask</summary><p>Many banks, PSUs and SSC/UPSC notices enforce strict minimum percentages (like 55% or 60%) without rounding up.</p></details></div>
        </div>
        <details class="accordion" open style="margin-bottom:8px;">
          <summary>Dates, CGPA, Study Mode &amp; Subjects</summary>
          <div class="accordion__body">
            <div class="form-row">
              <div class="form-group"><label class="form-label" for="q-year">Passing Year</label><input id="q-year" type="number" inputmode="numeric" class="form-control" min="1970" max="2035"></div>
              <div class="form-group"><label class="form-label" for="q-date">Result Date</label><input id="q-date" type="date" class="form-control"></div>
              <div class="form-group"><label class="form-label" for="q-cgpa">CGPA</label><input id="q-cgpa" type="number" inputmode="decimal" step="0.01" min="0" max="10" class="form-control"><div id="q-cgpa-warn" class="truncation-warn" role="status" aria-live="polite" hidden></div></div>
              <div class="form-group"><label class="form-label" for="q-cgpa-scale">CGPA Scale</label><input id="q-cgpa-scale" type="number" inputmode="decimal" step="0.1" class="form-control" placeholder="10"></div>
              <div class="form-group"><label class="form-label" for="q-mode">Study Mode</label><select id="q-mode" class="form-control"><option>Full-Time Regular</option><option>Part-Time</option><option>Distance</option></select><div id="q-mode-warn" class="statutory-warn" role="status" aria-live="polite" hidden></div><details class="why-ask"><summary>Why we ask</summary><p>Several engineering, medical, law and PSU notices accept only Full-Time Regular degrees and exclude Distance or Online modes.</p></details></div>
            </div>
            <div class="form-group"><label class="form-label" for="q-subjects">Key Subjects (for 10th/12th/Degree rules, comma-separated)</label><input id="q-subjects" class="form-control" placeholder="Mathematics, Physics, English"></div>
          </div>
        </details>
        <button type="submit" class="btn btn--primary">Add Qualification</button>
      </form>

      <details class="accordion">
        <summary>Optional Exam Scores (GATE, NET, CTET, Typing) (${state.certifications.length})</summary>
        <div class="accordion__body">
          ${state.certifications.map((c) => `<div style="font-size:0.8125rem;padding:4px 0;"><strong>${esc(c.certification_type)}</strong>: ${esc(c.certification_name)} ${c.score ? '(' + esc(c.score) + ')' : ''}</div>`).join('')}
          <form id="ob-add-cert-form" style="margin-top:8px;">
            <div class="form-row">
              <div class="form-group"><label class="form-label" for="c-type">Type</label><select id="c-type" class="form-control"><option>GATE</option><option>UGC-NET</option><option>CSIR-NET</option><option>SET</option><option>CTET</option><option>TET</option><option>Typing Speed</option><option>Other</option></select></div>
              <div class="form-group"><label class="form-label" for="c-name">Name / Paper</label><input id="c-name" class="form-control" required placeholder="e.g. GATE CS / EC / ME"></div>
              <div class="form-group"><label class="form-label" for="c-score">Score / Year</label><input id="c-score" class="form-control" placeholder="e.g. 680 / 2026 or Appearing 2027"></div>
            </div>
            <button type="submit" class="btn btn--primary">Add Score</button>
          </form>
        </div>
      </details>
      ${renderNavButtons()}
    `;

    const qTypeEl = document.getElementById('q-type');
    const qDegreeEl = document.getElementById('q-degree');
    const qDegreeGroup = qDegreeEl.closest('.form-group');
    const filterDegreesForLevel = (level) => {
      const l = String(level || '').toLowerCase();
      if (/\b8th\b/.test(l)) return degrees.filter((d) => /8th/i.test(d));
      if (/\b10th|matric|sslc\b/.test(l)) return degrees.filter((d) => /10th|matric|sslc/i.test(d));
      if (/\b12th|hsc|intermediate\b/.test(l)) return degrees.filter((d) => /12th|hsc|inter/i.test(d));
      if (/\biti\b/.test(l)) return degrees.filter((d) => /\biti\b|trade/i.test(d));
      if (/diploma|polytechnic/.test(l)) return degrees.filter((d) => /diploma|polytechnic/i.test(d));
      if (/post\s*grad|\bpg\b|master/.test(l)) return degrees.filter((d) => /^(m\.|mtech|m\.tech|me\b|m\.e|mba|mca|msc|m\.sc|mcom|m\.com|ma\b|m\.a|llm|md\b|ms\b)/i.test(d.trim()));
      if (/grad|\bug\b|bachelor/.test(l)) return degrees.filter((d) => /^(b\.|btech|b\.tech|be\b|b\.e|bba|bca|bsc|b\.sc|bcom|b\.com|ba\b|b\.a|llb|mbbs)/i.test(d.trim()));
      if (/phd|doctor|m\.?phil/.test(l)) return degrees.filter((d) => /phd|ph\.d|doctor|m\.?phil/i.test(d));
      return degrees;
    };
    const syncDegreeOptions = () => {
      const matched = filterDegreesForLevel(qTypeEl.value);
      const list = matched.length ? matched : degrees;
      if (matched.length === 1) {
        qDegreeEl.value = matched[0];
        if (qDegreeGroup) qDegreeGroup.hidden = true;
      } else {
        if (qDegreeGroup) qDegreeGroup.hidden = false;
        if (qDegreeEl.value && !list.includes(qDegreeEl.value)) qDegreeEl.value = '';
        enableCustomChoices(qDegreeEl, list);
      }
    };
    qTypeEl.addEventListener('change', syncDegreeOptions);
    syncDegreeOptions();
    enableCustomChoices(document.getElementById('q-spec'), specs);

    const qPctEl = document.getElementById('q-pct');
    const qPctWarnEl = document.getElementById('q-pct-warn');
    const qCgpaEl = document.getElementById('q-cgpa');
    const qCgpaWarnEl = document.getElementById('q-cgpa-warn');
    const qModeEl = document.getElementById('q-mode');
    const qModeWarnEl = document.getElementById('q-mode-warn');
    const ODL_CAUTION_RE = /\b(b\.?tech|b\.?e|m\.?tech|m\.?e|engineering|mbbs|bds|medical|nursing|b\.?pharm|m\.?pharm|pharmac|llb|law|agriculture|b\.?sc.*agri|b\.?arch|architecture|veterinary|b\.?v\.?sc)\b/i;

    const syncPctWarn = () => {
      if (!qPctEl || !qPctWarnEl) return;
      const raw = String(qPctEl.value || '').trim();
      const v = Number(raw);
      if (raw && Number.isFinite(v) && v > 0 && v < 100 && Math.abs(v - Math.floor(v)) >= 0.001) {
        const truncated = Math.floor(v);
        qPctWarnEl.textContent = `${v}% is not rounded up to ${truncated + 1}%. Central banks and PSUs check exact decimals without rounding.`;
        qPctWarnEl.hidden = false;
      } else {
        qPctWarnEl.textContent = '';
        qPctWarnEl.hidden = true;
      }
    };
    const syncCgpaWarn = () => {
      if (!qCgpaEl || !qCgpaWarnEl) return;
      const raw = String(qCgpaEl.value || '').trim();
      const v = Number(raw);
      if (raw && Number.isFinite(v) && v > 0) {
        qCgpaWarnEl.textContent = "Keep your university's official CGPA-to-percentage conversion certificate ready for document verification.";
        qCgpaWarnEl.hidden = false;
      } else {
        qCgpaWarnEl.textContent = '';
        qCgpaWarnEl.hidden = true;
      }
    };
    const syncModeWarn = () => {
      if (!qModeEl || !qModeWarnEl) return;
      const mode = String(qModeEl.value || '');
      const degLabel = String(qDegreeEl.value || qTypeEl.value || '').trim();
      if (/distance|odl|online|part/i.test(mode) && ODL_CAUTION_RE.test(degLabel)) {
        qModeWarnEl.textContent = `Statutory caution: ${mode} mode for ${degLabel} is commonly rejected by AICTE, NMC, BCI and PSU notices.`;
        qModeWarnEl.hidden = false;
      } else {
        qModeWarnEl.textContent = '';
        qModeWarnEl.hidden = true;
      }
    };
    qPctEl?.addEventListener('input', syncPctWarn);
    qCgpaEl?.addEventListener('input', syncCgpaWarn);
    qModeEl?.addEventListener('change', syncModeWarn);
    qDegreeEl?.addEventListener('input', syncModeWarn);
    qDegreeEl?.addEventListener('change', syncModeWarn);
    qTypeEl?.addEventListener('change', syncModeWarn);
    const qualForm = document.getElementById('ob-add-qual-form');
    const qualSubmitBtn = qualForm?.querySelector('button[type="submit"]');
    qualForm.onsubmit = async (e) => {
      e.preventDefault();
      try {
        const degLabel = val('q-degree') || val('q-type');
        const specVal = val('q-spec');
        const payload = {
          qualification_type: val('q-type'),
          degree_name: degLabel,
          specialisation: specVal || 'General',
          institution: val('q-inst'),
          completion_status: val('q-status'),
          passing_year: val('q-year'),
          completion_date: val('q-date'),
          percentage: val('q-pct'),
          cgpa: val('q-cgpa'),
          cgpa_scale: val('q-cgpa-scale'),
          subjects: String(val('q-subjects') || '').split(',').map((s) => s.trim()).filter(Boolean),
          study_mode: val('q-mode') || 'Full-Time Regular',
          recognition_status: 'Recognised',
        };
        if (editingQualId) {
          const res = await apiRequest(`/api/user/qualifications/${encodeURIComponent(editingQualId)}`, {
            method: 'PUT',
            body: JSON.stringify(payload),
          });
          state.qualifications = state.qualifications.map((q) => (q.qualification_id === editingQualId ? res.data : q));
          showToast(`Updated ${degLabel}${specVal && !/general/i.test(specVal) ? ` (${specVal})` : ''}.`, 'success');
        } else {
          const res = await apiRequest('/api/user/qualifications', {
            method: 'POST',
            body: JSON.stringify(payload),
          });
          state.qualifications.push(res.data);
          showToast(`Added ${degLabel}${specVal && !/general/i.test(specVal) ? ` (${specVal})` : ''}.`, 'success');
        }
        renderStep2();
      } catch (err) { showToast(err.message, 'error'); }
    };
    bodyEl.querySelectorAll('.edit-qual-btn').forEach((b) => {
      b.onclick = () => {
        const q = state.qualifications.find((item) => item.qualification_id === b.dataset.id);
        if (!q) return;
        editingQualId = q.qualification_id;
        if (qTypeEl && q.qualification_type) qTypeEl.value = q.qualification_type;
        syncDegreeOptions();
        if (qDegreeEl) qDegreeEl.value = q.degree_name || '';
        const setVal = (id, v) => { const el = document.getElementById(id); if (el) el.value = v ?? ''; };
        setVal('q-spec', q.specialisation || '');
        setVal('q-inst', q.institution || '');
        setVal('q-status', q.completion_status || 'Completed');
        setVal('q-pct', q.percentage ?? '');
        setVal('q-year', q.passing_year || '');
        setVal('q-date', q.completion_date || '');
        setVal('q-cgpa', q.cgpa ?? '');
        setVal('q-cgpa-scale', q.cgpa_scale ?? '');
        setVal('q-mode', q.study_mode || 'Full-Time Regular');
        const subs = Array.isArray(q.subjects) ? q.subjects : safeJson(q.subjects_json, []);
        setVal('q-subjects', Array.isArray(subs) ? subs.join(', ') : '');
        syncPctWarn();
        syncCgpaWarn();
        syncModeWarn();
        if (qualSubmitBtn) qualSubmitBtn.textContent = 'Update Qualification';
        qualForm?.scrollIntoView?.({ behavior: 'smooth', block: 'center' });
        document.getElementById('q-inst')?.focus?.();
      };
    });
    bodyEl.querySelectorAll('.del-qual-btn').forEach((b) => {
      b.onclick = async () => {
        await apiRequest(`/api/user/qualifications/${encodeURIComponent(b.dataset.id)}`, { method: 'DELETE' });
        state.qualifications = state.qualifications.filter((q) => q.qualification_id !== b.dataset.id);
        showToast('Qualification removed.', 'success');
        renderStep2();
      };
    });
    const CERT_PLACEHOLDERS = {
      GATE: { name: 'e.g. GATE CS / EC / ME', score: 'e.g. 680 / 2026 or Appearing 2027' },
      'UGC-NET': { name: 'e.g. UGC-NET Computer Science / Commerce', score: 'e.g. Qualified / JRF 2026' },
      'CSIR-NET': { name: 'e.g. CSIR-NET Chemical Sciences / Life Sciences', score: 'e.g. JRF / LS Rank 120 (2026)' },
      SET: { name: 'e.g. APSET / MH-SET / KSET Subject', score: 'e.g. Qualified 2026' },
      CTET: { name: 'e.g. CTET Paper I / Paper II', score: 'e.g. 112 / 150 (2026)' },
      TET: { name: 'e.g. UPTET / APTET / HTET Paper I', score: 'e.g. 108 / 150 (2026)' },
      'Typing Speed': { name: 'e.g. English / Hindi Typing', score: 'e.g. 40 WPM / 35 WPM' },
      Other: { name: 'e.g. Certification or exam name', score: 'e.g. Score, grade or year' },
    };
    const cTypeEl = document.getElementById('c-type');
    const cNameEl = document.getElementById('c-name');
    const cScoreEl = document.getElementById('c-score');
    const syncCertPlaceholders = () => {
      const cfg = CERT_PLACEHOLDERS[cTypeEl?.value] || CERT_PLACEHOLDERS.Other;
      if (cNameEl) cNameEl.placeholder = cfg.name;
      if (cScoreEl) cScoreEl.placeholder = cfg.score;
    };
    cTypeEl?.addEventListener('change', syncCertPlaceholders);
    syncCertPlaceholders();
    document.getElementById('ob-add-cert-form')?.addEventListener('submit', async (e) => {
      e.preventDefault();
      try {
        const cType = val('c-type');
        const cName = val('c-name');
        const res = await apiRequest('/api/user/certifications', {
          method: 'POST',
          body: JSON.stringify({ certification_type: cType, certification_name: cName, paper: cName, score: val('c-score') }),
        });
        state.certifications.push(res.data);
        showToast(`Added ${cType}: ${cName}.`, 'success');
        renderStep2();
      } catch (err) { showToast(err.message, 'error'); }
    });
    bindNav();
  }

  function renderStep3() {
    bodyEl.innerHTML = `
      <h2 class="card__title" style="margin-bottom:10px;">Experience</h2>
      <div style="margin-bottom:10px;">
        ${state.experience.length === 0 ? '<p style="font-size:0.8125rem;color:var(--text-secondary);">Currently marked as Fresher. Add roles below if experienced.</p>' : state.experience.map((ex) => `
          <div class="card card--compact" style="margin-bottom:6px;display:flex;justify-content:space-between;align-items:center;">
            <div><strong>${esc(ex.designation)}</strong> &middot; ${esc(ex.organisation)}<div style="font-size:0.75rem;color:var(--text-secondary);">${esc(ex.start_date)} to ${ex.currently_working ? 'Present' : esc(ex.end_date)}</div></div>
            <button type="button" class="btn btn--danger btn--sm del-exp-btn" data-id="${esc(ex.experience_id)}">Remove</button>
          </div>
        `).join('')}
      </div>
      <form id="ob-add-exp-form" style="background:var(--bg-subtle);padding:12px;border-radius:6px;border:1px solid var(--border);">
        <div class="form-row">
          <div class="form-group"><label class="form-label" for="ex-org">Organisation</label><input id="ex-org" class="form-control" required></div>
          <div class="form-group"><label class="form-label" for="ex-des">Job Title</label><input id="ex-des" class="form-control" required></div>
        </div>
        <div class="form-row">
          <div class="form-group"><label class="form-label" for="ex-sec">Sector</label><select id="ex-sec" class="form-control"><option>Private</option><option>Central Government</option><option>State Government</option><option>PSU</option><option>Banking</option></select></div>
          <div class="form-group"><label class="form-label" for="ex-type">Type</label><select id="ex-type" class="form-control"><option>Regular</option><option>Contractual</option><option>Apprenticeship</option><option>Internship</option><option>Freelance</option></select></div>
          <div class="form-group"><label class="form-label" for="ex-domain">Primary Domain</label><input id="ex-domain" class="form-control" placeholder="e.g. Cybersecurity, Software, Finance"></div>
        </div>
        <div class="form-row">
          <div class="form-group"><label class="form-label" for="ex-start">Start Date</label><input id="ex-start" type="date" class="form-control" required></div>
          <div class="form-group"><label class="form-label" for="ex-end">End Date</label><input id="ex-end" type="date" class="form-control"></div>
        </div>
        <div class="form-group"><label class="checkbox-label" for="ex-curr"><input type="checkbox" id="ex-curr"> Currently working here</label></div>
        <details class="accordion" style="margin-bottom:10px;">
          <summary>Optional Role, Skills, Supervisory &amp; Pay Scale Details</summary>
          <div class="accordion__body">
            <div class="form-row">
              <div class="form-group"><label class="form-label" for="ex-industry">Industry</label><input id="ex-industry" class="form-control" placeholder="IT Services, Power, Defence"></div>
              <div class="form-group"><label class="form-label" for="ex-skills">Technical Skills (comma-separated)</label><input id="ex-skills" class="form-control" placeholder="SIEM, Network Security, Java"></div>
              <div class="form-group"><label class="form-label" for="ex-pay">Pay Scale / Grade</label><input id="ex-pay" class="form-control" placeholder="Level 10 / E3"></div>
            </div>
            <div style="display:flex;flex-wrap:wrap;gap:12px;">
              <label class="checkbox-label"><input type="checkbox" id="ex-sup"> Supervisory Experience</label>
              <label class="checkbox-label"><input type="checkbox" id="ex-mgr"> Managerial Experience</label>
              <label class="checkbox-label"><input type="checkbox" id="ex-teach"> Teaching</label>
              <label class="checkbox-label"><input type="checkbox" id="ex-res"> Research</label>
              <label class="checkbox-label"><input type="checkbox" id="ex-fulltime" checked> Full-Time</label>
            </div>
          </div>
        </details>
        <button type="submit" class="btn btn--primary">Add Experience</button>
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
            experience_domain: val('ex-domain'),
            industry: val('ex-industry'),
            skills: String(val('ex-skills') || '').split(',').map((s) => s.trim()).filter(Boolean),
            pay_scale: val('ex-pay'),
            supervisory_experience: document.getElementById('ex-sup')?.checked || false,
            managerial_experience: document.getElementById('ex-mgr')?.checked || false,
            teaching_experience: document.getElementById('ex-teach')?.checked || false,
            research_experience: document.getElementById('ex-res')?.checked || false,
            full_time: document.getElementById('ex-fulltime')?.checked !== false,
            start_date: val('ex-start'),
            end_date: val('ex-end'),
            currently_working: document.getElementById('ex-curr').checked,
          }),
        });
        state.experience.push(res.data);
        showToast(`Added ${val('ex-des')} at ${val('ex-org')}.`, 'success');
        renderStep3();
      } catch (err) { showToast(err.message, 'error'); }
    };
    bodyEl.querySelectorAll('.del-exp-btn').forEach((b) => {
      b.onclick = async () => {
        await apiRequest(`/api/user/experience/${encodeURIComponent(b.dataset.id)}`, { method: 'DELETE' });
        state.experience = state.experience.filter((x) => x.experience_id !== b.dataset.id);
        renderStep3();
      };
    });
    bindNav();
  }

  function renderStep4() {
    const cats = masters.recruitment_categories || [];
    const locs = masters.locations || [];
    const sels = masters.selection_process || [];
    const emps = masters.employment_types || [];
    if (!state.preferences.selection_process.length && sels.length) {
      state.preferences.selection_process = [...sels];
    }
    if (!state.preferences.employment_types.length && emps.length) {
      state.preferences.employment_types = [...emps];
    }
    bodyEl.innerHTML = `
      <h2 class="card__title" style="margin-bottom:10px;">Preferences</h2>
      <div class="form-group"><label class="form-label">Sectors</label><input type="search" class="form-control" aria-label="Search sectors" placeholder="Search sectors" data-choice-filter="pref-cats">
        <div style="display:grid;grid-template-columns:repeat(auto-fill,minmax(160px,1fr));gap:6px;">
          ${cats.map((c) => `<label class="checkbox-label"><input type="checkbox" name="pref-cats" value="${esc(c)}" ${state.preferences.recruitment_categories.includes(c) ? 'checked' : ''}> ${esc(c)}</label>`).join('')}
        </div>
      </div>
      <div class="form-group">
        <label class="form-label" for="ob-state-search">Preferred Locations</label>
        <input id="ob-state-search" type="search" class="form-control" placeholder="Filter states..." style="margin-bottom:6px;">
        <div id="ob-states-grid" style="max-height:150px;overflow-y:auto;border:1px solid var(--border);padding:8px;border-radius:6px;display:grid;grid-template-columns:repeat(auto-fill,minmax(160px,1fr));gap:6px;">
          <label class="checkbox-label"><input type="checkbox" name="pref-states" value="All India" ${state.preferences.preferred_states.includes('All India') ? 'checked' : ''}> All India</label>
          ${locs.map((l) => `<label class="checkbox-label" data-state-name="${esc(l.name.toLowerCase())}"><input type="checkbox" name="pref-states" value="${esc(l.name)}" ${state.preferences.preferred_states.includes(l.name) ? 'checked' : ''}> ${esc(l.name)}</label>`).join('')}
        </div>
      </div>
      <details class="accordion">
        <summary>Selection &amp; Employment Filters</summary>
        <div class="accordion__body">
          <div class="form-row">
            <div class="form-group"><label class="form-label">Selection</label>${sels.map((s) => `<label class="checkbox-label"><input type="checkbox" name="pref-sel" value="${esc(s)}" ${state.preferences.selection_process.includes(s) ? 'checked' : ''}> ${esc(s)}</label>`).join('')}</div>
            <div class="form-group"><label class="form-label">Type</label>${emps.map((em) => `<label class="checkbox-label"><input type="checkbox" name="pref-emp" value="${esc(em)}" ${state.preferences.employment_types.includes(em) ? 'checked' : ''}> ${esc(em)}</label>`).join('')}</div>
          </div>
        </div>
      </details>
      ${renderNavButtons()}
    `;
    document.getElementById('ob-state-search')?.addEventListener('input', (e) => {
      const q = e.target.value.toLowerCase().trim();
      document.querySelectorAll('#ob-states-grid [data-state-name]').forEach((lbl) => {
        lbl.style.display = !q || lbl.dataset.stateName.includes(q) ? 'inline-flex' : 'none';
      });
    });
    bindNav();
  }

  function renderStep5() {
    bodyEl.innerHTML = `
      <h2 class="card__title" style="margin-bottom:10px;">Alerts</h2>
      <div class="form-group">
        <label class="checkbox-label">
          <input type="checkbox" id="ob-email-enabled" ${state.preferences.email_enabled ? 'checked' : ''}>
          <span>Send eligible job alerts from GovtMatch</span>
        </label>
      </div>
      <div class="form-group">
        <label class="form-label" for="ob-email-freq">Digest Frequency</label>
        <select id="ob-email-freq" class="form-control">
          <option value="DAILY" ${state.preferences.email_frequency === 'DAILY' ? 'selected' : ''}>Daily</option>
          <option value="WEEKLY" ${state.preferences.email_frequency === 'WEEKLY' ? 'selected' : ''}>Weekly</option>
          <option value="IMPORTANT_ONLY" ${state.preferences.email_frequency === 'IMPORTANT_ONLY' ? 'selected' : ''}>Important Only</option>
        </select>
      </div>
      <div class="form-group">
        <label class="checkbox-label"><input type="checkbox" id="ob-deadline-alerts" ${state.preferences.deadline_alerts ? 'checked' : ''}> Deadline reminders</label>
        <label class="checkbox-label"><input type="checkbox" id="ob-saved-alerts" ${state.preferences.saved_job_alerts ? 'checked' : ''}> Saved job updates</label>
        <label class="checkbox-label"><input type="checkbox" id="ob-applied-alerts" ${state.preferences.applied_job_alerts ? 'checked' : ''}> Exam &amp; result alerts</label>
      </div>
      ${renderNavButtons(true)}
    `;
    bindNav(true);
  }

  function val(id) { return document.getElementById(id)?.value?.trim() || ''; }
  function checkedVals(name) { return Array.from(document.querySelectorAll(`input[name="${name}"]:checked`)).map((el) => el.value); }

  render();
}
