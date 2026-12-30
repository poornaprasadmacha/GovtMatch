/**
 * GovtMatch — Smart Job Reminder Modal (Google Clock-style Picker -> Add to Calendar)
 * Zero database cost, zero push permissions, zero external libraries.
 * Supports Google Calendar, Apple / Device Calendar (.ics handoff), and Outlook Web.
 */

import { esc, showToast } from './utils.js?v=20261231a';

const PREF_KEY = 'gm_reminder_pref_v1';
const HOUR_NUMS = [12, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11];
const MIN_NUMS = [0, 5, 10, 15, 20, 25, 30, 35, 40, 45, 50, 55];

const CAL_ICON_SVG = '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="4" width="18" height="18" rx="2"/><path d="M16 2v4M8 2v4M3 10h18M12 14v4m-2-2h4"/></svg>';
const CLOSE_SVG = '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M18 6 6 18M6 6l12 12"/></svg>';
const ARROW_LEFT_SVG = '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m15 18-6-6 6-6"/></svg>';
const CHECK_SVG = '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="#027F81" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="m8.5 12.2 2.4 2.4 4.8-5"/></svg>';

function readPrefs() {
  try {
    const parsed = JSON.parse(localStorage.getItem(PREF_KEY) || '{}');
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

function writePrefs(patch) {
  try {
    localStorage.setItem(PREF_KEY, JSON.stringify({ ...readPrefs(), ...patch }));
  } catch {}
}

function isAppleDevice() {
  const ua = String(navigator.userAgent || '');
  return /iPhone|iPad|iPod|Macintosh/i.test(ua);
}

function pad2(n) {
  return String(Math.max(0, Math.floor(Number(n) || 0))).padStart(2, '0');
}

function todayIstIso() {
  const now = new Date();
  const ist = new Date(now.getTime() + (330 + now.getTimezoneOffset()) * 60000);
  return `${ist.getFullYear()}-${pad2(ist.getMonth() + 1)}-${pad2(ist.getDate())}`;
}

function shiftIsoDate(iso, days) {
  const [y, m, d] = String(iso || '').split('-').map(Number);
  if (!y || !m || !d) return todayIstIso();
  const dt = new Date(Date.UTC(y, m - 1, d + days));
  return `${dt.getUTCFullYear()}-${pad2(dt.getUTCMonth() + 1)}-${pad2(dt.getUTCDate())}`;
}

function formatReadableDate(iso) {
  const [y, m, d] = String(iso || '').split('-').map(Number);
  if (!y || !m || !d) return iso || '';
  const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  return `${d} ${months[m - 1] || ''} ${y}`;
}

function toHour24(hour12, meridiem) {
  const h = Number(hour12) % 12;
  return meridiem === 'PM' ? h + 12 : h;
}

function istToUtcCompact(isoDate, hour24, minute) {
  const [y, m, d] = String(isoDate || '').split('-').map(Number);
  const utcMs = Date.UTC(y, m - 1, d, hour24, minute, 0) - 330 * 60000;
  const dt = new Date(utcMs);
  return `${dt.getUTCFullYear()}${pad2(dt.getUTCMonth() + 1)}${pad2(dt.getUTCDate())}T${pad2(dt.getUTCHours())}${pad2(dt.getUTCMinutes())}00Z`;
}

function istToIsoOffset(isoDate, hour24, minute) {
  return `${isoDate}T${pad2(hour24)}:${pad2(minute)}:00+05:30`;
}

function escapeIcs(text) {
  return String(text || '')
    .replace(/\\/g, '\\\\')
    .replace(/;/g, '\\;')
    .replace(/,/g, '\\,')
    .replace(/\r?\n/g, '\\n');
}

function resolveStartDate(freq, onceDate, endDate, hour24, minute) {
  const today = todayIstIso();
  if (freq === 'once') {
    if (onceDate && onceDate >= today && (!endDate || onceDate <= endDate)) return onceDate;
    return endDate && endDate >= today ? endDate : today;
  }
  if (freq === 'before3' && endDate) {
    const minus3 = shiftIsoDate(endDate, -3);
    return minus3 >= today ? minus3 : today;
  }
  // Daily until closing: start today unless the chosen time already passed in IST
  const now = new Date();
  const istNow = new Date(now.getTime() + (330 + now.getTimezoneOffset()) * 60000);
  const passedToday = istNow.getHours() > hour24 || (istNow.getHours() === hour24 && istNow.getMinutes() >= minute);
  if (passedToday && (!endDate || shiftIsoDate(today, 1) <= endDate)) {
    return shiftIsoDate(today, 1);
  }
  return today;
}

function buildEventPayload(job, state) {
  const h24 = toHour24(state.hour12, state.meridiem);
  const startDate = resolveStartDate(state.frequency, state.onceDate, job.endDate, h24, state.minute);
  const title = `Apply: ${job.title}${job.org ? ` (${job.org})` : ''}`;
  const description = [
    job.endDate ? `Last date to apply: ${formatReadableDate(job.endDate)}${job.endTime ? ` (${job.endTime} IST)` : ''}` : '',
    job.applyUrl ? `Official apply link: ${job.applyUrl}` : '',
    'Reminder set via GovtMatch.',
  ].filter(Boolean).join('\n');

  const startUtc = istToUtcCompact(startDate, h24, state.minute);
  const endMinuteTotal = h24 * 60 + state.minute + 15;
  const endDateForDuration = endMinuteTotal >= 1440 ? shiftIsoDate(startDate, 1) : startDate;
  const endUtc = istToUtcCompact(endDateForDuration, Math.floor((endMinuteTotal % 1440) / 60), endMinuteTotal % 60);
  const untilUtc = state.frequency === 'daily' && job.endDate
    ? istToUtcCompact(job.endDate, 23, 59)
    : '';
  const rrule = untilUtc ? `RRULE:FREQ=DAILY;UNTIL=${untilUtc}` : '';

  return {
    title,
    description,
    startDate,
    startUtc,
    endUtc,
    startIso: istToIsoOffset(startDate, h24, state.minute),
    endIso: istToIsoOffset(endDateForDuration, Math.floor((endMinuteTotal % 1440) / 60), endMinuteTotal % 60),
    rrule,
    url: job.applyUrl || window.location.href,
  };
}

function buildGoogleCalendarUrl(ev) {
  const params = new URLSearchParams({
    action: 'TEMPLATE',
    text: ev.title,
    dates: `${ev.startUtc}/${ev.endUtc}`,
    details: ev.description,
    ctz: 'Asia/Kolkata',
  });
  if (ev.rrule) params.set('recur', ev.rrule);
  return `https://calendar.google.com/calendar/render?${params.toString()}`;
}

function buildOutlookUrl(ev) {
  const params = new URLSearchParams({
    path: '/calendar/action/compose',
    rru: 'addevent',
    subject: ev.title,
    startdt: ev.startIso,
    enddt: ev.endIso,
    body: ev.description,
  });
  return `https://outlook.live.com/calendar/0/deeplink/compose?${params.toString()}`;
}

function openDeviceCalendar(ev, slugName = 'govtmatch-reminder') {
  const uid = `gm-${Date.now()}@govtmatch.ceeras.in`;
  const lines = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//GovtMatch//Job Reminder//EN',
    'CALSCALE:GREGORIAN',
    'METHOD:PUBLISH',
    'BEGIN:VEVENT',
    `UID:${uid}`,
    `DTSTAMP:${istToUtcCompact(todayIstIso(), 0, 0)}`,
    `DTSTART:${ev.startUtc}`,
    `DTEND:${ev.endUtc}`,
    ev.rrule || null,
    `SUMMARY:${escapeIcs(ev.title)}`,
    `DESCRIPTION:${escapeIcs(ev.description)}`,
    `URL:${escapeIcs(ev.url)}`,
    'BEGIN:VALARM',
    'ACTION:DISPLAY',
    `DESCRIPTION:${escapeIcs(ev.title)}`,
    'TRIGGER:-PT0M',
    'END:VALARM',
    'END:VEVENT',
    'END:VCALENDAR',
  ].filter(Boolean).join('\r\n');

  const blob = new Blob([lines], { type: 'text/calendar;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `${slugName.replace(/[^a-z0-9-]+/gi, '-').toLowerCase()}.ics`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 4000);
}

function renderDialSvg(mode, selectedValue) {
  const nums = mode === 'hour' ? HOUR_NUMS : MIN_NUMS;
  const cx = 104;
  const cy = 104;
  const r = 78;
  const activeIdx = mode === 'hour'
    ? HOUR_NUMS.indexOf(Number(selectedValue))
    : Math.round((Number(selectedValue) % 60) / 5) % 12;
  const angle = (activeIdx * 30 - 90) * (Math.PI / 180);
  const hx = cx + Math.cos(angle) * r;
  const hy = cy + Math.sin(angle) * r;

  const labels = nums.map((num, i) => {
    const a = (i * 30 - 90) * (Math.PI / 180);
    const x = cx + Math.cos(a) * r;
    const y = cy + Math.sin(a) * r;
    const isActive = i === activeIdx;
    const display = mode === 'hour' ? String(num) : pad2(num);
    return `<g class="gm-clock__item${isActive ? ' is-active' : ''}" data-dial-value="${num}" role="button" tabindex="0" aria-label="${esc(display)}">
      <circle cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="16" fill="${isActive ? '#027F81' : 'transparent'}"/>
      <text x="${x.toFixed(1)}" y="${(y + 4.5).toFixed(1)}" text-anchor="middle" fill="${isActive ? '#FFFFFF' : '#102A43'}" font-size="13" font-weight="${isActive ? '700' : '500'}">${display}</text>
    </g>`;
  }).join('');

  return `<svg class="gm-clock__dial" viewBox="0 0 208 208" width="208" height="208" aria-label="${mode === 'hour' ? 'Select hour' : 'Select minute'}">
    <circle cx="${cx}" cy="${cy}" r="98" fill="#F1F5F9" stroke="#E2E8F0" stroke-width="1"/>
    <line x1="${cx}" y1="${cy}" x2="${hx.toFixed(1)}" y2="${hy.toFixed(1)}" stroke="#027F81" stroke-width="2" stroke-linecap="round"/>
    <circle cx="${cx}" cy="${cy}" r="4" fill="#027F81"/>
    ${labels}
  </svg>`;
}

function openReminderModal(btn) {
  const job = {
    title: btn.dataset.title || 'Government Job',
    org: btn.dataset.org || '',
    endDate: btn.dataset.endDate || '',
    endTime: btn.dataset.endTime || '',
    applyUrl: btn.dataset.applyUrl || window.location.href,
  };
  const prefs = readPrefs();
  const today = todayIstIso();
  const state = {
    step: 'time', // 'time' | 'app' | 'done'
    frequency: 'daily', // 'daily' | 'before3' | 'once'
    onceDate: job.endDate && job.endDate >= today ? (shiftIsoDate(job.endDate, -1) >= today ? shiftIsoDate(job.endDate, -1) : job.endDate) : today,
    hour12: Number(prefs.hour12) >= 1 && Number(prefs.hour12) <= 12 ? Number(prefs.hour12) : 9,
    minute: Number.isFinite(Number(prefs.minute)) ? Math.round((Number(prefs.minute) % 60) / 5) * 5 % 60 : 0,
    meridiem: prefs.meridiem === 'PM' ? 'PM' : 'AM',
    dialMode: 'hour',
  };

  const backdrop = document.createElement('div');
  backdrop.className = 'gm-rem-backdrop';
  backdrop.innerHTML = `<div class="gm-rem-modal" role="dialog" aria-modal="true" aria-labelledby="gm-rem-title"></div>`;
  const modal = backdrop.querySelector('.gm-rem-modal');

  const close = () => {
    document.removeEventListener('keydown', onKey);
    backdrop.remove();
    btn.focus?.();
  };
  const onKey = (e) => { if (e.key === 'Escape') close(); };
  document.addEventListener('keydown', onKey);
  backdrop.addEventListener('click', (e) => { if (e.target === backdrop) close(); });

  const appChoices = isAppleDevice()
    ? [
      { id: 'device', title: 'Apple / Device Calendar', meta: 'Opens Calendar app with exact alert' },
      { id: 'google', title: 'Google Calendar', meta: 'Opens Google Calendar on app or web' },
      { id: 'outlook', title: 'Outlook Web', meta: 'Opens Outlook.com in browser' },
    ]
    : [
      { id: 'google', title: 'Google Calendar', meta: 'Opens Google Calendar on app or web' },
      { id: 'device', title: 'Apple / Device Calendar', meta: 'Opens Calendar or Outlook app' },
      { id: 'outlook', title: 'Outlook Web', meta: 'Opens Outlook.com in browser' },
    ];

  function render() {
    const endLabel = job.endDate ? `Closes ${formatReadableDate(job.endDate)}` : 'Application open';

    if (state.step === 'done') {
      modal.innerHTML = `
        <div class="gm-rem-head">
          <div>
            <h2 id="gm-rem-title" class="gm-rem-title">Reminder ready</h2>
            <p class="gm-rem-sub">${esc(job.title)}</p>
          </div>
          <button type="button" class="gm-rem-close" data-rem-close aria-label="Close">${CLOSE_SVG}</button>
        </div>
        <div class="gm-rem-done">
          ${CHECK_SVG}
          <p>Finish saving the alert in your calendar app.</p>
        </div>
        <div class="gm-rem-foot">
          <button type="button" class="btn btn--primary gm-rem-full" data-rem-close>Done</button>
        </div>
      `;
      modal.querySelectorAll('[data-rem-close]').forEach((el) => el.addEventListener('click', close));
      return;
    }

    if (state.step === 'app') {
      const freqLabel = state.frequency === 'daily'
        ? 'Daily until closing'
        : state.frequency === 'before3'
          ? '3 days before closing'
          : `Once on ${formatReadableDate(state.onceDate)}`;
      modal.innerHTML = `
        <div class="gm-rem-head">
          <div class="gm-rem-head__back">
            <button type="button" class="gm-rem-back" data-rem-back aria-label="Back">${ARROW_LEFT_SVG}</button>
            <div>
              <h2 id="gm-rem-title" class="gm-rem-title">Choose calendar app</h2>
              <p class="gm-rem-sub">${esc(freqLabel)} · ${pad2(state.hour12)}:${pad2(state.minute)} ${state.meridiem} IST</p>
            </div>
          </div>
          <button type="button" class="gm-rem-close" data-rem-close aria-label="Close">${CLOSE_SVG}</button>
        </div>
        <div class="gm-rem-apps">
          ${appChoices.map((app) => `
            <button type="button" class="gm-rem-app" data-rem-app="${app.id}">
              <span class="gm-rem-app__icon">${CAL_ICON_SVG}</span>
              <span class="gm-rem-app__text">
                <strong>${esc(app.title)}</strong>
                <small>${esc(app.meta)}</small>
              </span>
            </button>
          `).join('')}
        </div>
      `;
      modal.querySelector('[data-rem-close]')?.addEventListener('click', close);
      modal.querySelector('[data-rem-back]')?.addEventListener('click', () => { state.step = 'time'; render(); });
      modal.querySelectorAll('[data-rem-app]').forEach((el) => {
        el.addEventListener('click', () => {
          const appId = el.dataset.remApp;
          writePrefs({ hour12: state.hour12, minute: state.minute, meridiem: state.meridiem, app: appId });
          const ev = buildEventPayload(job, state);
          if (appId === 'google') {
            window.open(buildGoogleCalendarUrl(ev), '_blank', 'noopener,noreferrer');
          } else if (appId === 'outlook') {
            window.open(buildOutlookUrl(ev), '_blank', 'noopener,noreferrer');
          } else {
            openDeviceCalendar(ev, job.title);
          }
          showToast('Reminder opened in your calendar app.', 'success');
          state.step = 'done';
          render();
        });
      });
      return;
    }

    modal.innerHTML = `
      <div class="gm-rem-head">
        <div>
          <h2 id="gm-rem-title" class="gm-rem-title">Set reminder</h2>
          <p class="gm-rem-sub">${esc(job.title)} · <span>${esc(endLabel)}</span></p>
        </div>
        <button type="button" class="gm-rem-close" data-rem-close aria-label="Close">${CLOSE_SVG}</button>
      </div>

      <div class="gm-rem-section">
        <span class="gm-rem-label">Frequency</span>
        <div class="gm-rem-pills" role="radiogroup" aria-label="Reminder frequency">
          <button type="button" class="gm-rem-pill${state.frequency === 'daily' ? ' is-active' : ''}" data-rem-freq="daily">Daily until closing</button>
          <button type="button" class="gm-rem-pill${state.frequency === 'before3' ? ' is-active' : ''}" data-rem-freq="before3">3 days before</button>
          <button type="button" class="gm-rem-pill${state.frequency === 'once' ? ' is-active' : ''}" data-rem-freq="once">Once</button>
        </div>
        ${state.frequency === 'once' ? `
          <div class="gm-rem-date-row">
            <label for="gm-rem-date" class="gm-rem-label">Date</label>
            <input id="gm-rem-date" type="date" class="gm-rem-date" min="${today}" ${job.endDate ? `max="${job.endDate}"` : ''} value="${esc(state.onceDate)}">
          </div>
        ` : ''}
      </div>

      <div class="gm-rem-section">
        <span class="gm-rem-label">Time (IST)</span>
        <div class="gm-rem-presets">
          ${[
            [9, 0, 'AM', '09:00 AM'],
            [1, 0, 'PM', '01:00 PM'],
            [6, 0, 'PM', '06:00 PM'],
            [8, 30, 'PM', '08:30 PM'],
          ].map(([h, m, mer, label]) => {
            const active = state.hour12 === h && state.minute === m && state.meridiem === mer;
            return `<button type="button" class="gm-rem-preset${active ? ' is-active' : ''}" data-preset="${h}:${m}:${mer}">${label}</button>`;
          }).join('')}
        </div>

        <div class="gm-clock">
          <div class="gm-clock__digital">
            <button type="button" class="gm-clock__seg${state.dialMode === 'hour' ? ' is-active' : ''}" data-dial-mode="hour" aria-label="Edit hour">${pad2(state.hour12)}</button>
            <span class="gm-clock__colon">:</span>
            <button type="button" class="gm-clock__seg${state.dialMode === 'minute' ? ' is-active' : ''}" data-dial-mode="minute" aria-label="Edit minute">${pad2(state.minute)}</button>
            <div class="gm-clock__ampm" role="group" aria-label="AM or PM">
              <button type="button" class="gm-clock__mer${state.meridiem === 'AM' ? ' is-active' : ''}" data-mer="AM">AM</button>
              <button type="button" class="gm-clock__mer${state.meridiem === 'PM' ? ' is-active' : ''}" data-mer="PM">PM</button>
            </div>
          </div>
          ${renderDialSvg(state.dialMode, state.dialMode === 'hour' ? state.hour12 : state.minute)}
        </div>
      </div>

      <div class="gm-rem-foot">
        <button type="button" class="btn btn--primary gm-rem-full" data-rem-next>Add to Calendar</button>
      </div>
    `;

    modal.querySelector('[data-rem-close]')?.addEventListener('click', close);
    modal.querySelectorAll('[data-rem-freq]').forEach((el) => {
      el.addEventListener('click', () => { state.frequency = el.dataset.remFreq; render(); });
    });
    modal.querySelector('#gm-rem-date')?.addEventListener('change', (e) => {
      state.onceDate = e.target.value || state.onceDate;
    });
    modal.querySelectorAll('[data-preset]').forEach((el) => {
      el.addEventListener('click', () => {
        const [h, m, mer] = el.dataset.preset.split(':');
        state.hour12 = Number(h);
        state.minute = Number(m);
        state.meridiem = mer;
        render();
      });
    });
    modal.querySelectorAll('[data-dial-mode]').forEach((el) => {
      el.addEventListener('click', () => { state.dialMode = el.dataset.dialMode; render(); });
    });
    modal.querySelectorAll('[data-mer]').forEach((el) => {
      el.addEventListener('click', () => { state.meridiem = el.dataset.mer; render(); });
    });
    modal.querySelectorAll('[data-dial-value]').forEach((el) => {
      const pick = () => {
        const v = Number(el.dataset.dialValue);
        if (state.dialMode === 'hour') {
          state.hour12 = v;
          state.dialMode = 'minute';
        } else {
          state.minute = v;
        }
        render();
      };
      el.addEventListener('click', pick);
      el.addEventListener('keydown', (e) => {
        if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); pick(); }
      });
    });
    modal.querySelector('[data-rem-next]')?.addEventListener('click', () => {
      writePrefs({ hour12: state.hour12, minute: state.minute, meridiem: state.meridiem });
      state.step = 'app';
      render();
    });
  }

  render();
  document.body.appendChild(backdrop);
  modal.querySelector('[data-rem-close]')?.focus?.();
}

export function initJobReminders(root = document) {
  const buttons = root.querySelectorAll?.('[data-job-reminder]') || [];
  for (const btn of buttons) {
    if (btn.dataset.remBound === '1') continue;
    btn.dataset.remBound = '1';
    btn.addEventListener('click', () => openReminderModal(btn));
  }
}
