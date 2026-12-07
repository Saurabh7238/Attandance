import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { payrollReportSummary } from './payroll-report';

describe('payroll export salary summary', () => {
  it('uses the month rate and calculates overtime as daily salary divided by eight', () => {
    const summary = payrollReportSummary({
      present: 10,
      absent: 2,
      half: 1,
      otHours: 8,
      rates: [
        { dailySalaryPaise: 50000, effectiveFrom: '2025-01-01' },
        { dailySalaryPaise: 80000, effectiveFrom: '2025-02-10' },
        { dailySalaryPaise: 100000, effectiveFrom: '2025-03-01' },
      ],
    }, { dailySalaryPaise: 90000 }, '2025-02');

    assert.equal(summary.dailySalaryPaise, 80000);
    assert.equal(summary.otRatePaise, 10000);
    assert.equal(summary.present, 10);
    assert.equal(summary.absent, 2);
    assert.equal(summary.half, 1);
    assert.equal(summary.otHours, 8);
    assert.equal(summary.formulaSalaryPaise, 920000);
  });

  it('falls back to the employee salary when the payroll snapshot has no rate history', () => {
    const summary = payrollReportSummary({ present: 1, half: 1, otHours: 4 }, { dailySalaryPaise: 64000 }, '2025-02');

    assert.equal(summary.dailySalaryPaise, 64000);
    assert.equal(summary.otRatePaise, 8000);
    assert.equal(summary.formulaSalaryPaise, 128000);
  });
});
