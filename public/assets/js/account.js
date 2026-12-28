// Account presentation only. Session and API responses determine access on the server.
export function hasPremium(user) {
  return Boolean(user?.admin_role || user?.is_premium === true);
}

export function renderMembershipBadge(user) {
  return hasPremium(user)
    ? '<span class="plan-label plan-label--active"><svg class="plan-label__crown" width="13" height="13" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M5 16L3 5l5.5 5L12 4l3.5 6L21 5l-2 11H5zm0 2h14v2H5v-2z"/></svg><span>Premium</span></span>'
    : '<span class="plan-label">Free</span>';
}

const tiger = `
  <path fill="#ffaf42" d="M13 28C-1 13 16 4 23 15a31 31 0 0 1 18 0c7-11 24-2 10 13l4 10q-4 17-23 17T9 38Z"/>
  <path fill="#fff1d1" d="M9 36q8 2 13-5l10 7 10-7q5 7 13 5-3 19-23 19T9 36Z"/>
  <path fill="#402e32" d="m28 13 4 12 4-12zm-10 4 7 9-2-11zm28 0-7 9 2-11zM11 29l9 4-10 1zm42 0-9 4 10 1zM9 38l10 1-8 4zm46 0-10 1 8 4zM27 38q5-2 10 0l-5 6z"/>
  <g fill="#34272a"><ellipse cx="23" cy="33" rx="2.1" ry="2.6"/><ellipse cx="41" cy="33" rx="2.1" ry="2.6"/></g>
  <path fill="none" stroke="#402e32" stroke-width="2" stroke-linecap="round" d="M32 42v2q-4 5-7 1m7-1q4 5 7 1"/> `;

function portrait(female) {
  return `
  ${female ? '<path fill="#232036" d="M12 55C17 40 3 6 32 6s15 34 20 49Z"/>' : ''}
  <path fill="${female ? '#0b7877' : '#174060'}" d="M6 64q1-15 26-16 25 1 26 16Z"/>
  <path fill="#c7734b" d="M26 40h12v10q-6 10-12 0Z"/>
  <path fill="#f0ac74" d="M17 24Q17 11 32 11t15 13v6q5-2 3 4c-1 3-3 3-4 3-2 7-9 11-14 11s-12-4-14-11q-5 0-5-6 0-3 4-1Z"/>
  <path fill="#232036" d="${female ? 'M16 31C11 7 32 6 37 10c9-1 15 9 11 21-2-6-8-5-13-14-3 6-12 9-17 10Z' : 'M16 31C12 24 9 14 19 12 27 3 40 8 46 5c0 0 2 4-1 8q9 6 2 18-1-8-6-11-6 4-21 3l-2 8Z'}"/>
  <g fill="#2b2431"><circle cx="25" cy="31" r="1.7"/><circle cx="39" cy="31" r="1.7"/></g>
  <path fill="none" stroke="#913d36" stroke-width="1.8" stroke-linecap="round" d="M28 39q4 4 8 0"/>
  ${female ? '<g fill="#ffcf63"><circle cx="16" cy="37" r="2.2"/><circle cx="48" cy="37" r="2.2"/></g>' : '<path fill="#f8fbff" d="m22 48 10 7-6 5-6-10zm20 0-10 7 6 5 6-10Z"/>'}`;
}

export function renderAvatar(user) {
  const kind = user?.avatar;
  const art = ['male', 'female'].includes(kind) ? portrait(kind === 'female') : tiger;
  return `<span class="member-avatar" aria-hidden="true">
    <svg viewBox="0 0 64 64" width="64" height="64">${art}</svg>
  </span>`;
}

export function renderViewSwitcher(user, admin = false) {
  if (!['ADMIN', 'SUPER_ADMIN'].includes(user?.admin_role)) return '';
  return `<nav class="view-switch" aria-label="Account view">
    <a href="/dashboard" ${admin ? '' : 'aria-current="true"'}>View as Aspirant</a>
    <a href="/admin" ${admin ? 'aria-current="true"' : ''}>View as Admin</a>
  </nav>`;
}
