export function parseMarkInput(input, { deduction = false } = {}) {
  const match = String(input).trim().match(/^([+-]?)(\d+(?:\.\d*)?|\.\d+)(?:\s*\/\s*(\d+(?:\.\d*)?|\.\d+))?$/);
  if (!match || (match[1] === '-' && !deduction)) return null;
  const denominator = match[3] === undefined ? 1 : Number(match[3]);
  const value = Number(match[2]) / denominator;
  return Number.isFinite(denominator) && denominator > 0 && Number.isFinite(value) && value <= Number.MAX_SAFE_INTEGER ? value : null;
}

export function formatMarkInput(value) {
  return Math.abs(value - 1 / 3) < 1e-12 ? '1/3' : String(value);
}

export function scorePoints(right, wrong, scheme) {
  return Number((right * scheme.positive - wrong * scheme.negative).toFixed(2));
}

export function maximumPoints(total, scheme) {
  return Number((total * scheme.positive).toFixed(2));
}
