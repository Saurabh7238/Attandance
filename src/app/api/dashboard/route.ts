import { NextResponse } from 'next/server';
import { auth } from '@/lib/auth';
import { connectDB } from '@/lib/db';
import { Attendance, Employee, Payroll } from '@/lib/models';
import { selectedCompanyId } from '@/lib/companies';

export async function GET(req: Request) {
  const session = await auth();
  if (session?.user?.role !== 'admin') return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  const companyId = selectedCompanyId(req);
  await connectDB();

  const now = new Date();
  const today = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
  const tomorrow = new Date(+today + 86400000);
  const month = `${today.getUTCFullYear()}-${String(today.getUTCMonth() + 1).padStart(2, '0')}`;
  const keys = Array.from({ length: 6 }, (_, index) => {
    const date = new Date(Date.UTC(today.getUTCFullYear(), today.getUTCMonth() - 5 + index, 1));
    return `${date.getUTCFullYear()}-${String(date.getUTCMonth() + 1).padStart(2, '0')}`;
  });
  const monthStart = new Date(Date.UTC(today.getUTCFullYear(), today.getUTCMonth() - 5, 1));

  const [activeEmployees, companyEmployees] = await Promise.all([
    Employee.find({ companyId, status: 'Active', deletedAt: null }).select('_id').lean(),
    Employee.find({ companyId }).select('_id').lean(),
  ]);
  const activeIds = activeEmployees.map(employee => employee._id);
  const companyIds = companyEmployees.map(employee => employee._id);

  const [trendRows, payrollRows, todayRows, monthRows, pending] = await Promise.all([
    Attendance.aggregate([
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
    Payroll.find({ month: { $in: keys }, employee: { $in: companyIds } }).select('employee month status totalPaise').lean(),
    Attendance.find({ employee: { $in: activeIds }, date: { $gte: today, $lt: tomorrow } }).select('status'),
    Attendance.find({ employee: { $in: activeIds }, date: { $gte: new Date(Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), 1)), $lt: tomorrow } }).select('status otHours'),
    Payroll.find({ employee: { $in: activeIds }, month, status: { $ne: 'Paid' } }).select('totalPaise').lean(),
  ]);

  const mapped = new Map(trendRows.map((row: any) => [row._id, row]));
  const payrollMap = new Map<string, { paid: number; pending: number }>();
  for (const key of keys) payrollMap.set(key, { paid: 0, pending: 0 });
  for (const payroll of payrollRows as any[]) {
    const monthTotals = payrollMap.get(payroll.month);
    if (!monthTotals) continue;
    if (payroll.status === 'Paid') monthTotals.paid += payroll.totalPaise || 0;
    else monthTotals.pending += payroll.totalPaise || 0;
  }

  const currentMonthTrend = {
    present: monthRows.filter((row: any) => row.status === 'Present').length,
    absent: monthRows.filter((row: any) => row.status === 'Absent').length,
    half: monthRows.filter((row: any) => row.status === 'Half Day').length,
    otHours: monthRows.reduce((total: number, row: any) => total + (row.otHours || 0), 0),
  };
  const trend = keys.map(monthKey => ({
    month: monthKey,
    ...(monthKey === month ? currentMonthTrend : mapped.get(monthKey) || { present: 0, absent: 0, half: 0, otHours: 0 }),
    ...(payrollMap.get(monthKey) || { paid: 0, pending: 0 }),
  }));
  const counts = {
    present: todayRows.filter((row: any) => row.status === 'Present').length,
    absent: todayRows.filter((row: any) => row.status === 'Absent').length,
    half: todayRows.filter((row: any) => row.status === 'Half Day').length,
    notMarked: Math.max(0, activeEmployees.length - todayRows.filter((row: any) => row.status !== 'Not Marked').length),
  };

  return NextResponse.json({
    companyId,
    employees: activeEmployees.length,
    ...counts,
    monthlyOT: currentMonthTrend.otHours,
    payablePaise: pending.reduce((total: number, payroll: any) => total + (payroll.totalPaise || 0), 0),
    pendingPayroll: pending.length,
    trend,
  });
}
