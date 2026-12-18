import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { buildMonthlyReportTrend } from './report-trends';

describe('monthly report trends', () => {
  it('creates a row for every calendar day and aggregates attendance by day', () => {
    const trend = buildMonthlyReportTrend(
      '2024-02',
      [
        { date: new Date('2024-02-01'), status: 'Present', otHours: 2 },
        { date: new Date('2024-02-01'), status: 'Half Day', otHours: 1 },
        { date: new Date('2024-02-29'), status: 'Absent', otHours: 0 },
      ],
      [],
      [],
    );

    assert.equal(trend.length, 29);
    assert.equal(trend[0].month, '2024-02-01');
    assert.deepEqual(
      { present: trend[0].present, half: trend[0].half, otHours: trend[0].otHours },
      { present: 1, half: 1, otHours: 3 },
    );
    assert.equal(trend[28].month, '2024-02-29');
    assert.equal(trend[28].absent, 1);
  });

  it('shows cumulative paid payroll and remaining pending payroll each day', () => {
    const trend = buildMonthlyReportTrend(
      '2025-04',
      [],
      [{ employee: 'employee-1', status: 'Partially Paid', totalPaise: 100000, finalizedAt: new Date('2025-04-01') }],
      [
        { employee: 'employee-1', date: new Date('2025-04-02'), amountPaise: 25000 },
        { employee: 'employee-1', date: new Date('2025-04-10'), amountPaise: 25000 },
      ],
    );

    assert.equal(trend.length, 30);
    assert.equal(trend[0].paid, 0);
    assert.equal(trend[1].paid, 25000);
    assert.equal(trend[1].pending, 75000);
    assert.equal(trend[9].paid, 50000);
    assert.equal(trend[9].pending, 50000);
    assert.equal(trend[29].paid, 50000);
    assert.equal(trend[29].pending, 50000);
  });

  it('does not count payroll previews as pending payroll', () => {
    const trend = buildMonthlyReportTrend(
      '2025-04',
      [],
      [
        { employee: 'employee-1', status: 'Paid', totalPaise: 100000, finalizedAt: new Date('2025-04-01') },
        { employee: 'employee-2', status: 'Pending', totalPaise: 400400 },
      ],
      [],
    );

    assert.equal(trend[29].pending, 0);
  });
});
