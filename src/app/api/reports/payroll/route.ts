import { NextResponse } from 'next/server';
import ExcelJS from 'exceljs';
import { auth } from '@/lib/auth';
import { connectDB } from '@/lib/db';
import { Payroll, Employee } from '@/lib/models';
import { selectedCompanyId } from '@/lib/companies';
import { payrollReportSummary } from '@/lib/payroll-report';

export async function GET(req: Request) {
  const session = await auth();
  if (session?.user?.role !== 'admin') return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  const month = new URL(req.url).searchParams.get('month');
  if (!month || !/^\d{4}-\d{2}$/.test(month)) {
    return NextResponse.json({ error: 'month must be YYYY-MM' }, { status: 400 });
  }

  await connectDB();
  const companyEmployees = await Employee.find({ companyId: selectedCompanyId(req) }).select('_id').lean();
  const rows = await Payroll.find({ month, employee: { $in: companyEmployees.map(employee => employee._id) } })
    .populate('employee', 'employeeId name dailySalaryPaise rates')
    .lean() as any[];
  const workbook = new ExcelJS.Workbook();
  const sheet = workbook.addWorksheet('Payroll');
  sheet.columns = [
    { header: 'Employee ID', key: 'id', width: 17 },
    { header: 'Name', key: 'name', width: 26 },
    { header: 'Present days', key: 'present', width: 14 },
    { header: 'Absent days', key: 'absent', width: 13 },
    { header: 'Half days', key: 'half', width: 12 },
    { header: 'Per-day salary (INR)', key: 'dailySalary', width: 20 },
    { header: 'OT per hour (INR)', key: 'otRate', width: 18 },
    { header: 'Total OT (hours)', key: 'otHours', width: 16 },
    { header: 'Formula total salary (INR)', key: 'formulaSalary', width: 25 },
    { header: 'Basic (INR)', key: 'basic', width: 17 },
    { header: 'Configured OT pay (INR)', key: 'otpay', width: 23 },
    { header: 'Bonus (INR)', key: 'bonus', width: 16 },
    { header: 'Advances (INR)', key: 'adv', width: 17 },
    { header: 'Deductions (INR)', key: 'ded', width: 18 },
    { header: 'Payroll net (INR)', key: 'total', width: 18 },
    { header: 'Status', key: 'status', width: 18 },
  ];

  for (const row of rows) {
    const snapshot = row.snapshot || {};
    const summary = payrollReportSummary(snapshot, row.employee || {}, month);
    sheet.addRow({
      id: snapshot.employeeId || row.employee?.employeeId,
      name: snapshot.name || row.employee?.name,
      present: summary.present,
      absent: summary.absent,
      half: summary.half,
      dailySalary: summary.dailySalaryPaise / 100,
      otRate: summary.otRatePaise / 100,
      otHours: summary.otHours,
      formulaSalary: summary.formulaSalaryPaise / 100,
      basic: (snapshot.basicPaise || 0) / 100,
      otpay: (snapshot.otPaise || 0) / 100,
      bonus: (snapshot.bonusPaise || 0) / 100,
      adv: (snapshot.advancesPaise || 0) / 100,
      ded: (snapshot.deductionsPaise || 0) / 100,
      total: (row.totalPaise || 0) / 100,
      status: row.status,
    });
  }

  sheet.getRow(1).font = { bold: true, color: { argb: 'FFFFFFFF' } };
  sheet.getRow(1).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF3157D5' } };
  sheet.autoFilter = 'A1:P1';
  for (const column of ['F', 'G', 'I', 'J', 'K', 'L', 'M', 'N', 'O']) {
    sheet.getColumn(column).numFmt = '₹#,##0.00';
  }
  sheet.views = [{ state: 'frozen', ySplit: 1 }];
  const buffer = await workbook.xlsx.writeBuffer();
  return new NextResponse(buffer, {
    headers: {
      'Content-Type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      'Content-Disposition': `attachment; filename="payroll-${month}.xlsx"`,
      'Cache-Control': 'no-store',
    },
  });
}
