import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  assignmentForDate,
  assignmentOverlaps,
  attendanceBelongsToCompany,
  payrollBelongsToCompany,
  transactionBelongsToCompany,
} from './employee-assignments';

describe('dated employee assignments', () => {
  const employee = {
    companyId: 'green-flow-engineers' as const,
    siteName: 'Green site',
    joiningDate: '2025-01-01',
    assignments: [
      { companyId: 'shree-engineering' as const, siteName: 'Shree site', effectiveFrom: '2025-01-01', effectiveTo: '2025-01-15' },
      { companyId: 'green-flow-engineers' as const, siteName: 'Green site', effectiveFrom: '2025-01-16' },
    ],
  };

  it('resolves company and site on each side of a transfer date', () => {
    assert.deepEqual(assignmentForDate(employee, '2025-01-15'), employee.assignments[0]);
    assert.deepEqual(assignmentForDate(employee, '2025-01-16'), employee.assignments[1]);
    assert.equal(assignmentForDate(employee, '2025-01-15')?.siteName, 'Shree site');
  });

  it('matches payroll months that overlap an assignment', () => {
    assert.equal(assignmentOverlaps(employee, 'shree-engineering', '2025-01-01', '2025-02-01'), true);
    assert.equal(assignmentOverlaps(employee, 'green-flow-engineers', '2025-01-01', '2025-02-01'), true);
    assert.equal(assignmentOverlaps(employee, 'shree-engineering', '2025-02-01', '2025-03-01'), false);
  });

  it('keeps legacy records associated with the company assigned on their date', () => {
    assert.equal(attendanceBelongsToCompany(employee, { date: '2025-01-15' }, 'shree-engineering'), true);
    assert.equal(attendanceBelongsToCompany(employee, { date: '2025-01-16' }, 'shree-engineering'), false);
    assert.equal(transactionBelongsToCompany(employee, { month: '2025-01' }, 'shree-engineering'), true);
    assert.equal(payrollBelongsToCompany(employee, { month: '2025-01' }, 'shree-engineering'), true);
    assert.equal(payrollBelongsToCompany(employee, { companyId: 'green-flow-engineers', month: '2025-01' }, 'green-flow-engineers'), true);
  });
});
