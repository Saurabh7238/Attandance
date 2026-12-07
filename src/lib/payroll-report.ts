type SalaryRate = {
  dailySalaryPaise?: number;
  effectiveFrom?: Date | string;
};

type PayrollSnapshot = {
  present?: number;
  absent?: number;
  half?: number;
  otHours?: number;
  rates?: SalaryRate[];
};

type PayrollEmployee = {
  dailySalaryPaise?: number;
  rates?: SalaryRate[];
};

export function payrollReportSummary(
  snapshot: PayrollSnapshot,
  employee: PayrollEmployee,
  month: string,
) {
  const [year, selectedMonth] = month.split('-').map(Number);
  const monthEnd = new Date(Date.UTC(year, selectedMonth, 0, 23, 59, 59, 999));
  const rates = (snapshot.rates?.length ? snapshot.rates : employee.rates || [])
    .map(rate => ({ ...rate, effectiveDate: new Date(rate.effectiveFrom || '') }))
    .filter(rate => Number.isFinite(rate.effectiveDate.getTime()))
    .sort((a, b) => a.effectiveDate.getTime() - b.effectiveDate.getTime());
  const salaryRate = rates.filter(rate => rate.effectiveDate <= monthEnd).at(-1) || rates[0];
  const dailySalaryPaise = Math.max(0, Number(salaryRate?.dailySalaryPaise ?? employee.dailySalaryPaise) || 0);
  const present = Math.max(0, Number(snapshot.present) || 0);
  const absent = Math.max(0, Number(snapshot.absent) || 0);
  const half = Math.max(0, Number(snapshot.half) || 0);
  const otHours = Math.max(0, Number(snapshot.otHours) || 0);
  const otRatePaise = Math.round(dailySalaryPaise / 8);
  const formulaSalaryPaise = Math.round(dailySalaryPaise * (present + half / 2 + otHours / 8));

  return {
    present,
    absent,
    half,
    dailySalaryPaise,
    otRatePaise,
    otHours,
    formulaSalaryPaise,
  };
}
