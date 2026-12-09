import { NextResponse } from 'next/server';
import ExcelJS from 'exceljs';
import { auth } from '@/lib/auth';
import { connectDB } from '@/lib/db';
import { Payroll, Employee } from '@/lib/models';
import { selectedCompanyId } from '@/lib/companies';
import { companyDisplayName } from '@/lib/company-display-name';
import { payrollReportSummary } from '@/lib/payroll-report';

export async function GET(req: Request) {
  const session = await auth();
  if (session?.user?.role !== 'admin') return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  const month = new URL(req.url).searchParams.get('month');
  if (!month || !/^\d{4}-\d{2}$/.test(month)) {
    return NextResponse.json({ error: 'month must be YYYY-MM' }, { status: 400 });
  }

  await connectDB();
  const companyId = selectedCompanyId(req);
  const companyEmployees = await Employee.find({ companyId }).select('_id').lean();
  const exportCompany = await companyDisplayName(companyId);
  const rows = await Payroll.find({ month, employee: { $in: companyEmployees.map(employee => employee._id) } })
    .populate('employee', 'employeeId name dailySalaryPaise rates')
    .lean() as any[];
  const workbook = new ExcelJS.Workbook();
  const sheet = workbook.addWorksheet('Payroll');
  sheet.columns = [
    { key: 'id', width: 17 },
    { key: 'name', width: 26 },
    { key: 'present', width: 14 },
    { key: 'absent', width: 13 },
    { key: 'half', width: 12 },
    { key: 'dailySalary', width: 20 },
    { key: 'otRate', width: 18 },
    { key: 'otHours', width: 16 },
    { key: 'formulaSalary', width: 25 },
    { key: 'basic', width: 17 },
    { key: 'otpay', width: 17 },
    { key: 'bonus', width: 16 },
    { key: 'adv', width: 17 },
    { key: 'ded', width: 18 },
    { key: 'total', width: 18 },
    { key: 'status', width: 18 },
  ];

  sheet.mergeCells(1, 1, 1, 16);
  sheet.getCell('A1').value = exportCompany;
  sheet.getRow(1).font = { bold: true, size: 16, color: { argb: 'FF17345C' } };
  sheet.getRow(1).height = 24;
  sheet.mergeCells(2, 1, 2, 16);
  sheet.getCell('A2').value = `Monthly payroll report - ${month}`;
  sheet.getRow(2).font = { italic: true, color: { argb: 'FF52657A' } };
  const headerRow = sheet.addRow([
    'Employee ID', 'Name', 'Present days', 'Absent days', 'Half days', 'Per-day salary (INR)',
    'OT per hour (INR)', 'Total OT (hours)', 'Formula total salary (INR)', 'Basic (INR)', 'OT pay (INR)',
    'Bonus (INR)', 'Advances (INR)', 'Deductions (INR)', 'Payroll net (INR)', 'Status',
  ]);
  headerRow.font = { bold: true, color: { argb: 'FFFFFFFF' } };
  headerRow.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF3157D5' } };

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

  sheet.autoFilter = 'A3:P3';
  for (const column of ['F', 'G', 'I', 'J', 'K', 'L', 'M', 'N', 'O']) {
    sheet.getColumn(column).numFmt = '₹#,##0.00';
  }
  sheet.views = [{ state: 'frozen', ySplit: 3 }];
  const buffer = await workbook.xlsx.writeBuffer();
  return new NextResponse(buffer, {
    headers: {
      'Content-Type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      'Content-Disposition': `attachment; filename="payroll-${month}.xlsx"`,
      'Cache-Control': 'no-store',
    },
  });
}
