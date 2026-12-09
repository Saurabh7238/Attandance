import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { buildPayrollRegister } from './payroll-register';

describe('monthly payroll register', () => {
  it('creates one employee row with daily attendance and correct gross pay', () => {
    const employee = {
      _id: 'employee-1',
      employeeId: 'E001',
      name: 'Test Employee',
      siteName: 'Main site',
      joiningDate: new Date('2025-01-01'),
      dailySalaryPaise: 50000,
      rates: [{ dailySalaryPaise: 50000, effectiveFrom: new Date('2025-01-01') }],
    };
    const attendance = [
      { employee: 'employee-1', date: new Date('2025-02-01'), status: 'Present', otHours: 2 },
      { employee: 'employee-1', date: new Date('2025-02-02'), status: 'Half Day', otHours: 0.5 },
      { employee: 'employee-1', date: new Date('2025-02-03'), status: 'Absent', otHours: 2 },
    ];
    const transactions = [
      { employee: 'employee-1', kind: 'Bonus', amountPaise: 5000 },
      { employee: 'employee-1', kind: 'Advance', amountPaise: 2000 },
      { employee: 'employee-1', kind: 'Advance', amountPaise: 3000 },
      { employee: 'employee-1', kind: 'Deduction', amountPaise: 1000 },
    ];

    const register = buildPayrollRegister([employee], attendance, transactions, [], {}, '2025-02');
    const [row] = register.rows;

    assert.equal(register.daysInMonth, 28);
    assert.equal(register.rows.length, 1);
    assert.equal(row.siteName, 'Main site');
    assert.deepEqual(row.days.slice(0, 4), [
      { day: 1, status: 'Present', otHours: 2 },
      { day: 2, status: 'Half Day', otHours: 0.5 },
      { day: 3, status: 'Absent', otHours: 0 },
      { day: 4, status: 'Not Marked', otHours: 0 },
    ]);
    assert.equal(row.totalOtHours, 2.5);
    assert.equal(row.totalDays, 28);
    assert.equal(row.present, 1);
    assert.equal(row.half, 1);
    assert.equal(row.absent, 1);
    assert.equal(row.attendancePayPaise, 75000);
    assert.equal(row.otAmountPaise, 15625);
    assert.equal(row.grossPaise, row.attendancePayPaise + row.otAmountPaise);
    assert.equal(row.advancesPaise, 5000);
    assert.equal(row.adjustmentsPaise, -1000);
    assert.equal(row.totalSalaryPaise, 94625);
    assert.equal(row.netPaise, 89625);
  });

  it('uses the correct number of date columns for each month length', () => {
    assert.equal(buildPayrollRegister([], [], [], [], {}, '2024-02').daysInMonth, 29);
    assert.equal(buildPayrollRegister([], [], [], [], {}, '2025-04').daysInMonth, 30);
    assert.equal(buildPayrollRegister([], [], [], [], {}, '2025-10').daysInMonth, 31);
  });
});
