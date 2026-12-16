/**
 * GovtMatch by CEERAS - Client-Side Eligibility Helpers (Shared Deterministic Rules)
 */

export function calculateAgeSummary(dobStr, cutoffStr) {
  if (!dobStr || !cutoffStr) return null;
  const d1 = dobStr.split('-').map(Number);
  const d2 = cutoffStr.split('-').map(Number);
  if (d1.length !== 3 || d2.length !== 3) return null;
  let years = d2[0] - d1[0];
  let months = d2[1] - d1[1];
  let days = d2[2] - d1[2];
  if (days < 0) {
    months -= 1;
    const prevMonthDays = new Date(Date.UTC(d2[0], d2[1] - 1, 0)).getUTCDate();
    days += prevMonthDays;
  }
  if (months < 0) {
    years -= 1;
    months += 12;
  }
  return { years, months, days };
}
