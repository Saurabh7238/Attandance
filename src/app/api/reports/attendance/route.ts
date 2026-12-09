import { NextResponse } from 'next/server';
import ExcelJS from 'exceljs';
import { auth } from '@/lib/auth';
import { connectDB } from '@/lib/db';
import { Attendance, Employee } from '@/lib/models';
import { isCompanyId, selectedCompanyId } from '@/lib/companies';
import { companyDisplayName } from '@/lib/company-display-name';
import { siteBelongsToCompany } from '@/lib/sites';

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
  let exportCompany = 'Rosterly Workforce';
  if (session.user.role === 'employee') {
    const employee = await Employee.findById(session.user.id).select('_id companyId').lean() as any;
    if (!employee) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    filter.employee = employee._id;
    if (isCompanyId(employee.companyId)) exportCompany = await companyDisplayName(employee.companyId);
  } else {
    const companyId = selectedCompanyId(req);
    exportCompany = await companyDisplayName(companyId);
    siteName = url.searchParams.get('siteName');
    if (siteName && !await siteBelongsToCompany(companyId, siteName)) {
      return NextResponse.json({ error: 'Choose a site belonging to the selected company' }, { status: 400 });
    }
    const companyEmployees = await Employee.find({ companyId }).select('_id siteName employeeId').lean() as any[];
    const employeeId = url.searchParams.get('employeeId');
    if (employeeId) {
      const employee = companyEmployees.find(record => record.employeeId === employeeId);
      if (!employee) return NextResponse.json({ error: 'Employee not found in the selected company' }, { status: 404 });
      filter.employee = employee._id;
      if (siteName) filter.$or = [{ siteName }, { siteName: { $exists: false }, employee: employee.siteName === siteName ? employee._id : null }];
    } else {
      filter.employee = { $in: companyEmployees.map(employee => employee._id) };
      if (siteName) {
        const legacyIds = companyEmployees.filter(employee => employee.siteName === siteName).map(employee => employee._id);
        filter.$or = [{ siteName }, { siteName: { $exists: false }, employee: { $in: legacyIds } }];
      }
    }
  }

  const rows = await Attendance.find(filter).populate('employee', 'employeeId name siteName').sort({ date: 1 }).lean() as any[];
  const workbook = new ExcelJS.Workbook();
  const sheet = workbook.addWorksheet('Attendance');
  sheet.columns = [
    { key: 'id', width: 18 },
    { key: 'name', width: 24 },
    { key: 'site', width: 22 },
    { key: 'date', width: 16 },
    { key: 'arrival', width: 12 },
    { key: 'departure', width: 12 },
    { key: 'status', width: 18 },
    { key: 'ot', width: 14 },
    { key: 'remarks', width: 32 },
  ];
  sheet.mergeCells(1, 1, 1, 9);
  sheet.getCell('A1').value = exportCompany;
  sheet.getRow(1).font = { bold: true, size: 16, color: { argb: 'FF17345C' } };
  sheet.getRow(1).height = 24;
  sheet.mergeCells(2, 1, 2, 9);
  sheet.getCell('A2').value = `Monthly attendance report${siteName ? ` - ${siteName}` : ''} - ${month}`;
  sheet.getRow(2).font = { italic: true, color: { argb: 'FF52657A' } };
  const headerRow = sheet.addRow(['Employee ID', 'Employee name', 'Site', 'Date', 'Arrival', 'Departure', 'Status', 'OT hours', 'Remarks']);
  headerRow.font = { bold: true, color: { argb: 'FFFFFFFF' } };
  headerRow.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF3157D5' } };
  for (const row of rows) {
    sheet.addRow({
      id: row.employee?.employeeId,
      name: session.user.role === 'admin' ? row.employee?.name : '',
      site: session.user.role === 'admin' ? row.siteName || row.employee?.siteName || '' : '',
      date: new Date(row.date).toISOString().slice(0, 10),
      arrival: session.user.role === 'admin' ? row.arrivalTime || '' : '',
      departure: session.user.role === 'admin' ? row.departureTime || '' : '',
      status: row.status,
      ot: row.otHours,
      remarks: row.remarks || '',
    });
  }
  sheet.autoFilter = 'A3:I3';
  sheet.views = [{ state: 'frozen', ySplit: 3 }];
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
