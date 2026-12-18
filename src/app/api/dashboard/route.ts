import { NextResponse } from 'next/server';
import { auth } from '@/lib/auth';
import { connectDB } from '@/lib/db';
import { Attendance, Employee, Payroll, SalaryTransaction } from '@/lib/models';
import { selectedCompanyId } from '@/lib/companies';
import { companySites } from '@/lib/sites';
import { buildMonthlyReportTrend } from '@/lib/report-trends';

export async function GET(req: Request) {
  const session = await auth();
  if (session?.user?.role !== 'admin') return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  const companyId = selectedCompanyId(req);
  const search = new URL(req.url).searchParams;
  const dateValue = search.get('date');
  const trendMonth = search.get('trendMonth');
  if (trendMonth && (
    !/^\d{4}-\d{2}$/.test(trendMonth)
    || new Date(`${trendMonth}-01T00:00:00.000Z`).toISOString().slice(0, 7) !== trendMonth
  )) {
    return NextResponse.json({ error: 'trendMonth must be YYYY-MM' }, { status: 400 });
  }
  let selectedDate: Date;
  if (dateValue) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(dateValue)) {
      return NextResponse.json({ error: 'date must be YYYY-MM-DD' }, { status: 400 });
    }
    const [year, month, day] = dateValue.split('-').map(Number);
    selectedDate = new Date(Date.UTC(year, month - 1, day));
    if (selectedDate.toISOString().slice(0, 10) !== dateValue) {
      return NextResponse.json({ error: 'date must be a valid calendar date' }, { status: 400 });
    }
  } else {
    const now = new Date();
    selectedDate = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
  }
  await connectDB();

  const tomorrow = new Date(+selectedDate + 86400000);
  const month = `${selectedDate.getUTCFullYear()}-${String(selectedDate.getUTCMonth() + 1).padStart(2, '0')}`;
  const keys = Array.from({ length: 6 }, (_, index) => {
    const date = new Date(Date.UTC(selectedDate.getUTCFullYear(), selectedDate.getUTCMonth() - 5 + index, 1));
    return `${date.getUTCFullYear()}-${String(date.getUTCMonth() + 1).padStart(2, '0')}`;
  });
  const monthStart = new Date(Date.UTC(selectedDate.getUTCFullYear(), selectedDate.getUTCMonth() - 5, 1));

  const [activeEmployees, companyEmployees, sites] = await Promise.all([
    Employee.find({ companyId, status: 'Active', deletedAt: null }).select('_id siteName').lean(),
    Employee.find({ companyId }).select('_id').lean(),
    companySites(companyId),
  ]);
  const activeIds = activeEmployees.map(employee => employee._id);
  const companyIds = companyEmployees.map(employee => employee._id);

  const reportMonthStart = trendMonth
    ? new Date(`${trendMonth}-01T00:00:00.000Z`)
    : null;
  const reportMonthEnd = reportMonthStart
    ? new Date(Date.UTC(reportMonthStart.getUTCFullYear(), reportMonthStart.getUTCMonth() + 1, 1))
    : null;
  const [trendRows, payrollRows, todayRows, monthRows, pending, reportPaymentRows, dashboardPaymentRows] = await Promise.all([
    trendMonth
      ? Attendance.find({ employee: { $in: activeIds }, date: { $gte: reportMonthStart!, $lt: reportMonthEnd! } })
        .select('date status otHours')
        .lean()
      : Attendance.aggregate([
        { $match: { employee: { $in: activeIds }, date: { $gte: monthStart, $lt: tomorrow } } },
        {
          $group: {
            _id: { $dateToString: { format: '%Y-%m', date: '$date' } },
            present: { $sum: { $cond: [{ $eq: ['$status', 'Present'] }, 1, 0] } },
            absent: { $sum: { $cond: [{ $eq: ['$status', 'Absent'] }, 1, 0] } },
            half: { $sum: { $cond: [{ $eq: ['$status', 'Half Day'] }, 1, 0] } },
            otHours: { $sum: '$otHours' },
          },
        },
      ]),
    Payroll.find({
      month: { $in: trendMonth ? [trendMonth] : keys },
      employee: { $in: companyIds },
      finalizedAt: { $exists: true, $ne: null },
    }).select('employee month status totalPaise finalizedAt').lean(),
    Attendance.find({ employee: { $in: activeIds }, date: { $gte: selectedDate, $lt: tomorrow } }).select('employee status'),
    Attendance.find({ employee: { $in: activeIds }, date: { $gte: new Date(Date.UTC(selectedDate.getUTCFullYear(), selectedDate.getUTCMonth(), 1)), $lt: tomorrow } }).select('employee status otHours'),
    Payroll.find({ employee: { $in: activeIds }, month, finalizedAt: { $exists: true, $ne: null }, status: { $ne: 'Paid' } }).select('totalPaise').lean(),
    trendMonth
      ? SalaryTransaction.find({
        employee: { $in: companyIds },
        month: trendMonth,
        kind: 'Payment',
        date: { $gte: reportMonthStart!, $lt: reportMonthEnd! },
      }).select('employee amountPaise date').lean()
      : Promise.resolve([]),
    trendMonth
      ? Promise.resolve([])
      : SalaryTransaction.find({ employee: { $in: companyIds }, month: { $in: keys }, kind: 'Payment' }).select('month amountPaise').lean(),
  ]);

  const mapped = new Map(trendRows.map((row: any) => [row._id, row]));
  const payrollMap = new Map<string, { total: number; paid: number }>();
  const paymentsByMonth = new Map<string, number>();
  for (const key of keys) payrollMap.set(key, { total: 0, paid: 0 });
  for (const payment of dashboardPaymentRows as any[]) {
    paymentsByMonth.set(payment.month, (paymentsByMonth.get(payment.month) || 0) + (Number(payment.amountPaise) || 0));
  }
  for (const payroll of payrollRows as any[]) {
    const monthTotals = payrollMap.get(payroll.month);
    if (monthTotals) monthTotals.total += Number(payroll.totalPaise) || 0;
  }
  for (const [monthKey, monthTotals] of payrollMap) {
    monthTotals.paid = Math.min(monthTotals.total, paymentsByMonth.get(monthKey) || 0);
  }
  const currentMonthTrend = {
    present: monthRows.filter((row: any) => row.status === 'Present').length,
    absent: monthRows.filter((row: any) => row.status === 'Absent').length,
    half: monthRows.filter((row: any) => row.status === 'Half Day').length,
    otHours: monthRows.reduce((total: number, row: any) => total + (row.otHours || 0), 0),
  };
  const trend = trendMonth
    ? buildMonthlyReportTrend(
      trendMonth,
      trendRows,
      payrollRows.filter((row: any) => row.month === trendMonth),
      reportPaymentRows,
    )
    : keys.map(monthKey => ({
      month: monthKey,
      ...(monthKey === month ? currentMonthTrend : mapped.get(monthKey) || { present: 0, absent: 0, half: 0, otHours: 0 }),
      paid: payrollMap.get(monthKey)?.paid || 0,
      pending: Math.max(0, (payrollMap.get(monthKey)?.total || 0) - (payrollMap.get(monthKey)?.paid || 0)),
    }));
  const counts = {
    present: todayRows.filter((row: any) => row.status === 'Present').length,
    absent: todayRows.filter((row: any) => row.status === 'Absent').length,
    half: todayRows.filter((row: any) => row.status === 'Half Day').length,
    notMarked: Math.max(0, activeEmployees.length - todayRows.filter((row: any) => row.status !== 'Not Marked').length),
  };
  const siteSummary = sites.map(site => {
    const employeesAtSite = activeEmployees.filter((employee: any) => employee.siteName === site);
    const idsAtSite = new Set(employeesAtSite.map((employee: any) => String(employee._id)));
    const rowsAtSite = todayRows.filter((row: any) => idsAtSite.has(String(row.employee)));
    const monthAtSite = monthRows.filter((row: any) => idsAtSite.has(String(row.employee)));
    const marked = new Set(rowsAtSite.filter((row: any) => row.status !== 'Not Marked').map((row: any) => String(row.employee)));
    return {
      site,
      employees: employeesAtSite.length,
      present: rowsAtSite.filter((row: any) => row.status === 'Present').length,
      absent: rowsAtSite.filter((row: any) => row.status === 'Absent').length,
      half: rowsAtSite.filter((row: any) => row.status === 'Half Day').length,
      notMarked: Math.max(0, employeesAtSite.length - marked.size),
      monthlyOT: monthAtSite.reduce((total: number, row: any) => total + (row.otHours || 0), 0),
    };
  });
  const unassignedSiteEmployees = activeEmployees.filter((employee: any) => !employee.siteName).length;

  return NextResponse.json({
    companyId,
    date: selectedDate.toISOString().slice(0, 10),
    employees: activeEmployees.length,
    ...counts,
    monthlyOT: currentMonthTrend.otHours,
    payablePaise: pending.reduce((total: number, payroll: any) => total + (payroll.totalPaise || 0), 0),
    pendingPayroll: pending.length,
    siteSummary,
    unassignedSiteEmployees,
    trend,
  });
}
