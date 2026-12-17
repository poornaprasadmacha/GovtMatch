/**
 * GovtMatch — Client Search & Sector Filter Controller for /organisations
 */

export function initOrganisationsDirectory() {
  const searchInput = document.getElementById('org-search-input');
  const chipsBar = document.getElementById('org-sector-chips');
  const grid = document.getElementById('org-cards-grid');
  const countEl = document.getElementById('org-count');
  const emptyEl = document.getElementById('org-empty-filter');
  if (!grid) return;

  const cards = Array.from(grid.querySelectorAll('.org-card'));
  let activeSector = 'all';

  function applyFilter() {
    const q = String(searchInput?.value || '').trim().toLowerCase();
    let visible = 0;

    for (const card of cards) {
      const hay = card.dataset.search || '';
      const sectors = (card.dataset.sectors || '').toLowerCase().split(',').map((s) => s.trim()).filter(Boolean);
      const matchQuery = !q || hay.includes(q);
      const matchSector = activeSector === 'all' || sectors.some((s) => s.includes(activeSector));
      const show = matchQuery && matchSector;
      card.hidden = !show;
      if (show) visible++;
    }

    if (countEl) {
      countEl.textContent = `${visible} organisation${visible === 1 ? '' : 's'}`;
    }
    if (emptyEl) {
      emptyEl.hidden = visible > 0;
    }
  }

  searchInput?.addEventListener('input', applyFilter);
  document.getElementById('org-search-form')?.addEventListener('submit', (e) => {
    e.preventDefault();
    applyFilter();
  });

  chipsBar?.addEventListener('click', (e) => {
    const btn = e.target.closest('[data-sector]');
    if (!btn) return;
    activeSector = btn.dataset.sector || 'all';
    chipsBar.querySelectorAll('[data-sector]').forEach((b) => {
      b.classList.toggle('is-active', b === btn);
    });
    applyFilter();
  });
}
