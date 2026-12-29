import { jobDisplayTitle } from './job-display.js?v=20261231i';
/**
 * GovtMatch - Personal Recruitment Calendar
 * Interactive Month Grid + Urgency-Grouped Agenda (no timezone clutter).
 */

import { apiRequest } from './api.js?v=20261231a';
import { requireUserSession, logoutUser } from './auth.js?v=20261231a';
import { mountUserShell, renderEmptyState, iconSvg } from './components.js?v=20261231i';
import { esc, formatDate, showToast, downloadIcsEvent, downloadIcsEvents } from './utils.js?v=20261231a';
import { renderCalendarSkeleton, mountLoadingTipBanner } from './loading.js?v=20261231a';

const MONTHS_SHORT = ['JAN', 'FEB', 'MAR', 'APR', 'MAY', 'JUN', 'JUL', 'AUG', 'SEP', 'OCT', 'NOV', 'DEC'];
const MONTHS_LONG = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const WEEKDAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
const TYPE_PRIORITY = { DEADLINE: 0, UPDATE: 1, OPENING: 2, RENEWAL: 3 };

function indiaTodayIso() {
  return new Date(Date.now() + 5.5 * 3600 * 1000).toISOString().slice(0, 10);
}

function isoDatePart(value) {
  const s = String(value || '').trim().slice(0, 10);
  return /^\d{4}-\d{2}-\d{2}$/.test(s) ? s : '';
}

function parseIsoUtc(iso) {
  const [y, m, d] = iso.split('-').map(Number);
  return Date.UTC(y, m - 1, d);
}

function dayDiff(fromIso, toIso) {
  return Math.round((parseIsoUtc(toIso) - parseIsoUtc(fromIso)) / 86400000);
}

function monthLabel(ym) {
  const [y, m] = ym.split('-').map(Number);
  return `${MONTHS_LONG[(m || 1) - 1] || ''} ${y || ''}`.trim();
}

function shiftMonth(ym, delta) {
  const [y, m] = ym.split('-').map(Number);
  const d = new Date(Date.UTC(y, m - 1 + delta, 1));
  return d.toISOString().slice(0, 7);
}

function dateBoxParts(iso) {
  const [, m, d] = iso.split('-').map(Number);
  return { day: String(d || ''), month: MONTHS_SHORT[(m || 1) - 1] || '' };
}

function countdownLabel(days, type) {
  if (days < 0) return '';
  if (days === 0) return type === 'DEADLINE' ? 'Closes today' : 'Today';
  if (days === 1) return type === 'DEADLINE' ? 'Closes tomorrow' : 'Tomorrow';
  if (days <= 7) return `In ${days} days`;
  return '';
}

function buildCalendarEvents(data) {
  const savedSet = new Set((data?.saved_jobs || []).map((s) => s.job_id));
  const appStatusByJob = new Map((data?.applications || []).map((a) => [a.job_id, a.application_status || 'Tracked']));
  const events = [];
  const seenKeys = new Set();

  const pushEvent = (ev) => {
    const date = isoDatePart(ev.date);
    if (!date) return;
    const key = `${date}|${ev.type}|${ev.jobId || ev.updateId || ev.title}`;
    if (seenKeys.has(key)) return;
    seenKeys.add(key);
    events.push({ ...ev, date, priority: TYPE_PRIORITY[ev.type] ?? 4 });
  };

  const jobPool = [...(data?.tracked_jobs || []), ...(data?.closing_soon_jobs || []), ...(data?.recommended_jobs || [])];
  const mergedJobs = new Map();
  jobPool.forEach((j) => {
    if (!j?.job_id) return;
    const prev = mergedJobs.get(j.job_id) || {};
    mergedJobs.set(j.job_id, {
      ...prev,
      ...j,
      slug: j.slug || prev.slug || '',
      organisation_name: j.organisation_name || prev.organisation_name || j.organisation_abbr || prev.organisation_abbr || '',
      application_end_time: j.application_end_time || prev.application_end_time || '',
    });
  });

  mergedJobs.forEach((j) => {
    const isSaved = savedSet.has(j.job_id);
    const appStatus = appStatusByJob.get(j.job_id) || '';
    const tracked = isSaved || Boolean(appStatus);
    const href = j.slug ? `/jobs/${encodeURIComponent(j.slug)}` : `/job?id=${encodeURIComponent(j.job_id)}`;
    const title = jobDisplayTitle(j);
    const org = j.organisation_name || j.organisation_abbr || '';

    if (j.application_start_date) {
      pushEvent({
        date: j.application_start_date,
        type: 'OPENING',
        badgeLabel: 'Applications open',
        title,
        icsTitle: `Opening: ${title}`,
        subtitle: org,
        href,
        jobId: j.job_id,
        tracked,
        isSaved,
        appStatus,
      });
    }
    if (j.application_end_date) {
      pushEvent({
        date: j.application_end_date,
        type: 'DEADLINE',
        badgeLabel: 'Last date',
        title,
        icsTitle: `Deadline: ${title}`,
        subtitle: [org, j.application_end_time ? `Closes ${j.application_end_time}` : ''].filter(Boolean).join(' · '),
        href,
        jobId: j.job_id,
        tracked,
        isSaved,
        appStatus,
      });
    }
  });

  (data?.recent_updates || []).forEach((u) => {
    const date = isoDatePart(u.effective_date);
    if (!date) return;
    const isSaved = Boolean(u.job_id && savedSet.has(u.job_id));
    const appStatus = u.job_id ? appStatusByJob.get(u.job_id) || '' : '';
    const href = u.slug
      ? `/updates/${encodeURIComponent(u.slug)}`
      : (u.job_slug ? `/jobs/${encodeURIComponent(u.job_slug)}` : (u.job_id ? `/job?id=${encodeURIComponent(u.job_id)}` : ''));
    pushEvent({
      date,
      type: 'UPDATE',
      badgeLabel: u.update_type || 'Update',
      title: u.update_title || u.job_title || 'Recruitment update',
      icsTitle: `${u.update_type || 'Update'}: ${u.update_title || u.job_title || ''}`,
      subtitle: u.job_title && u.job_title !== u.update_title ? u.job_title : '',
      href,
      jobId: u.job_id || '',
      updateId: u.update_id || '',
      tracked: isSaved || Boolean(appStatus),
      isSaved,
      appStatus,
    });
  });

  if (data?.subscription?.is_active && data.subscription.expiry_date) {
    pushEvent({
      date: data.subscription.expiry_date,
      type: 'RENEWAL',
      badgeLabel: 'Renewal',
      title: 'GovtMatch Premium membership renewal',
      icsTitle: 'GovtMatch Premium Membership Renewal Date',
      subtitle: 'Membership plan expiry',
      href: '/membership',
      tracked: true,
      isSaved: false,
      appStatus: '',
    });
  }

  events.sort((a, b) => a.date.localeCompare(b.date) || a.priority - b.priority || a.title.localeCompare(b.title));
  return events;
}

function buildMonthGridCells(ym, eventsByDate, todayIso, selectedDate) {
  const [y, m] = ym.split('-').map(Number);
  const firstDayUtc = new Date(Date.UTC(y, m - 1, 1));
  const startOffset = (firstDayUtc.getUTCDay() + 6) % 7; // Mon = 0 .. Sun = 6
  const daysInMonth = new Date(Date.UTC(y, m, 0)).getUTCDate();
  const prevMonthDays = new Date(Date.UTC(y, m - 1, 0)).getUTCDate();
  const totalCells = Math.ceil((startOffset + daysInMonth) / 7) * 7;
  const cells = [];

  for (let i = 0; i < totalCells; i += 1) {
    const dayNum = i - startOffset + 1;
    let cellDate;
    let outside = false;
    let labelNum;

    if (dayNum < 1) {
      outside = true;
      labelNum = prevMonthDays + dayNum;
      cellDate = new Date(Date.UTC(y, m - 2, labelNum)).toISOString().slice(0, 10);
    } else if (dayNum > daysInMonth) {
      outside = true;
      labelNum = dayNum - daysInMonth;
      cellDate = new Date(Date.UTC(y, m, labelNum)).toISOString().slice(0, 10);
    } else {
      labelNum = dayNum;
      cellDate = `${ym}-${String(dayNum).padStart(2, '0')}`;
    }

    const dayEvents = eventsByDate.get(cellDate) || [];
    const types = [...new Set(dayEvents.map((ev) => ev.type))].slice(0, 3);
    cells.push({
      date: cellDate,
      label: labelNum,
      outside,
      isToday: cellDate === todayIso,
      isSelected: cellDate === selectedDate,
      count: dayEvents.length,
      types,
    });
  }
  return cells;
}

function groupUpcomingEvents(list, todayIso) {
  const urgent = [];
  const monthBuckets = new Map();

  list.forEach((ev) => {
    const diff = dayDiff(todayIso, ev.date);
    if (diff <= 7) {
      urgent.push(ev);
    } else {
      const ym = ev.date.slice(0, 7);
      if (!monthBuckets.has(ym)) monthBuckets.set(ym, []);
      monthBuckets.get(ym).push(ev);
    }
  });

  const sections = [];
  if (urgent.length) {
    sections.push({
      key: 'urgent',
      heading: 'Today & next 7 days',
      urgent: true,
      items: urgent,
    });
  }
  for (const [ym, items] of monthBuckets.entries()) {
    sections.push({
      key: ym,
      heading: monthLabel(ym),
      urgent: false,
      items,
    });
  }
  return sections;
}

function renderEventCard(ev, idx, todayIso) {
  const { day, month } = dateBoxParts(ev.date);
  const diff = ev.diff ?? dayDiff(todayIso, ev.date);
  const countdown = countdownLabel(diff, ev.type);
  const isUrgent = ev.type === 'DEADLINE' && diff >= 0 && diff <= 7;
  const badgeCls = ev.type === 'DEADLINE'
    ? (diff >= 0 && diff <= 3 ? 'badge--error' : 'badge--warning')
    : ev.type === 'RENEWAL'
      ? 'badge--navy'
      : 'badge--teal';

  return `
    <article class="cal-event-card${isUrgent ? ' is-urgent' : ''}${diff < 0 ? ' is-past' : ''}">
      <div class="cal-date-box${isUrgent ? ' cal-date-box--urgent' : ev.type === 'DEADLINE' ? ' cal-date-box--warn' : ''}" aria-hidden="true">
        <span class="cal-date-box__month">${esc(month)}</span>
        <span class="cal-date-box__day">${esc(day)}</span>
      </div>
      <div class="cal-event-body">
        <div class="cal-event-tags">
          <span class="badge ${badgeCls}">${esc(ev.badgeLabel)}</span>
          ${countdown ? `<span class="badge ${isUrgent ? 'badge--error' : 'badge--info'}">${esc(countdown)}</span>` : ''}
          ${ev.appStatus ? `<span class="badge badge--navy">${esc(ev.appStatus)}</span>` : (ev.isSaved ? '<span class="badge badge--teal">Saved</span>' : '')}
        </div>
        <h3 class="cal-event-title">
          ${ev.href ? `<a href="${esc(ev.href)}">${esc(ev.title)}</a>` : esc(ev.title)}
        </h3>
        ${ev.subtitle ? `<p class="cal-event-sub">${esc(ev.subtitle)}</p>` : ''}
      </div>
      <button type="button" class="icon-btn cal-ics-btn" data-idx="${idx}" title="Add to calendar (.ics)" aria-label="${esc(`Add ${ev.title} on ${formatDate(ev.date)} to calendar`)}">
        ${iconSvg('icon-download', 'icon icon--sm')}
        <span class="cal-ics-btn__text">.ics</span>
      </button>
    </article>
  `;
}

export function renderCalendarWorkspace(data, state = {}) {
  const todayIso = state.todayIso || indiaTodayIso();
  const events = buildCalendarEvents(data);
  const currentMonth = todayIso.slice(0, 7);
  const nextUpcoming = events.find((ev) => ev.date >= todayIso);
  const hasThisMonthEvent = events.some((ev) => ev.date.slice(0, 7) === currentMonth);
  const defaultMonth = hasThisMonthEvent || !nextUpcoming ? currentMonth : nextUpcoming.date.slice(0, 7);

  const filter = state.filter || 'all';
  const viewMonth = state.viewMonth || defaultMonth;
  const selectedDate = state.selectedDate || '';
  const showCalendar = state.showCalendar !== false;

  const filterMatch = (ev, f) => {
    if (f === 'tracked') return ev.tracked;
    if (f === 'deadline') return ev.type === 'DEADLINE';
    if (f === 'updates') return ev.type === 'UPDATE';
    return true;
  };

  const upcomingAll = events.filter((ev) => ev.date >= todayIso);
  const counts = {
    all: upcomingAll.length,
    tracked: upcomingAll.filter((ev) => ev.tracked).length,
    deadline: upcomingAll.filter((ev) => ev.type === 'DEADLINE').length,
    updates: upcomingAll.filter((ev) => ev.type === 'UPDATE').length,
    closingSoon: upcomingAll.filter((ev) => ev.type === 'DEADLINE' && dayDiff(todayIso, ev.date) <= 7).length,
    monthCount: events.filter((ev) => ev.date.slice(0, 7) === viewMonth).length,
  };

  const filteredEvents = events.filter((ev) => filterMatch(ev, filter));
  const eventsByDate = new Map();
  filteredEvents.forEach((ev) => {
    if (!eventsByDate.has(ev.date)) eventsByDate.set(ev.date, []);
    eventsByDate.get(ev.date).push(ev);
  });

  const agendaPool = selectedDate
    ? filteredEvents.filter((ev) => ev.date === selectedDate)
    : filteredEvents;
  const upcomingVisible = selectedDate ? agendaPool : agendaPool.filter((ev) => ev.date >= todayIso);
  const pastVisible = selectedDate ? [] : agendaPool.filter((ev) => ev.date < todayIso).reverse();
  const indexedEvents = [...upcomingVisible, ...pastVisible];
  const indexLookup = new Map(indexedEvents.map((ev, idx) => [ev, idx]));
  const sections = selectedDate ? [] : groupUpcomingEvents(upcomingVisible, todayIso);
  const cells = buildMonthGridCells(viewMonth, eventsByDate, todayIso, selectedDate);
  const exportable = upcomingVisible.filter((ev) => ev.date >= todayIso);

  const html = `
    <div class="cal-shell">
      <div class="cal-stats" aria-label="Calendar overview">
        <button type="button" class="cal-stat${counts.closingSoon > 0 ? ' cal-stat--warn' : ''}${filter === 'deadline' ? ' is-selected' : ''}" data-cal-stat="deadline">
          <span class="cal-stat__label">Closing in 7 days</span>
          <span class="cal-stat__value">${counts.closingSoon}</span>
        </button>
        <button type="button" class="cal-stat${filter === 'tracked' ? ' is-selected' : ''}" data-cal-stat="tracked">
          <span class="cal-stat__label">Saved &amp; applied</span>
          <span class="cal-stat__value">${counts.tracked}</span>
        </button>
        <button type="button" class="cal-stat" data-cal-stat="month">
          <span class="cal-stat__label">In ${esc(monthLabel(viewMonth))}</span>
          <span class="cal-stat__value">${counts.monthCount}</span>
        </button>
      </div>

      <div class="cal-toolbar">
        <div class="cal-filters" role="group" aria-label="Filter calendar dates">
          ${[
            ['all', `All (${counts.all})`],
            ['tracked', `Saved & applied (${counts.tracked})`],
            ['deadline', `Deadlines (${counts.deadline})`],
            ['updates', `Updates (${counts.updates})`],
          ].map(([key, label]) => `
            <button type="button" class="filter-chip${filter === key ? ' is-active' : ''}" data-cal-filter="${key}" aria-pressed="${filter === key ? 'true' : 'false'}">${esc(label)}</button>
          `).join('')}
        </div>
        <div class="cal-toolbar__actions">
          <button type="button" class="btn btn--ghost btn--sm cal-toggle-grid-btn" id="cal-toggle-grid" aria-expanded="${showCalendar ? 'true' : 'false'}">
            ${iconSvg('icon-calendar', 'icon icon--sm')}
            <span>${showCalendar ? 'Hide calendar' : 'Show calendar'}</span>
          </button>
          ${exportable.length ? `
            <button type="button" class="btn btn--secondary btn--sm" id="cal-export-all">
              ${iconSvg('icon-download', 'icon icon--sm')}
              <span>Export .ics</span>
            </button>
          ` : ''}
        </div>
      </div>

      <div class="cal-workspace">
        <section class="card cal-month-card${showCalendar ? '' : ' is-collapsed-mobile'}" aria-label="Month calendar">
          <div class="cal-month-head">
            <h2 class="cal-month-title">${esc(monthLabel(viewMonth))}</h2>
            <div class="cal-month-nav">
              <button type="button" class="btn btn--ghost btn--sm" id="cal-today-btn">Today</button>
              <button type="button" class="icon-btn cal-nav-btn" id="cal-prev-month" aria-label="Previous month">${iconSvg('icon-chevron-left', 'icon icon--sm')}</button>
              <button type="button" class="icon-btn cal-nav-btn" id="cal-next-month" aria-label="Next month">${iconSvg('icon-chevron-right', 'icon icon--sm')}</button>
            </div>
          </div>

          <div class="cal-weekdays" aria-hidden="true">
            ${WEEKDAYS.map((w) => `<span>${w}</span>`).join('')}
          </div>

          <div class="cal-days">
            ${cells.map((c) => `
              <button type="button"
                class="cal-day${c.outside ? ' is-outside' : ''}${c.isToday ? ' is-today' : ''}${c.isSelected ? ' is-selected' : ''}${c.count ? ' has-events' : ''}"
                data-cal-date="${c.date}"
                aria-pressed="${c.isSelected ? 'true' : 'false'}"
                aria-label="${esc(`${formatDate(c.date)}${c.count ? `, ${c.count} event${c.count > 1 ? 's' : ''}` : ''}`)}">
                <span class="cal-day__num">${c.label}</span>
                <span class="cal-day__dots" aria-hidden="true">
                  ${c.types.map((t) => `<i class="cal-dot cal-dot--${t.toLowerCase()}"></i>`).join('')}
                </span>
              </button>
            `).join('')}
          </div>

          <div class="cal-legend" aria-hidden="true">
            <span><i class="cal-dot cal-dot--deadline"></i>Deadline</span>
            <span><i class="cal-dot cal-dot--opening"></i>Opening</span>
            <span><i class="cal-dot cal-dot--update"></i>Update</span>
            <span><i class="cal-dot cal-dot--renewal"></i>Renewal</span>
          </div>
        </section>

        <section class="cal-agenda-panel" aria-label="Scheduled recruitment events">
          ${selectedDate ? `
            <div class="cal-selected-bar">
              <span>Showing dates on <strong>${esc(formatDate(selectedDate))}</strong> (${agendaPool.length})</span>
              <button type="button" class="btn btn--ghost btn--sm" id="cal-clear-date">Show all dates</button>
            </div>
          ` : ''}

          ${selectedDate && upcomingVisible.length === 0
            ? renderEmptyState({
                title: `No events on ${formatDate(selectedDate)}`,
                description: 'Pick another highlighted date or view your full schedule.',
                actionHtml: '<button type="button" class="btn btn--secondary btn--sm" id="cal-empty-clear-date">Show all upcoming dates</button>',
              })
            : (upcomingVisible.length === 0 && pastVisible.length === 0
                ? renderEmptyState({
                    title: filter === 'tracked' ? 'No saved or applied job dates yet' : 'No upcoming recruitment dates',
                    description: filter === 'tracked'
                      ? 'Bookmark jobs or track applications to see their opening and closing dates here.'
                      : 'Browse open government notifications to track upcoming deadlines.',
                    actionHtml: '<a href="/jobs" class="btn btn--primary btn--sm">Browse Jobs</a>',
                  })
                : `
                  ${selectedDate
                    ? `<div class="cal-agenda-list">${upcomingVisible.map((ev) => renderEventCard(ev, indexLookup.get(ev), todayIso)).join('')}</div>`
                    : sections.map((sec) => `
                        <div class="cal-section">
                          <h2 class="cal-section-head${sec.urgent ? ' is-urgent' : ''}">
                            <span>${esc(sec.heading)}</span>
                            <span class="cal-section-count">${sec.items.length}</span>
                          </h2>
                          <div class="cal-agenda-list">
                            ${sec.items.map((ev) => renderEventCard(ev, indexLookup.get(ev), todayIso)).join('')}
                          </div>
                        </div>
                      `).join('')}

                  ${pastVisible.length ? `
                    <details class="cal-past-group"${upcomingVisible.length === 0 ? ' open' : ''}>
                      <summary>Past dates (${pastVisible.length})</summary>
                      <div class="cal-agenda-list">
                        ${pastVisible.map((ev) => renderEventCard(ev, indexLookup.get(ev), todayIso)).join('')}
                      </div>
                    </details>
                  ` : ''}
                `)}
        </section>
      </div>
    </div>
  `;

  return { html, indexedEvents, exportable, defaultMonth };
}

export async function initCalendarPage({ session, read = apiRequest } = {}) {
  session ||= await requireUserSession();
  if (!session) return;
  mountUserShell({ activePage: 'calendar', user: session.user, onLogout: () => logoutUser(), demoMode: session.demo_mode });

  const root = document.getElementById('calendar-root');
  if (root && !root.innerHTML.trim()) {
    root.innerHTML = renderCalendarSkeleton();
  }
  const stopTip = mountLoadingTipBanner(root);
  try {
    const res = await read('/api/dashboard');
    stopTip();
    const data = res.data || {};
    const todayIso = indiaTodayIso();
    const state = {
      todayIso,
      filter: 'all',
      viewMonth: '',
      selectedDate: '',
      showCalendar: true,
    };

    const render = () => {
      const rendered = renderCalendarWorkspace(data, state);
      if (!state.viewMonth) state.viewMonth = rendered.defaultMonth;
      root.innerHTML = rendered.html;

      root.querySelectorAll('[data-cal-filter]').forEach((btn) => {
        btn.addEventListener('click', () => {
          state.filter = btn.dataset.calFilter;
          render();
        });
      });

      root.querySelectorAll('[data-cal-stat]').forEach((btn) => {
        btn.addEventListener('click', () => {
          const kind = btn.dataset.calStat;
          if (kind === 'deadline' || kind === 'tracked') {
            state.filter = state.filter === kind ? 'all' : kind;
            state.selectedDate = '';
          } else if (kind === 'month') {
            state.filter = 'all';
            state.selectedDate = '';
          }
          render();
        });
      });

      document.getElementById('cal-prev-month')?.addEventListener('click', () => {
        state.viewMonth = shiftMonth(state.viewMonth, -1);
        render();
      });
      document.getElementById('cal-next-month')?.addEventListener('click', () => {
        state.viewMonth = shiftMonth(state.viewMonth, 1);
        render();
      });
      document.getElementById('cal-today-btn')?.addEventListener('click', () => {
        state.viewMonth = todayIso.slice(0, 7);
        state.selectedDate = '';
        render();
      });
      document.getElementById('cal-toggle-grid')?.addEventListener('click', () => {
        state.showCalendar = !state.showCalendar;
        render();
      });

      const clearSelectedDate = () => {
        state.selectedDate = '';
        render();
      };
      document.getElementById('cal-clear-date')?.addEventListener('click', clearSelectedDate);
      document.getElementById('cal-empty-clear-date')?.addEventListener('click', clearSelectedDate);

      root.querySelectorAll('[data-cal-date]').forEach((btn) => {
        btn.addEventListener('click', () => {
          const picked = btn.dataset.calDate;
          state.selectedDate = state.selectedDate === picked ? '' : picked;
          if (state.selectedDate) state.viewMonth = state.selectedDate.slice(0, 7);
          render();
        });
      });

      root.querySelectorAll('.cal-ics-btn').forEach((btn) => {
        btn.addEventListener('click', () => {
          const ev = rendered.indexedEvents[Number(btn.dataset.idx)];
          if (!ev) return;
          downloadIcsEvent({
            title: ev.icsTitle || ev.title,
            description: ev.subtitle ? `${ev.subtitle} — GovtMatch Recruitment Calendar` : 'GovtMatch Recruitment Calendar Event',
            startDate: ev.date,
            url: ev.href ? `${window.location.origin}${ev.href}` : window.location.origin,
          });
          showToast('Calendar file downloaded.', 'success');
        });
      });

      document.getElementById('cal-export-all')?.addEventListener('click', () => {
        downloadIcsEvents(rendered.exportable.map((ev) => ({
          title: ev.icsTitle || ev.title,
          description: ev.subtitle ? `${ev.subtitle} — GovtMatch Recruitment Calendar` : 'GovtMatch Recruitment Calendar Event',
          startDate: ev.date,
          url: ev.href ? `${window.location.origin}${ev.href}` : window.location.origin,
        })));
        showToast(`Exported ${rendered.exportable.length} upcoming date${rendered.exportable.length === 1 ? '' : 's'}.`, 'success');
      });
    };

    render();
  } catch (err) {
    stopTip();
    root.innerHTML = `<div class="alert alert--error">${esc(err.message)}</div>`;
  }
}
