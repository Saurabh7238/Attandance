import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { buildAttendanceCalendar } from './attendance-calendar';

describe('monthly attendance calendar', () => {
  it('creates one row per employee and one status per calendar date', () => {
    const employees = [
      { _id: 'employee-1', employeeId: 'E001', name: 'Test Employee', siteName: 'Main site' },
      { _id: 'employee-2', employeeId: 'E002', name: 'Second Employee', siteName: 'Main site' },
    ];
    const attendance = [
      { employee: 'employee-1', date: new Date('2025-02-01'), status: 'Present' },
      { employee: 'employee-1', date: new Date('2025-02-02'), status: 'Half Day' },
      { employee: { _id: 'employee-2' }, date: new Date('2025-02-28'), status: 'Weekly Off' },
    ];
    const calendar = buildAttendanceCalendar(employees, attendance, '2025-02');

    assert.equal(calendar.daysInMonth, 28);
    assert.equal(calendar.rows.length, 2);
    assert.equal(calendar.rows[0].days.length, 28);
    assert.deepEqual(calendar.rows[0].days.slice(0, 3), ['Present', 'Half Day', 'Not Marked']);
    assert.equal(calendar.rows[1].days[27], 'Weekly Off');
  });
});
