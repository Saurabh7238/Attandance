import { NextResponse } from 'next/server';
import ExcelJS from 'exceljs';
import { auth } from '@/lib/auth';
import { connectDB } from '@/lib/db';
import { selectedCompanyId } from '@/lib/companies';
import { companyDisplayName } from '@/lib/company-display-name';
import { siteBelongsToCompany } from '@/lib/sites';
import { getMonthlyPayrollRegister } from '@/lib/payroll-register';

export async function GET(req: Request) {
  const session = await auth();
  if (session?.user?.role !== 'admin') return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  const search = new URL(req.url).searchParams;
  const month = search.get('month');
  const siteName = search.get('siteName');
  if (!month || !/^\d{4}-\d{2}$/.test(month)) {
    return NextResponse.json({ error: 'month must be YYYY-MM' }, { status: 400 });
  }

  await connectDB();
  const companyId = selectedCompanyId(req);
  if (siteName && !await siteBelongsToCompany(companyId, siteName)) {
    return NextResponse.json({ error: 'Choose a site belonging to the selected company' }, { status: 400 });
  }
  const { daysInMonth, rows } = await getMonthlyPayrollRegister(companyId, month, siteName);
  const exportCompany = await companyDisplayName(companyId);
  const workbook = new ExcelJS.Workbook();
  const sheet = workbook.addWorksheet('Payroll');
  const summaryHeaders = [
    'Present days',
    'Half days',
    'Total OT hours',
    'Total OT amount (INR)',
    'Per-day salary (INR)',
    'Attendance pay (INR)',
    'Gross salary (INR)',
    'Bonus (INR)',
    'Advances (INR)',
    'Deductions (INR)',
    'Net payroll (INR)',
    'Paid (INR)',
    'Payroll status',
  ];
  const summaryWidths = [14, 12, 16, 22, 21, 21, 20, 16, 18, 19, 19, 16, 18];
  sheet.columns = [
    { width: 17 },
    { width: 25 },
    ...Array.from({ length: daysInMonth }, () => [{ width: 17 }, { width: 12 }]).flat(),
    ...summaryWidths.map(width => ({ width })),
  ];

  sheet.mergeCells(1, 1, 1, sheet.columnCount);
  sheet.getCell('A1').value = exportCompany;
  sheet.getRow(1).font = { bold: true, size: 16, color: { argb: 'FF17345C' } };
  sheet.getRow(1).height = 24;
  sheet.mergeCells(2, 1, 2, sheet.columnCount);
  sheet.getCell('A2').value = `Monthly payroll report${siteName ? ` - ${siteName}` : ''} - ${month}`;
  sheet.getRow(2).font = { italic: true, color: { argb: 'FF52657A' } };
  sheet.mergeCells(3, 1, 3, sheet.columnCount);
  sheet.getCell('A3').value = "Each date has Status and OT hours columns. Per-day salary shows the month-end rate; attendance pay uses each date's effective rate and paid-day policies. Gross salary = attendance pay + OT amount; net payroll includes adjustments.";
  sheet.getRow(3).font = { italic: true, size: 9, color: { argb: 'FF52657A' } };
  const dateHeaders = Array.from({ length: daysInMonth }, (_, index) => {
    const day = String(index + 1).padStart(2, '0');
    return [`${day} Status`, `${day} OT hours`];
  }).flat();
  const headerRow = sheet.addRow([
    'Employee ID',
    'Name',
    ...dateHeaders,
    ...summaryHeaders,
  ]);
  headerRow.alignment = { vertical: 'middle', horizontal: 'center', wrapText: true };
  headerRow.height = 32;
  headerRow.font = { bold: true, color: { argb: 'FFFFFFFF' } };
  headerRow.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF3157D5' } };

  for (const row of rows) {
    sheet.addRow([
      row.employeeId,
      row.name,
      ...row.days.flatMap(day => [day.status, day.otHours]),
      row.present,
      row.half,
      row.totalOtHours,
      row.otAmountPaise / 100,
      row.perDaySalaryPaise / 100,
      row.attendancePayPaise / 100,
      row.grossPaise / 100,
      row.bonusPaise / 100,
      row.advancesPaise / 100,
      row.deductionsPaise / 100,
      row.netPaise / 100,
      row.paidPaise / 100,
      row.status,
    ]);
  }

  const firstSummaryColumn = 3 + daysInMonth * 2;
  for (let day = 0; day < daysInMonth; day++) {
    sheet.getColumn(4 + day * 2).numFmt = '0.00';
  }
  for (const offset of [3, 4, 5, 6, 7, 8, 9, 10, 11]) {
    sheet.getColumn(firstSummaryColumn + offset).numFmt = '₹#,##0.00';
  }
  sheet.getColumn(firstSummaryColumn + 2).numFmt = '0.00';
  const lastColumn = sheet.getColumn(sheet.columnCount).letter;
  sheet.autoFilter = `A4:${lastColumn}4`;
  sheet.views = [{ state: 'frozen', xSplit: 2, ySplit: 4 }];
  const buffer = await workbook.xlsx.writeBuffer();
  return new NextResponse(buffer, {
    headers: {
      'Content-Type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      'Content-Disposition': `attachment; filename="payroll-${month}${siteName ? `-${siteName.toLowerCase().replace(/[^a-z0-9]+/g, '-')}` : ''}.xlsx"`,
      'Cache-Control': 'no-store',
    },
  });
}
