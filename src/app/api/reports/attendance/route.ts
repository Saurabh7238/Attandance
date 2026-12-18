import { NextResponse } from 'next/server';
import ExcelJS from 'exceljs';
import { auth } from '@/lib/auth';
import { connectDB } from '@/lib/db';
import { Attendance, Employee } from '@/lib/models';
import { isCompanyId, selectedCompanyId } from '@/lib/companies';
import { companyDisplayName } from '@/lib/company-display-name';
import { siteBelongsToCompany } from '@/lib/sites';
import { buildAttendanceCalendar } from '@/lib/attendance-calendar';
import { getAttendanceStatusCode } from '@/lib/attendance-status';
import { assignmentForDate, assignmentOverlaps, attendanceBelongsToCompany, employeeAssignments } from '@/lib/employee-assignments';

export async function GET(req: Request) {
  const session = await auth();
  if (!session?.user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  const url = new URL(req.url);
  const month = url.searchParams.get('month');
  if (!month || !/^\d{4}-\d{2}$/.test(month)) return NextResponse.json({ error: 'month must be YYYY-MM' }, { status: 400 });
  const [year, selectedMonth] = month.split('-').map(Number);
  const start = new Date(Date.UTC(year, selectedMonth - 1, 1));
  const end = new Date(Date.UTC(year, selectedMonth, 1));
  await connectDB();

  const filter: Record<string, any> = { date: { $gte: start, $lt: end } };
  let siteName: string | null = null;
  let employees: any[] = [];
  let exportCompany = 'Register';
  if (session.user.role === 'employee') {
    const employee = await Employee.findById(session.user.id).select('_id employeeId name siteName companyId').lean() as any;
    if (!employee) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    employees = [employee];
    filter.employee = employee._id;
    if (isCompanyId(employee.companyId)) exportCompany = await companyDisplayName(employee.companyId);
  } else {
    const companyId = selectedCompanyId(req);
    exportCompany = await companyDisplayName(companyId);
    siteName = url.searchParams.get('siteName');
    if (siteName && !await siteBelongsToCompany(companyId, siteName)) {
      return NextResponse.json({ error: 'Choose a site belonging to the selected company' }, { status: 400 });
    }
    const allEmployees = await Employee.find().select('_id siteName employeeId name companyId joiningDate leavingDate assignments').lean() as any[];
    const companyEmployees = allEmployees.filter(employee => assignmentOverlaps(employee, companyId, start, end));
    employees = companyEmployees;
    const employeeId = url.searchParams.get('employeeId');
    if (employeeId) {
      const employee = companyEmployees.find(record => record.employeeId === employeeId);
      if (!employee) return NextResponse.json({ error: 'Employee not found in the selected company' }, { status: 404 });
      employees = [employee];
      filter.employee = employee._id;
    } else {
      filter.employee = { $in: companyEmployees.map(employee => employee._id) };
    }
  }

  let attendanceRows = await Attendance.find(filter).sort({ date: 1 }).lean() as any[];
  if (session.user.role === 'admin') {
    const employeeById = new Map(employees.map(employee => [String(employee._id), employee]));
    attendanceRows = attendanceRows.filter(row => {
      const employee = employeeById.get(String(row.employee));
      return attendanceBelongsToCompany(employee, row, selectedCompanyId(req))
        && (!siteName || (row.siteName || assignmentForDate(employee, row.date)?.siteName) === siteName);
    });
  }
  if (siteName && session.user.role === 'admin') {
    employees = employees.filter(employee => employeeAssignments(employee).some(assignment =>
      assignment.companyId === selectedCompanyId(req)
      && assignment.siteName === siteName
      && new Date(assignment.effectiveFrom) < end
      && (!assignment.effectiveTo || new Date(assignment.effectiveTo) >= start),
    ));
  }
  const reportEmployees = session.user.role === 'admin'
    ? employees.map(employee => ({
      ...employee,
      siteName: siteName || employeeAssignments(employee)
        .filter(assignment => assignment.companyId === selectedCompanyId(req)
          && new Date(assignment.effectiveFrom) < end
          && (!assignment.effectiveTo || new Date(assignment.effectiveTo) >= start))
        .sort((left, right) => new Date(right.effectiveFrom).getTime() - new Date(left.effectiveFrom).getTime())[0]?.siteName || '',
    }))
    : employees;
  const { daysInMonth, rows } = buildAttendanceCalendar(reportEmployees, attendanceRows, month);
  const workbook = new ExcelJS.Workbook();
  const sheet = workbook.addWorksheet('Attendance');
  sheet.columns = [
    { width: 8 },
    { width: 18 },
    { width: 24 },
    { width: 22 },
    ...Array.from({ length: daysInMonth }, () => ({ width: 5.5 })),
  ];
  sheet.mergeCells(1, 1, 1, sheet.columnCount);
  sheet.getCell('A1').value = exportCompany;
  sheet.getRow(1).alignment = { horizontal: 'center', vertical: 'middle' };
  sheet.getRow(1).font = { bold: true, size: 16, color: { argb: 'FF17345C' } };
  sheet.getRow(1).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFEAF0FF' } };
  sheet.getRow(1).height = 24;
  sheet.mergeCells(2, 1, 2, sheet.columnCount);
  sheet.getCell('A2').value = `Attendance Report${siteName ? ` - ${siteName}` : ''} - ${month}${session.user.role === 'employee' ? ' (daily cells: status / OT hours)' : ''}`;
  sheet.getRow(2).alignment = { horizontal: 'center', vertical: 'middle' };
  sheet.getRow(2).font = { bold: true, size: 12, color: { argb: 'FF52657A' } };
  sheet.getRow(2).height = 22;
  const headerRow = sheet.addRow([
    'S.No.',
    'Employee ID',
    'Employee name',
    'Site',
    ...Array.from({ length: daysInMonth }, (_, index) => index + 1),
  ]);
  headerRow.alignment = { horizontal: 'center', vertical: 'middle' };
  headerRow.font = { bold: true, color: { argb: 'FFFFFFFF' } };
  headerRow.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF3157D5' } };
  headerRow.height = 28;
  for (const [index, row] of rows.entries()) {
    const dataRow = sheet.addRow([
      index + 1,
      row.employeeId,
      session.user.role === 'admin' ? row.name : '',
      session.user.role === 'admin' ? row.siteName : '',
      ...row.days.map((day: { status: string; otHours: number }) => session.user.role === 'employee'
        ? `${getAttendanceStatusCode(day.status)}\n${day.otHours.toFixed(2)}`
        : getAttendanceStatusCode(day.status)),
    ]);
    dataRow.height = 22;
    dataRow.alignment = { horizontal: 'center', vertical: 'middle', wrapText: true };
    dataRow.eachCell((cell, columnNumber) => {
      if (columnNumber <= 4) cell.alignment = { horizontal: 'left', vertical: 'middle' };
      cell.border = {
        top: { style: 'thin', color: { argb: 'FFD0D5DD' } },
        left: { style: 'thin', color: { argb: 'FFD0D5DD' } },
        bottom: { style: 'thin', color: { argb: 'FFD0D5DD' } },
        right: { style: 'thin', color: { argb: 'FFD0D5DD' } },
      };
      if (index % 2 === 1) {
        cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFF8FAFC' } };
      }
    });
    for (let day = 0; day < daysInMonth; day++) {
      const cell = dataRow.getCell(5 + day);
      const statusColors: Record<string, string> = {
        P: 'D1FAE5',
        A: 'FEE2E2',
        H: 'FEF3C7',
        L: 'E0E7FF',
        HD: 'FCE7F3',
        WO: 'E5E7EB',
        '-': 'F3F4F6',
      };
      const status = String(cell.value).split('\n')[0];
      cell.fill = {
        type: 'pattern',
        pattern: 'solid',
        fgColor: { argb: `FF${statusColors[status] || 'FFFFFF'}` },
      };
      cell.font = { bold: true, color: { argb: status.startsWith('A') ? 'FF991B1B' : 'FF344054' } };
    }
  }
  headerRow.eachCell(cell => {
    cell.border = {
      top: { style: 'thin', color: { argb: 'FFFFFFFF' } },
      left: { style: 'thin', color: { argb: 'FFFFFFFF' } },
      bottom: { style: 'thin', color: { argb: 'FFFFFFFF' } },
      right: { style: 'thin', color: { argb: 'FFFFFFFF' } },
    };
  });
  const lastColumn = sheet.getColumn(sheet.columnCount).letter;
  sheet.autoFilter = `A3:${lastColumn}3`;
  sheet.views = [{ state: 'frozen', xSplit: 4, ySplit: 3 }];
  const buffer = await workbook.xlsx.writeBuffer();
  const suffix = siteName ? `-${siteName.toLowerCase().replace(/[^a-z0-9]+/g, '-')}` : '';
  return new NextResponse(buffer, {
    headers: {
      'Content-Type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      'Content-Disposition': `attachment; filename="attendance-${month}${suffix}.xlsx"`,
      'Cache-Control': 'no-store',
    },
  });
}
