import { NextResponse } from 'next/server';
import ExcelJS from 'exceljs';
import { auth } from '@/lib/auth';
import { connectDB } from '@/lib/db';
import { selectedCompanyId } from '@/lib/companies';
import { companyDisplayName } from '@/lib/company-display-name';
import { siteBelongsToCompany } from '@/lib/sites';
import { getMonthlyPayrollRegister } from '@/lib/payroll-register';
import { getAttendanceStatusCode } from '@/lib/attendance-status';
import { payrollReportTotals } from '@/lib/payroll-report-totals';
import { isValidMonth } from '@/lib/month-validation';

export async function GET(req: Request) {
  const session = await auth();
  if (session?.user?.role !== 'admin') return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  const search = new URL(req.url).searchParams;
  const month = search.get('month');
  const siteName = search.get('siteName');
  const preview = search.get('preview') === '1';
  if (!isValidMonth(month)) {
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
    'Total days',
    'Present days',
    'Half days',
    'Absent days',
    'Attendance salary',
    'OT per hour',
    'Total OT hours',
    'Total OT amount',
    'Advance',
    'Advance date',
    'Total salary',
    'Paid',
    'Net balance',
  ];
  const summaryWidths = [12, 14, 12, 13, 22, 19, 16, 22, 18, 22, 20, 18, 20];
  sheet.columns = [
    { width: 17 },
    { width: 25 },
    { width: 21 },
    { width: 22 },
    ...Array.from({ length: daysInMonth }, () => ({ width: 15 })),
    ...summaryWidths.map(width => ({ width })),
  ];

  sheet.mergeCells(1, 1, 1, sheet.columnCount);
  sheet.getCell('A1').value = exportCompany;
  sheet.getRow(1).alignment = { horizontal: 'center', vertical: 'middle' };
  sheet.getCell('A1').alignment = { horizontal: 'center', vertical: 'middle' };
  sheet.getRow(1).font = { bold: true, size: 16, color: { argb: 'FF17345C' } };
  sheet.getRow(1).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFEAF0FF' } };
  sheet.getRow(1).height = 24;
  sheet.mergeCells(2, 1, 2, sheet.columnCount);
  sheet.getCell('A2').value = `Payroll Report${siteName ? ` - ${siteName}` : ''} - ${month}`;
  sheet.getRow(2).alignment = { horizontal: 'center', vertical: 'middle' };
  sheet.getCell('A2').alignment = { horizontal: 'center', vertical: 'middle' };
  sheet.getRow(2).font = { bold: true, size: 12, color: { argb: 'FF52657A' } };
  sheet.getRow(2).height = 22;
  const [year, selectedMonth] = month.split('-').map(Number);
  const dateHeaders = Array.from(
    { length: daysInMonth },
    (_, index) => new Date(Date.UTC(year, selectedMonth - 1, index + 1)),
  );
  const headerRow = sheet.addRow([
    'Employee ID',
    'Name',
    'Salary per day',
    'Site',
    ...dateHeaders,
    ...summaryHeaders,
  ]);
  headerRow.alignment = { vertical: 'middle', horizontal: 'center', wrapText: true };
  headerRow.height = 32;
  headerRow.font = { bold: true, color: { argb: 'FFFFFFFF' } };
  headerRow.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF3157D5' } };
  for (let day = 0; day < daysInMonth; day++) {
    headerRow.getCell(5 + day).numFmt = 'd-m-yyyy';
  }
  const firstSummaryColumn = 5 + daysInMonth;

  for (const row of rows) {
    const reportRow = sheet.addRow([
      row.employeeId,
      row.name,
      row.perDaySalaryPaise / 100,
      row.siteName,
      ...row.days.map(day => {
        const attendance = getAttendanceStatusCode(day.status);
        return `${attendance}\n${day.otHours}`;
      }),
      row.totalDays,
      row.present,
      row.half,
      row.absent,
      row.attendancePayPaise / 100,
      row.otRatePaise / 100,
      row.totalOtHours,
      row.otAmountPaise / 100,
      row.advancesPaise / 100,
      row.advanceDates.join('\n'),
      row.totalSalaryPaise / 100,
      row.paidPaise / 100,
      row.netPaise / 100,
    ]);
    reportRow.getCell(2).font = { bold: true, color: { argb: 'FF3157D5' } };
    const totalSalaryColumn = sheet.columnCount - 2;
    reportRow.getCell(totalSalaryColumn).font = { bold: true, color: { argb: 'FF047857' } };
    reportRow.getCell(totalSalaryColumn).fill = {
      type: 'pattern',
      pattern: 'solid',
      fgColor: { argb: 'FFE7F7EE' },
    };
    reportRow.alignment = { horizontal: 'center', vertical: 'middle', wrapText: true };
    reportRow.height = Math.max(30, row.advanceDates.length * 15);
  }

  const totals = payrollReportTotals(rows);
  const totalRow = sheet.addRow([
    'TOTAL',
    '',
    '',
    '',
    ...Array.from({ length: daysInMonth }, () => ''),
    totals.totalDays,
    totals.present,
    totals.half,
    totals.absent,
    totals.attendancePayPaise / 100,
    '',
    totals.totalOtHours,
    totals.otAmountPaise / 100,
    totals.advancesPaise / 100,
    '',
    totals.totalSalaryPaise / 100,
    totals.paidPaise / 100,
    totals.netPaise / 100,
  ]);
  totalRow.font = { bold: true, color: { argb: 'FF17345C' } };
  totalRow.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFEAF0FF' } };
  totalRow.alignment = { horizontal: 'center', vertical: 'middle', wrapText: true };
  totalRow.height = 30;

  const firstDateColumn = 5;
  sheet.getColumn(3).numFmt = '₹#,##0.00';
  for (let day = 0; day < daysInMonth; day++) {
    sheet.getColumn(firstDateColumn + day).alignment = { horizontal: 'center', vertical: 'middle', wrapText: true };
  }
  for (const offset of [4, 5, 7, 8, 10, 11, 12]) {
    sheet.getColumn(firstSummaryColumn + offset).numFmt = '₹#,##0.00';
  }
  sheet.getColumn(firstSummaryColumn + 6).numFmt = '0.00';
  sheet.eachRow((row, rowNumber) => {
    if (rowNumber > 4) row.height = 30;
  });
  const lastColumn = sheet.getColumn(sheet.columnCount).letter;
  sheet.autoFilter = `A3:${lastColumn}3`;
  sheet.views = [{ state: 'frozen', xSplit: 3, ySplit: 3 }];
  const legendRow = sheet.addRow([
    'Present → P | Absent → A | Half Day → HD | Leave → L | Weekly Off → WO | Holiday → H | Not Marked → -',
  ]);
  sheet.mergeCells(legendRow.number, 1, legendRow.number, sheet.columnCount);
  legendRow.alignment = { horizontal: 'center', vertical: 'middle' };
  legendRow.font = { bold: true, size: 9, color: { argb: 'FF344054' } };
  legendRow.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFF4F7FB' } };
  legendRow.height = 22;
  sheet.pageSetup.orientation = 'landscape';
  sheet.pageSetup.fitToPage = true;
  sheet.pageSetup.fitToWidth = 1;
  sheet.pageSetup.fitToHeight = 0;
  sheet.pageSetup.horizontalCentered = true;
  sheet.pageSetup.printArea = `A1:${lastColumn}${legendRow.number}`;
  const buffer = await workbook.xlsx.writeBuffer();
  return new NextResponse(buffer, {
    headers: {
      'Content-Type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      'Content-Disposition': `${preview ? 'inline' : 'attachment'}; filename="payroll-${month}${siteName ? `-${siteName.toLowerCase().replace(/[^a-z0-9]+/g, '-')}` : ''}.xlsx"`,
      'Cache-Control': 'no-store',
    },
  });
}
