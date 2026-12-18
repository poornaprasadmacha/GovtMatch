import test from 'node:test';
import assert from 'node:assert/strict';
import { parseMarkInput, formatMarkInput, scorePoints, maximumPoints } from '../public/assets/js/cbt-marking.js';

test('mark inputs accept decimals, fractions and signed deductions', () => {
  assert.equal(parseMarkInput('2'), 2);
  assert.equal(parseMarkInput(' .25 '), 0.25);
  assert.equal(parseMarkInput('1 / 3'), 1 / 3);
  assert.equal(parseMarkInput('-0.5', { deduction: true }), 0.5);
  assert.equal(parseMarkInput('-1/3', { deduction: true }), 1 / 3);
  assert.equal(parseMarkInput('-1'), null);
  for (const value of ['', '.', '1/0', 'abc', 'Infinity', '1/2/3', '1e9']) {
    assert.equal(parseMarkInput(value), null, value);
  }
  assert.equal(formatMarkInput(1 / 3), '1/3');
});

test('scores use the selected marks and round consistently', () => {
  const scheme = { positive: 2, negative: 1 / 3 };
  assert.equal(scorePoints(10, 3, scheme), 19);
  assert.equal(scorePoints(0, 1, scheme), -0.33);
  assert.equal(maximumPoints(12, scheme), 24);
  assert.equal(maximumPoints(3, { positive: 0.1 }), 0.3);
});
