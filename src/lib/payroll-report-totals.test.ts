import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { payrollReportTotals } from './payroll-report-totals';

describe('payroll export totals', () => {
  it('sums employee attendance and payroll amounts for the final export row', () => {
    const totals = payrollReportTotals([
      {
        totalDays: 31, present: 20, half: 2, absent: 3, attendancePayPaise: 100000,
        totalOtHours: 4.5, otAmountPaise: 10000, advancesPaise: 5000,
        totalSalaryPaise: 110000, paidPaise: 20000, netPaise: 85000,
      },
      {
        totalDays: 31, present: 18, half: 1, absent: 5, attendancePayPaise: 90000,
        totalOtHours: 2.5, otAmountPaise: 6000, advancesPaise: 4000,
        totalSalaryPaise: 96000, paidPaise: 30000, netPaise: 62000,
      },
    ]);

    assert.deepEqual(totals, {
      totalDays: 62,
      present: 38,
      half: 3,
      absent: 8,
      attendancePayPaise: 190000,
      totalOtHours: 7,
      otAmountPaise: 16000,
      advancesPaise: 9000,
      totalSalaryPaise: 206000,
      paidPaise: 50000,
      netPaise: 147000,
    });
  });
});
