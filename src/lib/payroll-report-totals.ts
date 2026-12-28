type PayrollTotalsRow = {
  totalDays: number;
  present: number;
  half: number;
  absent: number;
  attendancePayPaise: number;
  totalOtHours: number;
  otAmountPaise: number;
  advancesPaise: number;
  totalSalaryPaise: number;
  paidPaise: number;
  netPaise: number;
};

export function payrollReportTotals(rows: PayrollTotalsRow[]) {
  return rows.reduce((totals, row) => ({
    totalDays: totals.totalDays + row.totalDays,
    present: totals.present + row.present,
    half: totals.half + row.half,
    absent: totals.absent + row.absent,
    attendancePayPaise: totals.attendancePayPaise + row.attendancePayPaise,
    totalOtHours: totals.totalOtHours + row.totalOtHours,
    otAmountPaise: totals.otAmountPaise + row.otAmountPaise,
    advancesPaise: totals.advancesPaise + row.advancesPaise,
    totalSalaryPaise: totals.totalSalaryPaise + row.totalSalaryPaise,
    paidPaise: totals.paidPaise + row.paidPaise,
    netPaise: totals.netPaise + row.netPaise,
  }), {
    totalDays: 0,
    present: 0,
    half: 0,
    absent: 0,
    attendancePayPaise: 0,
    totalOtHours: 0,
    otAmountPaise: 0,
    advancesPaise: 0,
    totalSalaryPaise: 0,
    paidPaise: 0,
    netPaise: 0,
  });
}
