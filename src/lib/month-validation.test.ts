import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { isValidMonth, monthSchema } from './month-validation';

describe('month validation', () => {
  it('accepts valid calendar months', () => {
    assert.equal(isValidMonth('2026-01'), true);
    assert.equal(isValidMonth('2024-02'), true);
    assert.equal(monthSchema.safeParse('2027-12').success, true);
  });

  it('rejects invalid month numbers and malformed values', () => {
    for (const value of ['0000-01', '2027-00', '2027-13', '2027-1', '27-01', '2027-99']) {
      assert.equal(isValidMonth(value), false);
      assert.equal(monthSchema.safeParse(value).success, false);
    }
  });
});
