import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { paymentExceedsPayroll } from './payment-validation';

describe('payment limit validation', () => {
  it('allows payments up to the finalized payroll total', () => {
    assert.equal(paymentExceedsPayroll(7000, 3000, 10000), false);
  });

  it('rejects payments that would exceed the finalized payroll total', () => {
    assert.equal(paymentExceedsPayroll(7001, 3000, 10000), true);
  });
});
