/**
 * GovtMatch by CEERAS - Frontend Utility Helpers
 */

export function esc(str) {
  if (str === null || str === undefined) return '';
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function safeJson(val, fallback = null) {
  if (val === null || val === undefined || val === '') return fallback;
  if (typeof val !== 'string') return val;
  try {
    return JSON.parse(val);
  } catch {
    return fallback;
  }
}

export function formatDate(isoStr) {
  if (!isoStr) return 'Not specified';
  const s = String(isoStr).slice(0, 10);
  const parts = s.split('-');
  if (parts.length !== 3) return s;
  const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  const m = Number(parts[1]) - 1;
  return `${parts[2]} ${months[m] || parts[1]} ${parts[0]}`;
}

export function daysUntil(isoDate) {
  if (!isoDate) return null;
  const target = new Date(String(isoDate).slice(0, 10) + 'T23:59:59+05:30').getTime();
  if (Number.isNaN(target)) return null;
  const diff = Math.ceil((target - Date.now()) / 86400000);
  return diff;
}

export function debounce(fn, delay = 300) {
  let timer;
  return (...args) => {
    clearTimeout(timer);
    timer = setTimeout(() => fn(...args), delay);
  };
}

export function getCookie(name) {
  const parts = document.cookie.split(';');
  for (const part of parts) {
    const idx = part.indexOf('=');
    if (idx === -1) continue;
    if (part.slice(0, idx).trim() === name) {
      return decodeURIComponent(part.slice(idx + 1).trim());
    }
  }
  return '';
}

export function showToast(message, type = 'info') {
  let container = document.getElementById('gm-toast-container');
  if (!container) {
    container = document.createElement('div');
    container.id = 'gm-toast-container';
    container.className = 'toast-container';
    container.setAttribute('aria-live', 'polite');
    document.body.appendChild(container);
  }
  const toast = document.createElement('div');
  toast.className = `toast ${type === 'error' ? 'toast--error' : type === 'success' ? 'toast--success' : ''}`;
  toast.innerHTML = `<span>${esc(message)}</span><button type="button" class="btn btn--sm btn--ghost" style="color:#FFFFFF;" aria-label="Dismiss">&times;</button>`;
  toast.querySelector('button').addEventListener('click', () => toast.remove());
  container.appendChild(toast);
  setTimeout(() => toast.remove(), 4500);
}

export function confirmAction({ title, message, confirmLabel = 'Confirm', danger = false }) {
  return new Promise((resolve) => {
    const backdrop = document.createElement('div');
    backdrop.className = 'modal-backdrop';
    backdrop.setAttribute('role', 'dialog');
    backdrop.setAttribute('aria-modal', 'true');
    backdrop.innerHTML = `
      <div class="modal">
        <div class="modal__header">
          <h2 class="modal__title">${esc(title)}</h2>
          <button type="button" class="btn btn--sm btn--ghost" data-act="cancel" aria-label="Close">&times;</button>
        </div>
        <p>${esc(message)}</p>
        <div class="modal__footer">
          <button type="button" class="btn btn--secondary" data-act="cancel">Cancel</button>
          <button type="button" class="btn ${danger ? 'btn--danger' : 'btn--primary'}" data-act="ok">${esc(confirmLabel)}</button>
        </div>
      </div>
    `;
    const cleanup = (val) => {
      backdrop.remove();
      resolve(val);
    };
    backdrop.querySelectorAll('[data-act="cancel"]').forEach((b) => b.addEventListener('click', () => cleanup(false)));
    backdrop.querySelector('[data-act="ok"]').addEventListener('click', () => cleanup(true));
    document.body.appendChild(backdrop);
    backdrop.querySelector('[data-act="ok"]').focus();
  });
}

export function downloadIcsEvent({ title, description, startDate, url }) {
  const dt = String(startDate || '').slice(0, 10).replace(/-/g, '');
  if (!dt) return;
  const ics = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//GovtMatch by CEERAS//Recruitment Calendar//EN',
    'BEGIN:VEVENT',
    `UID:${Date.now()}@govtmatch.ceeras.in`,
    `DTSTAMP:${new Date().toISOString().replace(/[-:]/g, '').slice(0, 15)}Z`,
    `DTSTART;VALUE=DATE:${dt}`,
    `SUMMARY:${String(title || '').replace(/\n/g, ' ')}`,
    `DESCRIPTION:${String(description || '').replace(/\n/g, '\\n')}`,
    url ? `URL:${url}` : '',
    'END:VEVENT',
    'END:VCALENDAR',
  ].filter(Boolean).join('\r\n');

  const blob = new Blob([ics], { type: 'text/calendar;charset=utf-8' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = `govtmatch-${dt}.ics`;
  a.click();
  URL.revokeObjectURL(a.href);
}
