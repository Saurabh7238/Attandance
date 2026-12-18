import { Attendance, Employee, Payroll, SalaryTransaction, Setting } from '@/lib/models';
import { companySettingKey, defaultCompanyId, type CompanyId } from '@/lib/companies';
import { isOvertimeAllowed } from '@/lib/attendance-calc';
import { calculatePayroll } from '@/lib/payroll-calc';
import { payrollReportSummary } from '@/lib/payroll-report';
import { assignmentOverlaps, attendanceBelongsToCompany, employeeAssignments, payrollBelongsToCompany, transactionBelongsToCompany } from '@/lib/employee-assignments';

export type PayrollRegisterRow = {
  employeeId: string;
  name: string;
  email: string;
  siteName: string;
  days: { day: number; status: string; otHours: number }[];
  totalDays: number;
  present: number;
  half: number;
  absent: number;
  leave: number;
  weeklyOff: number;
  holiday: number;
  totalOtHours: number;
  otAmountPaise: number;
  perDaySalaryPaise: number;
  otRatePaise: number;
  attendancePayPaise: number;
  grossPaise: number;
  bonusPaise: number;
  advancesPaise: number;
  advanceDates: string[];
  deductionsPaise: number;
  adjustmentsPaise: number;
  totalSalaryPaise: number;
  netPaise: number;
  paidPaise: number;
  status: string;
  finalized: boolean;
};

export function buildPayrollRegister(
  employees: any[],
  attendanceRows: any[],
  transactions: any[],
  savedPayrollRows: any[],
  policy: any,
  month: string,
  companyId?: CompanyId,
) {
  const [year, selectedMonth] = month.split('-').map(Number);
  const daysInMonth = new Date(Date.UTC(year, selectedMonth, 0)).getUTCDate();
  const attendanceByEmployee = new Map<string, any[]>();
  const transactionsByEmployee = new Map<string, any[]>();
  const payrollByEmployee = new Map(savedPayrollRows.map(row => [String(row.employee), row]));

  for (const attendance of attendanceRows) {
    const employeeId = String(attendance.employee);
    const rows = attendanceByEmployee.get(employeeId) || [];
    rows.push(attendance);
    attendanceByEmployee.set(employeeId, rows);
  }
  for (const transaction of transactions) {
    const employeeId = String(transaction.employee);
    const rows = transactionsByEmployee.get(employeeId) || [];
    rows.push(transaction);
    transactionsByEmployee.set(employeeId, rows);
  }

  const rows: PayrollRegisterRow[] = employees.map(employee => {
    const employeeId = String(employee._id);
    const records = attendanceByEmployee.get(employeeId) || [];
    const employeeTransactions = transactionsByEmployee.get(employeeId) || [];
    const saved = payrollByEmployee.get(employeeId);
    const calculation = calculatePayroll(employee, records, policy, employeeTransactions, companyId);
    const isFinalized = !!saved?.finalizedAt && !!saved.snapshot;
    const snapshot = isFinalized ? { ...calculation, ...saved.snapshot } : calculation;
    const summary = payrollReportSummary(snapshot, employee, month);
    const attendanceByDay = new Map(records.map(record => [new Date(record.date).getUTCDate(), record]));
    const attendancePayPaise = Number(snapshot.basicPaise ?? calculation.basicPaise);
    const otAmountPaise = Number(snapshot.otPaise ?? calculation.otPaise);
    const bonusPaise = Number(snapshot.bonusPaise ?? calculation.bonusPaise);
    const advancesPaise = Number(snapshot.advancesPaise ?? calculation.advancesPaise);
    const deductionsPaise = Number(snapshot.deductionsPaise ?? calculation.deductionsPaise);
    const totalSalaryPaise = attendancePayPaise + otAmountPaise + bonusPaise - deductionsPaise;
    const paidPaise = employeeTransactions
      .filter(transaction => transaction.kind === 'Payment')
      .reduce((sum, transaction) => sum + Number(transaction.amountPaise || 0), 0);
    const payablePaise = isFinalized
      ? Number(saved.totalPaise ?? snapshot.totalPaise ?? calculation.totalPaise)
      : Math.max(0, totalSalaryPaise - advancesPaise);
    const netPaise = Math.max(0, payablePaise - paidPaise);
    const advanceDates = employeeTransactions
      .filter(transaction => transaction.kind === 'Advance')
      .map(transaction => transaction.date || transaction.createdAt)
      .filter((date: unknown) => date && !Number.isNaN(new Date(date as string | Date).getTime()))
      .map((date: string | Date) => {
        const value = new Date(date);
        return `${String(value.getUTCDate()).padStart(2, '0')}/${String(value.getUTCMonth() + 1).padStart(2, '0')}/${value.getUTCFullYear()}`;
      });

    return {
      employeeId: employee.employeeId,
      name: employee.name,
      email: employee.email || '',
      siteName: companyId
        ? (employee.assignments || [])
          .filter((assignment: any) => assignment.companyId === companyId
            && new Date(assignment.effectiveFrom) < new Date(Date.UTC(year, selectedMonth, 1))
            && (!assignment.effectiveTo || new Date(assignment.effectiveTo) >= new Date(Date.UTC(year, selectedMonth - 1, 1))))
          .sort((left: any, right: any) => new Date(right.effectiveFrom).getTime() - new Date(left.effectiveFrom).getTime())[0]?.siteName || employee.siteName || ''
        : employee.siteName || '',
      days: Array.from({ length: daysInMonth }, (_, index) => {
        const record = attendanceByDay.get(index + 1);
        const status = record?.status || 'Not Marked';
        return {
          day: index + 1,
          status,
          otHours: record && isOvertimeAllowed(status) ? Number(record.otHours) || 0 : 0,
        };
      }),
      totalDays: daysInMonth,
      present: Number(snapshot.present ?? calculation.present) || 0,
      half: Number(snapshot.half ?? calculation.half) || 0,
      absent: Number(snapshot.absent ?? calculation.absent) || 0,
      leave: Number(snapshot.leave ?? calculation.leave) || 0,
      weeklyOff: Number(snapshot.weeklyOff ?? calculation.weeklyOff) || 0,
      holiday: Number(snapshot.holiday ?? calculation.holiday) || 0,
      totalOtHours: summary.otHours,
      otAmountPaise,
      perDaySalaryPaise: summary.dailySalaryPaise,
      otRatePaise: summary.otRatePaise,
      attendancePayPaise,
      grossPaise: attendancePayPaise + otAmountPaise,
      bonusPaise,
      advancesPaise,
      advanceDates,
      deductionsPaise,
      adjustmentsPaise: bonusPaise - advancesPaise - deductionsPaise,
      totalSalaryPaise,
      netPaise,
      paidPaise,
      status: paidPaise >= payablePaise && paidPaise > 0
        ? 'Paid'
        : paidPaise > 0
          ? 'Partially Paid'
          : saved?.status || 'Pending',
      finalized: isFinalized,
    };
  });

  return { daysInMonth, rows };
}

export async function getMonthlyPayrollRegister(
  companyId: CompanyId,
  month: string,
  siteName?: string | null,
  employeeId?: string,
  activeOnly = false,
) {
  const [year, selectedMonth] = month.split('-').map(Number);
  const start = new Date(Date.UTC(year, selectedMonth - 1, 1));
  const end = new Date(Date.UTC(year, selectedMonth, 1));
  const allEmployees = await Employee.find({
    ...(employeeId ? { employeeId } : {}),
    ...(activeOnly ? { status: 'Active', deletedAt: null } : {}),
  }).select('_id employeeId name email companyId siteName joiningDate leavingDate dailySalaryPaise rates assignments').lean() as any[];
  const employees = allEmployees.filter(employee =>
    assignmentOverlaps(employee, companyId, start, end)
    && (!siteName || employeeAssignments(employee).some((assignment: any) =>
      assignment.companyId === companyId
      && assignment.siteName === siteName
      && new Date(assignment.effectiveFrom) < end
      && (!assignment.effectiveTo || new Date(assignment.effectiveTo) >= start)
    )),
  );
  if (!employees.length) return buildPayrollRegister([], [], [], [], {}, month, companyId);

  const employeeIds = employees.map(employee => employee._id);
  const [allAttendanceRows, allTransactions, allSavedPayrollRows, setting] = await Promise.all([
    Attendance.find({ employee: { $in: employeeIds }, date: { $gte: start, $lt: end } })
      .select('employee companyId date status otHours siteName')
      .lean(),
    SalaryTransaction.find({ employee: { $in: employeeIds }, month })
      .select('employee companyId kind amountPaise date createdAt')
      .lean(),
    Payroll.find({ month, employee: { $in: employeeIds } })
      .select('employee companyId finalizedAt snapshot totalPaise status')
      .lean(),
    Setting.findOne({ key: companySettingKey('application', companyId) }).select('value').lean(),
  ]);
  const employeeByObjectId = new Map(employees.map(employee => [String(employee._id), employee]));
  const attendanceRows = allAttendanceRows.filter((record: any) =>
    attendanceBelongsToCompany(employeeByObjectId.get(String(record.employee)), record, companyId),
  );
  const transactions = allTransactions.filter((transaction: any) =>
    transactionBelongsToCompany(employeeByObjectId.get(String(transaction.employee)), transaction, companyId),
  );
  const savedPayrollRows = allSavedPayrollRows.filter((payroll: any) =>
    payrollBelongsToCompany(employeeByObjectId.get(String(payroll.employee)), payroll, companyId),
  );
  let policySetting: any = setting;
  if (!policySetting && companyId === defaultCompanyId) {
    policySetting = await Setting.findOne({ key: 'application' }).select('value').lean();
  }
  return buildPayrollRegister(
    employees,
    attendanceRows,
    transactions,
    savedPayrollRows,
    policySetting?.value || {},
    month,
    companyId,
  );
}
