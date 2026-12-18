export type MonthlyReportTrendRow = {
  month: string;
  present: number;
  absent: number;
  half: number;
  otHours: number;
  paid: number;
  pending: number;
};

export function buildMonthlyReportTrend(
  month: string,
  attendanceRows: any[],
  payrollRows: any[],
  paymentRows: any[],
): MonthlyReportTrendRow[] {
  const [year, selectedMonth] = month.split('-').map(Number);
  const daysInMonth = new Date(Date.UTC(year, selectedMonth, 0)).getUTCDate();
  const attendanceByDay = new Map<number, { present: number; absent: number; half: number; otHours: number }>();
  const paymentsByDay = new Map<number, number>();
  const paymentsByEmployee = new Map<string, number>();

  for (const row of attendanceRows) {
    const day = new Date(row.date).getUTCDate();
    const totals = attendanceByDay.get(day) || { present: 0, absent: 0, half: 0, otHours: 0 };
    if (row.status === 'Present') totals.present += 1;
    if (row.status === 'Absent') totals.absent += 1;
    if (row.status === 'Half Day') totals.half += 1;
    totals.otHours += Number(row.otHours) || 0;
    attendanceByDay.set(day, totals);
  }

  for (const row of paymentRows) {
    const amount = Number(row.amountPaise) || 0;
    const employeeId = String(row.employee);
    const date = new Date(row.date);
    if (Number.isNaN(date.getTime())) continue;
    const day = date.getUTCDate();
    paymentsByDay.set(day, (paymentsByDay.get(day) || 0) + amount);
    paymentsByEmployee.set(employeeId, (paymentsByEmployee.get(employeeId) || 0) + amount);
  }

  const finalizedPayrollRows = payrollRows.filter(row => row.finalizedAt);
  const totalPayrollPaise = finalizedPayrollRows.reduce(
    (total, row) => total + (Number(row.totalPaise) || 0),
    0,
  );
  const paidAtMonthEnd = finalizedPayrollRows.reduce((total, row) => {
    if (row.status !== 'Paid') return total;
    const employeeId = String(row.employee);
    const recordedPayments = paymentsByEmployee.get(employeeId) || 0;
    return total + Math.max(0, (Number(row.totalPaise) || 0) - recordedPayments);
  }, 0);
  if (paidAtMonthEnd > 0) {
    paymentsByDay.set(daysInMonth, (paymentsByDay.get(daysInMonth) || 0) + paidAtMonthEnd);
  }

  let paid = 0;
  return Array.from({ length: daysInMonth }, (_, index) => {
    const day = index + 1;
    const attendance = attendanceByDay.get(day) || { present: 0, absent: 0, half: 0, otHours: 0 };
    paid += paymentsByDay.get(day) || 0;
    return {
      month: `${month}-${String(day).padStart(2, '0')}`,
      present: attendance.present,
      absent: attendance.absent,
      half: attendance.half,
      otHours: attendance.otHours,
      paid,
      pending: Math.max(0, totalPayrollPaise - paid),
    };
  });
}
