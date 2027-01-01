import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { getAvailableYears, withSelectedMonth, withSelectedYear } from './month-year-selector';

describe('month and year selector helpers', () => {
  it('lists years from 2026 through the current year', () => {
    assert.deepEqual(getAvailableYears(2027), ['2027', '2026']);
  });

  it('preserves the other part of the selected period', () => {
    assert.equal(withSelectedMonth('2027-01', '08'), '2027-08');
    assert.equal(withSelectedYear('2027-01', '2026'), '2026-01');
  });
});
