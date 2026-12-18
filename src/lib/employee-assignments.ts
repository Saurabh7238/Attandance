import type { CompanyId } from '@/lib/companies';

export type EmployeeAssignment = {
  companyId: CompanyId;
  siteName: string;
  effectiveFrom: Date | string;
  effectiveTo?: Date | string | null;
};

function utcDay(value: Date | string) {
  const date = new Date(value);
  return new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate()));
}

export function employeeAssignments(employee: {
  assignments?: EmployeeAssignment[];
  companyId?: CompanyId | null;
  siteName?: string | null;
  joiningDate?: Date | string;
  leavingDate?: Date | string | null;
}): EmployeeAssignment[] {
  if (employee.assignments?.length) return employee.assignments;
  if (!employee.companyId || !employee.siteName || !employee.joiningDate) return [];
  return [{
    companyId: employee.companyId,
    siteName: employee.siteName,
    effectiveFrom: employee.joiningDate,
    effectiveTo: employee.leavingDate,
  }];
}

export function assignmentForDate(
  employee: Parameters<typeof employeeAssignments>[0],
  date: Date | string,
): EmployeeAssignment | undefined {
  const day = utcDay(date);
  return employeeAssignments(employee)
    .filter(assignment => {
      const start = utcDay(assignment.effectiveFrom);
      const end = assignment.effectiveTo ? utcDay(assignment.effectiveTo) : null;
      return day >= start && (!end || day <= end);
    })
    .sort((left, right) => utcDay(right.effectiveFrom).getTime() - utcDay(left.effectiveFrom).getTime())[0];
}

export function assignmentOverlaps(
  employee: Parameters<typeof employeeAssignments>[0],
  companyId: CompanyId,
  start: Date | string,
  endExclusive: Date | string,
) {
  const rangeStart = utcDay(start);
  const rangeEnd = utcDay(endExclusive);
  return employeeAssignments(employee).some(assignment => {
    if (assignment.companyId !== companyId) return false;
    const assignmentStart = utcDay(assignment.effectiveFrom);
    const assignmentEndExclusive = assignment.effectiveTo
      ? new Date(utcDay(assignment.effectiveTo).getTime() + 24 * 60 * 60 * 1000)
      : null;
    return assignmentStart < rangeEnd && (!assignmentEndExclusive || assignmentEndExclusive > rangeStart);
  });
}

export function attendanceBelongsToCompany(
  employee: Parameters<typeof employeeAssignments>[0],
  attendance: { companyId?: CompanyId | null; date: Date | string },
  companyId: CompanyId,
) {
  if (attendance.companyId) return attendance.companyId === companyId;
  return assignmentForDate(employee, attendance.date)?.companyId === companyId;
}

export function transactionBelongsToCompany(
  employee: Parameters<typeof employeeAssignments>[0],
  transaction: { companyId?: CompanyId | null; date?: Date | string | null; month?: string },
  companyId: CompanyId,
) {
  if (transaction.companyId) return transaction.companyId === companyId;
  const date = transaction.date || (transaction.month ? `${transaction.month}-01` : null);
  return date ? assignmentForDate(employee, date)?.companyId === companyId : false;
}

export function payrollBelongsToCompany(
  employee: Parameters<typeof employeeAssignments>[0],
  payroll: { companyId?: CompanyId | null; month?: string },
  companyId: CompanyId,
) {
  if (payroll.companyId) return payroll.companyId === companyId;
  return payroll.month
    ? assignmentForDate(employee, `${payroll.month}-01`)?.companyId === companyId
    : false;
}
